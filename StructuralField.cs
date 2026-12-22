using System.Numerics;
using System.Buffers.Binary;
using PicoGK;
using static System.MathF;

namespace GenerativeModeling;

sealed record ThroughBore(float[] Center, float[] Axis, float Radius, float Low, float High);
sealed record FrozenPatch(byte[] Flags, float Radius, float[] Area, float[]? Round, float[]? Cuts);

// Cell-centred, X-fastest in the scan's world frame. 0 = empty, 1 = material,
// 2 = fully dense contact or protected cell.
sealed record StructuralField(int[] Size, float[] Origin, float H, byte[] Flags,
    string Mode, float Pitch, ThroughBore[]? Bores, float Radius = 0,
    float[]? Round = null, float[]? Cuts = null, FrozenPatch[]? Pins = null, SubdivisionShell? Wrap = null,
    BlendPlan? Relief = null)
{
    sealed class Skin(StructuralField source) : IImplicit
    {
        readonly Vector3 origin = new(source.Origin);
        readonly float h = source.H;
        readonly FairField? fair = source.Radius>0 ? new FairField(source) : null;
        readonly int nx = source.Size[0], ny = source.Size[1], nz = source.Size[2];

        // Centred quadratic B-spline weights for samples i-1, i and i+1.
        static Vector3 Weights(float t) => new(.5f*(1-t)*(1-t), .75f-(t-.5f)*(t-.5f), .5f*t*t);

        public float fSignedDistance(in Vector3 p)
        {
            Vector3 q = (p-origin)/h;
            int x = (int)Floor(q.X), y = (int)Floor(q.Y), z = (int)Floor(q.Z);
            var wx = Weights(q.X-x);
            var wy = Weights(q.Y-y);
            var wz = Weights(q.Z-z);
            float sum = 0, locked = 2;
            for (int c=0; c<3; c++)
            {
                int k = z+c-1;
                if (k<0 || k>=nz) continue;
                for (int b=0; b<3; b++)
                {
                    int j = y+b-1;
                    if (j<0 || j>=ny) continue;
                    float yz = wy[b]*wz[c];
                    int start = nx*(j+ny*k);
                    for (int a=0; a<3; a++)
                    {
                        int i = x+a-1;
                        if (i<0 || i>=nx) continue;
                        int index = start+i;
                        byte flag = source.Flags[index];
                        if (flag==0) continue;
                        float weight = wx[a]*yz;
                        sum += weight;
                        if (flag>=2)
                        {
                            var d = Vector3.Abs(q-new Vector3(i+.5f,j+.5f,k+.5f));
                            locked = Min(locked,Max(d.X,Max(d.Y,d.Z))-.5f);
                        }
                    }
                }
            }
            // A sub-pitch offset avoids exactly coincident grid planes.
            locked = locked*h - .018f*source.Pitch;
            float skin = (.42f-sum)*h*1.35f;
            float result = Min(locked,skin);
            if (fair is not null) result = fair.Blend(q,result,h,p,source.Bores);
            // Only confirmed pairs of coaxial plain rims are circularised.
            // A counterbore or helical candidate keeps the sampled envelope.
            if (source.Bores is null) return result;
            foreach (var b in source.Bores)
            {
                var axis = new Vector3(b.Axis);
                var offset = p-new Vector3(b.Center);
                float t = Vector3.Dot(offset,axis);
                float cap = Max(b.Low-t,t-b.High);
                if (cap>h) continue;
                float radial = (offset-t*axis).Length()-b.Radius;
                if (radial>2*h) continue;
                float seat = Max(cap,radial-Min(h*1.2f,b.Radius*.6f));
                result = Max(Min(result,seat),Min(-radial,h-cap));
            }
            return result;
        }
    }

    // Distances are in the same world frame as the picked STL surface.
    // A brush is the union of balls sampled along one or more drags.
    sealed class Sculpted(StructuralField source, SubdivisionEnvelope? wrap = null) : IImplicit
    {
        readonly Skin initial = new(source);
        readonly Skin? smoother = source.Round is { Length: >0 } ?
            new Skin(source with { Radius = Max(1.75f*source.H, source.Radius+source.H) }) : null;
        readonly (float[] area, Sculpted field)[] patches = (source.Pins ?? []).Select(pin =>
            (pin.Area, new Sculpted(source with { Flags=pin.Flags, Radius=pin.Radius,
                Round=pin.Round, Cuts=pin.Cuts, Pins=null }))).ToArray();

        static float Distance(Vector3 p, float[] balls)
        {
            float closest = float.PositiveInfinity;
            for (int i=0;i<balls.Length;i+=4)
                closest=Min(closest,Vector3.Distance(p,new Vector3(balls.AsSpan(i,3)))-balls[i+3]);
            return closest;
        }
        static float Fade(float t)
        {
            t = Math.Clamp(t,0,1);
            return t*t*(3-2*t);
        }
        public float fSignedDistance(in Vector3 p)
        {
            float value=initial.fSignedDistance(p);
            if (smoother is not null)
            {
                float t=Fade(.5f-Distance(p,source.Round!)/(2*source.H));
                if (t>0) value=float.Lerp(value,smoother.fSignedDistance(p),t);
            }
            if (wrap!=null)value=wrap.Sample(p,value);
            if (source.Cuts is {Length: >0}) value=Max(value,-Distance(p,source.Cuts));
            // Restore the actual parent field, including its original blend.
            // Retain a halo outside the lock to cover surface extraction.
            for (int i=patches.Length-1;i>=0;i--)
            {
                var (area,field)=patches[i];
                float u=(Distance(p,area)-3*source.Pitch)/source.H;
                if (u<=0) value=field.fSignedDistance(p);
                else if (u<1) value=float.Lerp(field.fSignedDistance(p),value,Fade(u));
            }
            return value;
        }
    }

    public (float Volume, int Faces, double Fragments) Generate(string path)
    {
        if (Size is not {Length:3} || Size.Any(v=>v<2 || v>240) ||
            Origin is not {Length:3} || Flags is null ||
            Flags.Length>2600000 || Size[0]*Size[1]*Size[2]!=Flags.Length ||
            Flags.Any(f=>f>3) || !Flags.Any(f=>f!=0) ||
            !(H>.001f && H<=1000 && Pitch>=.02f && Pitch<=H*.5f) ||
            Origin.Any(v=>!float.IsFinite(v) || Abs(v)/Pitch>500000) ||
            Mode != "smooth" || !(Radius>=0 && Radius<=3*H))
            throw new ArgumentException("Use a solid finish with at least two samples per design voxel.");
        if (Bores is {Length:>64} || Bores?.Any(b=>b is null || b.Center is not {Length:3} ||
            b.Axis is not {Length:3} || !(Abs(new Vector3(b.Axis).Length()-1)<.001f &&
            b.Radius>0 && b.Radius<100000 && b.Low<b.High) || b.Center.Any(v=>!float.IsFinite(v)))==true)
            throw new ArgumentException("Check circular interface geometry.");
        var start = new Vector3(Origin);
        var end = start+new Vector3(Size[0],Size[1],Size[2])*H;
        var bounds = (end-start)/Pitch+new Vector3(10);
        if (bounds.X*bounds.Y*bounds.Z>32_000_000)
            throw new ArgumentException("Increase the PicoGK pitch. The padded field limit is 32 million samples.");
        static bool Invalid(float[]? a) => a!=null && (a.Length%4!=0 || a.Length>1024 ||
            a.Where((x,i)=>!float.IsFinite(x)||Abs(x)>1e8f||(i%4==3&&x<=0)).Any());
        if (Invalid(Cuts)||Invalid(Round)||Pins is {Length:>8} ||
            Pins?.Any(b=>b==null||b.Flags?.Length!=Flags.Length||b.Flags.Any(x=>x>3)||
                !(b.Radius>=0&&b.Radius<=3*H)||b.Area is not {Length:>0}||
                Invalid(b.Area)||Invalid(b.Round)||Invalid(b.Cuts))==true)
            throw new ArgumentException("Check brush geometry, lock fields and stroke limits.");
        Relief?.Check(this);
        using var lib = new Library(Pitch);
        var pad = new Vector3(3*Pitch);
        using var wrap=Wrap is null ? null : new SubdivisionEnvelope(lib,this,Wrap);
        IImplicit shape = Round!=null||Cuts!=null||Pins!=null||wrap!=null ? new Sculpted(this,wrap) : new Skin(this);
        var bounds3 = new BBox3(start-pad,end+pad);
        using var closed = Relief==null ? null : new Voxels(lib,shape,bounds3);
        if(closed!=null)
        {
            closed.Offset(Relief!.Radius);
            closed.Offset(-Relief.Radius);
        }
        using var field=closed==null ? null : new ScalarField(closed);
        if(field!=null)shape=new LocalBlend(this,shape,field,Relief!);
        using var voxels = new Voxels(lib,shape,bounds3);
        using var mesh = voxels.mshAsMesh();
        if (mesh.nTriangleCount()>1800000)
            throw new ArgumentException("Surface too large. Increase the pitch.");
        double fragments = 0;
        float volume = Topology.SaveExterior(lib,mesh,path,v=>fragments=v);
        int faces = CleanStl(path);
        return (volume,faces,fragments);
    }

    // Two vertices of a PicoGK triangle can round to the same float32 point
    // during STL serialisation. Drop only these exactly collapsed facets.
    internal static int CleanStl(string path)
    {
        byte[] bytes = File.ReadAllBytes(path);
        int pos = 84;
        for (int i=84; i<bytes.Length; i+=50)
        {
            var a = bytes.AsSpan(i+12,12);
            var b = bytes.AsSpan(i+24,12);
            var c = bytes.AsSpan(i+36,12);
            if (a.SequenceEqual(b) || b.SequenceEqual(c) || c.SequenceEqual(a)) continue;
            if (pos!=i) bytes.AsSpan(i,50).CopyTo(bytes.AsSpan(pos,50));
            pos+=50;
        }
        int faces=(pos-84)/50;
        if (pos!=bytes.Length)
        {
            BinaryPrimitives.WriteInt32LittleEndian(bytes.AsSpan(80,4),faces);
            using var output=File.Create(path);
            output.Write(bytes,0,pos);
        }
        return faces;
    }
}

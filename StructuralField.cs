using System.Numerics;
using System.Buffers.Binary;
using PicoGK;
using static System.MathF;

namespace GenerativeModeling;

sealed record ThroughBore(float[] Center, float[] Axis, float Radius, float Low, float High);

// Cell-centred, X-fastest in the scan's world frame. 0 = empty, 1 = material,
// 2 = fully dense contact or protected cell.
sealed record StructuralField(int[] Size, float[] Origin, float H, byte[] Flags,
    string Mode, float Pitch, ThroughBore[]? Bores, float Radius = 0)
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
        using var lib = new Library(Pitch);
        var pad = new Vector3(3*Pitch);
        using var voxels = new Voxels(lib,new Skin(this),new BBox3(start-pad,end+pad));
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

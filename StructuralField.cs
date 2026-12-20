using System.Numerics;
using System.Buffers.Binary;
using PicoGK;
using static System.MathF;

namespace GenerativeModeling;

sealed record ThroughBore(float[] Center, float[] Axis, float Radius, float Low, float High);

// Cell-centred, X-fastest in the scan's world frame. 0 = empty, 1 = material,
// 2 = fully dense contact or protected cell. Stress is the solid envelope in MPa.
sealed record StructuralField(int[] Size, float[] Origin, float H, byte[] Flags, float[] Stress,
    string Mode, float Pitch, float Period, float Thin, float Thick, ThroughBore[]? Bores)
{
    sealed class Skin(StructuralField source, GradedGyroid? sheet) : IImplicit
    {
        readonly Vector3 origin = new(source.Origin);
        readonly float h = source.H;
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
            float sum = 0, field = 0, locked = 2;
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
                        field += weight*source.Stress[index];
                        if (flag==2)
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
            if (sheet is not null && skin<=source.Pitch*2)
                result = Min(locked,Infill(p,skin,sheet.Sheet(p,field/Max(.001f,sum))));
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

        float Infill(Vector3 p,float skin,float gyroid)
        {
            // Tie thin struts to a continuous rim. Leave a regular set of
            // windows through that rim for the sheet to reach the surface.
            Vector3 f = (p-origin)/source.Period;
            Vector3 r = Vector3.Abs(f-new Vector3(Round(f.X),Round(f.Y),Round(f.Z)));
            float window = (.29f-Min(Max(r.X,r.Y),Min(Max(r.Y,r.Z),Max(r.X,r.Z))))*source.Period;
            float rim = Max(-skin-source.Thin,window);
            return Max(skin,Min(rim,gyroid));
        }
    }

    public (float Volume, float Reference, int Faces, double Fragments) Generate(string path)
    {
        if (Size is not {Length:3} || Size.Any(v=>v<2 || v>240) ||
            Origin is not {Length:3} || Flags is null || Stress is null ||
            Flags.Length>2600000 || Size[0]*Size[1]*Size[2]!=Flags.Length ||
            Flags.Length!=Stress.Length || Flags.Any(f=>f>2) || !Flags.Any(f=>f!=0) ||
            Stress.Any(s=>!float.IsFinite(s) || s<0 || s>1e12f) ||
            !(H>.001f && H<=1000 && Pitch>=.02f && Pitch<=H*.5f) ||
            Origin.Any(v=>!float.IsFinite(v) || Abs(v)/Pitch>500000) ||
            Mode is not ("smooth" or "gyroid"))
            throw new ArgumentException("Check grid, pitch and stress data. Use at least two samples per design voxel.");
        if (Bores is {Length:>64} || Bores?.Any(b=>b is null || b.Center is not {Length:3} ||
            b.Axis is not {Length:3} || !(Abs(new Vector3(b.Axis).Length()-1)<.001f &&
            b.Radius>0 && b.Radius<100000 && b.Low<b.High) || b.Center.Any(v=>!float.IsFinite(v)))==true)
            throw new ArgumentException("Check circular interface geometry.");
        var start = new Vector3(Origin);
        var end = start+new Vector3(Size[0],Size[1],Size[2])*H;
        var bounds = (end-start)/Pitch+new Vector3(10);
        if (bounds.X*bounds.Y*bounds.Z>32_000_000)
            throw new ArgumentException("Increase the PicoGK pitch. The padded field limit is 32 million samples.");
        float reference = 0;
        GradedGyroid? sheet = null;
        if (Mode=="gyroid")
        {
            if (!(Thin>=2*Pitch && Thick>=Thin && Thick<.45f*Period && Period<=1000))
                throw new ArgumentException("Use min wall ≥ 2 pitches and max wall below 45% of the period.");
            var samples = Stress.Where((s,i)=>Flags[i]!=0 && s>0).ToArray();
            if (samples.Length==0) throw new ArgumentException("The selected stress field is empty.");
            Array.Sort(samples);
            reference = samples[(int)(.95*(samples.Length-1))];
            var grid = new FieldGrid("von Mises","MPa",[start.X+H/2,start.Y+H/2,start.Z+H/2],[H,H,H],Size,Stress);
            sheet = new GradedGyroid(grid,Period,Thin,Thick,reference,.7f);
        }
        using var lib = new Library(Pitch);
        var pad = new Vector3(3*Pitch);
        using var voxels = new Voxels(lib,new Skin(this,sheet),new BBox3(start-pad,end+pad));
        using var mesh = voxels.mshAsMesh();
        if (mesh.nTriangleCount()>1800000)
            throw new ArgumentException("Surface too large. Increase the pitch or gyroid period.");
        double fragments = 0;
        float volume = Topology.SaveExterior(lib,mesh,path,v=>fragments=v);
        int faces = CleanStl(path);
        return (volume,reference,faces,fragments);
    }

    // Two vertices of a PicoGK triangle can round to the same float32 point
    // during STL serialisation. Drop only these exactly collapsed facets.
    static int CleanStl(string path)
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

using System.Buffers.Binary;
using System.Numerics;
using PicoGK;

namespace GenerativeModeling;

// Independent FFF operation. No topology masks, optimisation or load cases.
// Only the interior voids are sampled. Source triangles stay byte-for-byte
// identical, including their original winding, normals and attribute words.
static class FixedInfill
{
    sealed class Void(GradedGyroid sheet) : IImplicit
    {
        public float fSignedDistance(in Vector3 p) => -sheet.Sheet(p, 1);
    }

    static Vector3 Point(byte[] data,int at) =>
        new(BitConverter.ToSingle(data,at),BitConverter.ToSingle(data,at+4),BitConverter.ToSingle(data,at+8));

    static double Check(byte[] data, bool source)
    {
        int count=BinaryPrimitives.ReadInt32LittleEndian(data.AsSpan(80));
        if (count<=0 || data.Length!=84+50L*count)
            throw new ArgumentException("Expected a complete binary STL.");
        var edges=new Dictionary<(Vector3,Vector3),byte>();
        double volume=0;
        var origin=Point(data,96);
        void Edge(Vector3 a,Vector3 b)
        {
            if (a==b) throw new ArgumentException("Collapsed facet. Repair the input or adjust pitch.");
            bool flip=a.X!=b.X?a.X>b.X:a.Y!=b.Y?a.Y>b.Y:a.Z>b.Z;
            var key=flip?(b,a):(a,b);
            var bits=edges.GetValueOrDefault(key);
            byte side=flip?(byte)1:(byte)2;
            if ((bits&side)!=0) throw new ArgumentException("Non-manifold surface. Check winding or adjust pitch.");
            edges[key]=(byte)(bits|side);
        }
        for(int i=96;i<data.Length;i+=50)
        {
            var a=Point(data,i);
            var b=Point(data,i+12);
            var c=Point(data,i+24);
            if (!(a.LengthSquared()<1e10 && b.LengthSquared()<1e10 && c.LengthSquared()<1e10))
                throw new ArgumentException("Use finite millimetre coordinates near the origin.");
            Edge(a,b);Edge(b,c);Edge(c,a);
            volume+=Vector3.Dot(a-origin,Vector3.Cross(b-a,c-a))/6d;
        }
        if(edges.Values.Any(x=>x!=3)||!(volume>0))
            throw new ArgumentException(source?"Use a closed outward-oriented STL.":"No closed inner volume. Adjust shell or pitch.");
        return volume;
    }

    public static (byte[] Bytes, double Fraction) Build(string path,float pitch,float shell,float period,float wall)
    {
        if(!(pitch>=.05f && pitch<=5 && shell>=4*pitch && shell<=50 && period<=200 &&
            wall>=3*pitch && wall<=period*.35f))
            throw new ArgumentException("Use shell ≥ 4 pitches and walls from 3 pitches to 35% of the period.");
        byte[] source=File.ReadAllBytes(path);
        double total=Check(source,true);
        using var lib=new Library(pitch);
        using var mesh=Mesh.mshFromStlFile(path,Mesh.EStlUnit.MM,1,null,lib);
        var size=mesh.oBoundingBox().vecSize();
        if(!((size.X/pitch+10)*(size.Y/pitch+10)*(size.Z/pitch+10)<=24e6))
            throw new ArgumentException("Increase pitch to stay under 24 million padded samples.");
        if(Math.Min(size.X,Math.Min(size.Y,size.Z))<=2*shell)
            throw new ArgumentException("The selected shell leaves no space for an interior.");
        using var holes=new Voxels(mesh);
        holes.Offset(-shell);
        var constant=new FieldGrid("uniform","1",[-1,-1,-1],[2,2,2],[2,2,2],new float[8]);
        holes.IntersectImplicit(new Void(new GradedGyroid(constant,period,wall,wall,1,1)));
        using var inner=holes.mshAsMesh();
        if(inner.nTriangleCount() is 0 or >1200000)
            throw new ArgumentException("No usable interior or over 1.2M inner faces. Adjust pitch and shell.");
        inner.SaveToStlFile(path);
        StructuralField.CleanStl(path);
        byte[] cavity=File.ReadAllBytes(path);
        var removed=Check(cavity,false);
        if(removed>=total)throw new ArgumentException("Invalid volume. Check the source mesh.");
        int n=source.Length;
        Array.Resize(ref source,n+cavity.Length-84);
        BinaryPrimitives.WriteInt32LittleEndian(source.AsSpan(80),(source.Length-84)/50);
        for(int i=84;i<cavity.Length;i+=50,n+=50)
        {
            // Reverse normals and winding. These surfaces bound voids.
            for(int j=0;j<12;j+=4)
                BinaryPrimitives.WriteSingleLittleEndian(source.AsSpan(n+j),-BitConverter.ToSingle(cavity,i+j));
            Array.Copy(cavity,i+12,source,n+12,12);
            Array.Copy(cavity,i+36,source,n+24,12);
            Array.Copy(cavity,i+24,source,n+36,12);
        }
        return (source,1-removed/total);
    }
}

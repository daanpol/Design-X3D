using System.Numerics;
using PicoGK;
using static System.MathF;

namespace GenerativeModeling;

sealed record SubdivisionShell(float[] Points,int[] Quads);

// Use the evaluated Catmull-Clark surface in free space. Restore the source
// around functional faces and precise through-bore seats before extraction.
sealed class SubdivisionEnvelope : IDisposable
{
    readonly ScalarField field;
    readonly StructuralField source;
    public SubdivisionEnvelope(Library lib,StructuralField original,SubdivisionShell shell)
    {
        source=original;
        var p=shell.Points;
        var q=shell.Quads;
        if(p is not {Length:>=24 and <=900000}||q is not {Length:>=24 and <=1120000}||
           p.Length%3!=0||q.Length%4!=0||q.Any(i=>i<0||i>=p.Length/3))
            throw new ArgumentException("Invalid subdivision surface.");
        using var mesh=new Mesh(lib);
        for(int i=0;i<p.Length;i+=3)
        {
            for(int j=0;j<3;j++)
            {
                float v=(p[i+j]-original.Origin[j])/original.H;
                if(!float.IsFinite(v)||v< -4||v>original.Size[j]+4)
                    throw new ArgumentException("Cage outside the design grid.");
            }
            mesh.nAddVertex(new Vector3(p.AsSpan(i,3)));
        }
        for(int i=0;i<q.Length;i+=4)
        {
            mesh.nAddTriangle(q[i],q[i+1],q[i+2]);
            mesh.nAddTriangle(q[i],q[i+2],q[i+3]);
        }
        using var volume=new Voxels(mesh);
        field=new ScalarField(volume);
    }
    public void Dispose()=>field.Dispose();
    public float Sample(Vector3 p,float original)
    {
        var q=(p-new Vector3(source.Origin))/source.H;
        var size=source.Size;
        int x=(int)Floor(q.X),y=(int)Floor(q.Y),z=(int)Floor(q.Z);
        float w=1;
        for(int c=Math.Max(z-3,0);c<=Math.Min(z+3,size[2]-1);c++)
        for(int b=Math.Max(y-3,0);b<=Math.Min(y+3,size[1]-1);b++)
        for(int a=Math.Max(x-3,0);a<=Math.Min(x+3,size[0]-1);a++)
        {
            if(source.Flags[a+size[0]*(b+size[1]*c)]!=2)continue;
            var d=Vector3.Max(Vector3.Abs(q-new Vector3(a+.5f,b+.5f,c+.5f))-new Vector3(.5f),Vector3.Zero);
            w=Min(w,(d.Length()-.65f)/1.9f);
            if(w<=0)return original;
        }
        if(source.Bores is not null)
        foreach(var bore in source.Bores)
        {
            var axis=new Vector3(bore.Axis);
            var delta=p-new Vector3(bore.Center);
            float t=Vector3.Dot(delta,axis);
            float gap=Max((delta-t*axis).Length()-bore.Radius,Max(bore.Low-t,t-bore.High));
            w=Min(w,(gap/source.H-.7f)/1.8f);
        }
        if(w<=0)return original;
        float value=field.fSignedDistance(p);
        if(w>=1)return value;
        float range=source.Pitch*2.7f;
        return float.Lerp(Math.Clamp(original,-range,range),Math.Clamp(value,-range,range),w*w*(3-2*w));
    }
}

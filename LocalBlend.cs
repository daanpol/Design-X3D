using System.Numerics;
using PicoGK;
using static System.MathF;

namespace GenerativeModeling;

sealed record BlendPlan(float Radius, float[] Centers, byte[]? Hold = null)
{
    internal void Check(StructuralField source)
    {
        if (Hold!=null && Hold.Length!=source.Flags.Length ||
            Centers is not {Length:>=3 and <=72} || Centers.Length%3!=0 ||
            Centers.Where((v,k)=>!float.IsFinite(v) || (v-source.Origin[k%3])/source.H is < -3 ||
                (v-source.Origin[k%3])/source.H > source.Size[k%3]+3).Any() ||
            !(Radius>=source.Pitch*2 && Radius<=Min(2*source.H,16*source.Pitch)))
            throw new ArgumentException("Check the local blend radius and peak coordinates.");
    }
}

// Rolling-ball closing proposes material at re-entrant edges. The outer
// field still evaluates the exact original reconstruction away from the
// selected junctions, at interfaces, and over the user's frozen patches.
sealed class LocalBlend(StructuralField source, IImplicit original, ScalarField closed, BlendPlan plan) : IImplicit
{
    readonly Vector3 origin = new(source.Origin);
    readonly Vector3[] centers = Enumerable.Range(0,plan.Centers.Length/3)
        .Select(i=>new Vector3(plan.Centers.AsSpan(i*3,3))).ToArray();

    static float Ramp(float t)
    {
        t = Math.Clamp(t,0,1);
        return t*t*(3-2*t);
    }

    float Freedom(Vector3 p)
    {
        var q = (p-origin)/source.H;
        var size = source.Size;
        int x=(int)Floor(q.X), y=(int)Floor(q.Y), z=(int)Floor(q.Z);
        float pitch=source.Pitch, gap=4*pitch;
        for(int k=Math.Max(z-3,0);k<=Math.Min(z+3,size[2]-1);k++)
        for(int j=Math.Max(y-3,0);j<=Math.Min(y+3,size[1]-1);j++)
        for(int i=Math.Max(x-3,0);i<=Math.Min(x+3,size[0]-1);i++)
        {
            int index=i+size[0]*(j+size[1]*k);
            if(source.Flags[index]<2 && (plan.Hold==null || plan.Hold[index]==0))continue;
            var d=Vector3.Max(Vector3.Abs(q-new Vector3(i+.5f,j+.5f,k+.5f))-new Vector3(.5f),Vector3.Zero);
            gap=Min(gap,d.Length()*source.H);
            if(gap<=2*pitch)return 0;
        }
        foreach(var b in source.Bores??[])
        {
            var axis=new Vector3(b.Axis);
            var offset=p-new Vector3(b.Center);
            float t=Vector3.Dot(offset,axis);
            gap=Min(gap,Max((offset-t*axis).Length()-b.Radius,Max(b.Low-t,t-b.High)));
        }
        void Exclude(float[]? a)
        {
            if(a==null)return;
            for(int i=0;i<a.Length;i+=4)
                gap=Min(gap,Vector3.Distance(p,new Vector3(a.AsSpan(i,3)))-a[i+3]);
        }
        foreach(var pin in source.Pins??[])Exclude(pin.Area);
        Exclude(source.Cuts);
        return Ramp((gap-2*pitch)/(2*pitch));
    }

    public float fSignedDistance(in Vector3 p)
    {
        float d=original.fSignedDistance(p);
        if(d<=-source.Pitch)return d;
        float reach=plan.Radius*3;
        float best=reach*reach;
        foreach(var center in centers)best=Min(best,Vector3.DistanceSquared(p,center));
        if(best>=reach*reach)return d;
        float t=Ramp((reach-Sqrt(best))/(1.75f*plan.Radius))*Freedom(p);
        if(t<=0)return d;
        float band=2*source.Pitch;
        float candidate=Math.Clamp(closed.fSignedDistance(p),-band,band);
        if(candidate>=d)return d;
        return float.Lerp(Min(d,band),candidate,t);
    }
}

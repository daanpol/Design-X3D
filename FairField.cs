using System.Numerics;
using static System.MathF;

namespace GenerativeModeling;

// A second, optional reconstruction of the same accepted binary design.
// Distances here are in design-cell units until evaluation on the PicoGK grid.
sealed class FairField
{
    readonly int nx, plane, pad;
    readonly float[] signed, locks;
    readonly float width, gain, bias;

    public FairField(StructuralField source)
    {
        width = source.Radius / source.H;
        gain = Fade(width);
        // Counter some of the material added by the reinforced collars
        // and thin-web correction. Actual mass is measured on the export.
        bias = .05f - .025f * width;
        // The sampling box extends three pitches past each end. Include
        // both cubic support and the entire Gaussian kernel beyond that.
        float sigma = .55f * width;
        int n = (int)Ceiling(3*sigma);
        pad = 4+n;
        nx = source.Size[0]+2*pad;
        int ny = source.Size[1]+2*pad, nz = source.Size[2]+2*pad;
        plane = nx*ny;
        int count = plane*nz;
        var flags = new byte[count];
        for (int z=0;z<source.Size[2];z++)
            for (int y=0;y<source.Size[1];y++)
                Array.Copy(source.Flags,(z*source.Size[1]+y)*source.Size[0],
                    flags,(z+pad)*plane+(y+pad)*nx+pad,source.Size[0]);

        int[] strides = [1,nx,plane], sizes = [nx,ny,nz];
        var scratch = new float[count];
        // Separable, truncated squared Euclidean distance. For a solid
        // or empty cell the nearest box face is half a cell in from its
        // centre. For the lock guard we measure to centres instead.
        float[] Distance(byte group)
        {
            var a = new float[count];
            for (int i=0;i<count;i++)
            {
                bool seed = group switch {0 => flags[i]==0, 1 => flags[i]!=0, _ => flags[i]==2};
                a[i] = seed ? 0 : 64;
            }
            for (int axis=0;axis<3;axis++)
            {
                int step = strides[axis], size = sizes[axis];
                Parallel.For(0,nz,z=>{
                    for (int i=z*plane;i<(z+1)*plane;i++)
                    {
                        float best = a[i];
                        if (best>0)
                        {
                            int pos = i/step%size;
                            for (int k=1;k<=8;k++)
                            {
                                float d = group==2 ? k : k-.5f;
                                if (d*d>=best) break;
                                if (pos>=k) best = Min(best,a[i-k*step]+d*d);
                                if (pos+k<size) best = Min(best,a[i+k*step]+d*d);
                            }
                        }
                        scratch[i] = best;
                    }
                });
                (a,scratch) = (scratch,a);
            }
            return a;
        }
        var outside = Distance(1);
        var inside = Distance(0);
        locks = Distance(2);
        for (int i=0;i<count;i++)
            outside[i] = flags[i]==0 ? Sqrt(outside[i]) : -Sqrt(inside[i]);

        var sharp = (float[])outside.Clone();
        float[] kernel = new float[n+1];
        float total = 1;
        kernel[0] = 1;
        for (int k=1;k<=n;k++)
        {
            kernel[k] = Exp(-.5f*k*k/(sigma*sigma));
            total += 2*kernel[k];
        }
        foreach (int step in strides)
        {
            int size = step==1 ? nx : step==nx ? ny : nz;
            Parallel.For(0,nz,z=>{
                for (int i=z*plane;i<(z+1)*plane;i++)
                {
                    int pos = i/step%size;
                    float value = outside[i];
                    for (int k=1;k<=n;k++)
                        value += kernel[k]*(outside[i-Math.Min(k,pos)*step]+outside[i+Math.Min(k,size-1-pos)*step]);
                    scratch[i] = value/total;
                }
            });
            (outside,scratch) = (scratch,outside);
        }
        // Limit the loss of thin sheets. Gaussian averaging can otherwise
        // turn a one-cell web into empty space at larger blend radii.
        for (int i=0;i<count;i++) sharp[i] = Max(0,outside[i]-sharp[i]);
        // Spread the correction over a neighbourhood rather than adding
        // high-frequency grid artefacts back into the fair field.
        for (int pass=0;pass<2;pass++)
        foreach (int step in strides)
        {
            int size = step==1 ? nx : step==nx ? ny : nz;
            for (int i=0;i<count;i++)
            {
                int pos=i/step%size;
                scratch[i]=pos==0||pos+1==size ? sharp[i] :
                    .25f*(sharp[i-step]+2*sharp[i]+sharp[i+step]);
            }
            (sharp,scratch)=(scratch,sharp);
        }
        for (int i=0;i<count;i++)outside[i] -= 1.03f*sharp[i];
        // A wide filter can puncture a one-cell web. Evaluate the
        // interpolant at the actual retained cell centres, then spread
        // any local deficit over its cubic support. Use a maximum rather
        // than a sum so overlapping supports do not multiply the addition.
        Array.Clear(scratch);
        for (int i=0;i<count;i++)
        {
            if (flags[i]!=1) continue;
            float value=0;
            for (int z=-1;z<=1;z++)
                for (int y=-1;y<=1;y++)
                {
                    int at=i+y*nx+z*plane;
                    value+=(y==0?4:1)*(z==0?4:1)*(outside[at-1]+4*outside[at]+outside[at+1]);
                }
            float deficit=value/216-bias+.075f;
            if (deficit<=0) continue;
            for (int z=-1;z<=1;z++)
                for (int y=-1;y<=1;y++)
                    for (int x=-1;x<=1;x++)
                    {
                        int at=i+x+y*nx+z*plane;
                        scratch[at]=Max(scratch[at],deficit);
                    }
        }
        for (int i=0;i<count;i++) outside[i]-=scratch[i];
        signed = outside;
    }

    static float Fade(float x)
    {
        x = Math.Clamp(x,0,1);
        return x*x*x*(10+x*(6*x-15));
    }

    // Uniform cubic B-splines are C2 across grid knots. This is a blend
    // length, not a promise of an exact circular fillet on the triangle mesh.
    static Vector4 Weights(float x)
    {
        float u = 1-x;
        return new Vector4(u*u*u,4-6*x*x+3*x*x*x,4-6*u*u+3*u*u*u,x*x*x)/6;
    }

    public float Blend(Vector3 q, float baseline, float h, Vector3 p, ThroughBore[]? bores)
    {
        q -= new Vector3(.5f);
        int x=(int)Floor(q.X),y=(int)Floor(q.Y),z=(int)Floor(q.Z);
        if (x+pad<1 || y+pad<1 || z+pad<1 ||
            x+pad+2>=nx || y+pad+2>=plane/nx || z+pad+2>=signed.Length/plane) return baseline;
        var wx=Weights(q.X-x);
        var wy=Weights(q.Y-y);
        var wz=Weights(q.Z-z);
        float distance=0, guard=0;
        int start=(z+pad-1)*plane+(y+pad-1)*nx+x+pad-1;
        for (int c=0;c<4;c++)
            for (int b=0;b<4;b++)
            {
                int at=start+c*plane+b*nx;
                float w=wy[b]*wz[c];
                distance += w*Vector4.Dot(wx,new Vector4(signed.AsSpan(at,4)));
                guard += w*Vector4.Dot(wx,new Vector4(locks.AsSpan(at,4)));
            }
        // Inside any locked box the squared distance to its centre is
        // <= 3/4. Cubic interpolation adds at most 1 (variance 1/3 per
        // axis), so 1.34 leaves a margin around every locked cell.
        if (guard<=1.34f*1.34f) return baseline;
        float mix=gain*Fade(Sqrt(guard)-1.34f);
        float free = (distance-bias)*h;
        if (bores is not null)
            foreach (var b in bores)
            {
                var axis = new Vector3(b.Axis);
                var delta = p-new Vector3(b.Center);
                float t = Vector3.Dot(delta,axis);
                float cap = Max(b.Low-t,t-b.High);
                float gap = (delta-t*axis).Length()-b.Radius;
                float widthMM = Max(1.15f*h,.30f*b.Radius)+.73f*h;
                float k = width*h;
                // Smooth union with the outer collar. Clip additions at the
                // original end planes. The bore cutter is applied last.
                float wall = gap-widthMM;
                float a = Max(0,1-Abs(free-wall)/k);
                float neck = Min(free,wall)-a*a*a*k/6;
                free = Min(free,Max(cap,neck));
            }
        return float.Lerp(baseline,free,mix);
    }
}

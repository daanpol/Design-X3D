using System.Numerics;
using PicoGK;
using static System.MathF;

namespace GenerativeModeling;

// Map a plane-stress density solution to a constant-depth, solid or open lattice concept.
// Density samples are located at element centres in a 96 × 48 mm design rectangle.
sealed record Topology(float[] Density, string Mode, float Cell, float MinWall, float MaxWall, float Depth)
{
    sealed class Layout(FieldGrid grid, Topology design) : IImplicit
    {
        readonly GradedGyroid sheet = new(grid, design.Cell, design.MinWall, design.MaxWall, 1, 1);
        public float fSignedDistance(in Vector3 p)
        {
            float density = grid.Sample(p);
            // Approximate distance in the transition band. Preserve a connected
            // contour around openings and keep the two large faces exposed.
            float outer = Max(Abs(p.X)-48, Abs(p.Y)-24);
            float edge = Max(outer, (.5f-density)*4);
            float profile = design.Mode == "solid" ? edge :
                Max(edge, Min(sheet.Sheet(p, density), -edge-design.MinWall));
            return Max(profile, Abs(p.Z)-design.Depth/2);
        }
    }

    public float Generate(string path)
    {
        if (Density is not {Length: 48*24} || Density.Any(x => !float.IsFinite(x) || x < 0 || x > 1) ||
            Mode is not ("solid" or "gyroid") || !(Cell >= 6 && Cell <= 16 && MinWall >= .7f &&
            MinWall <= MaxWall && MaxWall <= 2 && Depth >= 6 && Depth <= 18))
            throw new ArgumentException("Invalid topology parameters.");
        var grid = new FieldGrid("density", "1", [-47,-23,-Depth/2], [2,2,Depth],
            [48,24,2], [..Density, ..Density]);
        using var lib = new Library(.25f);
        var bounds = new Vector3(49,25,Depth/2+1);
        using var shape = new Voxels(lib, new Layout(grid,this), new BBox3(-bounds, bounds));
        using var mesh = shape.mshAsMesh();
        return SaveExterior(lib, mesh, path);
    }

    // Closed voids do not drain. Retain the exterior shell, including all
    // passages that communicate with the outside. Reject separate bodies.
    internal static float SaveExterior(Library lib, Mesh mesh, string path,
        Action<double>? recordFragments=null)
    {
        int n = mesh.nVertexCount(), faces = mesh.nTriangleCount();
        int[] parent = Enumerable.Range(0,n).ToArray();
        var points = new Vector3[n];
        for (int i=0; i<n; i++) points[i] = mesh.vecVertexAt(i);
        int Root(int a)
        {
            while (a != parent[a])
            {
                parent[a] = parent[parent[a]];
                a = parent[a];
            }
            return a;
        }
        for (int i=0; i<faces; i++)
        {
            var t = mesh.oTriangleAt(i);
            int a = Root(t.A);
            parent[Root(t.B)] = a;
            parent[Root(t.C)] = a;
        }
        var volumes = new Dictionary<int,double>();
        for (int i=0; i<faces; i++)
        {
            var t = mesh.oTriangleAt(i);
            int root = Root(t.A);
            Vector3 a = points[t.A], b = points[t.B], c = points[t.C];
            volumes[root] = volumes.GetValueOrDefault(root) + Vector3.Dot(a,Vector3.Cross(b-a,c-a))/6d;
        }
        if (volumes.Count == 0) throw new ArgumentException("No material above the density threshold.");
        var outer = volumes.MaxBy(pair => pair.Value);
        double fragments = volumes.Where(pair=>pair.Key!=outer.Key && pair.Value>0).Sum(pair=>pair.Value);
        if (outer.Value<=0 || fragments > (recordFragments is null ? 0 : .001*outer.Value))
            throw new ArgumentException($"Separate bodies ({fragments:F3} mm³). Try a larger material budget or smaller period.");
        recordFragments?.Invoke(fragments);
        if (volumes.Count == 1) mesh.SaveToStlFile(path);
        else
        {
            using var skin = new Mesh(lib);
            foreach (var point in points) skin.nAddVertex(point);
            for (int i=0; i<faces; i++)
            {
                var t = mesh.oTriangleAt(i);
                if (Root(t.A) == outer.Key) skin.nAddTriangle(t);
            }
            skin.SaveToStlFile(path);
        }
        return (float)(outer.Value/1000);
    }
}

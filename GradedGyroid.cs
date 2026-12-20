using System.Numerics;
using System.Text.Json;
using System.Security.Cryptography;
using PicoGK;
using static System.MathF;

namespace GenerativeModeling;

// Scalar samples at regular grid nodes, X fastest. Coordinates are always mm.
sealed record FieldGrid(string Quantity, string Unit, float[] OriginMm, float[] StepMm, int[] Shape, float[] Values)
{
    public Vector3 Origin => new(OriginMm);
    public Vector3 Step => new(StepMm);
    public Vector3 End => Origin + Step * new Vector3(Shape[0]-1, Shape[1]-1, Shape[2]-1);

    public void Validate()
    {
        if (string.IsNullOrWhiteSpace(Quantity) || string.IsNullOrWhiteSpace(Unit) ||
            OriginMm is not {Length:3} || StepMm is not {Length:3} || Shape is not {Length:3} ||
            Values is null || Shape.Any(n => n < 2) ||
            checked((long)Shape[0]*Shape[1]*Shape[2]) != Values.Length ||
            OriginMm.Any(x => !float.IsFinite(x)) || StepMm.Any(x => !float.IsFinite(x) || x <= 0) ||
            Values.Any(x => !float.IsFinite(x) || x < 0))
            throw new ArgumentException("Expected a complete 3D grid of finite nonnegative samples.");
    }

    public float Sample(Vector3 p)
    {
        var q = Vector3.Clamp((p-Origin)/Step, Vector3.Zero, new(Shape[0]-1,Shape[1]-1,Shape[2]-1));
        int stride = Shape[0], plane = stride * Shape[1];
        int i = Math.Min((int)q.X, stride-2), j = Math.Min((int)q.Y, Shape[1]-2), k = Math.Min((int)q.Z, Shape[2]-2);
        int start = i + stride*j + plane*k;
        float AlongX(int at) => float.Lerp(Values[at], Values[at+1], q.X-i);
        float Layer(int at) => float.Lerp(AlongX(at), AlongX(at+stride), q.Y-j);
        return float.Lerp(Layer(start), Layer(start+plane), q.Z-k);
    }
}

// Approximate distance near the gyroid zero set. The requested wall is nominal.
sealed class GradedGyroid(FieldGrid grid, float cell, float thin, float thick, float reference, float gamma,
                         float inset = 0) : IImplicit
{
    readonly float frequency = Tau/cell;
    readonly Vector3 center = (grid.Origin+grid.End)/2;
    readonly Vector3 half = (grid.End-grid.Origin)/2;

    public float Sheet(Vector3 p, float value)
    {
        Vector3 q = (p-center)*frequency;
        var (sx,cx) = SinCos(q.X);
        var (sy,cy) = SinCos(q.Y);
        var (sz,cz) = SinCos(q.Z);
        float g = sx*cy + sy*cz + sz*cx;
        Vector3 gradient = new(cx*cy-sz*sx, cy*cz-sx*sy, cz*cx-sy*sz);
        float distance = Abs(g) / (frequency*Max(1, gradient.Length()));
        float weight = Pow(Min(1, value/reference), gamma);
        float wall = float.Lerp(thin, thick, weight);
        return distance-wall/2;
    }

    public float fSignedDistance(in Vector3 p)
    {
        // Tie cut cells into a perimeter rim and leave both Z faces open.
        Vector3 d = Vector3.Abs(p-center)-half + new Vector3(inset);
        float edge = Max(d.X, d.Y);
        return Max(Max(edge, d.Z), Min(Sheet(p, grid.Sample(p)), -edge-thin));
    }

    public static int Export(string[] args)
    {
        try
        {
            if (args.Length is < 7 or > 9 || !args[2].EndsWith(".stl", StringComparison.OrdinalIgnoreCase))
                throw new ArgumentException("Usage: grade field.json output.stl cell_mm min_mm max_mm pitch_mm [percentile] [gamma]");
            string output = args[2];
            if (File.Exists(output) || File.Exists(output+".json"))
                throw new ArgumentException("Choose a new output name.");
            float cell = float.Parse(args[3]), thin = float.Parse(args[4]), thick = float.Parse(args[5]);
            float pitch = float.Parse(args[6]);
            float percentile = args.Length > 7 ? float.Parse(args[7]) : 98;
            float gamma = args.Length > 8 ? float.Parse(args[8]) : 1;
            if (!(pitch > 0 && thin >= 2*pitch && thin <= thick && thick < cell/2 && float.IsFinite(cell) &&
                  percentile > 0 && percentile <= 100 && gamma > 0 && float.IsFinite(gamma)))
                throw new ArgumentException("Require 0 < 2*pitch <= min <= max < cell/2, 0 < percentile <= 100 and gamma > 0.");
            byte[] data = File.ReadAllBytes(args[1]);
            var options = new JsonSerializerOptions { PropertyNamingPolicy=JsonNamingPolicy.SnakeCaseLower, WriteIndented=true };
            var grid = JsonSerializer.Deserialize<FieldGrid>(data, options) ?? throw new ArgumentException("Empty field");
            grid.Validate();
            Vector3 size = (grid.End-grid.Origin)/pitch;
            if (!(size.X >= 2 && size.Y >= 2 && size.Z >= 2 &&
                  (size.X+8)*(size.Y+8)*(size.Z+8) <= 100_000_000 &&
                  Max(grid.End.Length(),grid.Origin.Length()) / pitch < 1_000_000))
                throw new ArgumentException("Check grid extent and pitch. Use 2+ voxels per axis and at most 100M bounding voxels including padding.");
            float[] sorted = (float[])grid.Values.Clone();
            Array.Sort(sorted);
            float reference = sorted[(int)Math.Ceiling(sorted.Length*(double)percentile/100)-1];
            if (reference <= 0) throw new ArgumentException("Reference is zero. Raise the percentile or check field values.");

            using var lib = new Library(pitch);
            // Stagger flat clips off voxel planes to avoid collapsed STL triangles.
            float inset = .05f*pitch;
            var sheet = new GradedGyroid(grid, cell, thin, thick, reference, gamma, inset);
            var pad = new Vector3(3*pitch);
            using var solid = new Voxels(lib, sheet, new BBox3(grid.Origin-pad, grid.End+pad));
            solid.CalculateProperties(out float cubicMm, out _);
            if (!(cubicMm > 0)) throw new ArgumentException("The generated grid is empty.");
            using var mesh = solid.mshAsMesh();
            mesh.SaveToStlFile(output);
            var record = new {
                field_sha256 = Convert.ToHexStringLower(SHA256.HashData(data)),
                grid.Quantity, grid.Unit, reference, percentile, gamma, cell_mm = cell,
                min_wall_mm = thin, max_wall_mm = thick, rim_mm = thin, pitch_mm = pitch,
                face_inset_mm = inset, volume_mm3 = cubicMm
            };
            File.WriteAllText(output+".json", JsonSerializer.Serialize(record, options));
            Console.WriteLine($"{output}   {cubicMm/1000:F3} cm³   P{percentile} = {reference:G6} {grid.Unit}");
            return 0;
        }
        catch (Exception e) when (e is ArgumentException or IOException or FormatException or JsonException or OverflowException)
        {
            Console.Error.WriteLine(e.Message);
            return 1;
        }
    }
}

using System.Numerics;
using System.Text.Json;
using PicoGK;

sealed record TunnelSettings(string Axis, string Geometry, int Width, int Cycles, double Speed)
{
    internal void Validate()
    {
        if (Axis is not ("X" or "Y" or "Z") || Geometry is not ("source" or "cad") ||
            Width is not (128 or 192 or 256) || Cycles is not (1 or 2 or 4) || !(Speed >= 3 && Speed <= 60))
            throw new ArgumentException("Choose a supported grid, duration, direction and airspeed.");
    }
}

sealed record TunnelMask(double Pitch, double Length, double VolumeChange, int Cells, int Revision,
                         double MinimumExtent, string MeshFile)
{
    // Match the exact saved mesh and revision. No path is supplied by the browser.
    public static TunnelMask Prepare(Guid id, string output, TunnelSettings input)
    {
        string folder = Path.Combine("out","geometry",id.ToString("N"));
        string reportPath = Path.Combine(folder,"report.json");
        if (!File.Exists(reportPath)) throw new ArgumentException("Unknown geometry revision.");
        using var report = JsonDocument.Parse(File.ReadAllBytes(reportPath));
        var data = report.RootElement;
        string? status = data.GetProperty("status").GetString();
        if (status is not ("ready" or "inspect")) throw new ArgumentException("Select a closed CAD or mesh revision.");
        int revision = data.GetProperty("revision").GetInt32();
        double volume;
        bool cad = input.Geometry == "cad";
        if (cad)
        {
            if (status != "ready" || !File.Exists(Path.Combine(folder,"verification.json")))
                throw new ArgumentException("This model has no checked CAD rebuild. Choose Source.");
            volume = data.GetProperty("verification").GetProperty("step_volume_mm3").GetDouble();
        }
        else
        {
            var source = data.GetProperty("source");
            if (!source.GetProperty("closed").GetBoolean() || source.GetProperty("components").GetInt32()!=1 ||
                (revision>0 && !data.TryGetProperty("panel",out _)))
                throw new ArgumentException("Select a single closed solid or the original source revision.");
            volume = source.GetProperty("volume_mm3").GetDouble();
        }
        string name = cad ? "recovered.stl" : "preview.stl";
        using var lib = new Library(1f);
        using var mesh = Mesh.mshFromStlFile(Path.Combine(folder,name),Mesh.EStlUnit.MM,1f,null,lib);
        var bounds = mesh.oBoundingBox();
        var size = bounds.vecSize();
        var rotation = input.Axis switch
        {
            "Y" => new Matrix4x4(0,-1,0,0, 1,0,0,0, 0,0,1,0, 0,0,0,1),
            "Z" => new Matrix4x4(0,0,-1,0, 0,1,0,0, 1,0,0,0, 0,0,0,1),
            _ => Matrix4x4.Identity
        };
        var shape = Vector3.Abs(Vector3.Transform(size,rotation));
        int n = input.Width;
        // Room upstream, in the wake and around the projected silhouette.
        double pitch = Math.Max(shape.X*2,Math.Max(Math.Max(shape.Y,shape.Z)/.375,
            Math.Sqrt(shape.Y*shape.Z/.08)))/n;
        double minimum = Math.Min(shape.X,Math.Min(shape.Y,shape.Z))/pitch;
        if (!(pitch>0 && minimum>=3 && volume>0))
            throw new ArgumentException("The smallest bounding dimension needs at least three cells. Increase resolution or choose a thicker part.");
        // Sample cell centres on an integer PicoGK lattice at half the CFD pitch.
        var transform = Matrix4x4.CreateTranslation(-bounds.vecCenter())*rotation*Matrix4x4.CreateScale((float)(2/pitch));
        using var aligned = mesh.mshCreateTransformed(transform);
        using var voxels = new Voxels(aligned);
        int nx = (int)Math.Ceiling(shape.X/(2*pitch))+1;
        int ny = (int)Math.Ceiling(shape.Y/(2*pitch))+1;
        int nz = (int)Math.Ceiling(shape.Z/(2*pitch))+1;
        int count = 0;
        using (var mask = new BinaryWriter(File.Create(Path.Combine(output,"mask.bin"))))
        {
            for(int z=-nz;z<nz;z++)
                for(int y=-ny;y<ny;y++)
                    for(int x=-nx;x<nx;x++)
                    {
                        if (!voxels.bIsInside(new Vector3(2*x+1,2*y+1,2*z+1))) continue;
                        mask.Write(x+5*n/8+2*n*(y+n/2+n*(z+n/2)));
                        count++;
                    }
        }
        double change = 100*(count*pitch*pitch*pitch/volume-1);
        if (count < 64 || !(Math.Abs(change)<=8))
            throw new ArgumentException($"Solid mask volume differs by {change:F1}%. Try a finer grid or thicker geometry.");
        return new(pitch,shape.X,change,count,revision,minimum,name);
    }
}

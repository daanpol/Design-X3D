using System.Globalization;
using GenerativeModeling;
using PicoGK;

CultureInfo.DefaultThreadCurrentCulture = CultureInfo.InvariantCulture;
if (args is ["grade", ..]) return GradedGyroid.Export(args);
if (args is ["voxelise", ..])
{
    if (args.Length != 4 || !float.TryParse(args[3], out float pitch) || !(pitch > 0 && float.IsFinite(pitch)))
        throw new ArgumentException("Usage: voxelise input.stl output-stem pitch-mm");
    if (File.Exists(args[2]+".stl") || File.Exists(args[2]+".vdb"))
        throw new ArgumentException("Select a fresh output stem.");
    using var lib = new Library(pitch);
    using var triangles = Mesh.mshFromStlFile(args[1], Mesh.EStlUnit.MM, 1, null, lib);
    var size = triangles.oBoundingBox().vecSize();
    if (!((size.X/pitch+8)*(size.Y/pitch+8)*(size.Z/pitch+8) <= 150e6))
        throw new ArgumentException("Choose a coarser pitch for this input.");
    using var field = new Voxels(triangles);
    field.SaveToVdbFile(args[2]+".vdb");
    using var result = field.mshAsMesh();
    result.SaveToStlFile(args[2]+".stl");
    Console.WriteLine($"{result.nTriangleCount()} triangles at {pitch} mm");
    return 0;
}

var builder = WebApplication.CreateBuilder(args);
TunnelApi.Register(builder);
var app = builder.Build();
app.UseDefaultFiles();
var types = new Microsoft.AspNetCore.StaticFiles.FileExtensionContentTypeProvider();
foreach (string extension in new[]{".sc",".step",".stl"}) types.Mappings[extension] = "application/octet-stream";
app.UseStaticFiles(new StaticFileOptions { ContentTypeProvider = types });
Revisions.Map(app);
GeometryApi.Map(app);
StudioCheck.Map(app);
SurfaceApi.Map(app);
TunnelApi.Map(app);
using var gate = new SemaphoreSlim(1);
app.MapPost("/infill", async Task<IResult> (HttpContext ctx, float pitch, float shell, float period, float wall) =>
{
    if (!GeometryApi.Local(ctx.Request)) return Results.StatusCode(403);
    if (ctx.Request.ContentLength is not (>= 134 and <= 25_000_084))
        return Results.BadRequest("Choose a binary STL under 500,000 triangles.");
    if (!await gate.WaitAsync(0)) return Results.Conflict("Generator busy. Try again in a moment.");
    string path = Path.Combine(Path.GetTempPath(), $"{Guid.NewGuid():N}.stl");
    try
    {
        await using (var stream = File.Create(path))
            await ctx.Request.Body.CopyToAsync(stream, ctx.RequestAborted);
        var result = FixedInfill.Build(path,pitch,shell,period,wall);
        ctx.Response.Headers["X-Solid-Fraction"] = result.Fraction.ToString("G9");
        return Results.File(result.Bytes,"model/stl");
    }
    catch (ArgumentException e) { return Results.BadRequest(e.Message); }
    finally { gate.Release(); File.Delete(path); }
});
app.MapPost("/structure/finish", async Task<IResult> (HttpContext ctx) =>
{
    if (!GeometryApi.Local(ctx.Request)) return Results.StatusCode(403);
    if (!ctx.Request.HasJsonContentType() || ctx.Request.ContentLength is not (>0 and <= 28_000_000))
        return Results.BadRequest("Send a structural field under 28 MB.");
    if (!await gate.WaitAsync(0)) return Results.Conflict("Generator busy. Try again in a moment.");
    string path = Path.Combine(Path.GetTempPath(), $"{Guid.NewGuid():N}.stl");
    bool streaming = false;
    try
    {
        var input = await ctx.Request.ReadFromJsonAsync<StructuralField>(ctx.RequestAborted);
        if (input is null) return Results.BadRequest("Missing structural field.");
        var result = input.Generate(path);
        ctx.Response.Headers["X-Volume-Cm3"] = result.Volume.ToString("G9");
        ctx.Response.Headers["X-Faces"] = result.Faces.ToString();
        ctx.Response.Headers["X-Fragments-Mm3"] = result.Fragments.ToString("G9");
        var stream = new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read,
            65536,FileOptions.Asynchronous | FileOptions.DeleteOnClose);
        streaming = true;
        return Results.Stream(stream,"model/stl");
    }
    catch (Exception e) when (e is ArgumentException or System.Text.Json.JsonException)
    {
        return Results.BadRequest(e.Message);
    }
    finally
    {
        gate.Release();
        if (!streaming) File.Delete(path);
    }
});
app.MapPost("/topology", async Task<IResult> (Topology input, HttpContext ctx) =>
{
    if (!await gate.WaitAsync(0)) return Results.Conflict("Generator busy. Try again in a moment.");
    string path = Path.Combine(Path.GetTempPath(), $"{Guid.NewGuid():N}.stl");
    bool streaming = false;
    try
    {
        float volume = input.Generate(path);
        ctx.Response.Headers["X-Volume-Cm3"] = volume.ToString("F2");
        var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read,
            65536, FileOptions.Asynchronous | FileOptions.DeleteOnClose);
        streaming = true;
        return Results.Stream(stream, "model/stl");
    }
    catch (ArgumentException e)
    {
        return Results.BadRequest(e.Message);
    }
    finally
    {
        gate.Release();
        if (!streaming) File.Delete(path);
    }
});
app.Run($"http://127.0.0.1:{builder.Configuration.GetValue("port", 5230)}");
return 0;

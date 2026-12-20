using System.Diagnostics;
using System.Globalization;
using System.Text.Json;
using Microsoft.AspNetCore.Http.Features;

// Input names never become paths. Only completed, whitelisted artifacts are served.
static class GeometryApi
{
    const long MaxUpload = 128L * 1024 * 1024;
    const long MaxPanel = 4L * 1024 * 1024;
    static readonly SemaphoreSlim busy = new(1);
    static string Folder(Guid id) => Path.GetFullPath(Path.Combine("out", "geometry", id.ToString("N")));
    internal static bool Local(HttpRequest req) => req.Host.Host == "127.0.0.1" &&
        req.Headers.Origin == $"http://{req.Host}" && req.Headers["X-Design-Run"] == "1";

    public static void Map(WebApplication app)
    {
        app.MapPost("/geometry/inspect", Inspect);
        app.MapPost("/geometry/panel", Panel);
        app.MapPost("/geometry/{id:guid}/edit", Edit);
        app.MapGet("/geometry/{id:guid}/fields", Fields);
        app.MapGet("/geometry/{id:guid}/{name}", (Guid id, string name, HttpRequest req) =>
        {
            if (req.Host.Host != "127.0.0.1") return Results.StatusCode(403);
            string? type = name switch
            {
                "report.json" or "panel.json" => "application/json",
                "preview.stl" or "recovered.stl" or "field.stl" => "model/stl",
                "recovered.FCStd" or "recovered.step" or "field.vdb" or "model.sc" or "source.step" => "application/octet-stream",
                _ => null
            };
            var file = Path.Combine(Folder(id), name);
            if (type == null || !File.Exists(file) || !File.Exists(Path.Combine(Folder(id), "report.json")))
                return Results.NotFound();
            if ((name.StartsWith("recovered.") || name == "model.sc") &&
                !File.Exists(Path.Combine(Folder(id), "verification.json")))
                return Results.NotFound();
            if (name == "model.sc") return Results.File(file, type, "Design-X3D.sc");
            if (name is "panel.json" or "source.step" && !File.Exists(Path.Combine(Folder(id),"panel-check.json")))
                return Results.NotFound();
            if (name == "source.step") return Results.File(file,type,"Design-X3D-panel.step");
            return Results.File(file, type);
        });
    }

    // Field jobs live alongside the immutable CAD revisions, including jobs
    // written before the viewer supported discovery. Never match by source hash
    // alone. A bore edit shares that hash with its unedited parent.
    static IResult Fields(Guid id, HttpRequest req)
    {
        if (req.Host.Host != "127.0.0.1") return Results.StatusCode(403);
        if (!File.Exists(Path.Combine(Folder(id), "report.json"))) return Results.NotFound();
        var matches = new List<(DateTime Saved, JsonElement Field)>();
        foreach (var dir in Directory.EnumerateDirectories(Path.GetDirectoryName(Folder(id))!))
        {
            string key = Path.GetFileName(dir);
            if (!Guid.TryParseExact(key, "N", out _) ||
                !File.Exists(Path.Combine(dir, "field.vdb")) ||
                !File.Exists(Path.Combine(dir, "field.stl"))) continue;
            string path = Path.Combine(dir, "report.json");
            if (!File.Exists(path)) continue;
            try
            {
                var field = JsonSerializer.Deserialize<JsonElement>(File.ReadAllBytes(path));
                if (field.ValueKind == JsonValueKind.Object &&
                    field.TryGetProperty("status", out var status) && status.ValueEquals("field") &&
                    field.TryGetProperty("parent", out var parent) && parent.ValueEquals(id.ToString("N")) &&
                    field.TryGetProperty("id", out var job) && job.ValueEquals(key))
                    matches.Add((File.GetLastWriteTimeUtc(path), field));
            }
            catch (JsonException) { /* Incomplete report. */ }
            catch (IOException) { /* The writer still has the file open. */ }
        }
        req.HttpContext.Response.Headers.CacheControl = "no-store";
        return Results.Ok(matches.OrderByDescending(x => x.Saved).Select(x => x.Field));
    }

    static Task<IResult> Inspect(string format, double tolerance, HttpRequest req)
    {
        if (!Local(req)) return Task.FromResult(Results.StatusCode(403));
        if (format is not ("stl" or "step" or "stp" or "ply") || !(tolerance is >= .005 and <= .5)
            || req.ContentLength is not (> 0 and <= MaxUpload))
            return Task.FromResult(Results.BadRequest("Check the file, size and tolerance."));
        var limit = req.HttpContext.Features.Get<IHttpMaxRequestBodySizeFeature>();
        if (limit is { IsReadOnly: false }) limit.MaxRequestBodySize = MaxUpload;
        return Run(req, "." + format, null, tolerance);
    }

    static Task<IResult> Panel(HttpRequest req, Guid? parent)
    {
        if (!Local(req)) return Task.FromResult(Results.StatusCode(403));
        if (req.ContentLength is not (> 0 and <= MaxPanel) || !req.HasJsonContentType())
            return Task.FromResult(Results.BadRequest("Send a panel document up to 4 MiB."));
        if (parent.HasValue && !File.Exists(Path.Combine(Folder(parent.Value), "panel-check.json")))
            return Task.FromResult(Results.NotFound());
        return Run(req, ".panel", parent.HasValue ? Folder(parent.Value) : null, 0);
    }

    static Task<IResult> Edit(Guid id, HttpRequest req)
    {
        if (!Local(req)) return Task.FromResult(Results.StatusCode(403));
        if (!File.Exists(Path.Combine(Folder(id), "report.json"))) return Task.FromResult(Results.NotFound());
        if (req.ContentLength is not (> 0 and <= 16384) || !req.HasJsonContentType())
            return Task.FromResult(Results.BadRequest("Send a small JSON edit."));
        return Run(req, ".json", Folder(id), 0);
    }

    static async Task<IResult> Run(HttpRequest req, string extension, string? parent, double tolerance)
    {
        if (!await busy.WaitAsync(0)) return Results.Conflict("Another geometry job is running. Please retry.");
        string output = Folder(Guid.NewGuid()), input = output + extension;
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(output)!);
            await using (var stream = new FileStream(input, FileMode.CreateNew, FileAccess.Write))
                await req.Body.CopyToAsync(stream, req.HttpContext.RequestAborted);
            var psi = new ProcessStartInfo(Environment.GetEnvironmentVariable("DX_PYTHON") ?? "python")
            {
                RedirectStandardOutput = true, RedirectStandardError = true,
                UseShellExecute = false, CreateNoWindow = true
            };
            string[] args = extension == ".panel"
                ? (parent == null ? ["panel", input] : ["panel", input, "--parent", parent])
                : parent == null
                ? ["inspect", input, "--tolerance", tolerance.ToString(CultureInfo.InvariantCulture)]
                : ["revise", parent, "--edits", input];
            psi.ArgumentList.Add("pipeline/geometry.py");
            psi.Environment["DX_GEOMETRY_DLL"] = typeof(GeometryApi).Assembly.Location;
            foreach (var arg in args) psi.ArgumentList.Add(arg);
            psi.ArgumentList.Add("--out");
            psi.ArgumentList.Add(output);
            using var proc = Process.Start(psi)!;
            var stdout = proc.StandardOutput.ReadToEndAsync();
            var stderr = proc.StandardError.ReadToEndAsync();
            using var timer = CancellationTokenSource.CreateLinkedTokenSource(req.HttpContext.RequestAborted);
            timer.CancelAfter(TimeSpan.FromMinutes(6));
            try { await proc.WaitForExitAsync(timer.Token); }
            catch (OperationCanceledException)
            {
                if (!proc.HasExited) proc.Kill(entireProcessTree: true);
                return Results.StatusCode(408);
            }
            var error = (await stderr).Trim();
            if (proc.ExitCode != 0)
                return Results.BadRequest(error.Length is > 0 and <= 400 ? error : "Could not read or rebuild this geometry.");
            var report = JsonSerializer.Deserialize<JsonElement>(await stdout);
            return report.GetProperty("status").GetString() == "conflict" ? Results.Conflict(report) : Results.Ok(report);
        }
        finally
        {
            busy.Release();
            File.Delete(input);
        }
    }
}

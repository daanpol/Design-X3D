using System.Diagnostics;

internal static class SurfaceApi
{
    internal static void Map(WebApplication app)
    {
        var root = app.Environment.ContentRootPath;
        var jobs = Path.Combine(root, ".work", "surface");
        var python = Environment.GetEnvironmentVariable("DESIGNX3D_FEA_PYTHON") ??
            Path.Combine(root, ".work", "fea", "Scripts", "python.exe");
        var cli = Environment.GetEnvironmentVariable("DESIGNX3D_MESHSMITH") ??
            Path.Combine(root, ".work", "Meshsmith", "src", "Meshsmith.Cli", "bin", "Release",
                "net8.0-windows7.0", "Meshsmith.Cli.exe");
        var freecad = Environment.GetEnvironmentVariable("DESIGNX3D_FREECAD_PYTHON") ??
            @"C:\Program Files\FreeCAD 1.0\bin\python.exe";
        var script = Path.Combine(root, "tools", "surface", "worker.py");
        bool Ready() => new[] { python, cli, freecad, script }.All(p => Path.IsPathFullyQualified(p) && File.Exists(p));
        bool HistoryReady() => new[] { python, freecad, script, Path.Combine(root,"tools","surface","history_cad.py") }
            .All(p => Path.IsPathFullyQualified(p) && File.Exists(p));
        var gate = new SemaphoreSlim(1);
        string[] local = ["wing","arm"];
        app.MapGet("/surface-api/status", () => Results.Json(new
        {
            ready = Ready(), history = HistoryReady(), partArchive = true,
            examples = local.Where(name => File.Exists(Path.Combine(jobs, name, "report.json")))
        }));
        app.MapGet("/surface-api/{id}/{file}", IResult (HttpContext ctx, string id, string file) =>
        {
            if (ctx.Request.Host.Host != "127.0.0.1" ||
                (!Guid.TryParseExact(id, "D", out _) && !local.Contains(id)) ||
                file is not ("source.stl" or "cad.stl" or "cage.json" or "model.step" or "report.json" or "distance.bin" or "model.FCStd" or "cleaned.stl" or "model.sc" or "parts.zip"))
                return Results.NotFound();
            var dir = Path.Combine(jobs, id);
            var path = Path.Combine(dir, file);
            if (!File.Exists(Path.Combine(dir,"report.json")) || !File.Exists(path)) return Results.NotFound();
            ctx.Response.Headers.CacheControl = "private, no-store";
            ctx.Response.Headers["Cross-Origin-Resource-Policy"] = "same-origin";
            return Results.File(path, file.EndsWith(".json") ? "application/json" : "application/octet-stream");
        });
        app.MapPost("/surface-api/convert", async Task<IResult> (HttpContext ctx, string mode, int quads, Guid? parent) =>
        {
            var req = ctx.Request;
            if (!GeometryApi.Local(req)) return Results.StatusCode(403);
            var history = mode is "history" or "fresh";
            if (history && !HistoryReady()) return Results.BadRequest("Install the local Python and FreeCAD tools first.");
            if (!history && !Ready()) return Results.BadRequest("Install the optional Meshsmith, FreeCAD and Python tools first.");
            // Repair requests may prefix the exact STL with one byte per
            // original vertex. New interior vertices are not pinned.
            var pinCount = 0;
            if (req.Headers.TryGetValue("X-Design-Pins", out var count) &&
                (!int.TryParse(count, out pinCount) || pinCount is < 3 or > 1500000))
                return Results.BadRequest("Invalid protected vertex count.");
            if (mode == "guided" && pinCount == 0)
                return Results.BadRequest("Guided fitting requires a protection mask.");
            if (history && pinCount != 0) return Results.BadRequest("Start a separate history revision without a pin mask.");
            if (parent.HasValue && (mode != "history" || req.ContentLength is not (>=2 and <=16384) || !req.HasJsonContentType()))
                return Results.BadRequest("Use a small JSON object with dimension changes.");
            if ((!parent.HasValue && (req.ContentLength - pinCount) is not (>=134 and <=25000084)) ||
                mode is not ("freeform" or "auto" or "prismatic" or "faceted" or "trimmed" or "multi" or "guided" or "history" or "fresh") || quads is <128 or >6000)
                return Results.BadRequest("Check the conversion mode, cage count and binary STL size.");
            if (!await gate.WaitAsync(0)) return Results.Conflict("One converter is already running.");
            var id = Guid.NewGuid().ToString();
            var dir = Path.Combine(jobs,id);
            try
            {
                Directory.CreateDirectory(dir);
                if (pinCount > 0)
                {
                    var pins = new byte[pinCount];
                    await req.Body.ReadExactlyAsync(pins, ctx.RequestAborted);
                    if (pins.Any(value => value > 1)) return Results.BadRequest("Invalid protected vertex mask.");
                    await File.WriteAllBytesAsync(Path.Combine(dir, "pins.bin"), pins, ctx.RequestAborted);
                }
                if (parent is Guid previous)
                {
                    var src = Path.Combine(jobs,previous.ToString());
                    if (!File.Exists(Path.Combine(src,"report.json")) || !File.Exists(Path.Combine(src,"plan.json")))
                        return Results.NotFound("The prior reconstruction is unavailable.");
                    foreach (var name in new[] {"source.stl","plan.json"})
                        File.Copy(Path.Combine(src,name),Path.Combine(dir,name));
                    await File.WriteAllTextAsync(Path.Combine(dir,"parent.txt"),previous.ToString());
                }
                await using (var stream = File.Create(Path.Combine(dir,parent.HasValue ? "edits.json" : "source.stl")))
                    await req.Body.CopyToAsync(stream,ctx.RequestAborted);
                var info = new ProcessStartInfo(python)
                {
                    WorkingDirectory=dir, UseShellExecute=false, CreateNoWindow=true,
                    RedirectStandardOutput=true, RedirectStandardError=true
                };
                foreach (var arg in new[] { script, dir, mode, quads.ToString() }) info.ArgumentList.Add(arg);
                info.Environment["OPENBLAS_NUM_THREADS"] = "1";
                info.Environment["DESIGNX3D_FREECAD_PYTHON"] = freecad;
                info.Environment["DESIGNX3D_MESHSMITH"] = cli;
                using var process = Process.Start(info) ?? throw new IOException("Worker failed to start.");
                var output = process.StandardOutput.ReadToEndAsync();
                var error = process.StandardError.ReadToEndAsync();
                using var token = CancellationTokenSource.CreateLinkedTokenSource(ctx.RequestAborted);
                token.CancelAfter(TimeSpan.FromMinutes(6));
                try { await process.WaitForExitAsync(token.Token); }
                catch (OperationCanceledException)
                {
                    if (!process.HasExited) process.Kill(entireProcessTree:true);
                    return Results.BadRequest("Conversion cancelled or timed out.");
                }
                await File.WriteAllTextAsync(Path.Combine(dir,"worker.log"),(await output)+(await error));
                if (process.ExitCode!=0 || !File.Exists(Path.Combine(dir,"report.json")))
                    return Results.BadRequest(mode switch
                    {
                        "history" when parent.HasValue => "Could not rebuild those dimensions. The previous revision is unchanged. Check the dimensions for missed cuts or disconnected features.",
                        "history" or "fresh" => $"Reconstruction did not pass the geometry checks. See .work/surface/{id}/fit.log and worker.log.",
                        "guided" => "Select one continuous, unfolded patch with simple boundaries and at most 40,000 protected points.",
                        "trimmed" => "Panel fit needs a continuous open sheet without folds and with simple rims. Try Freeform or inspect the input.",
                        "multi" => $"Could not sew and verify a single mixed shell. Check the regions and connections in .work/surface/{id}/worker.log.",
                        _ => $"Conversion or STEP inspection failed. See .work/surface/{id}/worker.log."
                    });
                return Results.Json(new { id });
            }
            finally { gate.Release(); }
        });
    }
}

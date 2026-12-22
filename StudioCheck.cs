using System.Buffers.Binary;
using System.Diagnostics;
using System.Text.Json;
using Microsoft.AspNetCore.Http.Features;

// One local, fixed solver command. The request supplies only mesh and fixture
// data. Do not accept client paths, commands or interpreter options.
internal static class StudioCheck
{
    internal static void Map(WebApplication app)
    {
        var gate = new SemaphoreSlim(1);
        var root = app.Environment.ContentRootPath;
        var python = Environment.GetEnvironmentVariable("DESIGNX3D_FEA_PYTHON") ??
            Path.Combine(root, ".work", "fea", OperatingSystem.IsWindows() ? "Scripts/python.exe" : "bin/python");
        var script = Path.Combine(root, "tools", "studio_tet.py");
        app.MapPost("/structure/independent", async Task<IResult> (HttpContext ctx) =>
        {
            var req = ctx.Request;
            if (!GeometryApi.Local(req)) return Results.StatusCode(403);
            if (!Path.IsPathFullyQualified(python) || !File.Exists(python) || !File.Exists(script))
                return Results.BadRequest("Install the local NGSolve environment in .work/fea or configure DESIGNX3D_FEA_PYTHON.");
            const int limit = 96_000_000;
            if (req.ContentLength is not (>= 140 and <= limit) || req.ContentType != "application/octet-stream")
                return Results.BadRequest("Send the mesh and load patches in a package under 96 MB.");
            var max = ctx.Features.Get<IHttpMaxRequestBodySizeFeature>();
            if (max is { IsReadOnly: false }) max.MaxRequestBodySize = limit;
            if (!await gate.WaitAsync(0)) return Results.Conflict("Independent solver busy. Retry when the current check completes.");
            string? folder = null;
            try
            {
                var cancel = ctx.RequestAborted;
                var prefix = new byte[4];
                await req.Body.ReadExactlyAsync(prefix, cancel);
                int length = BinaryPrimitives.ReadInt32LittleEndian(prefix);
                if (length is < 2 or > 5_000_000 || length + 138 > req.ContentLength)
                    return Results.BadRequest("Check the fixture description.");
                var header = new byte[length];
                await req.Body.ReadExactlyAsync(header, cancel);
                folder = Directory.CreateTempSubdirectory("x3d-fea-").FullName;
                await File.WriteAllBytesAsync(Path.Combine(folder,"job.json"), header, cancel);
                await using (var stream = File.Create(Path.Combine(folder,"part.stl")))
                    await req.Body.CopyToAsync(stream, cancel);
                var info = new ProcessStartInfo(python)
                {
                    WorkingDirectory = folder, UseShellExecute = false, CreateNoWindow = true,
                    RedirectStandardError = true, RedirectStandardOutput = true
                };
                info.ArgumentList.Add("-E");
                info.ArgumentList.Add(script);
                info.Environment["OPENBLAS_NUM_THREADS"] = "1";
                info.Environment["OMP_NUM_THREADS"] = "6";
                info.Environment["MKL_NUM_THREADS"] = "6";
                using var child = Process.Start(info) ?? throw new InvalidOperationException("Failed to start NGSolve.");
                var log = child.StandardOutput.BaseStream.CopyToAsync(Stream.Null);
                var errors = child.StandardError.BaseStream.CopyToAsync(Stream.Null);
                using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancel);
                deadline.CancelAfter(TimeSpan.FromMinutes(12));
                try { await child.WaitForExitAsync(deadline.Token); }
                catch (OperationCanceledException)
                {
                    if (!child.HasExited) child.Kill(entireProcessTree: true);
                    await child.WaitForExitAsync();
                    return Results.BadRequest("Independent check stopped or timed out.");
                }
                await Task.WhenAll(log,errors);
                string result = Path.Combine(folder,"result.json");
                if (!File.Exists(result))
                    return Results.BadRequest("No independent result. Check the Python environment, mesh and boundary patches.");
                using var report = JsonDocument.Parse(await File.ReadAllTextAsync(result, cancel));
                if (report.RootElement.TryGetProperty("error",out var error))
                    return Results.BadRequest(error.GetString());
                return child.ExitCode == 0 ? Results.Json(report.RootElement.Clone()) :
                    Results.BadRequest("Independent solver failed.");
            }
            finally
            {
                gate.Release();
                if (folder != null) Directory.Delete(folder, recursive:true);
            }
        });
    }
}

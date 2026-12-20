using System.Diagnostics;
using System.Text.Json;
using System.Text.Json.Nodes;

// The browser can only run the bundled gauge with bounded numeric controls.
// Driver selection, tool paths and output locations stay outside the HTTP API.
static class Revisions
{
    static readonly SemaphoreSlim busy = new(1);
    record Controls(string Autonomy, string Machine, double Bore, double Rim, double Load, bool LockOuter);

    public static void Map(WebApplication app)
    {
        app.MapGet("/runs/{id:guid}/{name}", (Guid id, string name) =>
        {
            string? type = name switch
            {
                "report.json" => "application/json",
                "preview.png" => "image/png",
                "model.stl" or "fine.stl" => "model/stl",
                "model.sc" or "source.sc" or "measured.sc" or "model.step" or "design.blend"
                    or "fine.vdb" => "application/octet-stream",
                _ => null
            };
            var file = Path.GetFullPath(Path.Combine("out","browser",id.ToString("N"),name));
            return type != null && File.Exists(file) ? Results.File(file,type) : Results.NotFound();
        });
        app.MapPost("/runs", Run);
    }

    static async Task<IResult> Run(Controls c, HttpRequest req)
    {
        if (req.Host.Host != "127.0.0.1" || req.Headers.Origin != $"http://{req.Host}" ||
            req.Headers["X-Design-Run"] != "1") return Results.StatusCode(403);
        if (c.Autonomy is not ("manual" or "assist" or "auto") ||
            c.Machine is not ("H2D-single" or "CreatBot-1000-example" or "3-axis-example") ||
            !(c.Bore is >= 12 and <= 20 && c.Rim is >= 1 and <= 3 && c.Load is >= 40 and <= 200))
            return Results.BadRequest("Check the study settings.");
        if (!await busy.WaitAsync(0)) return Results.Conflict("A revision is running. Please retry when it finishes.");
        try
        {
            var id = Guid.NewGuid().ToString("N");
            var spec = JsonNode.Parse(File.ReadAllText("pipeline/gauge.json"))!;
            spec["autonomy"] = c.Autonomy;
            spec["machine"] = c.Machine;
            spec["dimensions_mm"]!["Bore"] = c.Bore;
            spec["dimensions_mm"]!["Rim"] = c.Rim;
            spec["case"]!["load_N"] = c.Load;
            if (c.LockOuter) spec["locked"]!.AsArray().Add("OD");
            Directory.CreateDirectory("out/browser");
            var path = Path.Combine("out","browser",id);
            File.WriteAllText(path+".json", spec.ToJsonString());
            var command = new ProcessStartInfo(Environment.GetEnvironmentVariable("DX_PYTHON") ?? "python")
            {
                UseShellExecute=false, CreateNoWindow=true, RedirectStandardOutput=true, RedirectStandardError=true
            };
            foreach (var arg in new[]{"pipeline/run.py","--spec",path+".json","--out",path})
                command.ArgumentList.Add(arg);
            // A suggestion is small enough that CUDA initialisation dominates the search.
            if (c.Autonomy == "assist")
            {
                command.ArgumentList.Add("--backend");
                command.ArgumentList.Add("cpu");
            }
            using var child = Process.Start(command)!;
            var stdout = child.StandardOutput.ReadToEndAsync();
            var stderr = child.StandardError.ReadToEndAsync();
            using var timeout = new CancellationTokenSource(TimeSpan.FromMinutes(8));
            try { await child.WaitForExitAsync(timeout.Token); }
            catch (OperationCanceledException)
            {
                child.Kill(entireProcessTree:true);
                return Results.Problem("Benchmark timed out.");
            }
            File.WriteAllText(path+".log",await stdout + await stderr);
            var report = Path.Combine(path,"report.json");
            if (File.Exists(report))
            {
                var data = JsonNode.Parse(File.ReadAllText(report));
                if (data?["status"]?.GetValue<string>() is "passed" or "review" or "infeasible" or "proposal" or "conflict")
                    return Results.Ok(new {id,report=data});
            }
            return Results.Problem($"Run stopped. Check {path}.log on this computer.");
        }
        catch (System.ComponentModel.Win32Exception)
        {
            return Results.Problem("Check the Python interpreter configured by DX_PYTHON.");
        }
        finally { busy.Release(); }
    }
}

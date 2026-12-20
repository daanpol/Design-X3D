using System.Diagnostics;
using System.Globalization;
using System.Text.Json;

// The web server owns one headless solver. Only local, same-origin POSTs can
// change it. Jobs refer to saved geometry and generated IDs, never user paths.
sealed class TunnelApi : BackgroundService
{
    const double Inlet = .06, AirNu = 1.5e-5, Density = 1.225;
    static readonly string Exe = Path.GetFullPath(".work/tunnel/dx-tunnel.exe");
    readonly SemaphoreSlim gate = new(1,1);
    readonly JsonSerializerOptions json = new(JsonSerializerDefaults.Web);
    Process? worker;
    (int Width,double Nu) config;
    volatile Snapshot state = new("Idle");
    DateTime lastUse;
    string session = "", device = "";
    int memory;
    record Snapshot(string Phase, int Progress=0, string Device="", int Memory=0, string Session="");
    record Sample(int Step, double Drag, double Side, double Vertical);

    public static void Register(WebApplicationBuilder builder)
    {
        builder.Services.AddSingleton<TunnelApi>();
        builder.Services.AddHostedService(app=>app.GetRequiredService<TunnelApi>());
    }

    public static void Map(WebApplication app)
    {
        var pool = app.Services.GetRequiredService<TunnelApi>();
        app.MapGet("/tunnel/status", (HttpContext ctx) => {
            if(ctx.Request.Host.Host!="127.0.0.1")return Results.StatusCode(403);
            ctx.Response.Headers.CacheControl="no-store";
            return Results.Ok(new {installed=File.Exists(Exe), worker=pool.state});
        });
        app.MapPost("/tunnel/release", async (HttpRequest req) => {
            if(!GeometryApi.Local(req))return Results.StatusCode(403);
            if(!await pool.gate.WaitAsync(0))return Results.Conflict("A simulation is running.");
            try {pool.Release();return Results.Ok(true);}
            finally {pool.gate.Release();}
        });
        app.MapPost("/tunnel/{id:guid}", (Guid id,HttpRequest req)=>pool.Run(id,req));
        app.MapGet("/tunnel/{id:guid}/{file}", (Guid id,string file,HttpRequest req)=>{
            if(req.Host.Host!="127.0.0.1")return Results.StatusCode(403);
            string dir=Folder(id);
            if(file is not ("report.json" or "planes.bin") || !File.Exists(Path.Combine(dir,"report.json")))
                return Results.NotFound();
            return Results.File(Path.Combine(dir,file),file=="report.json"?"application/json":"application/octet-stream");
        });
    }

    static string Folder(Guid id)=>Path.GetFullPath(Path.Combine("out","tunnel",id.ToString("N")));

    void Release()
    {
        if(worker!=null)
        {
            try
            {
                try {worker.StandardInput.Close();}
                catch(IOException) { /* The process may already be exiting. */ }
                if(!worker.WaitForExit(1500))worker.Kill(entireProcessTree:true);
            }
            catch(InvalidOperationException) {}
            finally { worker.Dispose();worker=null; }
        }
        session=device="";memory=0;
        state=new("Idle");
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer=new PeriodicTimer(TimeSpan.FromSeconds(10));
        try
        {
            while(await timer.WaitForNextTickAsync(stoppingToken))
            {
                if(!await gate.WaitAsync(0))continue;
                try
                {
                    if(worker!=null && (worker.HasExited || DateTime.UtcNow-lastUse>TimeSpan.FromMinutes(5)))Release();
                }
                finally {gate.Release();}
            }
        }
        finally
        {
            await gate.WaitAsync();
            try {Release();}finally{gate.Release();}
        }
    }

    async Task<string[]> Message(CancellationToken token)
    {
        while(await worker!.StandardError.ReadLineAsync(token) is string line)
        {
            if(!line.StartsWith("DX ",StringComparison.Ordinal))continue;
            if(line.StartsWith("DX ERROR "))throw new InvalidDataException(line[9..]);
            return line.Split(' ',StringSplitOptions.RemoveEmptyEntries);
        }
        throw new InvalidDataException("FluidX3D exited. Check the OpenCL GPU, driver and memory budget.");
    }

    async Task<bool> Start(int width,double nu,CancellationToken token)
    {
        if(worker is {HasExited:false} && config==(width,nu))return true;
        Release();
        state=new("Starting OpenCL");
        config=(width,nu);
        worker=Process.Start(new ProcessStartInfo(Exe){
            WorkingDirectory=Directory.GetCurrentDirectory(),UseShellExecute=false,CreateNoWindow=true,
            RedirectStandardInput=true,RedirectStandardError=true,RedirectStandardOutput=true
        }) ?? throw new InvalidOperationException("Could not launch FluidX3D.");
        _=worker.StandardOutput.BaseStream.CopyToAsync(Stream.Null);
        await worker.StandardInput.WriteLineAsync(FormattableString.Invariant($"{width} {nu:R}"));
        var ready=await Message(token);
        if(ready.Length<4 || ready[1]!="READY")throw new InvalidDataException("Unexpected solver startup.");
        memory=int.Parse(ready[2]);
        device=string.Join(' ',ready.Skip(3));
        session=Guid.NewGuid().ToString("N")[..10];
        return false;
    }

    async Task<IResult> Run(Guid id,HttpRequest request)
    {
        if(!GeometryApi.Local(request))return Results.StatusCode(403);
        if(!request.HasJsonContentType() || request.ContentLength is not (>0 and <=1024))
            return Results.BadRequest("Send a small JSON tunnel configuration.");
        TunnelSettings? input;
        try {input=await request.ReadFromJsonAsync<TunnelSettings>();input?.Validate();}
        catch(Exception ex) when(ex is ArgumentException or JsonException)
        {return Results.BadRequest("Invalid grid, duration, airspeed or direction.");}
        if(input==null)return Results.BadRequest("Missing tunnel settings.");
        if(!File.Exists(Exe))return Results.BadRequest("Build the FluidX3D worker first. See the tunnel guide.");
        if(!await gate.WaitAsync(0))return Results.Conflict("Tunnel busy. Wait for the active job to finish.");
        Guid run=Guid.NewGuid();
        string key=run.ToString("N"), folder=Folder(run);
        var clock=Stopwatch.StartNew();
        using var timeout=CancellationTokenSource.CreateLinkedTokenSource(request.HttpContext.RequestAborted);
        timeout.CancelAfter(TimeSpan.FromMinutes(6));
        bool engaged=false;
        try
        {
            state=new("Sampling PicoGK mask",0,device,memory,session);
            Directory.CreateDirectory(folder);
            var mask=TunnelMask.Prepare(id,folder,input);
            timeout.Token.ThrowIfCancellationRequested();
            double dx=mask.Pitch/1000;
            double nu=AirNu*Inlet/(input.Speed*dx);
            if(nu<1e-6 || nu>=.2)throw new ArgumentException("Model scale or speed is outside the tunnel range.");
            int n=input.Width,steps=input.Cycles*n*32;
            double prepared=clock.Elapsed.TotalSeconds;
            engaged=true;
            bool reused=await Start(n,nu,timeout.Token);
            double ready=clock.Elapsed.TotalSeconds;
            state=new("Initialising flow",0,device,memory,session);
            await worker!.StandardInput.WriteLineAsync($"{key} {steps}");
            var body=await Message(timeout.Token);
            if(body.Length!=4 || body[1]!="BODY" || int.Parse(body[2])!=mask.Cells)
                throw new InvalidDataException("The solver mask disagrees with PicoGK.");
            int frontal=int.Parse(body[3]);
            double forceScale=Density*dx*dx*Math.Pow(input.Speed/Inlet,2);
            double Force(string text)
            {
                double value=double.Parse(text,CultureInfo.InvariantCulture)*forceScale;
                if(!double.IsFinite(value))throw new InvalidDataException("Unstable force result.");
                return value;
            }
            var trace=new List<Sample>();
            for(int t=n/8;t<=steps;t+=n/8)
            {
                var row=await Message(timeout.Token);
                if(row.Length!=6||row[1]!="SAMPLE"||int.Parse(row[2])!=t)
                    throw new InvalidDataException("Unexpected force sample.");
                trace.Add(new(t,Force(row[3]),Force(row[4]),Force(row[5])));
                state=new("Solving",100*t/steps,device,memory,session);
            }
            if((await Message(timeout.Token))[1]!="DONE" ||
                new FileInfo(Path.Combine(folder,"planes.bin")).Length!=64L*n*n)
                throw new InvalidDataException("Incomplete flow planes.");
            engaged=false;
            double seconds=clock.Elapsed.TotalSeconds;
            int window=trace.Count/8;
            double earlier=trace.Skip(6*window).Take(window).Average(x=>x.Drag);
            double later=trace.TakeLast(window).Average(x=>x.Drag);
            double drag=(earlier+later)/2;
            double drift=100*Math.Abs(later-earlier)/Math.Max(Math.Abs(drag),1e-12);
            double area=frontal*dx*dx;
            var report=new {
                status="tunnel", version=6, id=key, parent=id.ToString("N"), input, mask,
                engine="FluidX3D D3Q19 FP32", device, memory, session, reused,
                seconds, prepareSeconds=prepared, startSeconds=ready-prepared, solveSeconds=seconds-ready,
                density=Density, kinematicViscosity=AirNu, latticeViscosity=nu, steps,
                reynolds=input.Speed*mask.Length*.001/AirNu, time=steps*Inlet*dx/input.Speed,
                frontalMm2=area*1e6, blockagePct=100.0*frontal/(n*n), drag, drift,
                cd=drag/(.5*Density*input.Speed*input.Speed*area),trace
            };
            await File.WriteAllTextAsync(Path.Combine(folder,"result.tmp"),JsonSerializer.Serialize(report,json));
            File.Move(Path.Combine(folder,"result.tmp"),Path.Combine(folder,"report.json"));
            return Results.Ok(report);
        }
        catch(OperationCanceledException){return Results.StatusCode(408);}
        catch(Exception e) when(e is IOException or ArgumentException or InvalidDataException or InvalidOperationException
                or FormatException or System.ComponentModel.Win32Exception)
        {
            return Results.BadRequest(e is ArgumentException or InvalidDataException ? e.Message :
                "Tunnel setup failed. Check the saved mesh and local solver installation.");
        }
        finally
        {
            if(engaged)Release();
            lastUse=DateTime.UtcNow;
            state=worker==null ? new("Idle") : new("Ready",0,device,memory,session);
            gate.Release();
        }
    }
}

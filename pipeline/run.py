"""Execute a design revision in a new directory. No in-place CAD edits."""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import shutil
import sys
import time
from features import compare, detect
from fem import check, execute
from intent import plan, require

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent


def read(path):
    return path.read_text(encoding="utf-8-sig")


def save(path, data):
    path.write_text(json.dumps(data,indent=2,allow_nan=False)+"\n", encoding="utf-8")


def digest(path):
    with path.open("rb") as stream:
        return sha256_file(stream)


def sha256_file(stream):
    h = sha256()
    for block in iter(lambda: stream.read(1024*1024),b""):
        h.update(block)
    return h.hexdigest()


def programs(render):
    pf = Path(os.environ.get("ProgramFiles","C:/Program Files"))
    fc = pf/"FreeCAD 1.0"/"bin"
    defaults = {"solidcraft":pf/"SolidCraft"/"solidcraft-cli.exe", "freecad_python":fc/"python.exe",
                "ccx":fc/"ccx.exe","gmsh":fc/"gmsh.exe", "dotnet":"dotnet"}
    if render:
        defaults["blender"] = pf/"Blender Foundation"/"Blender 5.2"/"blender.exe"
    tools = {}
    for key, default in defaults.items():
        name = os.environ.get("DX_"+key.upper(),str(default))
        command = shutil.which(name)
        if not command and key!="freecad_python":
            command = shutil.which("solidcraft-cli" if key=="solidcraft" else key)
        require(command, f"Configure DX_{key.upper()} with an absolute executable path")
        tools[key] = str(Path(command).resolve())
    return tools


def commands(dims):
    def op(command, **params):
        return dict(command=command, params=params)
    steps = [op("parameters.add", name=k,expression=f"{v:.10f} mm") for k,v in dims.items()]
    steps += [op("solid.cylinder",diameter="OD",height="H",name="Envelope",body_name="Gauge"),
              op("solid.fillet",edges=[[dims["OD"]/2,0,dims["H"]]],radius="Rim",name="OuterFillet"),
              op("solid.hole",position=[0,0,"H"],diameter="Bore",name="ThroughBore")]
    return {"commands":steps}


def cad(folder, tools, name, dims, source=None):
    if source is None:
        save(folder/(name+".json"), commands(dims))
        args = [name+".json"]
    else:
        args = ["--in","source.sc"]
        for key,v in dims.items():
            if v!=source[key]:
                args.extend(["--param",f"{key}={v:.10f}"])
    execute([tools["solidcraft"],"run",*args,"--save",name+".sc","--out",name+".step",
             "--out",name+".stl","--chord","0.008","--quiet","--json-out",name+".kernel.json"],
            folder,name+".log")
    execute([tools["freecad_python"],HERE/"audit_step.py",name+".step",name+".audit.json"],folder,name+".audit.log")
    audit = json.loads(read(folder/(name+".audit.json")))
    error = max(abs(audit["dimensions_mm"][k]-v) for k,v in dims.items())
    require(error<1e-5, f"STEP dimensions diverged for {name}")
    return audit


def build(spec, machine, backend, folder, render):
    folder.mkdir(parents=True,exist_ok=False)
    save(folder/"intent.json",spec)
    save(folder/"machine.json",machine)
    run = dict(version="0.1",model=spec["model"],spec=spec,machine=machine,stages=[],status="pending")
    def stage(name):
        run["stages"].append(name)
        save(folder/"report.json",run)
        print(name,flush=True)
    stage("Candidate search")
    selection = run["search"] = plan(spec,machine,backend)
    save(folder/"proposal.json",selection)
    if selection["state"] in ("proposal","conflict","infeasible"):
        run["status"] = selection["state"]
        save(folder/"report.json",run)
        return run
    tools = programs(render)
    dll = ROOT/"bin/Release/net10.0/DesignX3D.dll"
    require(dll.exists(),"Run dotnet build -c Release first")
    source, dims = spec["dimensions_mm"],selection["selected_mm"]
    stage("Source CAD and independent STEP inspection")
    baseline = run["baseline"] = cad(folder,tools,"source",source)
    original_hash = digest(folder/"source.sc")
    stage("New CAD revision and lock check")
    selected = run["selected"] = cad(folder,tools,"model",dims,source)
    require(digest(folder/"source.sc")==original_hash,"Source was modified")
    require(all(abs(selected["dimensions_mm"][k]-source[k])<1e-5 for k in spec["locked"]),"Locked dimension changed")
    run["mass_g"] = selected["volume_mm3"]*spec["material"]["density_g_cm3"]/1000
    run["reduction_pct"] = 100*(1-selected["volume_mm3"]/baseline["volume_mm3"])
    require(abs(selection["volume_mm3"]/selected["volume_mm3"]-1)<.001,"Section model volume mismatch")
    run["geometry"] = []
    for tier,pitch in zip(("draft","fine"),spec["voxel_mm"]):
        stage("PicoGK "+tier+" and independent feature fit")
        execute([tools["dotnet"],dll,"voxelise","model.stl",tier,str(pitch)],folder,tier+".log")
        fit = compare(detect(folder/(tier+".stl")),dims,spec["limits"])
        run["geometry"].append(dict(name=tier,pitch_mm=pitch,**fit))
    fit = run["geometry"][-1]
    if fit["accepted"]:
        stage("Separate CAD reconstruction from the fine mesh")
        # A diagnostic reconstruction only. Never replace the authority with a fit.
        run["reconstruction"] = cad(folder,tools,"measured",fit["estimated_mm"])
    run["fem"] = []
    for tier,spacing in zip(("coarse","refined"),spec["mesh_mm"]):
        stage("Gmsh and CalculiX "+tier)
        run["fem"].append(check(folder/tier,tools,spec,dims,spacing))
    a,b = [x["displacement_mm"] for x in run["fem"]]
    run["mesh_change_pct"] = 100*abs(a/b-1)
    run["prediction_error_pct"] = 100*(selection["prediction_mm"]/b-1)
    run["checks"] = {
        "screen":selection["screen_pass"],
        "fine_mesh_features":fit["accepted"],
        "mesh_change":run["mesh_change_pct"]<=spec["limits"]["mesh_change_pct"],
        "displacement":b<=spec["case"]["max_displacement_mm"],
    }
    if render:
        stage("Blender scene and scale check")
        save(folder/"presentation.json",{"source":source,"model":dims})
        execute([tools["blender"],"--background","--factory-startup","--disable-autoexec",
                 "--python-exit-code","1","--python",HERE/"blender_scene.py"],folder,"blender.log")
        require((folder/"preview.png").is_file() and (folder/"design.blend").is_file(),"Missing render")
    run["status"] = "passed" if all(run["checks"].values()) else "review"
    run["files"] = {p.relative_to(folder).as_posix():digest(p) for p in sorted(folder.rglob("*"))
                    if p.is_file() and p.suffix not in (".log",".12d") and p.name!="report.json"}
    save(folder/"report.json",run)
    return run


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--spec", type=Path, default=HERE/"gauge.json")
    parser.add_argument("--out",type=Path,required=True)
    parser.add_argument("--machines",type=Path, default=HERE/"machines.json")
    parser.add_argument("--backend",choices=["auto","cpu","cuda"],default="auto")
    parser.add_argument("--skip-blender",action="store_true")
    args = parser.parse_args()
    spec = json.loads(read(args.spec))
    machine = json.loads(read(args.machines))[spec["machine"]]
    start = time.perf_counter()
    report = build(spec,machine,args.backend,args.out.resolve(),not args.skip_blender)
    print(report["status"],round(time.perf_counter()-start,1),"seconds",args.out/"report.json")
    return 0 if report["status"] in ("passed","proposal") else 1


if __name__=="__main__":
    sys.exit(main())

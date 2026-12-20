"""Replay a completed hatchback study using exactly its masks plus a moving road."""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import time
import uuid
import numpy as np
from car_study import ROOT, ranked


def run(worker,src,output,ident,n,long=False):
    start=time.monotonic()
    report=json.loads((src/"report.json").read_text())
    cfg=report["input"]
    if (cfg["axis"]!="X" or cfg["speed"]!=12 or cfg["width"]!=n
            or report["mask"]["center"]!=[2150,0,725] or abs(n*report["mask"]["pitch"]-8600)>.001):
        raise ValueError("This runner expects the original hatchback domain.")
    shutil.copyfile(src/"mask.bin",output/"mask.bin")
    (output/"road.txt").write_text("moving belt, ratio 1")
    if long:
        cfg["cycles"]=4
        report["time"]*=4*32*n/report["steps"]
        report["steps"]=4*32*n
    steps=report["steps"]
    indices=np.fromfile(output/"mask.bin",dtype="<u4")
    face=int(indices.min()//(2*n*n))
    frontal=len(np.unique(indices//(2*n)))
    dx=report["mask"]["pitch"]*.001
    scale=report["density"]*dx**2*(cfg["speed"]/.06)**2
    def read(key):
        while line:=worker.stderr.readline():
            if line.startswith("DX "):
                tok=line.strip().split()
                if tok[1]!=key:
                    raise ValueError(line)
                return tok[2:]
        raise RuntimeError("Tunnel worker stopped.")
    worker.stdin.write(f"{ident} {steps}\n")
    worker.stdin.flush()
    if list(map(int,read("BODY")))!=[len(indices),frontal]:
        raise ValueError("Road entered the vehicle mask.")
    trace=[]
    for step in range(n//8,steps+1,n//8):
        t,x,y,z=read("SAMPLE")
        if int(t)!=step:
            raise ValueError("Incomplete force history.")
        trace.append(dict(step=step,drag=scale*float(x),side=scale*float(y),vertical=scale*float(z)))
    read("DONE")
    sampling=json.loads((output/"sampling.json").read_text())
    if (sampling.get("road_face")!=face or sampling.get("belt_inlet_ratio")!=1
            or sampling.get("samples")!=steps//4 or sampling.get("contact_cells",0)<=0):
        raise ValueError("Rebuild with moving road support.")
    plane=np.fromfile(output/"planes.bin",dtype="<f4").reshape(2,n,2*n,4)[0]
    if not (np.all(plane[:face,:,0]<0) and np.any(plane[face,:,0]>=0)):
        raise ValueError("Road absent from centre plane.")
    drag=np.array([p["drag"] for p in trace[-len(trace)//4:]])
    first,last=np.split(drag,2)
    if not np.isfinite(drag).all() or drag.mean()<=0:
        raise ValueError("Bad drag samples.")
    cfg.update(road=True)
    elapsed=time.monotonic()-start
    report.update(id=ident,trace=trace,seconds=elapsed,prepareSeconds=0,startSeconds=0,solveSeconds=elapsed,
                  drag=drag.mean(),cd=drag.mean()/(.5*report["density"]*cfg["speed"]**2*frontal*dx**2),
                  drift=100*abs(last.mean()-first.mean())/drag.mean(),sampling=sampling,
                  road=dict(speed=cfg["speed"],face=face,wheels="stationary",offsetMm=725+(face-n/2)*dx*1000),
                  freeAir=src.name)
    (output/"report.json").write_text(json.dumps(report,allow_nan=False))
    result={k:report[k] for k in ("id","drag","cd","drift","frontalMm2","seconds","sampling","road")}
    result["volume_error"]=report["mask"]["volumeChange"]
    result["steps"]=steps
    return result


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("study",type=uuid.UUID)
    parser.add_argument("--resume",type=uuid.UUID)
    parser.add_argument("--long",action="store_true",help="Recheck the eligible fine-grid finalists for four cycles.")
    parser.add_argument("--worker",type=Path,default=ROOT/".work/tunnel/dx-tunnel.exe")
    args=parser.parse_args()
    geo=ROOT/"out/geometry"
    tunnel=ROOT/"out/tunnel"
    source=json.loads((geo/args.study.hex/"report.json").read_text())
    if source.get("status")!="car" or not source["complete"] or source.get("road"):
        raise ValueError("Expected a complete free-air car comparison.")
    folder=geo/(args.resume or uuid.uuid4()).hex
    target=folder/"report.json"
    if args.resume:
        study=json.loads(target.read_text())
        if study["freeAir"]!=args.study.hex or bool(study.get("long"))!=args.long:
            raise ValueError("Different source study.")
    else:
        folder.mkdir()
        study=dict(source,id=folder.name,freeAir=args.study.hex,road=True,long=args.long,complete=False,leader=None,
                   rows=[dict(r,runs={}) for r in source["rows"]])
    def save():
        (folder/"progress.tmp").write_text(json.dumps(study,allow_nan=False))
        (folder/"progress.tmp").replace(target)
    save()
    print("Moving road",folder.name,flush=True)
    order=[0,source["leader"]]+[i for i in range(len(study["rows"])) if i not in (0,source["leader"])]
    if args.long:
        passed={r["index"] for r in ranked(source["rows"],256)}
        order=[i for i in order if i in passed]
    for width in (["256"] if args.long else ["256","128","192"]):
        if width in study.get("rejectedGrids",{}):
            continue
        queue=[i for i in order if width in source["rows"][i]["runs"] and width not in study["rows"][i]["runs"]]
        if not queue:
            continue
        with subprocess.Popen([str(args.worker.resolve())],cwd=ROOT,stdin=subprocess.PIPE,stdout=subprocess.DEVNULL,
                              stderr=subprocess.PIPE,text=True,errors="replace") as worker:
            try:
                worker.stdin.write(f"{width} {1.5e-5*.06/(12*8.6/int(width))}\n")
                worker.stdin.flush()
                while msg:=worker.stderr.readline():
                    if msg.startswith("DX READY "):
                        break
                    if msg.startswith("DX ERROR"):
                        raise ValueError(msg)
                else:
                    raise RuntimeError("Missing GPU worker.")
                session=uuid.uuid4().hex[:10]
                for i in queue:
                    src=tunnel/uuid.UUID(source["rows"][i]["runs"][width]["id"]).hex
                    row=study["rows"][i]
                    ident=uuid.uuid4().hex
                    output=tunnel/ident
                    output.mkdir()
                    try:
                        res=run(worker,src,output,ident,int(width),args.long)
                    except ValueError as exc:
                        if width=="256" or "Unresolved odd/even" not in str(exc):
                            raise
                        # Do not publish a biased subset when a coarse grid fails.
                        study.setdefault("rejectedGrids",{})[width]=dict(index=i,reason=str(exc).strip())
                        for item in study["rows"]:
                            item["runs"].pop(width,None)
                        print("Rejected grid",width,i,str(exc),flush=True)
                        save()
                        break
                    report=json.loads((output/"report.json").read_text())
                    if report["parent"]!=row["geometry"]:
                        raise ValueError("Wrong source mask.")
                    report.update(session=session,reused=i!=queue[0],device=" ".join(msg.split()[3:]),memory=int(msg.split()[2]))
                    (output/"report.json").write_text(json.dumps(report,allow_nan=False))
                    row["runs"][width]=res
                    save()
                    print(width,i,round(res["drag"],3),"N",round(res["drift"],2),"% drift",flush=True)
            finally:
                worker.stdin.close()
                if worker.poll() is None:
                    worker.wait(timeout=100)
    study.update(complete=True,leader=ranked(study["rows"],256)[0]["index"])
    save()
    print("Selected",study["leader"])
    print("http://127.0.0.1:5230/car.html?study="+study["id"]+"&grid=256")


if __name__=="__main__":
    main()

"""Run a bounded equal-envelope car search against the local Design X3D tunnel."""
import argparse
import json
from pathlib import Path
import urllib.error
import urllib.request
import uuid

import numpy as np
from car_shape import car, stl, BASE, AXLES, BOUNDS, PARAMS, SMOOTH

ROOT=Path(__file__).resolve().parents[1]


def post(url,data):
    binary=isinstance(data,bytes)
    req=urllib.request.Request(url,data if binary else json.dumps(data).encode(),headers={
        "Origin":url.split("/",3)[0]+"//"+url.split("/",3)[2],
        "X-Design-Run":"1","Content-Type":"application/octet-stream" if binary else "application/json"})
    try:
        with urllib.request.urlopen(req,timeout=390) as stream:
            return json.load(stream)
    except urllib.error.HTTPError as error:
        raise ValueError(error.read().decode()[:350]) from error


def record(origin,row,width,cycles):
    run=post(origin+"/tunnel/"+row["geometry"],
             dict(geometry="source",axis="X",speed=12,width=width,cycles=cycles))
    if (run["parent"]!=row["geometry"] or run["drag"]<=0 or
            not np.allclose(run["mask"]["center"],[2150,0,725],atol=.01) or
            abs(run["mask"]["pitch"]*width-8600)>.01):
        raise ValueError("Invalid car measurement or changed flow domain.")
    data={k:run[k] for k in ("id","drag","cd","drift","frontalMm2","seconds")}
    data["volume_error"]=run["mask"]["volumeChange"]
    if width==256:
        path=ROOT/"out"/"tunnel"/run["id"]/"sampling.json"
        if not path.is_file():
            raise ValueError("Rebuild the local tunnel worker with paired sampling before using the 256 grid.")
        data["sampling"]=json.loads(path.read_text())
        ratio=run["drag"]/row["runs"]["192"]["drag"]
        if not .5<ratio<2:
            raise ValueError("Extreme change in drag between grids. Inspect the mask and solver history.")
    row["runs"][str(width)]=data
    print(row["index"],width,data,flush=True)


def eligible(row,base,width):
    key=str(width)
    return (row["volume"]>=base["volume"] and key in row["runs"] and
            row["runs"][key]["frontalMm2"]>=base["runs"][key]["frontalMm2"]-1e-5)


def ranked(rows,width):
    return sorted([r for r in rows if eligible(r,rows[0],width)],
                  key=lambda r:r["runs"][str(width)]["drag"])


def proposals(rows):
    # First span the design space, then refine around the measured leaders.
    initial=[BASE,[0,1,1,1,1,1],[.85,1,.4,.45,1,1],[.55,.9,.7,.1,1,1],
             [.1,1,.85,.85,1,.8],[.9,1,.2,.85,1,.9],[0,.65,.7,.6,1,1],
             [.3,1,.98,.05,1,1],[.2,.9,.45,1,.8,1],[.7,1,.58,.25,1,1]]
    smooth=len(rows)>=18
    if smooth:
        initial=[[1,1,.5,.75,1,1],[1,.6,.35,.45,.5,.8],[.9,1,.85,.25,.6,1],
                 [.8,.55,.25,.9,.25,.8],[.65,1,1,.5,.7,1],[.5,.5,.5,.5,.5,.5],
                 [.4,.8,.25,.45,.7,.8],[1,1,.15,.25,.7,1],[.75,1,.6,.75,0,1],
                 [.1,.35,.55,.7,.4,.6],[.6,1,.9,.1,.2,1],[0,.6,.4,.3,1,.5]]
    seen=[r["params"] for r in rows if bool(r.get("smooth"))==smooth]
    rng=np.random.default_rng(4113+len(rows))
    for p in initial:
        if p not in seen:
            yield p
    leaders=[r for r in ranked(rows,128) if bool(r.get("smooth"))==smooth][:3]
    for _ in range(150):
        ref=leaders[rng.integers(len(leaders))]["params"] if leaders else initial[0]
        p=np.clip(np.array(ref)+rng.normal(0,.19,len(PARAMS)),0,1).round(3)
        if all(np.linalg.norm(p-q)>.15 for q in seen):
            yield p.tolist()


def build(origin,rows):
    smooth=len(rows)>=18
    broad=len(rows) in (36,37)
    options=([rows[35]["params"]] if len(rows)==36 else [[.90,.82,.16,.72,.10,.65]]) if broad else proposals(rows)
    for p in options:
        solid=car(p,smooth,broad)
        if rows and solid.volume()<rows[0]["volume"]:
            continue
        model=post(origin+"/geometry/inspect?format=stl&tolerance=.08",stl(solid))
        src=model["source"]
        if (not src["closed"] or src["components"]!=1 or
                abs(src["volume_mm3"]/solid.volume()-1)>.0001):
            raise ValueError("Car STL did not survive the closed-solid check.")
        print("solid",len(rows),model["id"],p,solid.volume()/1e9,flush=True)
        return dict(index=len(rows),geometry=model["id"],params=p,volume=solid.volume(),
                    smooth=smooth,broad=broad,runs={})
    raise ValueError("No unused shape preserves the original volume.")


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port",type=int,default=5230)
    parser.add_argument("--count",type=int,default=38,choices=range(6,61))
    parser.add_argument("--resume",type=uuid.UUID)
    parser.add_argument("--extend",type=uuid.UUID)
    args=parser.parse_args()
    origin="http://127.0.0.1:"+str(args.port)
    id=(args.resume or uuid.uuid4()).hex
    target=ROOT/"out"/"geometry"/id
    if args.resume:
        if args.extend:
            parser.error("Choose either --resume or --extend.")
        result=json.loads((target/"report.json").read_text())
        if result.get("status")!="car" or result.get("road") or result["id"]!=id or result["count"]!=args.count:
            raise ValueError("Select the original car study and search budget.")
    else:
        target.mkdir(parents=True)
        result=dict(id=id,status="car",count=args.count,axles=AXLES,bounds=BOUNDS,
                    variables=PARAMS,smoothVariables=SMOOTH,rows=[],complete=False,speed=12)
        if args.extend:
            previous=json.loads((target.parent/args.extend.hex/"report.json").read_text())
            if (previous.get("status")!="car" or previous.get("road") or not previous.get("complete")
                    or previous["id"]!=args.extend.hex or previous["count"]>=args.count):
                raise ValueError("Extend a completed, smaller car study.")
            result.update(previous=args.extend.hex,rows=previous["rows"])
    print(origin+"/car.html?study="+id,flush=True)
    rows=result["rows"]
    for r in rows:
        if "256" in r["runs"] and r["runs"]["256"].get("sampling",{}).get("method")!="rest-paired-v1":
            r["runs"].pop("256")
            result["complete"]=False
            result.pop("leader",None)
    def save():
        (target/"progress.tmp").write_text(json.dumps(result,allow_nan=False))
        (target/"progress.tmp").replace(target/"report.json")
    save()
    for i in range(args.count):
        if i>=len(rows):
            rows.append(build(origin,rows))
            save()
        if "128" not in rows[i]["runs"]:
            record(origin,rows[i],128,1)
            save()
    for width,n,cycles in [(192,4,2),(256,3,2)]:
        queue=[rows[0]]+[r for r in ranked(rows,width-64) if r["index"]][:n]
        if args.count>18:
            # Always check the best second-family candidate, even when the
            # coarser grid favours the first family.
            extra=[r for r in ranked(rows,width-64) if r.get("smooth")]
            for r in extra[:(3 if width==192 else 1)]:
                if r not in queue:
                    queue.append(r)
            if width==256:
                first=[r for r in ranked(rows,192) if r["index"] and not r.get("smooth")]
                if first and first[0] not in queue:
                    queue.append(first[0])
            for r in rows:
                if r.get("broad") and r not in queue:
                    queue.append(r)
        for r in queue:
            if str(width) not in r["runs"]:
                record(origin,r,width,cycles)
                save()
    result["leader"]=ranked(rows,256)[0]["index"]
    result["complete"]=True
    save()
    print("Selected",result["leader"],origin+"/car.html?study="+id)


if __name__=="__main__":
    main()

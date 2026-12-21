"""Find a shoulder correction and accept only a separately verified finished STL."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import numpy as np

from correction_probes import ROOT, EXAMPLES, RINGS, ANGLES, probes
from crosscheck import stats, save_volume

N = 22755


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def dump(path, data):
    path.write_text(json.dumps(data,allow_nan=False,indent=2)+"\n",encoding="utf-8")


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def run(*cmd,cwd=ROOT):
    subprocess.run(cmd,cwd=cwd,check=True)


def gpu_gate(before,after):
    issues = []
    if (before["contacts"]!=after["contacts"] or before["points"]!=after["points"] or
            before["frame"]!=after["frame"] or len(before["checks"])!=2 or len(after["checks"])!=2):
        raise ValueError("Non-comparable H8 results")
    if after["seatPeak"]>=before["seatPeak"] or after["p95"]>=before["p95"]:
        issues.append("Seat stress did not improve")
    for (a,b),load in zip(zip(before["checks"],after["checks"]),[(500,4),(280,3)]):
        if (a["force"],a["direction"])!=load or (b["force"],b["direction"])!=load:
            raise ValueError("Load mismatch")
        if max(a["relative"],b["relative"])>1e-5 or b["move"]>min(.1,a["move"]*1.02):
            issues.append("H8 equilibrium or travel")
        if b["work"]>a["work"]*1.002 or b["peak"]>a["peak"]*1.02:
            issues.append("H8 compliance or whole-arm stress")
    return issues


def rank(parts,grids):
    if not parts["hot"]["trigger"] or parts["hot"]["k"]!=0:
        raise ValueError("This study requires a radial shoulder trigger")
    if (len(grids)!=2 or any(len(row)!=len(parts["candidates"]) for row in grids) or
            any(row[0]["frame"]["h"]!=.8 for row in grids) or grids[0][0]["frame"]==grids[1][0]["frame"]):
        raise ValueError("Two distinct screening grids required")
    results = []
    for c in parts["candidates"]:
        i,s = c["id"],c["summary"]
        rows = [g[i] for g in grids]
        if len(rows)!=2 or any(g["id"]!=i or g["hash"]!=s["hash"] for g in rows):
            raise ValueError("Screen does not correspond to these STLs")
        reasons = []
        if (not 0<s["mass"]<=parts["transfer"]["budget"] or s["shell"]["shells"]!=1 or
                s["shell"]["boundaryEdges"] or s["shell"]["nonManifoldVertices"] or
                len(s["stock"])!=3 or len(s["bores"])!=3 or
                not all(s["stock"]) or not all(v["ok"] for v in s["bores"])):
            reasons.append("Mass, machining or topology limit")
        if i:
            for g in grids:
                reasons.extend(gpu_gate(g[0],g[i]))
        results.append(dict(id=i,issues=reasons,score=max(v["seatPeak"] for v in rows),
                            p95=max(v["p95"] for v in rows),screens=rows))
    return sorted(results,key=lambda r:(bool(r["issues"]),r["score"],r["p95"]))


def tet(folder,i,refined,points):
    mesh=folder/f"mesh-{i}.npz"
    dst=folder/(("refine" if refined else "fine")+f"-{i}.npz")
    if not mesh.exists():
        run(sys.executable,ROOT/"tools/tet_mesh.py",f"{i}.stl",mesh,"1.85",".055",cwd=folder)
    if not dst.exists():
        args=["--refine-seat"] if refined else []
        run(sys.executable,"tools/tet_solve.py",mesh,folder/"probes.bin",dst,*args)
    with np.load(dst) as s,np.load(mesh) as d:
        meta=json.loads(str(s["meta"]))
        if (meta["hash"]!=sha(folder/f"{i}.stl") or meta["hash"]!=str(d["key"]) or
                meta["refined"]!=refined or meta["h"]!=1.85 or meta["tol"]!=.055 or
                not np.array_equal(points,s["points"]) or abs(meta["volume"]/meta["sourceVolume"]-1)>.01):
            raise ValueError("Mesh, solve or sampling mismatch")
        if len(meta["checks"])!=2 or s["samples"].shape!=(2,len(points)):
            raise ValueError("Incomplete tetrahedral results")
        for k,r in enumerate(meta["checks"]):
            target=np.array([[0,0,-500],[0,280,0]][k])
            if (np.linalg.norm(r["applied"]-target)>1e-5 or np.linalg.norm(r["reaction"]+target)>1e-4 or
                    np.linalg.norm(r["momentError"])>.01 or r["relative"]>1e-6):
                raise ValueError("P2 equilibrium failed")
        return meta,s["samples"]


def h8_fields(folder,i,pts,record):
    xyz=np.fromfile(folder/"h8-points.bin",dtype="<f8").reshape(-1,3)
    key=lambda p:tuple(np.rint(p*100).astype(int))
    lookup={key(p):j for j,p in enumerate(xyz)}
    index=[lookup[key(p)] for p in pts[:N]]
    if len(xyz)!=record["points"] or not np.allclose(xyz[index],pts[:N],atol=1e-7,rtol=0):
        raise ValueError("Unregistered H8 points")
    samples,fields=[],[]
    for k in range(2):
        f=np.fromfile(folder/f"h8-{i}-{k}.bin",dtype="<f4")
        if stats(f[:len(xyz)])!={name:record["checks"][k][name] for name in ("p95","seatPeak")}:
            raise ValueError("H8 solve does not match probe file")
        samples.append(f[index])
        fields.append(f[len(xyz):])
    return np.array(samples),np.array(fields)


def gates(pair):
    old,new=pair
    issues=[]
    a,b=[p["gpu"]["checks"][0]["matched"] for p in pair]
    if b["seatPeak"]>=a["seatPeak"] or b["p95"]>=a["p95"]:
        issues.append("Matched H8 radial stress")
    for level in ("fine","refine"):
        a,b=old[level]["checks"],new[level]["checks"]
        for k,(u,v) in enumerate(zip(a,b)):
            if (v["move"]>min(.1,u["move"]*1.02) or v["work"]>u["work"]*1.02):
                issues.append(level+" displacement or work")
            if k==0 and v["matched"]["p95"]>=u["matched"]["p95"]:
                issues.append(level+" radial P95")
    a,b=[p["refine"]["checks"][0] for p in pair]
    if b["matched"]["seatPeak"]>=a["matched"]["seatPeak"] or b["atSource"]>=a["atSource"]:
        issues.append("Refined shoulder peak")
    if b["ringP95"]>=a["ringP95"] or b["ringPeak"]>=a["ringPeak"]:
        issues.append("Shoulder rings")
    return issues


def assess(folder,parts,i,rows,points):
    ids=[0,i]
    samples=[]
    pair=[]
    for j,gpu in zip(ids,rows[-1]):
        rec=dict(id=j,gpu=gpu)
        h8,_=h8_fields(folder,j,points,gpu)
        values={"gpu":h8}
        for level in ("fine","refine"):
            rec[level],values[level]=tet(folder,j,level=="refine",points)
        samples.append(values)
        pair.append(rec)
    valid=np.ones(N,dtype=bool)
    for case in samples:
        for a in case.values():
            valid &= np.isfinite(a[:,:N]).all(axis=0)
            if not np.isfinite(a[:,N:]).all():
                raise ValueError("Missing shoulder ring probes")
    if valid.mean()<.99:
        raise ValueError("More than 1% of common probes lost")
    index=np.argmin(np.linalg.norm(points[:N]-parts["hot"]["xyz"],axis=1))
    if not valid[index] or np.linalg.norm(points[index]-parts["hot"]["xyz"])>.0001:
        raise ValueError("Lost the original peak")
    for rec,sets in zip(pair,samples):
        for level,values in sets.items():
            for check,v in zip(rec[level]["checks"],values):
                matched=v[:N][valid]
                check["matched"]=stats(matched)
                check["atSource"]=float(v[index])
                check["peakPoint"]=points[:N][valid][np.argmax(matched)].tolist()
                if level!="gpu":
                    ring=v[N:]
                    check["ringP95"]=stats(ring)["p95"]
                    check["ringPeak"]=float(ring.max())
                    check["ringMaxPoint"]=points[N+np.argmax(ring)].tolist()
    return pair,samples,valid,gates(pair)


def export(folder,out,parts,result,samples,points,valid):
    out.mkdir(parents=True,exist_ok=True)
    for rec,sets in zip(result["pair"],samples):
        i=rec["id"]
        _,surface=h8_fields(folder,i,points,rec["gpu"])
        with np.load(folder/f"refine-{i}.npz") as s:
            p,t=s["p"],s["t"]
            save_volume(folder/f"arm-{i}.vtu",p,t,s)
            ids,idx=np.unique(s["faces"].ravel(),return_inverse=True)
            count=np.bincount(t.ravel())
            fields=[np.bincount(t.ravel(),weights=v.repeat(4))[ids]/count[ids] for v in s["fields"]]
            chunks=[*surface,p[ids],*fields,points[:N][valid],*sets["gpu"][:,valid],
                    *sets["refine"][:,:N][:,valid],*sets["refine"][:,N:]]
            if surface.shape[1]!=parts["candidates"][i]["summary"]["shell"]["vertices"]:
                raise ValueError("STL field length mismatch")
            buf=b"".join(np.ascontiguousarray(v,dtype="<f4").tobytes() for v in chunks)
            buf+=idx.astype("<u4").tobytes()
            path=out/("repair-"+("after" if i else "before")+".bin")
            path.write_bytes(buf)
            rec["display"]=dict(vertices=len(ids),faces=len(idx)//3,sha256=sha(path))
        names="x_mm,y_mm,z_mm,radial_H8,axial_H8,radial_P2,axial_P2"
        np.savetxt(folder/f"matched-{i}.csv",np.column_stack([points[:N][valid],sets["gpu"][:,valid].T,
                   sets["refine"][:,:N][:,valid].T]),delimiter=",",comments="",header=names,fmt="%.9g")
        np.savetxt(folder/f"rings-{i}.csv",np.column_stack([points[N:],sets["refine"][:,N:].T]),
                   delimiter=",",comments="",header="x_mm,y_mm,z_mm,radial_P2,axial_P2",fmt="%.9g")
    result["common"]=int(valid.sum())
    result["rings"]=RINGS
    result["angles"]=ANGLES
    result["candidates"]=parts["candidates"]
    dump(out/"repair.json",result)


def repair(folder,port,publish,resume):
    if not resume:
        folder.mkdir(parents=True,exist_ok=False)
        run("node","tools/correct.mjs",folder)
        run("node","tools/score_correction.cjs",str(port),folder)
    parts=read(folder/"parts.json")
    for c in parts["candidates"]:
        if sha(folder/f"{c['id']}.stl")!=c["summary"]["hash"]:
            raise ValueError("Changed STL")
    points=probes(folder)
    if len(points)!=N+ANGLES*len(RINGS):
        raise ValueError("Unexpected baseline probe count")
    order=rank(parts,read(folder/"screen.json"))
    result=dict(hot=parts["hot"],source=parts["source"],settings=parts["transfer"],plan=parts["plan"],
                ranking=order,attempts=[],skipped=parts["skipped"])
    for candidate in order:
        i=candidate["id"]
        if not i or candidate["issues"]:
            continue
        print("Checking",i,"worst search peak",candidate["score"],flush=True)
        check=folder/f"check-{i}.json"
        if not check.exists():
            run("node","tools/score_correction.cjs",str(port),folder,str(i))
        rows=read(check)
        if len(rows)!=2 or [r[0]["frame"]["h"] for r in rows]!=[.65,.5]:
            raise ValueError("Missing finer grids")
        reasons=[]
        for a,b in rows:
            if a["hash"]!=parts["source"] or b["hash"]!=parts["candidates"][i]["summary"]["hash"]:
                raise ValueError("Wrong H8 verification pair")
            reasons.extend(gpu_gate(a,b))
        if not reasons:
            pair,samples,valid,reasons=assess(folder,parts,i,rows,points)
        result["attempts"].append(dict(id=i,reasons=reasons))
        dump(folder/"decisions.json",result)
        if reasons:
            print("Rejected",i,reasons,flush=True)
            continue
        result.update(selected=i,pair=pair,holdout=rows[0])
        export(folder,EXAMPLES if publish else folder/"results",parts,result,samples,points,valid)
        print("Accepted",i,"matched probes",int(valid.sum()))
        return
    raise RuntimeError("No verified candidate. Keep the original part.")


if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("folder",type=Path)
    cli.add_argument("--port",default=5230,type=int)
    cli.add_argument("--publish",action="store_true")
    cli.add_argument("--resume",action="store_true",help="Continue a saved search with its existing solver results")
    args=cli.parse_args()
    repair(args.folder.resolve(),args.port,args.publish,args.resume)

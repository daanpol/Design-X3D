"""Second, stress-driven pass at a shared clevis stress peak."""
import json
from pathlib import Path
import subprocess
import sys
import numpy as np
from mx5_finish import finish
from mx5_search import validate, read, feasible, ROOT, VARIANTS

TRIALS=[
    dict(name="Long blend",corner=16,rib=0),
    dict(name="Ribbed clevis",corner=18,rib=13),
    dict(name="Wide root",corner=24,rib=16)
]


def run(folder,port):
    dst=folder/"finished"
    study=read(dst/"selection.json")
    i=study["selected"]
    parts=lambda:read(dst/"parts.json")["parts"]
    source=parts()[i]
    gpu=read(dst/f"gpu{i}.json")
    p2=read(dst/f"p2-{i}.json")
    c=max(p2["checks"],key=lambda q:q["peak"])
    g=gpu["checks"][c["k"]]
    spring=read(dst/"loads.json")["points"]["spring"]
    distance=lambda a,b:float(np.linalg.norm(np.subtract(a,b)))
    if (distance(c["peakAt"],g["peakAt"])>6 or distance(c["peakAt"],spring)>36 or
            c["peak"]<1.2*g["peak"] or c["peakAt"][1]>=spring[1]):
        raise ValueError("No matching forward clevis concentration. Retain the selected arm.")
    search=[]
    for j,tr in enumerate(TRIALS,len(VARIANTS)):
        if not (dst/f"{j}.stl").exists():
            finish(folder,j,i,tr)
        part=parts()[j]
        if part["parent"]!=i or part["relief"]!=tr:
            raise ValueError("Stale trial")
        subprocess.run(["node","tools/mx5_screen.cjs",dst,str(port),str(j)],cwd=ROOT,check=True)
        result=read(dst/f"gpu{j}.json")
        validate(part,result,list(range(7)))
        peak=max(q["peak"] for q in result["checks"])
        good=(part["mass"]<4 and feasible(result["checks"]) and peak<.95*max(q["peak"] for q in gpu["checks"]))
        search.append(dict(id=j,part=part,peak=peak,eligible=good,gpu=result))
        print(tr["name"],peak,good,flush=True)
    for row in sorted(search,key=lambda r:r["peak"]):
        if not row["eligible"]:
            continue
        j=row["id"]
        if not (dst/f"tet{j}.npz").exists():
            subprocess.run([sys.executable,ROOT/"tools/tet_mesh.py",f"{j}.stl",f"tet{j}.npz","4.8",".22"],
                           cwd=dst,check=True)
        if not (dst/f"arm-{j}.vtu").exists():
            subprocess.run([sys.executable,ROOT/"tools/mx5_tet.py",dst,str(j)],cwd=dst,check=True)
        tet=read(dst/f"p2-{j}.json")
        validate(row["part"],tet,list(range(7)))
        row["p2Peak"]=max(q["peak"] for q in tet["checks"])
        if feasible(tet["checks"]) and row["p2Peak"]<.95*c["peak"]:
            result=dict(parent=i,selected=j,trials=search,trigger=c["k"],distance=distance(g["peakAt"],c["peakAt"]))
            (dst/"relief.json").write_text(json.dumps(result,indent=2))
            print("Accepted",j,flush=True)
            return
    raise ValueError("Keep the first design. No verified improvement.")


if __name__=="__main__":
    run(Path(sys.argv[1]).resolve(),int(sys.argv[2]) if len(sys.argv)>2 else 5230)

"""Rank study concepts by mass subject to a displacement and bulk stress budget.
Use fresh solver results from a dedicated working directory.
"""
import json
import sys
import subprocess
from pathlib import Path
from mx5_loads import study
from mx5_geometry import generate, VARIANTS
from mx5_finish import finish
from tet_mesh import surface

LIMITS=dict(move=1.05,p95=22.)
ROOT=Path(__file__).resolve().parents[1]


def read(file):
    return json.loads(file.read_text())


def feasible(checks):
    return all(max(r[key] for r in checks)<=limit for key,limit in LIMITS.items())


def validate(part,report,cases):
    if (part["hash"]!=report["hash"] or [c["k"] for c in report["checks"]]!=cases or
            not .97<report["volume"]/part["volume"]<1.03):
        raise ValueError("Check load set, STL or volume")
    for c in report["checks"]:
        if not (0<=c["relative"]<.00015 and 0<c["p95"]<=c["peak"]<1e6 and
                0<c["move"]<100 and 0<c["work"]<1e9):
            raise ValueError("Invalid solution")


def rank(folder):
    parts=read(folder/"parts.json")["parts"]
    if len(parts)!=len(VARIANTS) or read(folder/"loads.json")!=study():
        raise ValueError("Incomplete search or stale loading")
    rows=[]
    for i,part in enumerate(parts):
        result=read(folder/f"screen{i}.json")
        if surface(folder/f"{i}.stl")[2]!=part["hash"] or result["h"]!=4.2:
            raise ValueError("Unexpected geometry or resolution")
        validate(part,result,[1,2,3,4,6])
        rows.append(dict(id=i,**part,checks=result["checks"],eligible=feasible(result["checks"])))
    return sorted(rows,key=lambda r:(not r["eligible"],r["mass"]))


def run(folder,port):
    folder.mkdir(parents=True,exist_ok=True)
    file=folder/"loads.json"
    if not file.exists():
        file.write_text(json.dumps(study(),indent=2))
    generate(folder)
    def gpu(where,*ids):
        subprocess.run(["node","tools/mx5_screen.cjs",where,str(port),*map(str,ids)],cwd=ROOT,check=True)
    gpu(folder)
    rows=rank(folder)
    dst=folder/"finished"
    tried=[]
    for row in rows:
        i=row["id"]
        if not row["eligible"] or not i:
            continue
        print("Checking",row["name"],flush=True)
        for j in (0,i):
            if not (dst/f"{j}.stl").exists():
                finish(folder,j)
        gpu(dst,0,i)
        ok=True
        for j in (0,i):
            part=read(dst/"parts.json")["parts"][j]
            if (part["parameters"]!=list(VARIANTS[j][1:]) or surface(dst/f"{j}.stl")[2]!=part["hash"]
                    or read(dst/"loads.json")!=study()):
                raise ValueError("Stale machined part")
            g=read(dst/f"gpu{j}.json")
            validate(part,g,list(range(7)))
            if not feasible(g["checks"]):
                ok=False
                break
            if not (dst/f"tet{j}.npz").exists():
                subprocess.run([sys.executable,ROOT/"tools/tet_mesh.py",f"{j}.stl",f"tet{j}.npz","4.8",".22"],
                               cwd=dst,check=True)
            if not (dst/f"arm-{j}.vtu").exists():
                subprocess.run([sys.executable,ROOT/"tools/mx5_tet.py",dst,str(j)],cwd=dst,check=True)
            p=read(dst/f"p2-{j}.json")
            validate(part,p,list(range(7)))
            ok=ok and feasible(p["checks"])
        tried.append(dict(id=i,accepted=ok))
        if ok:
            result=dict(selected=i,rows=rows,limits=LIMITS,attempts=tried)
            (dst/"selection.json").write_text(json.dumps(result,indent=2,allow_nan=False))
            print("Selected",i,row["name"],flush=True)
            return
    raise ValueError("No replacement passed both checks")


if __name__=="__main__":
    run(Path(sys.argv[1]).resolve(),int(sys.argv[2]) if len(sys.argv)>2 else 5230)

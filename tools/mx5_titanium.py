"""Two-stage, material-specific search. Only machined STLs reach either solver."""
import json
import sys
import subprocess
from pathlib import Path
from mx5_ribs import machine, SEEDS, TI, ROOT
from mx5_search import validate, read
from tet_mesh import surface

LIMITS = dict(mass=3., move=1.05)
ELASTIC = {k: TI[k] for k in ("E","nu","density")}


def check_material(record):
    if any(record.get("material",{}).get(k)!=v for k,v in ELASTIC.items()):
        raise ValueError("Wrong elastic material")


def max_case(record,key):
    return max(record["checks"],key=lambda c:c[key])


def result(folder,i,part,audit):
    r=read(folder/f"gpu{i}.json")
    validate(part,r,list(range(7)))
    check_material(r)
    if (r["h"]!=2.45 or surface(folder/f"{i}.stl")[2]!=part["hash"]
            or abs(part["volume"]*TI["density"]*1e-9-part["mass"])>1e-7):
        raise ValueError("Check screen resolution, hash or mass")
    if audit["hash"]!=part["hash"] or audit["faces"]!=part["faces"]:
        raise ValueError("Wrong STL in intersection audit")
    return dict(id=i,**part,closed=audit["closed"],intersections=audit["intersections"],
                **{k:max_case(r,k)[k] for k in ("move","p95","peak")},
                hot=max_case(r,"peak")["peakAt"],case=max_case(r,"peak")["k"])


def within(row,limits=LIMITS):
    return (row["closed"] and not row["intersections"] and
            row["mass"]<limits["mass"] and row["move"]<=limits["move"])


def refine(rows):
    # Pick the stiffest in-budget truss, then strengthen its rear junction.
    pool=[r for r in rows if within(r) and r["parameters"][-1]=="truss"]
    if not pool:
        raise ValueError("No truss in budget")
    parent=min(pool,key=lambda r:r["move"])
    x,y,z=parent["hot"]
    if not (-60<x<-20 and 255<y<300 and 8<abs(z)<38):
        raise ValueError("Peak moved away from the junction. Review brace placement.")
    station=round(y)
    specs=[]
    for name,offset,radius,front,rear,diagonal in [
        ("Bridge",   -8, 6,  0, 0,  0),
        ("Saddle",  -18, 7,  0, 0,  0),
        ("Gusset",  -12, 8,  0, .5, 0),
        ("Taper",   -16, 7, -1, .5, 0),
        ("Sprint",  -12, 6, -1, 0, -.5),
        ("Spread",  -20, 7,  0, 1, -.5),
    ]:
        p=parent["parameters"].copy()
        p[0]+=front
        p[3]+=rear
        p[2]+=diagonal
        specs.append((name,*p,station+offset,radius))
    return parent,specs


def rank(rows):
    return sorted((r for r in rows if within(r)),key=lambda r:(r["peak"],r["mass"]))


def search(folder,port,blender):
    def screen(start,specs):
        ids=range(start,start+len(specs))
        parts=[machine(folder,i,s) for i,s in zip(ids,specs)]
        subprocess.run(["node","tools/mx5_screen.cjs",folder,str(port),*map(str,ids)],cwd=ROOT,check=True)
        subprocess.run([blender,"--background","--factory-startup","--threads","6","--python-exit-code","1",
                        "--python","pipeline/check_wishbones.py","--",folder],cwd=ROOT,check=True)
        audits=read(folder/"audit.json")
        return [result(folder,i,p,audits[i]) for i,p in zip(ids,parts)]
    rows=screen(0,SEEDS)
    parent,specs=refine(rows)
    rows+=screen(len(rows),specs)
    pick=rank(rows)[0]
    print("Parent",parent["id"],"Selected",pick["id"],pick["name"],pick["mass"],pick["move"],pick["peak"])
    (folder/"selection.json").write_text(json.dumps(dict(parent=parent["id"],selected=pick["id"],
                                          rows=rows,limits=LIMITS),indent=2,allow_nan=False))


if __name__=="__main__":
    search(Path(sys.argv[1]).resolve(),int(sys.argv[2]),sys.argv[3] if len(sys.argv)>3 else "blender")

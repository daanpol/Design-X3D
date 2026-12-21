"""Build the four-state material and geometry comparison for the browser."""
import hashlib
import sys
import json
from pathlib import Path
import pyvista as pv
from mx5_publish import pair
from mx5_titanium import result, check_material, SEEDS, TI, LIMITS, rank, refine, read, ROOT, max_case
from mx5_loads import study
from mx5_geometry import PORTS
from mx5_search import LIMITS as AL_LIMITS, validate


def baseline(folder):
    # Extract the original published post-cut STL verbatim for a material-only rerun.
    path=ROOT/"wwwroot/examples/mx5"
    old=read(path/"study.json")["pair"][-1]
    i=old["id"]
    stl=(path/"arm-relief.bin").read_bytes()[:old["bytes"]]
    if hashlib.sha256(stl).hexdigest()!=old["part"]["hash"]:
        raise ValueError("Check reference mesh")
    folder.mkdir(exist_ok=False,parents=True)
    (folder/f"{i}.stl").write_bytes(stl)
    row=dict(old["part"],mass=old["part"]["volume"]*TI["density"]*1e-9)
    (folder/"parts.json").write_text(json.dumps(dict(material=TI,ports=PORTS,parts=[None]*i+[row])))
    (folder/"loads.json").write_text(json.dumps(study()))
    print("Titanium reference ready",i)


def publish(folder,swap,out):
    reference=read(ROOT/"wwwroot/examples/mx5/study.json")
    al=reference["pair"][-1]
    original=study()
    if any(reference[k]!=v for k,v in original.items()) or reference["ports"]!=PORTS:
        raise ValueError("Reference setup changed")
    for path in (folder,swap):
        manifest=read(path/"parts.json")
        check_material(manifest)
        if read(path/"loads.json")!=original or manifest["ports"]!=PORTS:
            raise ValueError("Missing or changed lock")
    data=read(folder/"selection.json")
    parts=read(folder/"parts.json")["parts"]
    audits=read(folder/"audit.json")
    rows=[result(folder,i,p,audits[i]) for i,p in enumerate(parts)]
    parent,specs=refine(rows[:len(SEEDS)])
    selected=rank(rows)[0]
    if (data["limits"]!=LIMITS or data["rows"]!=rows or data["parent"]!=parent["id"]
            or data["selected"]!=selected["id"] or len(rows)!=len(SEEDS)+len(specs)
            or any([row["name"],*row["parameters"]]!=list(spec) for row,spec in zip(rows,SEEDS+specs))):
        raise ValueError("Stale search")
    out.mkdir(exist_ok=True,parents=True)

    def verify(path,i,tag):
        item=read(path/"parts.json")["parts"][i]
        for file in (f"gpu{i}.json",f"p2-{i}.json"):
            record=read(path/file)
            check_material(record)
            if (record["hash"]!=hashlib.sha256((path/f"{i}.stl").read_bytes()).hexdigest() or
                    abs(item["mass"]-item["volume"]*TI["density"]*1e-9)>1e-7):
                raise ValueError("Material or STL mismatch")
        keep=lambda checks: all(c["move"]<=LIMITS["move"] for c in checks)
        model=pair(path,i,item,out,tag,PORTS,accept=keep)
        if max(model["gauges"].values())>.01:
            raise ValueError("Digital bore check failed")
        print(tag,item["mass"],[(k,*(round(max_case(model[k],m)[m],4) for m in ("move","p95","peak")))
                                  for k in ("gpu","p2")])
        return dict(model,part=item,asset="titanium/arm-"+tag+".bin")

    swap_model=verify(swap,al["id"],"swap")
    if swap_model["part"]["hash"]!=al["part"]["hash"]:
        raise ValueError("Material swap changed the shape")
    models=[dict(al,asset="mx5/arm-relief.bin"),swap_model,
            verify(folder,parent["id"],"truss"),verify(folder,selected["id"],"final")]
    for model in models[2:]:
        r=read(folder/"fine"/("gpu"+str(model["id"])+".json"))
        validate(model["part"],r,list(range(7)))
        check_material(r)
        if r["h"]!=2 or max_case(r,"move")["move"]>LIMITS["move"]:
            raise ValueError("Check grid sensitivity")
        model["fine"]=r
    # All other options are display-only and intentionally have no export path.
    previews=bytearray()
    for r in rows:
        if r["id"] in (parent["id"],selected["id"]):
            continue
        mesh=pv.read(folder/(str(r["id"])+".stl")).decimate_pro(.91,preserve_topology=True)
        r["preview"]=[len(previews),mesh.n_points,mesh.n_cells]
        previews+=mesh.points.astype("<f4").tobytes()+mesh.faces.reshape(-1,4)[:,1:].astype("<u4").tobytes()
    (out/"options.bin").write_bytes(previews)
    data.update(original,ports=PORTS,models=models,material=TI,previous=AL_LIMITS,rows=rows,
                previews=hashlib.sha256(previews).hexdigest())
    (out/"study.json").write_text(json.dumps(data,indent=2,allow_nan=False)+"\n")


if __name__=="__main__":
    if sys.argv[1]=="--baseline":
        baseline(Path(sys.argv[2]))
    else:
        folder=Path(sys.argv[1])
        out=ROOT/"wwwroot/examples/titanium" if "--publish" in sys.argv else folder/"results"
        publish(folder,Path(sys.argv[2]),out)

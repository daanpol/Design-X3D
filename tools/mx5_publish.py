"""Check the transfer, render fields and extract the two exact solver STLs."""
from pathlib import Path
import sys
import hashlib
import json
import numpy as np
from scipy.spatial import cKDTree
import pyvista as pv
from mx5_search import read, rank, validate, feasible, ROOT
from mx5_loads import study


def gauges(path,points,ports):
    mesh=pv.read(path)
    tri=mesh.points[mesh.faces.reshape(-1,4)[:,1:]].astype(float)
    errors={}
    for name,(axis,r,lo,hi) in ports.items():
        worst=0
        for depth in (np.linspace(-hi,hi,5) if not lo else [-hi,-lo,lo,hi]):
            origin=np.array(points[name],float)
            origin[axis]+=depth
            local=tri[(tri[:,:,axis].min(axis=1)<=origin[axis])&(tri[:,:,axis].max(axis=1)>=origin[axis])]
            for angle in np.linspace(0,2*np.pi,48,endpoint=False)+.013:
                direction=np.roll([0,np.cos(angle),np.sin(angle)],axis)
                a,b,c=local.transpose(1,0,2)
                e1,e2=b-a,c-a
                p=np.cross(direction,e2)
                dot=lambda u,v:np.sum(u*v,axis=1)
                det=dot(e1,p)
                s=origin-a
                q=np.cross(s,e1)
                with np.errstate(divide="ignore",invalid="ignore"):
                    u=dot(s,p)/det
                    v=dot(q,direction)/det
                    t=dot(e2,q)/det
                hit=t[(u>=-1e-8)&(v>=-1e-8)&(u+v<=1.00000001)&(t>0)]
                if not len(hit):
                    raise ValueError("Missing wall "+name)
                worst=max(worst,abs(hit.min()-r))
        if worst>.25:
            raise ValueError((name,"Exceeded digital radius tolerance",worst))
        errors[name]=worst
    return errors


def stl_vertices(file):
    # Recover the browser's first-seen vertex order.
    body=file.read_bytes()
    # Published files append solver channels to the original STL.
    count=int.from_bytes(body[80:84],"little")
    tri=np.frombuffer(body,dtype=[("n","<3f4"),("p","<f4",(3,3)),("a","<u2")],offset=84,count=count)["p"]
    p=tri.reshape(-1,3)
    return p[np.sort(np.unique(p,axis=0,return_index=True)[1])]


def pair(folder,i,row,out,tag,ports,accept=feasible):
    path=folder/f"{i}.stl"
    p2=read(folder/f"p2-{i}.json")
    gpu=read(folder/f"gpu{i}.json")
    for record in (p2,gpu):
        validate(row,record,list(range(7)))
        if not accept(record["checks"]):
            raise ValueError("Failed verification")
    # Keep raw numerical statistics independent of the display projection.
    with np.load(folder/f"tet{i}.npz") as mesh, np.load(folder/f"fields-{i}.npz") as values:
        p,t,fields=mesh["p"],mesh["t"],values["fields"]
        if str(mesh["key"])!=row["hash"] or fields.shape!=(7,len(t)):
            raise ValueError("Mismatched tetrahedra")
        xyz=stl_vertices(path)
        # Discrete nodal average on the tetrahedral mesh, then map onto the
        # exact imported STL. Surface colours are only a visualisation.
        dist,idx=cKDTree(p).query(xyz,k=4)
        w=1/(dist+.01)**2
        w/=w.sum(axis=1,keepdims=True)
        counts=np.bincount(t.ravel(),minlength=len(p))
        chunks=[]
        for k,field in enumerate(fields):
            if abs(field.max()-p2["checks"][k]["peak"])>1e-6:
                raise ValueError("Stale field")
            avg=np.bincount(t.ravel(),weights=field.repeat(4),minlength=len(p))/np.maximum(counts,1)
            chunks.append((avg[idx]*w).sum(axis=1))
        chunks.extend(np.fromfile(folder/f"h{i}-{k}.bin",dtype="<f4") for k in range(7))
    if any(len(q)!=len(xyz) or not np.isfinite(q).all() for q in chunks):
        raise ValueError("Invalid surface data")
    body=path.read_bytes()+np.array(chunks,dtype="<f4").tobytes()
    (out/f"arm-{tag}.bin").write_bytes(body)
    return dict(id=i,gpu=gpu,p2=p2,bytes=path.stat().st_size,sha=hashlib.sha256(body).hexdigest(),
                gauges=gauges(path,study()["points"],ports))


def publish(folder,out):
    out.mkdir(exist_ok=True,parents=True)
    dst=folder/"finished"
    data=read(dst/"selection.json")
    if data["rows"]!=rank(folder):
        raise ValueError("Stale ranking")
    selected=data["selected"]
    data.update(study())
    data["ports"]=read(folder/"parts.json")["ports"]
    parts={r["id"]:r for r in data["rows"]}
    machined=read(dst/"parts.json")["parts"]
    data["pair"]=[dict(part=machined[i],**pair(dst,i,machined[i],out,tag,data["ports"]))
                  for i,tag in [(0,"start"),(selected,"end")]]
    if (dst/"relief.json").exists():
        extra=read(dst/"relief.json")
        j=extra["selected"]
        if extra["parent"]!=selected:
            raise ValueError("Wrong relief parent")
        data["relief"]=extra
        data["pair"].append(dict(part=machined[j],**pair(dst,j,machined[j],out,"relief",data["ports"])))
    # Lightweight, non-exportable previews of screened alternatives.
    previews=bytearray()
    for i,r in parts.items():
        if i in (0,selected):
            continue
        model=pv.read(folder/f"{i}.stl").decimate_pro(.86,preserve_topology=True)
        r["preview"]=[len(previews),model.n_points,model.n_cells]
        previews+=model.points.astype("<f4").tobytes()+model.faces.reshape(-1,4)[:,1:].astype("<u4").tobytes()
    (out/"options.bin").write_bytes(previews)
    data["previews"]=hashlib.sha256(previews).hexdigest()
    (out/"study.json").write_text(json.dumps(data,indent=2,allow_nan=False)+"\n")
    for s in data["pair"]:
        print(s["id"],s["gauges"])


if __name__=="__main__":
    folder=Path(sys.argv[1])
    out=ROOT/"wwwroot/examples/mx5" if "--publish" in sys.argv else folder/"results"
    publish(folder,out)

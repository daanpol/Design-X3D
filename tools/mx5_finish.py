"""Regenerate the selected structure without holes and machine all five axes."""
from pathlib import Path
import sys
import json
import subprocess
import numpy as np
from mx5_geometry import build, study, VARIANTS, PORTS, surface


def finish(work,i,parent=None,relief=None):
    dest=work/"finished"
    dest.mkdir(exist_ok=True)
    data=study()
    if data!=json.loads((work/"loads.json").read_text()):
        raise ValueError("Check load set")
    (dest/"loads.json").write_text(json.dumps(data))
    config=dest/"parts.json"
    if not config.exists():
        config.write_text(json.dumps(dict(ports=PORTS,parts=[None]*len(VARIANTS))))
    blank=dest/f"blank{i}.stl"
    record=build(blank,data["points"],VARIANTS[i if parent is None else parent],blank=True,relief=relief)
    if relief:
        record.update(parent=parent,relief=relief,name=relief["name"])
    subprocess.run(["node",Path(__file__).with_name("mx5_cut.mjs"),dest,str(i)],check=True)
    p,t,key=surface(dest/f"{i}.stl")
    a,b,c=p[t].transpose(1,0,2)
    vol=np.sum(a*np.cross(b,c))/6
    edges=np.sort(t[:,[[0,1],[1,2],[2,0]]].reshape(-1,2),axis=1)
    if vol<=0 or np.any(np.unique(edges,axis=0,return_counts=True)[1]!=2):
        raise ValueError("Invalid STL edges")
    record.update(hash=key,mass=vol*.0000027,volume=vol,vertices=len(p),faces=len(t))
    manifest=json.loads(config.read_text())
    while len(manifest["parts"])<=i:
        manifest["parts"].append(None)
    manifest["parts"][i]=record
    config.write_text(json.dumps(manifest,indent=2))
    print("Machined",i,record,flush=True)


if __name__=="__main__":
    for i in sys.argv[2:]:
        finish(Path(sys.argv[1]),int(i))

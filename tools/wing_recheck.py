"""Evaluate the saved control offsets against the original local study."""
import argparse
import json
from pathlib import Path
import uuid
import numpy as np
from wing_aero import polars
from wing_cage import solution
from wing_model import model, stl
from wing_prop import ROOT, data


def apply_edit(source,edit):
    i=edit["index"]
    if (source["status"]!="wing-cage" or source["id"]!=edit["study"] or
            not isinstance(i,int) or not 0<=i<len(source["rows"])):
        raise ValueError("Select an exported wing cage and its original study.")
    doc=source["rows"][i]["cage"]
    dz=np.asarray(edit["offsetMm"],dtype=float)
    if dz.shape!=(7,) or not np.isfinite(dz).all() or abs(dz).max()>80 or np.any(dz[:2]):
        raise ValueError("Root rails must stay locked. Use offsets within 80 mm.")
    points=np.array(doc["points"])
    points[:,2]+=np.tile(dz,4)
    if not np.allclose(points,edit["cage"]["points"],rtol=0,atol=1.e-6):
        raise ValueError("This saved edit does not match the source cage.")
    return dict(doc,points=points.tolist())


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("edit",type=Path)
    args=parser.parse_args()
    edit=json.loads(args.edit.read_text())
    source=json.loads((ROOT/"out/geometry"/uuid.UUID(edit["study"]).hex/"report.json").read_text())
    doc=apply_edit(source,edit)
    table=polars(5,"xlarge")
    curves=data()
    for n,k in [(30,10),(38,12)]:
        row=solution(source["reference"],doc,table,curves,n,k)
        if not row:
            raise ValueError("No admissible cruise or shape. Reduce the edit and check slopes.")
        body=model(row)
        print(row["panelCount"],"panels",round(row["km"],3),"km",round(row["power"],2),"W")
    target=ROOT/".work"/("wing-"+uuid.uuid4().hex)
    target.mkdir()
    (target/"preview.stl").write_bytes(stl(body))
    (target/"result.json").write_text(json.dumps(row,allow_nan=False))
    print(target)


if __name__=="__main__":
    main()

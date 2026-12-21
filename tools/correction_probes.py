"""One fixed probe set for all shoulder checks. All dimensions in mm."""
import hashlib
import json
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
EXAMPLES = ROOT/"wwwroot/examples"
RINGS = [(12.12,6.85),(12.32,6.85),(12.12,6.45),(12.60,6.45),(12.30,7.15)]
ANGLES = 360


def probes(folder):
    study = json.loads((EXAMPLES/"compare.json").read_text())
    part = study["parts"][2]
    display = part["localDisplay"]
    buf = (EXAMPLES/"compare-local.bin").read_bytes()
    if hashlib.sha256(buf).hexdigest()!=display["sha256"]:
        raise ValueError("Wrong baseline field")
    parts = json.loads((folder/"parts.json").read_text())
    run = json.loads((EXAMPLES/"balance-run.json").read_text())
    if (parts["source"]!=part["hash"] or parts["candidates"][0]["summary"]["hash"]!=part["hash"] or
            parts["plan"]!=run["plan"] or parts["transfer"]!=run["transfer"]):
        raise ValueError("Unexpected arm, machining plan or constraints")
    offset = 2*parts["candidates"][0]["summary"]["shell"]["vertices"]+5*display["vertices"]
    xyz = np.frombuffer(buf,dtype="<f4",count=study["common"]*3,offset=offset*4).reshape(-1,3)
    # Recover exact original H8 cell centres before locating P2 elements.
    xyz = np.round(xyz.astype(float),2)
    a = np.arange(ANGLES)*np.pi*2/ANGLES
    rings = [np.column_stack((100+r*np.cos(a),np.full(ANGLES,y),32.5+r*np.sin(a))) for r,y in RINGS]
    points = np.vstack([xyz,*rings])
    points.astype("<f8").tofile(folder/"probes.bin")
    return points


if __name__=="__main__":
    import sys
    print(len(probes(Path(sys.argv[1]))),"fixed sampling locations")

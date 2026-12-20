"""Independent STEP check. Run from FreeCAD's bundled Python interpreter."""
import json
from pathlib import Path
import sys
import FreeCAD
import Part

shape = Part.read(sys.argv[1])
if not shape.isValid() or len(shape.Solids) != 1 or not shape.Solids[0].isClosed():
    raise ValueError("Invalid STEP solid")
cylinders = [f.Surface for f in shape.Faces if f.Surface.TypeId=="Part::GeomCylinder"]
if not cylinders or any(abs(c.Axis.z)<.999999 or max(abs(c.Center.x),abs(c.Center.y))>1e-5 for c in cylinders):
    raise ValueError("Unexpected cylinder orientation or location")
radii = sorted(set(round(c.Radius,7) for c in cylinders))
fillets = {round(f.Surface.MinorRadius,7) for f in shape.Faces if f.Surface.TypeId=="Part::GeomToroid"}
if len(radii)!=2 or len(fillets)!=1 or abs(shape.BoundBox.ZMin)>1e-5:
    raise ValueError("Expected two cylinders and a round")
audit = {"freecad":".".join(FreeCAD.Version()[:3]), "volume_mm3":shape.Volume,
         "dimensions_mm":{"OD":2*radii[1],"Bore":2*radii[0],"H":shape.BoundBox.ZLength,"Rim":fillets.pop()}}
Path(sys.argv[2]).write_text(json.dumps(audit,indent=2),encoding="utf-8")

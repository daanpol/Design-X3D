"""FreeCAD side of the panel fit. Trim the native B-spline in its UV domain."""
import json
from pathlib import Path
import sys
import FreeCAD as App
import Part

root = Path(sys.argv[1])
data = json.loads((root/'panel.json').read_text())
poles = [[App.Vector(*pt) for pt in row] for row in data['poles']]
knots = data['knots']
mults = [4] + [1]*(len(knots)-2) + [4]
surface = Part.BSplineSurface()
surface.buildFromPolesMultsKnots(poles, mults, mults, knots, knots, False, False, 3, 3)
wires = []
for loop in data['loops']:
    xy = [App.Base.Vector2d(*p) for p in loop]
    edges = [Part.Geom2d.Line2dSegment(a,b).toShape(surface) for a,b in zip(xy, xy[1:]+xy[:1])]
    wires.append(Part.Wire(edges))
face = Part.Face(surface, wires[0])
for wire in wires[1:]:
    face.addWire(wire)
if not face.isValid() or len(face.Wires) != len(wires):
    raise ValueError('The trimmed panel is invalid.')
face.exportStep(str(root/'model.step'))

"""Generate and sew analytic and B-spline patches in FreeCAD."""

import json
import sys
from pathlib import Path

import FreeCAD as App
import Part

V = App.Vector


def plane(d):
    wires = []
    axis = V(*d["axis"])
    for row in d["curves"]:
        if "points" in row:
            pts = [V(*p) for p in row["points"]]
            wire = Part.makePolygon(pts + [pts[0]])
        else:
            wire = Part.Wire(Part.makeCircle(row["radius"], V(*row["center"]), axis))
            if wires:
                wire.reverse()
        wires.append(wire)
    face = Part.Face(wires[0])
    for wire in wires[1:]:
        face.addWire(wire)
    if face.normalAt(0, 0).dot(axis) < 0:
        face.reverse()
    return face


def make(d):
    if d["kind"] == "plane":
        return plane(d)
    if d["kind"] == "spline":
        surf = Part.BSplineSurface()
        poles = [[V(*p) for p in row] for row in d["poles"]]
        k = d["degree"]
        knots = d["knots"]
        m = [k + 1] + [1] * (len(knots) - 2) + [k + 1]
        surf.buildFromPolesMultsKnots(poles, m, m, knots, knots, False, False, k, k)
        face = surf.toShape()
    else:
        surf = Part.Cylinder()
        surf.Radius = d["radius"]
        z = V(*d["axis"])
        x = V(*d["start"])
        surf.Axis = z
        surf.Center = V(*d["center"])
        u, _ = surf.parameter(surf.Center + x * surf.Radius)
        face = surf.toShape(u, u + d["sweep"], 0, d["height"])
    if d["reverse"]:
        face.reverse()
    return face


def build(root):
    model = json.loads((root / "regions.json").read_text())
    faces = [make(d) for d in model["pieces"]]
    if not all(face.isValid() for face in faces):
        raise ValueError("Invalid fitted face.")
    for f in faces:
        f.limitTolerance(model["tolerance"] / 4)
    skin = Part.makeShell(faces)
    skin.sewShape()
    if len(skin.Shells) != 1 or len(skin.Shells[0].Faces) != len(faces):
        raise ValueError("The joins did not form one complete shell.")
    shape = skin.Shells[0]
    if shape.isClosed() != model["solid"]:
        raise ValueError("Unexpected shell closure.")
    if model["solid"]:
        shape = Part.makeSolid(shape)
        if shape.Volume < 0:
            shape.reverse()
    if not shape.isValid():
        shape.check()
        raise ValueError("Sewing produced invalid CAD.")
    # Match the independently reopened faces by intrinsic geometry, since
    # STEP changes the ordering of faces and splits some circular edges.
    signature = [{"center": list(f.CenterOfMass), "area": f.Area} for f in faces]
    (root / "signature.json").write_text(json.dumps(signature))
    shape.exportStep(str(root / "model.step"))


if __name__ == "__main__":
    build(Path(sys.argv[1]))

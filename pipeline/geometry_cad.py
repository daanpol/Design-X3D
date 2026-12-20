"""Headless Open CASCADE handoff. Run with FreeCAD's Python interpreter."""
import json
import math
import sys
from collections import Counter
from pathlib import Path

import FreeCAD as App
import Mesh
import MeshPart
import Part
import loft_cad

V = App.Vector


def tessellate(shape):
    return MeshPart.meshFromShape(Shape=shape, LinearDeflection=.005,
                                  AngularDeflection=.06, Relative=False)


def inspect(source, folder):
    info = {}
    if source.suffix.lower() in (".step", ".stp"):
        shape = Part.read(str(source))
        if shape.isNull() or not shape.Faces:
            raise ValueError("No STEP faces to inspect")
        faces = Counter(f.Surface.TypeId.split("Geom")[-1] for f in shape.Faces)
        radii = Counter(round(f.Surface.Radius, 6) for f in shape.Faces
                        if f.Surface.TypeId == "Part::GeomCylinder")
        info.update(surfaces=faces, unsupported_surfaces=sorted(set(faces) - {"Plane", "Cylinder"}),
                    cylinder_radii_mm=[dict(radius=r, faces=n) for r, n in sorted(radii.items())],
                    components=len(shape.Solids), volume_mm3=abs(shape.Volume),
                    closed=bool(shape.isValid() and len(shape.Solids) == 1
                                and len(shape.Faces) == len(shape.Solids[0].Faces)))
        if not info["unsupported_surfaces"] and len(shape.Faces) <= 150:
            info["cylinders"] = [dict(center=list(f.Surface.Center), axis=list(f.Surface.Axis),
                                      radius=f.Surface.Radius) for f in shape.Faces
                                 if f.Surface.TypeId == "Part::GeomCylinder"]
            info["planes"] = [dict(point=list(f.CenterOfMass), axis=list(f.Surface.Axis))
                              for f in shape.Faces if f.Surface.TypeId == "Part::GeomPlane"]
        if info["closed"] and faces == {"Plane": 2, "BSplineSurface": 1}:
            info["loft"] = loft_cad.propose(shape)
        mesh = tessellate(shape)
    else:
        mesh = Mesh.Mesh(str(source))
        if not 0 < mesh.CountFacets <= 2500000:
            raise ValueError("Expected a triangle mesh with at most 2,500,000 facets")
        info.update(components=mesh.countComponents(), closed=mesh.isSolid(),
                    volume_mm3=abs(mesh.Volume))
    if not 0 < mesh.CountFacets <= 2500000:
        raise ValueError("Preview is empty or exceeds 2,500,000 triangles")
    mesh.write(str(folder / "preview.stl"))
    (folder / "metadata.json").write_text(json.dumps(info, allow_nan=False))


def frame(model):
    m = App.Matrix()
    for j, axis in enumerate(model["axes"], 1):
        for i, val in enumerate(axis, 1):
            setattr(m, f"A{i}{j}", val)
    return V(*model["base_mm"]), App.Rotation(m)


def extrusion(doc, model, base, rot):
    d = model["dimensions"]
    if model["kind"] == "plate":
        blank = doc.addObject("Part::Box", "Blank")
        blank.Length, blank.Width = d["width"], d["depth"]
        offset = V(-d["width"]/2, -d["depth"]/2, 0)
    else:
        blank = doc.addObject("Part::Cylinder", "Blank")
        blank.Radius = d["diameter"]/2
        offset = V()
    blank.Height = d["height"]
    blank.Placement = App.Placement(base + rot.multVec(offset), rot)
    membership = {}
    for group in model.get("patterns", []):
        key = group["id"]
        prop = "PitchDiameter"+key[-2:]
        blank.addProperty("App::PropertyLength", prop, "Patterns")
        setattr(blank, prop, d[key])
        for member in group["members"]:
            membership[member] = (prop, group)
    tip = blank
    for hole in model["holes"]:
        tool = doc.addObject("Part::Cylinder", "Drill")
        tool.Label = hole["id"]
        tool.Radius = d[hole["id"]]/2
        tool.setExpression("Height", "Blank.Height + 2 mm")
        tool.Placement = App.Placement(base + rot.multVec(V(*hole["xy_mm"], -1)), rot)
        if hole["id"] in membership:
            prop, group = membership[hole["id"]]
            vec = rot.multVec(V(*group["source_xy_mm"][hole["id"]], 0))/group["source_pcd_mm"]
            start = base + rot.multVec(V(0,0,-1))
            for axis, offset_mm, scale in zip("xyz", start, vec):
                tool.setExpression("Placement.Base."+axis,
                                   f"{offset_mm:.12f} mm + Blank.{prop} * ({scale:.12f})")
        cut = doc.addObject("Part::Cut", "Bore")
        cut.Base, cut.Tool = tip, tool
        tip.Visibility = tool.Visibility = False
        tip = cut
    return tip


def rebuild(folder):
    model = json.loads((folder / "model.json").read_text())
    base, rot = frame(model)
    doc = App.newDocument("Recovery")
    loft = model["kind"] == "loft"
    tip = (loft_cad.build if loft else extrusion)(doc, model, base, rot)
    doc.recompute()
    shape = tip.Shape
    if shape.isNull() or not shape.isValid() or len(shape.Solids) != 1:
        raise ValueError("Rebuilt shape is not one valid solid")
    doc.saveAs(str(folder / "recovered.FCStd"))
    path = str(folder / "recovered.step")
    shape.exportStep(path)
    check = Part.read(path)
    if (not check.isValid() or len(check.Solids) != 1 or
            not math.isclose(check.Volume, shape.Volume if loft else model["expected_mm3"], rel_tol=1e-6) or
            (check.Solids[0].CenterOfMass - shape.Solids[0].CenterOfMass).Length > .0001):
        raise ValueError("STEP round trip failed the volume or position check")
    deviation, rings = loft_cad.verify(check, model) if loft else (None, None)
    tessellate(check).write(str(folder / "recovered.stl"))
    (folder / "verification.json").write_text(json.dumps({
        "step_volume_mm3": check.Volume, "solids": len(check.Solids), "loft_delta_mm": deviation, "rings": rings,
        "center_mm": list(check.Solids[0].CenterOfMass)}, allow_nan=False))


def check_solidcraft(source, folder):
    """Compare reopened SolidCraft geometry with the selected solid in world space."""
    def solid(path):
        shape = Part.read(str(path))
        if (shape.isNull() or not shape.isValid() or len(shape.Solids) != 1
                or not shape.Solids[0].isClosed() or len(shape.Faces) != len(shape.Solids[0].Faces)
                or not shape.Volume > 0):
            raise ValueError("SolidCraft verification needs one valid closed solid.")
        return shape.Solids[0]

    reference = solid(source)
    restored = solid(folder / "roundtrip.step")
    offset = (reference.CenterOfMass - restored.CenterOfMass).Length
    volume = reference.Volume
    if (not math.isclose(volume, restored.Volume, rel_tol=1e-5)
            or not math.isclose(reference.Area, restored.Area, rel_tol=1e-5)
            or not offset <= .0001):
        raise ValueError("The reopened SolidCraft model failed the volume, area or placement check.")
    common = reference.common(restored)
    if common.isNull() or not common.isValid():
        raise ValueError("Could not verify the overlap with the reopened SolidCraft model.")
    difference = (abs(volume-common.Volume)+abs(restored.Volume-common.Volume))/volume
    if not difference <= 1e-5:
        raise ValueError("The reopened SolidCraft geometry differs from the selected solid.")
    check = dict(volume_mm3=restored.Volume, area_mm2=restored.Area, center_error_mm=offset,
                 relative_volume_difference=difference,
                 surfaces=Counter(f.Surface.TypeId.split("Geom")[-1] for f in restored.Faces))
    (folder / "verification.json").write_text(json.dumps(check, allow_nan=False))


def demo(path):
    shape = Part.makeCylinder(40, 10)
    shape = shape.cut(Part.makeCylinder(13, 12, V(0, 0, -1)))
    for i in range(6):
        a = i * math.pi / 3
        shape = shape.cut(Part.makeCylinder(4, 12, V(29*math.cos(a), 29*math.sin(a), -1)))
    shape.rotate(V(), V(1, 2, 3), 38)
    shape.translate(V(105, -24, 65))
    if path.suffix == ".step":
        shape.exportStep(str(path))
    else:
        tessellate(shape).write(str(path))


if __name__ == "__main__":
    action = sys.argv[1]
    if action == "panel":
        import panel_cad
        panel_cad.build(Path(sys.argv[2]))
    elif action == "inspect":
        inspect(Path(sys.argv[2]), Path(sys.argv[3]))
    elif action == "rebuild":
        rebuild(Path(sys.argv[2]))
    elif action == "check_solidcraft":
        check_solidcraft(Path(sys.argv[2]), Path(sys.argv[3]))
    elif action == "demo":
        demo(Path(sys.argv[2]))
    else:
        raise SystemExit("Unknown CAD action")

"""FreeCAD adapter for the same non-rational, open cubic surface as the viewer."""
import json
import math

import FreeCAD as App
import Part


def build(folder):
    data = json.loads((folder/"panel.json").read_text(encoding="utf-8"))
    w,h = data["cols"],data["rows"]
    poles = [[App.Vector(*data["points"][j*w+i]) for j in range(h)] for i in range(w)]

    def knots(n):
        return [i/(n-3) for i in range(n-2)]

    def mults(n):
        return [4]+[1]*(n-4)+[4]

    surface = Part.BSplineSurface()
    surface.buildFromPolesMultsKnots(poles,mults(w),mults(h),knots(w),knots(h),False,False,3,3)
    sheet = surface.toShape()
    # SolidCraft reopens the swept walls as B-splines. Use that representation
    # up front so both kernels integrate the same faces during verification.
    solid = sheet.extrude(App.Vector(*data["direction"])*(-data["depth"])).toNurbs()
    if solid.isNull() or not solid.isValid() or len(solid.Solids)!=1 or not solid.Solids[0].isClosed():
        raise ValueError("The extruded patch did not form a valid closed solid.")
    path = str(folder/"source.step")
    solid.exportStep(path)
    check = Part.read(path)
    if (check.isNull() or not check.isValid() or len(check.Solids)!=1 or not check.Solids[0].isClosed()
            or not math.isclose(solid.Volume,check.Volume,rel_tol=1e-5)
            or (solid.Solids[0].CenterOfMass-check.Solids[0].CenterOfMass).Length>.0001):
        raise ValueError("STEP volume or placement check failed.")
    # Pass the reopened geometry back to the independent numerical checker.
    # FreeCAD's default volume integration can drift on many-span surfaces.
    faces = []
    for face in check.Faces:
        s = face.Surface
        if (not isinstance(s, Part.BSplineSurface) or s.isURational() or s.isVRational()
                or len(face.Wires)!=1 or len(face.Edges)!=4):
            raise ValueError("Unexpected STEP surface on the panel.")
        faces.append(dict(sign=1 if face.Orientation=="Forward" else -1,
                          u=[s.UDegree,s.getUKnots(),s.getUMultiplicities()],
                          v=[s.VDegree,s.getVKnots(),s.getVMultiplicities()],
                          bounds=face.ParameterRange,
                          poles=[[list(p) for p in row] for row in s.getPoles()]))
    (folder/"panel-faces.json").write_text(json.dumps(faces,allow_nan=False))
    result = dict(kernel_volume_mm3=check.Volume,faces=len(check.Faces))
    (folder/"panel-check.json").write_text(json.dumps(result,allow_nan=False))

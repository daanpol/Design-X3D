"""FreeCAD adapter for capped, circular, three-section B-spline lofts."""
import math

import FreeCAD as App

V = App.Vector
STATIONS = 17


def sections(shape):
    """Sample transverse circles on the actual STEP surface, in world space."""
    caps = [f for f in shape.Faces if f.Surface.TypeId == "Part::GeomPlane"]
    skins = [f for f in shape.Faces if f.Surface.TypeId == "Part::GeomBSplineSurface"]
    if len(shape.Faces) != 3 or len(caps) != 2 or len(skins) != 1:
        raise ValueError("Expected one B-spline skin and two plane caps.")
    normal = caps[0].Surface.Axis
    if abs(normal.dot(caps[1].Surface.Axis)) < .99999999:
        raise ValueError("The loft end planes are not parallel.")
    face = skins[0]
    u0,u1,v0,v1 = face.ParameterRange
    along_u = face.Surface.isUClosed()
    if along_u == face.Surface.isVClosed():
        raise ValueError("Expected one closed parameter direction.")

    def point(a, t):
        u, v = (a, t) if along_u else (t, a)
        return face.valueAt(u0+u*(u1-u0), v0+v*(v1-v0))

    start = point(0, 0)
    if (point(0, 1)-start).dot(normal) < 0:
        normal = -normal

    def height(t):
        return (point(0, t)-start).dot(normal)

    h = height(1)
    if h < .01 or any(height(i/32) >= height((i+1)/32) for i in range(32)):
        raise ValueError("Loft height must increase monotonically.")
    result = []
    for i in range(STATIONS):
        z = h*i/(STATIONS-1)
        low, high = 0., 1.
        for _ in range(48):
            mid = (low+high)/2
            if height(mid) < z:
                low = mid
            else:
                high = mid
        samples = [point(j/72, (low+high)/2) for j in range(72)]
        # Three separated samples define the circumcentre. Check the entire
        # ring including its axial departure before trusting that estimate.
        a = samples[0]
        b, c = samples[24]-a, samples[48]-a
        n = b.cross(c)
        if n.Length < 1e-10:
            raise ValueError("Degenerate loft section.")
        center = a + (c.cross(n)*b.dot(b)+n.cross(b)*c.dot(c))/(2*n.dot(n))
        radius = (a-center).Length
        error = max(math.hypot((p-start).dot(normal)-z, (p-center).Length-radius) for p in samples)
        result.append(dict(center=list(center), radius=radius, deviation=error))
    x = start-V(*result[0]["center"])
    x = x-normal*x.dot(normal)
    x.normalize()
    return dict(height=h, rings=result, axes=[list(x),list(normal.cross(x)),list(normal)])


def propose(shape):
    # Other valid STEP solids remain available for import if detection fails.
    try:
        return sections(shape)
    except (ValueError, RuntimeError, ArithmeticError, App.Base.FreeCADError):
        return None


def build(doc, model, base, rotation):
    d = model["dimensions"]
    profiles = []
    for name, z in [("lower",0), ("middle",.5), ("upper",1)]:
        circle = doc.addObject("Part::Circle", name.title()+"Section")
        circle.Radius = d[name+"_diameter"]/2
        offset = V(d.get(name+"_x",0), d.get(name+"_y",0), z*d["height"])
        circle.Placement = App.Placement(base + rotation.multVec(offset), rotation)
        circle.Visibility = False
        profiles.append(circle)
    loft = doc.addObject("Part::Loft", "CircularLoft")
    loft.Sections = profiles
    loft.Solid = True
    loft.Ruled = False
    return loft


def verify(shape, model):
    actual = sections(shape)
    rings = actual["rings"]
    dims = model["dimensions"]
    x, y, z = (V(*axis) for axis in model["axes"])
    for name, t in [("lower",0), ("middle",.5), ("upper",1)]:
        center = (V(*model["base_mm"]) + x*dims.get(name+"_x",0)
                  + y*dims.get(name+"_y",0) + z*(dims["height"]*t))
        ring = rings[int(t*(STATIONS-1))]
        mismatch = (center - V(*ring["center"])).Length + abs(ring["radius"]-dims[name+"_diameter"]/2)
        if mismatch > .0001:
            raise ValueError("Reopened loft does not reproduce the requested section.")
    if max(r["deviation"] for r in rings) > .0001:
        raise ValueError("Reopened loft has non-circular sections.")
    original = model["source_rings"]
    error = max((V(*a["center"])-V(*b["center"])).Length + abs(a["radius"]-b["radius"])
                + a["deviation"] + b["deviation"] for a,b in zip(original, rings))
    return error, rings

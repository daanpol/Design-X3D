"""Independent numerical checks for one rectangular, clamped cubic control net."""
import numpy as np
from scipy.interpolate import BSpline


def grid(doc, maximum):
    if not isinstance(doc, dict):
        raise ValueError("Expected a grid of XYZ points")
    w, h = doc.get("cols"), doc.get("rows")
    if any(type(n) is not int or not 4 <= n <= maximum for n in (w,h)):
        raise ValueError(f"Grid dimensions must be between 4 and {maximum}")
    points = doc.get("points")
    if not isinstance(points, list) or len(points) != w*h or not all(
            isinstance(p, list) and len(p) == 3 and all(type(v) in (float,int) and abs(v)<=100000 for v in p)
            for p in points):
        raise ValueError("Each grid point needs three finite coordinates in millimetres")
    return np.array(points,dtype=float).reshape(h,w,3)


def basis(n):
    knots = np.r_[np.zeros(3), np.linspace(0,1,n-2), np.ones(3)]
    return BSpline(knots,np.eye(n),3)


def quadrature(n):
    # The projected area integrand has degree at most five in each direction.
    spans = n-3
    x, w = np.polynomial.legendre.leggauss(3)
    return ((np.arange(spans)[:,None]+(x+1)/2)/spans).ravel(), np.tile(w/(2*spans), spans)


def step_volume(faces):
    """Integrate outward flux over the six full faces of the reopened solid.

    On each cubic knot cell the integrand has degree <= 8 per parameter,
    so five Gauss points in each direction suffice.
    """
    t, weights = np.polynomial.legendre.leggauss(5)

    def rule(spec, bounds):
        degree, knots, mults = spec
        if degree not in (1,3) or not np.allclose([knots[0],knots[-1]],bounds,rtol=0,atol=1e-7):
            raise ValueError("Unexpected degree or trimmed STEP patch")
        full = np.repeat(knots,mults)
        spline = BSpline(full,np.eye(len(full)-degree-1),degree)
        half = np.diff(knots)[:,None]/2
        x = (np.array(knots[:-1])[:,None]+half*(1+t)).ravel()
        return spline(x), spline(x,nu=1), (half*weights).ravel()

    if len(faces)!=6:
        raise ValueError("Expected six STEP faces")
    origin = np.array(faces[0]["poles"][0][0])
    volume = 0.
    for f in faces:
        u, du, wu = rule(f["u"],f["bounds"][:2])
        v, dv, wv = rule(f["v"],f["bounds"][2:])
        poles = np.array(f["poles"])-origin

        def surface(a,b):
            return np.einsum("pi,ijc,qj->pqc",a,poles,b,optimize=True)

        normal = np.cross(surface(du,v),surface(u,dv))
        flux = np.sum(surface(u,v)*normal,axis=2)
        volume += f["sign"]*(wu @ flux @ wv)/3
    return float(volume)


def validate(data, previous=None):
    points = grid(data,19)
    src = grid(data.get("source"),161)
    if (data.get("schema")!="dx-panel-1" or not isinstance(data["source"].get("name"),str)
            or not 1<=len(data["source"]["name"])<=256):
        raise ValueError("Unknown panel document")
    if type(data.get("fairness")) is not int or not 0<=data["fairness"]<=100:
        raise ValueError("Smoothing must be a whole number between 0 and 100")
    if previous and previous["source"] != data["source"]:
        raise ValueError("A different source needs its own revision family")
    rows, cols = points.shape[:2]
    pins = data.get("pins")
    if (not isinstance(pins,list) or not all(type(k) is int and 0<=k<cols*rows for k in pins)
            or len(set(pins))!=len(pins)):
        raise ValueError("Invalid control point pins")
    depth = data.get("depth")
    if type(depth) not in (int,float) or not .1<=depth<=1000:
        raise ValueError("Extrusion depth must be 0.1 to 1000 mm")
    direction = data.get("direction")
    if not isinstance(direction,list) or len(direction)!=3 or not all(type(x) in (float,int) for x in direction):
        raise ValueError("Invalid extrusion direction")
    if not abs(np.linalg.norm(direction)-1)<1e-8:
        raise ValueError("Extrusion direction must be a unit vector")
    u,v = basis(cols),basis(rows)

    def evaluate(a,b):
        return np.einsum("pi,ijc,qj->pqc",b,points,a,optimize=True)

    def jac(x,y):
        du = evaluate(u(x,nu=1),v(y))
        dv = evaluate(u(x),v(y,nu=1))
        return np.cross(du,dv) @ direction

    sample = evaluate(u(np.linspace(0,1,src.shape[1])),v(np.linspace(0,1,src.shape[0])))
    distances = np.linalg.norm(src-sample,axis=2)
    if np.min(jac(np.linspace(0,1,129),np.linspace(0,1,129))) <= 1e-7:
        raise ValueError("The panel folds or flattens along the extrusion direction. Move the controls apart.")
    x, wx = quadrature(cols)
    y, wy = quadrature(rows)
    volume = float(wy @ jac(x,y) @ wx)*depth
    if not volume>0:
        raise ValueError("No solid volume")
    return dict(sample_count=int(distances.size), rms_mm=float(np.mean(distances**2)**.5),
                max_mm=float(distances.max()), expected_volume_mm3=volume, pin_count=len(pins))

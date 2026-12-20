"""Independent measurements from a binary triangle soup, with no nominal dimensions."""
import json
from pathlib import Path
import numpy as np
from intent import require


def circle(points):
    require(len(points)>=24, "Insufficient cylinder samples")
    x,y = points.T
    coeff,_,rank,_ = np.linalg.lstsq(np.c_[2*x,2*y,np.ones_like(x)],x*x+y*y,rcond=None)
    require(rank==3, "Degenerate circle")
    cx,cy,c = coeff
    radius = np.sqrt(c+cx*cx+cy*cy)
    angles = np.arctan2(y-cy,x-cx)
    require(np.histogram(angles, bins=24,range=(-np.pi,np.pi))[0].min()>0, "Incomplete circumference")
    err = np.abs(np.hypot(x-cx,y-cy)-radius)
    return dict(radius_mm=float(radius), center_mm=[float(cx),float(cy)],
                radial_p95_mm=float(np.percentile(err,95)), max_mm=float(err.max()))


def detect(path):
    with path.open("rb") as stream:
        stream.seek(80)
        n = int.from_bytes(stream.read(4),"little")
    require(n and path.stat().st_size==84+50*n, "Expected binary STL in mm")
    triangles = np.memmap(path,mode="r",offset=84,shape=n,
                          dtype=[("normal","<3f4"),("points","<9f4"),("attr","<u2")])
    # Cap working memory on dense inputs. Reject partial coverage below.
    pts = triangles["points"][::max(1,(n+249999)//250000)].copy().reshape(-1,3).astype(float)
    require(np.isfinite(pts).all(),"Non-finite STL coordinate")
    lo,hi = pts.min(0),pts.max(0)
    h = hi[2]-lo[2]
    center = (hi[:2]+lo[:2])/2
    radial = np.linalg.norm(pts[:,:2]-center,axis=1)
    # A directly tessellated CAD cylinder can have vertices only at its ends.
    # Sample the lower end near the boundary as well as intermediate levels.
    band = pts[:,2]<lo[2]+h*.55
    r = radial[band]
    # The largest gap in the middle section separates the two cylindrical surfaces.
    mid = band & (pts[:,2]>lo[2]+h*.12)
    if mid.sum()>100:
        r = radial[mid]
    else:
        mid = band
    require(len(r)>48,"Insufficient wall samples")
    sorted_r = np.sort(r)
    gap = np.diff(sorted_r).argmax()
    require(sorted_r[gap+1]-sorted_r[gap] > .1,"No distinct cylindrical surfaces")
    split = sorted_r[gap:gap+2].mean()
    bore = circle(pts[mid & (radial<split),:2])
    outer = circle(pts[mid & (radial>=split),:2])
    center = np.array(outer["center_mm"])
    radius = outer["radius_mm"]
    dr = radius-np.linalg.norm(pts[:,:2]-center,axis=1)
    dz = hi[2]-pts[:,2]
    # For a quarter-circle tangent to the top and the OD, solve
    # (R - dr)^2 + (R - dz)^2 = R^2 on the interior branch.
    arc = (dr>0) & (dr>dz*.5) & (dr<dz*2) & (dr<(radius-bore["radius_mm"])*.65) & (dz<h*.45)
    require(arc.sum()>=24,"Insufficient fillet evidence")
    samples = dr[arc]+dz[arc]+np.sqrt(2*dr[arc]*dz[arc])
    fillet = float(np.median(samples))
    return dict(triangles=n, outer=outer, bore=bore, bottom_mm=float(lo[2]),
                fillet_p95_mm=float(np.percentile(np.abs(samples-fillet),95)),
                estimated_mm=dict(OD=2*radius,Bore=2*bore["radius_mm"],H=float(h),Rim=fillet))


def compare(measurement, expected, limits):
    errors = {k:abs(x-expected[k]) for k,x in measurement["estimated_mm"].items()}
    radial = max(measurement[k]["radial_p95_mm"] for k in ("bore","outer"))
    offset = max(abs(measurement["bottom_mm"]),*(np.linalg.norm(measurement[k]["center_mm"])
                                                for k in ("bore","outer")))
    ok = (radial <= limits["roundness_p95_mm"] and offset<=limits["diameter_error_mm"]
          and measurement["fillet_p95_mm"]<=limits["fillet_error_mm"]
          and all(v<=limits["fillet_error_mm" if k=="Rim" else "diameter_error_mm"] for k,v in errors.items()))
    return dict(**measurement, absolute_error_mm=errors, accepted=bool(ok))


if __name__=="__main__":
    import sys
    for name in sys.argv[1:]:
        print(json.dumps(detect(Path(name)),indent=2))

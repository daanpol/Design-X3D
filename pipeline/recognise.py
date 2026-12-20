"""Estimate straight extrusions and circular passages from triangles in any pose.

Coordinates are millimetres. Rows of a frame are unit axes expressed in world space.
No CAD dimensions are passed to the section fitter.
"""
from collections import Counter
import math
from pathlib import Path

import numpy as np
from scipy.interpolate import CubicSpline
from scipy.optimize import linear_sum_assignment
from scipy.spatial import ConvexHull, QhullError

STL = np.dtype([("n","<3f4"),("p","<f4",(3,3)),("a","<u2")])
LEVELS = (.0813,.2427,.4961,.7539,.9207)


def read_mesh(path):
    path = Path(path)
    with path.open("rb") as f:
        f.seek(80)
        n = int.from_bytes(f.read(4),"little")
    if n < 1 or n > 2_500_000 or 84 + 50*n != path.stat().st_size:
        raise ValueError("Invalid binary preview or too many triangles")
    mesh = np.memmap(path,mode="r",offset=84,shape=n,dtype=STL)["p"]
    if not np.isfinite(mesh).all():
        raise ValueError("Non-finite mesh")
    return mesh


def canonical(vector):
    i = np.argmax(abs(vector))
    return vector if vector[i] >= 0 else -vector


def basis(normal):
    z = canonical(normal / np.linalg.norm(normal))
    ref = np.eye(3)[np.argmin(abs(z))]
    x = ref - z*np.dot(ref,z)
    x /= np.linalg.norm(x)
    return np.array([x,np.cross(z,x),z])


def plane_axes(mesh):
    # Find repeated planar normals. Weight by triangle area so dense small
    # triangles in curved regions do not dominate the end faces.
    cross = np.cross(mesh[:,1]-mesh[:,0],mesh[:,2]-mesh[:,0])
    area = np.linalg.norm(cross,axis=1)
    keep = area>1e-14
    if not keep.any():
        raise ValueError("No non-degenerate triangles")
    normals = cross[keep]/area[keep,None]
    weights = area[keep].astype(float)
    axes = []
    for _ in range(5):
        if weights.sum()<1e-10:
            break
        # Each of the largest triangles seeds a cone. Refine its mean by
        # rejecting normals outside the cone, irrespective of winding.
        i = weights.argmax()
        n = normals[i].astype(float)
        for degrees in (5,2,.75):
            dot = normals@n
            picked = (np.abs(dot)>math.cos(math.radians(degrees))) & (weights>0)
            if not picked.any():
                break
            mean = (weights[picked]*np.sign(dot[picked]))@normals[picked]
            n = mean/np.linalg.norm(mean)
        mask = abs(normals@n)>math.cos(math.radians(1))
        weight = weights[mask].sum()
        if weight>0:
            axes.append((weight,canonical(n)))
        weights[mask]=0
    # Area-weighted principal directions provide additional candidates for
    # high-density noisy scans with few exactly coplanar facets.
    unit = normals.astype(float)
    eig = np.linalg.eigh(unit.T@(unit*area[keep,None]))[1]
    result = []
    for _,axis in sorted(axes,key=lambda v:-v[0])+[(0,eig[:,i]) for i in (2,1,0)]:
        if all(abs(np.dot(axis,a))<.9999999 for a in result):
            result.append(axis)
    return result


def section(triangles, z):
    """Intersect using a consistent low-to-high direction on every shared edge."""
    heights = triangles[:,:,2]
    above = heights>z
    cut = np.any(above,axis=1) & ~np.all(above,axis=1)
    hit = triangles[cut]
    if not len(hit) or len(hit)>100000:
        raise ValueError("Missing or overly complex section")
    side = above[cut]
    i,j = np.nonzero(side != np.roll(side,-1,axis=1))
    a,b = hit[i,j],hit[i,(j+1)%3]
    switch = a[:,2]>b[:,2]
    a[switch],b[switch] = b[switch],a[switch]
    t = ((z-a[:,2])/(b[:,2]-a[:,2]))[:,None]
    p = a[:,:2]*(1-t)+b[:,:2]*t
    # Endpoints shared by two triangles have identical coordinates. Round
    # only to remove arithmetic noise, never to close a physical gap.
    _,first,keys = np.unique(p.round(8),axis=0,return_index=True,return_inverse=True)
    links = {}
    for u,v in keys.reshape(-1,2).tolist():
        if u!=v:
            links.setdefault(u,[]).append(v)
            links.setdefault(v,[]).append(u)
    if not links or any(len(adj)!=2 for adj in links.values()):
        raise ValueError("Open or branching contours")
    paths = []
    while links:
        point = next(iter(links))
        order = []
        while point in links:
            order.append(point)
            a,b = links.pop(point)
            point = b if a not in links else a
        if len(order)<3:
            raise ValueError("Degenerate section")
        paths.append(p[first[order]])
        if len(paths)>65:
            raise ValueError("More than 64 passages")
    return paths


def area2d(loop):
    x,y = loop.T
    return .5*abs(x@np.roll(y,1)-y@np.roll(x,1))


def circle(loop,tol):
    if len(loop)<12:
        raise ValueError("Insufficient circular samples")
    mean = loop.mean(axis=0)
    x,y = (loop-mean).T
    sol,_,rank,_ = np.linalg.lstsq(np.c_[2*x,2*y,np.ones_like(x)],x*x+y*y,rcond=None)
    if rank!=3:
        raise ValueError("Collinear section")
    center = mean+sol[:2]
    r = np.linalg.norm(loop-center,axis=1).mean()
    angles = np.sort(np.arctan2(*(loop-center).T[::-1]))
    gaps = np.diff(np.append(angles,angles[0]+2*math.pi))
    midpoints = (loop+np.roll(loop,-1,axis=0))/2
    deviation = abs(np.linalg.norm(np.vstack((loop,midpoints))-center,axis=1)-r)
    if r<4*tol or gaps.max()>.58 or deviation.max()>min(tol,.02*r):
        raise ValueError("Contour is not a resolved circle")
    return center,r


def rectangle(loop,tol):
    hull = loop[ConvexHull(loop).vertices]
    edges = hull-np.roll(hull,1,axis=0)
    longest = np.argsort(np.linalg.norm(edges,axis=1))[-16:]
    best = None
    for edge in edges[longest]:
        x = edge/np.linalg.norm(edge)
        axes = np.array([x,[-x[1],x[0]]])
        uv = loop@axes.T
        size = np.ptp(uv,axis=0)
        if best is None or size.prod()<best[0]:
            best = (size.prod(),axes,size,(uv.max(0)+uv.min(0))/2@axes)
    _,axes,size,center = best
    if size[1]>size[0]:
        axes = np.array([axes[1],-axes[0]])
        size = size[::-1]
    check = np.vstack((loop,(loop+np.roll(loop,-1,axis=0))/2))
    error = np.max(abs((check-center)@axes.T)-size/2,axis=1)
    if min(size)<8*tol or abs(error).max()>tol:
        raise ValueError("Outer contour has unmodelled details")
    return center,size,axes


def profile(loops,tol):
    loops.sort(key=area2d,reverse=True)
    outer, *inside = loops
    bores = [circle(loop,tol) for loop in inside]
    try:
        center,r = circle(outer,tol)
        return "disc",center,np.array([2*r]),np.eye(2),bores
    except ValueError:
        center,size,axes = rectangle(outer,tol)
        return "plate",center,size,axes,bores


def validate_profile(model):
    dims = model["dimensions"]
    if model["kind"] == "loft":
        for key, value in dims.items():
            low = -100000 if key.endswith(("_x","_y")) else .01
            if not math.isfinite(value) or not low <= value <= 100000:
                raise ValueError("Check loft diameters, offsets and height.")
        return None  # The volume of a loft is measured by the CAD kernel.
    if not all(type(v) in (float,int) and math.isfinite(v) and .01<=v<=100000 for v in dims.values()):
        raise ValueError("Dimensions must be finite values from 0.01 to 100000 mm.")
    centered = []
    for hole in model["holes"]:
        p = np.array(hole["xy_mm"])
        r = dims[hole["id"]]/2
        if model["kind"]=="disc":
            land = dims["diameter"]/2 - np.linalg.norm(p) - r
        else:
            land = np.min(np.array([dims["width"],dims["depth"]])/2-abs(p))-r
        if land<.01:
            raise ValueError("A hole reaches the outer boundary.")
        if any(np.linalg.norm(p-q)<r+s+.01 for q,s in centered):
            raise ValueError("Two holes touch or overlap.")
        centered.append((p,r))
    area = (math.pi*(dims["diameter"]/2)**2 if model["kind"]=="disc"
            else dims["width"]*dims["depth"])
    return (area-sum(math.pi*r*r for p,r in centered))*dims["height"]


def residual(local,model,rings=None):
    """Boundary discrepancy at all original vertices and triangle centroids."""
    dims = model["dimensions"]
    peak = 0.
    if model["kind"] == "loft":
        xy_centers = (np.array([r["center"] for r in rings])-model["base_mm"])@np.array(model["axes"][:2]).T
        curve = CubicSpline(np.linspace(0,dims["height"],len(rings)),
                            np.column_stack((xy_centers,[r["radius"] for r in rings])))
    for start in range(0,len(local),65536):
        tri = local[start:start+65536]
        points = np.vstack((tri.reshape(-1,3),tri.mean(axis=1)))
        xy = points[:,:2]
        if model["kind"] == "loft":
            profiles = curve(np.clip(points[:,2],0,dims["height"]))
            side = np.linalg.norm(xy-profiles[:,:2],axis=1)-profiles[:,2]
        elif model["kind"]=="plate":
            side = (abs(xy)-np.array([dims["width"],dims["depth"]])/2).max(1)
        else:
            side = np.hypot(*xy.T)-dims["diameter"]/2
        for hole in model["holes"]:
            side = np.maximum(side,dims[hole["id"]]/2-np.hypot(*(xy-hole["xy_mm"]).T))
        cap = abs(points[:,2]-dims["height"]/2)-dims["height"]/2
        # Width/depth and height checks are independent in the corner bands.
        peak = max(peak,float(abs(np.maximum(side,cap)).max()))
    return peak


def refine_step(model,info,tol):
    """Keep analytical dimensions when each inferred feature has a matching face."""
    axes = np.array(model["axes"])
    base = np.array(model["base_mm"])
    d = model["dimensions"]
    disc = model["kind"] == "disc"
    dims = ["height"] if disc else ["width","depth","height"]
    planes = info.get("planes", [])
    if len(planes) != 2*len(dims):
        raise ValueError("Additional planar features in the STEP solid")
    for key in dims:
        normal = axes[["width","depth","height"].index(key)]
        ends = sorted(float((p["point"]-base)@normal) for p in planes
                      if abs(normal@p["axis"]) > .9999999)
        if len(ends)!=2 or abs(ends[1]-ends[0]-d[key])>2*tol:
            raise ValueError("No matching pair of parallel planes")
        d[key] = ends[1]-ends[0]
        base += normal*(ends[0] if key=="height" else sum(ends)/2)
    remaining = list(info.get("cylinders", []))
    for feature in ([dict(id="diameter",xy_mm=[0,0])] if disc else [])+model["holes"]:
        key = feature["id"]
        for i,cyl in enumerate(remaining):
            center = np.array(cyl["center"])
            xy = axes[:2]@(center-base)
            if (abs(axes[2]@cyl["axis"])>.9999999 and abs(cyl["radius"]*2-d[key])<=2*tol
                    and np.linalg.norm(xy-feature["xy_mm"])<=tol):
                d[key] = 2*cyl["radius"]
                if key=="diameter":
                    base += xy@axes[:2]
                else:
                    feature["xy_mm"] = xy.tolist()
                remaining.pop(i)
                break
        else:
            raise ValueError("No matching cylindrical STEP face")
    if remaining:
        raise ValueError("Additional cylindrical features in the STEP solid")
    model["base_mm"] = base.tolist()


def fit_axis(mesh,origin,axis,tol,info):
    for plane in info.get("planes", []):
        if abs(axis@plane["axis"])>.9999999:
            axis = np.array(plane["axis"])
            break
    axes = basis(axis)
    tri = (mesh-origin)@axes.T
    z = tri[:,:,2]
    zmin,zmax = z.min(),z.max()
    h = float(zmax-zmin)
    if h < tol*6:
        raise ValueError("Thickness is too small for this tolerance")
    fits = [profile(section(tri,zmin+fraction*h),tol) for fraction in LEVELS]
    family,center,size,orient,holes = fits[2]
    # Require consistent contours and one-to-one feature correspondence.
    centers,sizes,matches = [],[],[]
    for kind,pos,wh,_,others in fits:
        if kind!=family or len(others)!=len(holes):
            raise ValueError("Section topology changes through the part")
        centers.append(pos)
        sizes.append(wh)
        if holes:
            distances = [[np.linalg.norm(a-b)+abs(r-s) for b,s in others] for a,r in holes]
            _,indices = linear_sum_assignment(distances)
            if np.max(np.array(distances)[np.arange(len(holes)),indices])>2*tol:
                raise ValueError("Hole position or diameter varies through the part")
            matches.append([[*others[i][0],others[i][1]] for i in indices])
    center = np.median(centers,axis=0)
    size = np.median(sizes,axis=0)
    if family=="plate" and np.dot(canonical(orient[0]@axes[:2]),orient[0]@axes[:2])<0:
        orient = -orient
    base = origin + np.r_[center,zmin]@axes
    axes[:2] = orient@axes[:2]
    dims = dict(height=h)
    if family=="plate":
        dims.update(width=float(size[0]),depth=float(size[1]))
    else:
        dims.update(diameter=float(size[0]))
    model = dict(kind=family,base_mm=base.tolist(),axes=axes.tolist(),dimensions=dims,holes=[])
    if matches:
        coords = np.median(matches,axis=0)
        coords[:,:2] = (coords[:,:2]-center)@orient.T
        for n,(x,y,r) in enumerate(sorted(coords.tolist(),key=lambda row:(-round(row[2],4),row[0],row[1])),1):
            key = f"hole_{n:02}"
            model["holes"].append(dict(id=key,xy_mm=[x,y]))
            dims[key] = 2*r
    if "surfaces" in info:
        refine_step(model,info,tol)
        base = np.array(model["base_mm"])
    calculated = validate_profile(model)
    discrepancy = abs(info["volume_mm3"]/calculated-1)*100
    if discrepancy>1:
        raise ValueError("Volume mismatch exceeds 1%")
    peak = residual((mesh-base)@axes.T,model)
    if peak>tol:
        raise ValueError("Source surface has detail beyond the fitting tolerance")
    model.update(volume_error_pct=discrepancy,peak_error_mm=peak,sections=len(LEVELS))
    return model


def loft_candidate(sections, tol):
    rings = sections["rings"]
    if max(r["deviation"] for r in rings) > tol:
        return None
    base = np.array(rings[0]["center"])
    axes = np.array(sections["axes"])
    dims = {"height":round(sections["height"], 6)}
    for name,i in [("lower",0),("middle",len(rings)//2),("upper",-1)]:
        ring = rings[i]
        dims[name+"_diameter"] = round(ring["radius"]*2, 6)
        if i:
            x,y = axes[:2]@(ring["center"]-base)
            dims[name+"_x"] = round(float(x), 6)
            dims[name+"_y"] = round(float(y), 6)
    return dict(kind="loft", base_mm=base.tolist(), axes=axes.tolist(), dimensions=dims,
                holes=[], sections=len(rings), source_rings=rings)


def mesh_loft(mesh, origin, axis, tol):
    """Require two circular planar ends and 15 complete intermediate rings."""
    axes = basis(axis)
    tri = (mesh-origin)@axes.T
    z = tri[:,:,2]
    bottom, top = float(z.min()), float(z.max())
    if top-bottom < 6*tol:
        return None
    # Reject axes without a substantial planar cap at both extremes before
    # intersecting the full mesh. Interior triangulation vertices are ignored.
    ends = {}
    for i, level in [(0,bottom),(16,top)]:
        cap = tri[np.all(abs(z-level)<tol*.1, axis=1),:,:2].reshape(-1,2)
        if len(cap)<12:
            return None
        ends[i] = cap[ConvexHull(cap).vertices]
        circle(ends[i],tol)
    rings = []
    for i,level in enumerate(np.linspace(bottom,top,17)):
        if i in ends:
            loop = ends[i]
        else:
            loops = section(tri,level)
            if len(loops)!=1:
                return None
            loop = loops[0]
        pos,radius = circle(loop,tol)
        center = origin+np.r_[pos,level]@axes
        error = abs(np.linalg.norm(loop-pos,axis=1)-radius).max()
        rings.append(dict(center=center.tolist(),radius=float(radius),deviation=float(error)))
    return loft_candidate(dict(height=top-bottom,axes=axes.tolist(),rings=rings),tol)


def recognise(mesh,info,tol=.08):
    if not math.isfinite(tol) or not .005<=tol<=.5:
        raise ValueError("Choose a tolerance from 0.005 to 0.5 mm")
    flat = mesh.reshape(-1,3)
    low,high = flat.min(0).astype(float),flat.max(0).astype(float)
    origin = (low+high)/2
    axes = plane_axes(mesh)
    result = dict(size_mm=(high-low).tolist(),center_mm=origin.tolist(),triangles=len(mesh),
                  tolerance_mm=tol,axis_candidates=len(axes),status="inspect",model=None)
    if not info["closed"] or info["components"]!=1:
        result["reason"]="Reconstruction needs one closed, connected mesh."
        return result
    if info.get("loft"):
        candidate = loft_candidate(info["loft"], tol)
        if candidate:
            return dict(result, status="ready",model=candidate)
    if info.get("unsupported_surfaces"):
        result["reason"]="The curved faces do not match a supported profile. The original surfaces are retained."
        return result
    rejected = Counter()
    for axis in axes:
        try:
            model = fit_axis(mesh,origin,axis,tol,info)
            result.update(status="ready",model=model)
            return result
        except (ValueError,QhullError,np.linalg.LinAlgError) as error:
            rejected[type(error).__name__ if isinstance(error,QhullError) else str(error)]+=1
    if "surfaces" not in info:
        for axis in axes[:3]:
            try:
                candidate = mesh_loft(mesh,origin,axis,tol)
                if candidate:
                    return dict(result,status="ready",model=candidate)
            except (ValueError,QhullError,np.linalg.LinAlgError):
                continue
    result["reason"]="No supported plate, disc or circular loft passed all checks. "+next(iter(rejected),"No reliable section.")
    result["diagnostics"]=dict(rejected)
    return result

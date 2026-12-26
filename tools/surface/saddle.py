"""Fit one round boss standing on a barrel. Measure solid or annular ends."""
import numpy as np
from scipy.optimize import minimize_scalar
from scipy.spatial import ConvexHull, QhullError
from recognise import area2d, basis, circle, section


def rim_bore(uv,tri,center,r,area,tol):
    """Only accept a closed, coaxial inner contour with matching annular area."""
    edges = np.sort(tri[:,[[0,1],[1,2],[2,0]]].reshape(-1,2),axis=1)
    pairs,counts = np.unique(edges,axis=0,return_counts=True)
    boundary = pairs[counts==1]
    ids,degree = np.unique(boundary,return_counts=True)
    if not len(ids) or (degree!=2).any() or (counts>2).any():
        raise ValueError('Broken end face.')
    radial = np.linalg.norm(uv[ids]-center,axis=1)
    inner = uv[ids[radial<r-2*tol]]
    if not len(inner):
        if abs(area/(np.pi*r*r)-1)<.02:
            return 0.
        raise ValueError('Incomplete disk.')
    order = np.argsort(np.arctan2(*(inner-center).T[::-1]))
    axis,bore = circle(inner[order],tol)
    if (np.linalg.norm(axis-center)>tol or r-bore<3*tol or
            abs(area/(np.pi*(r*r-bore*bore))-1)>.025):
        raise ValueError('Incomplete or eccentric annulus.')
    return float(bore)


def blocked(tri,low,high):
    """Does the scan cross the centre line anywhere inside the proposed bore?"""
    # Intersect the local Z axis with the triangles using signed projected areas.
    a,b,c = tri.transpose(1,0,2)
    def cross(p,q):
        return p[:,0]*q[:,1]-p[:,1]*q[:,0]
    weights = np.array([cross(b,c),cross(c,a),cross(a,b)])
    area = weights.sum(axis=0)
    hit = (abs(area)>1e-12) & ((weights*area)>=0).all(axis=0)
    depths = np.sum(tri[hit,:,2]*weights[:,hit].T,axis=1)/area[hit]
    return np.any((depths>low)&(depths<high))


def passages(local,f,run,branch,offset,length,height,main,stem,r,tol):
    """Check full sections in each port and the inside intersection of a tee."""
    if not run:
        return not branch
    if branch and branch>=run-2*tol:
        return False

    def annulus(tri,z,outer,inner):
        loops = section(tri,z)
        if len(loops)!=2:
            return False
        for loop,expected in zip(sorted(loops,key=area2d),(inner,outer)):
            center,radius = circle(loop,1.5*tol)
            if np.linalg.norm(center)>tol or abs(radius-expected)>tol:
                return False
        return True

    try:
        # Planes cut through the walls, independently of the three end faces.
        axial = local[:,[1,2,0]][f]
        if blocked(axial,-offset,length-offset):
            return False
        for end in (-offset,length-offset):
            if not annulus(axial,(end+np.sign(end)*(stem+r))*.5,main,run):
                return False
        if not branch:
            return True
        radial = local[f]
        if blocked(radial,0,height) or not annulus(radial,(height+main+r)*.5,stem,branch):
            return False
    except (ValueError,np.linalg.LinAlgError):
        return False
    # Blind drillings can share exactly the same annular rims. Require evidence
    # around the internal saddle where the two bore walls actually meet.
    x,y,z = local.T
    seam = (z>0)&(abs(np.hypot(y,z)-run)<tol)&(abs(np.hypot(x,y)-branch)<tol)
    angles = np.sort(np.arctan2(y[seam],x[seam]))
    return len(angles)>=12 and np.diff(np.r_[angles,angles[0]+2*np.pi]).max()<.65


def caps(v,f,axes,tol):
    seen = []
    for axis in axes:
        frame = basis(axis)
        x,y,z = (v@frame.T).T
        for sign in (-1,1):
            h = sign*z
            # Allow noise on both extremes of the same plane.
            mask = h>h.max()-1.6*tol
            if mask.sum()<16:
                continue
            try:
                uv = np.column_stack((x[mask],y[mask]))
                loop = uv[ConvexHull(uv).vertices]
                center,r = circle(loop,tol)
            except (ValueError,QhullError,np.linalg.LinAlgError):
                continue
            tri = f[mask[f].all(1)]
            if not len(tri):
                continue
            a,b,c = v[tri].transpose(1,0,2)
            area = np.sum(abs(np.cross(b-a,c-a)@frame[2]))*.5
            try:
                bore = rim_bore(np.column_stack((x,y)),tri,center,r,area,tol)
            except (ValueError,np.linalg.LinAlgError):
                continue
            point = np.r_[center,np.median(z[mask])]@frame
            if any(np.linalg.norm(point-p)<tol for p in seen):
                continue
            seen.append(point)
            # Refit the cap plane across the rim, independent of the seed face.
            samples = v[mask]
            normal = np.linalg.eigh(np.cov(samples.T))[1][:,0]
            yield normal if normal@(sign*frame[2])>0 else -normal, point, r, bore


def rolling_radius(points,main,stem,tol):
    """Distance to the locus of rolling-ball centres on two offset cylinders."""
    x,y,z = points.T
    gap = np.minimum(np.hypot(x,y)-stem, np.hypot(y,z)-main)
    active = (z>0)&(gap>tol*.55)
    if active.sum()<30:
        return None
    theta = np.arctan2(y[active],x[active])
    if len(np.unique(np.floor(theta*6/np.pi)))<9:
        return None
    x,y,z = x[active],y[active],z[active]
    def residual(r):
        angle = theta.copy()
        for _ in range(5):
            u,v = (stem+r)*np.cos(angle),(stem+r)*np.sin(angle)
            w = np.sqrt((main+r)**2-v*v)
            slope = -u*v/w
            angle += (-(x-u)*v+(y-v)*u+(z-w)*slope)/((stem+r)**2+slope*slope)
        return np.sqrt((x-u)**2+(y-v)**2+(z-w)**2)-r
    result = minimize_scalar(lambda r: np.mean(np.hypot(residual(r),tol)),
                             method='bounded',bounds=(tol,stem*.8))
    if (result.x<tol*3 or np.percentile(abs(residual(result.x)),95)>tol or
            np.median(abs(residual(result.x)))>.35*np.median(gap[active])):
        return None
    return float(result.x)


def infer_joint(v,f,axes,tol):
    ends = list(caps(v,f,axes,tol))
    if len(ends)!=3:
        return None
    for i,(axis,left,ra,ia) in enumerate(ends):
        other,right,rb,ib = ends[(i+1)%3]
        up,top,stem,branch = ends[(i+2)%3]
        if abs(ia-ib)>tol:
            continue
        run = (ia+ib)/2
        main = (ra+rb)/2
        if abs(ra-rb)>tol or stem>=.9*main or abs(axis@up)>.005:
            continue
        length = np.linalg.norm(right-left)
        if length<2*stem or abs((right-left)@up)>tol:
            continue
        x = (right-left)/length
        if axis@x>-.99999 or other@x<.99999 or abs(x@up)>.005:
            continue
        y = np.cross(up,x)
        y /= np.linalg.norm(y)
        frame = np.array([x,y,np.cross(x,y)])
        offset = (top-left)@x
        origin = left+offset*x
        height = (top-left)@frame[2]
        if abs((top-left)@y)>tol or height<main+tol:
            continue
        local = (v-origin)@frame.T
        r = rolling_radius(local,main,stem,tol)
        if r is None or min(offset,length-offset)<stem+r or height<main+r:
            continue
        if not passages(local,f,run,branch,offset,length,height,main,stem,r,tol):
            continue
        title = 'Pipe tee' if branch else 'Hollow barrel and boss' if run else 'Barrel and boss'
        return dict(kind='joint',title=title,origin=origin.tolist(),axes=frame.tolist(),
                    runBore=2*run,branchBore=2*branch,
                    heights=[],features=[],barrel=2*main,stem=2*stem,length=float(length),
                    offset=float(offset),height=float(height),radius=r)
    return None

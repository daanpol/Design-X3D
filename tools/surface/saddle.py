"""Fit one round boss standing on a barrel. Require three measured circular caps."""
import numpy as np
from scipy.optimize import minimize_scalar
from scipy.spatial import ConvexHull, QhullError
from recognise import basis, circle


def caps(v,f,axes,tol):
    seen = []
    for axis in axes:
        frame = basis(axis)
        x,y,z = (v@frame.T).T
        for sign in (-1,1):
            h = sign*z
            mask = h>h.max()-tol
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
            if abs(area/(np.pi*r*r)-1)<.02:
                point = np.r_[center,np.median(z[mask])]@frame
                if any(np.linalg.norm(point-p)<tol for p in seen):
                    continue
                seen.append(point)
                # Refit the cap plane across the rim, independent of the seed face.
                samples = v[mask]
                normal = np.linalg.eigh(np.cov(samples.T))[1][:,0]
                yield normal if normal@(sign*frame[2])>0 else -normal, point, r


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
    for i,(axis,left,ra) in enumerate(ends):
        other,right,rb = ends[(i+1)%3]
        up,top,stem = ends[(i+2)%3]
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
        return dict(kind='joint',title='Barrel and boss',origin=origin.tolist(),axes=frame.tolist(),
                    heights=[],features=[],barrel=2*main,stem=2*stem,length=float(length),
                    offset=float(offset),height=float(height),radius=r)
    return None

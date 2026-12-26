"""Estimate tangent rounds and equal-leg bevels in a plane normal to an edge."""
import numpy as np
from scipy.optimize import minimize_scalar
from scipy.spatial import ConvexHull
from recognise import section


def treatment(offsets,tol,limit):
    # x and y measure inwards from the two nominal faces. A bevel lies on
    # x+y=d. A round lies on a quarter circle with centre (r,r).
    points = np.asarray(offsets)
    x,y = points.T
    valid = (points.min(1)>-tol)&(points.max(1)<=limit*1.6)
    x,y = x[valid],y[valid]
    if len(x)<3 or np.min(x+y)<tol*2 or np.min(x+y)>limit:
        return None
    def loss(r,rounding):
        if rounding:
            delta = np.hypot(np.maximum(r-x,0),np.maximum(r-y,0))-r
        else:
            delta = np.maximum.reduce([-x,-y,(r-x-y)/np.sqrt(2)])
        return np.mean(delta**2)
    fits = [minimize_scalar(loss,args=(flag,),bounds=(tol,limit),method='bounded')
            for flag in (False,True)]
    rounded = fits[1].fun<fits[0].fun
    fit = fits[int(rounded)]
    if fit.x<tol*3 or fit.x>=limit*.999 or fit.fun**.5>tol*.7 or fits[int(not rounded)].fun<fit.fun*2:
        return None
    # A single diagonal triangle cannot establish a circular blend.
    if rounded and np.sum((x>.025*fit.x)&(y>.025*fit.x))<3:
        return None
    return dict(type='fillet' if rounded else 'chamfer',size=float(fit.x))


def rotation(angle):
    a = np.radians(angle)
    return np.array([[np.cos(a),np.sin(a)],[-np.sin(a),np.cos(a)]])


def corner_profile(loop,tol):
    hull = loop[ConvexHull(loop).vertices]
    edges = hull-np.roll(hull,1,axis=0)
    lengths = np.linalg.norm(edges,axis=1)
    best = None
    for i in np.argsort(lengths)[-12:]:
        rot = rotation(np.degrees(np.arctan2(*edges[i,::-1])))
        p = loop@rot.T
        size = np.ptp(p,axis=0)
        if best is None or size.prod()<best[0]:
            best = (size.prod(),rot,size,(p.max(0)+p.min(0))/2@rot)
    _,rot,size,center = best
    if min(size)<10*tol:
        raise ValueError('Small profile')
    if size[1]>size[0]:
        rot = np.array([rot[1],-rot[0]])
        size = size[::-1]
    angle = float(np.degrees(np.arctan2(*rot[0,::-1]))%180)
    if angle>179.99:
        angle = 0.
    p = (loop-center)@rotation(angle).T
    p = np.vstack([p,(p+np.roll(p,1,axis=0))/2])
    corners = []
    for side in ((1,1),(1,-1),(-1,-1),(-1,1)):
        mask = (p*np.array(side)>=0).all(1)
        pts = size/2-abs(p[mask])
        if not len(pts):
            raise ValueError('Insufficient corner samples.')
        if np.max(pts.min(1))<=tol:
            continue
        fit = treatment(pts,tol,min(size)*.46)
        if not fit:
            raise ValueError('Not a rounded or chamfered rectangle.')
        corners.append(dict(**fit,side=list(side)))
    if not corners:
        raise ValueError('No supported corners.')
    return dict(form='rectangle',xy=center,dims=size,angle=angle,corners=corners)


def rim_features(tri,features,stations,origin,tol):
    """Probe the diameter or two opposing widths from the ends toward the straight wall."""
    finishes = []
    def add(fit,idx,**args):
        finishes.append(dict(**fit,idx=idx,**args))
    for idx,f in enumerate(features):
        for corner in f.pop('corners',[]):
            add(corner,idx)
    # Share each cut between every bore and the perimeter.
    for index in (0,-1):
        end = stations[index]
        depth = abs(stations[1 if index==0 else -2]-end)
        todo = [(i,f) for i,f in enumerate(features) if
                (f['start']==0 if index==0 else f['end']==len(stations)-1)]
        samples = {i:[] for i,f in todo}
        if depth<8*tol:
            continue
        for t in np.geomspace(.002,.46,24):
            try:
                loops = section(tri,end+depth*t*(1 if index==0 else -1))
            except ValueError:
                continue
            for i,f in todo:
                if f['cut'] and f['form']!='circle':
                    continue
                xy = np.array(f['xy']) + origin
                rot = rotation(f['angle'])
                half = np.repeat(f['dims'][0]/2,2) if f['form']=='circle' else np.array(f['dims'])/2
                for loop in loops:
                    p = (loop-xy)@rot.T
                    if np.max(abs(p.min(0)+p.max(0)))>4*tol:
                        continue
                    if f['form']=='circle':
                        radii = np.linalg.norm(p,axis=1)
                        if np.ptp(radii)>3*tol:
                            continue
                        delta = half-np.median(radii)
                    else:
                        delta = half-np.ptp(p,axis=0)/2
                    gap = float(delta.mean())*(-1 if f['cut'] else 1)
                    if np.ptp(delta)<2*tol and -tol<gap<min(depth*.48,min(half)*.6):
                        samples[i].append([gap,t*depth])
                        break
        for i,f in todo:
            pts = samples[i]
            if len(pts)<14 or pts[0][0]<tol*2 or abs(pts[-1][0])>tol:
                continue
            fit = treatment(pts,tol,min(depth*.47,min(f['dims'])*.29))
            if fit:
                add(fit,i,end=index)
    # A common nominal edge dimension should be editable as one operation.
    groups = []
    for item in finishes:
        for group in groups:
            if (group['type']==item['type'] and abs(group['size']-item['size'])<tol*.65
                    and group['targets'][0].get('end')==item.get('end')
                    and group['targets'][0]['idx']==item['idx']):
                group['targets'].append(item)
                break
        else:
            groups.append(dict(type=item['type'],size=item['size'],targets=[item]))
    return groups

def highlights(plan,mesh):
    """Triangle ranges on the reopened CAD, using the nominal zone of each blend."""
    points,triangles = mesh
    coords = (points-plan['origin'])@np.array(plan['axes']).T
    centers = coords[triangles].mean(axis=1)
    def val(k):
        return plan['fields'][k]['value']
    z = np.cumsum([0]+[val(k) for k in plan['layers']])
    for finish in plan['finishes']:
        group = next(g for g in plan['groups'] if g['keys']==[finish['key']])
        size = val(finish['key'])
        selected = np.zeros(len(centers),bool)
        for t in finish['targets']:
            f = plan['features'][t['idx']]
            pos = [val(f[k]) if k in f else 0. for k in ('X','Y')]
            xy = (centers[:,:2]-pos)@rotation(f['angle']).T
            lower,upper = z[f['start']],z[f['end']]
            if 'side' in t:
                half = np.array([val(f['w']),val(f['l'])])/2
                inside = half-xy*t['side']
                selected |= ((centers[:,2]>lower+.0001)&(centers[:,2]<upper-.0001)
                            &(inside< size+.0001).all(1)&(inside>.00001).all(1))
            else:
                gap = upper-centers[:,2] if t['end']==-1 else centers[:,2]-lower
                if f['form']=='circle':
                    inset = (val(f['d'])/2-np.linalg.norm(xy,axis=1))*(-1 if f['cut'] else 1)
                else:
                    inset = (np.array([val(f['w']),val(f['l'])])/2-abs(xy)).min(1)
                    for other in plan['finishes']:
                        for corner in other['targets']:
                            if 'side' in corner and corner['idx']==t['idx']:
                                half = np.array([val(f['w']),val(f['l'])])/2
                                r = val(other['key'])
                                d = half-xy*corner['side']
                                if other['type']=='fillet':
                                    inset = np.minimum(inset,r-np.linalg.norm(np.maximum(r-d,0),axis=1))
                                else:
                                    inset = np.minimum(inset,(d.sum(1)-r)/np.sqrt(2))
                selected |= (gap>.0001)&(gap<size+.0001)&(inset>-.01)&(inset<size+.01)
        runs = np.flatnonzero(np.diff(np.r_[False,selected,False])).reshape(-1,2)
        group['ranges'] = runs.tolist()

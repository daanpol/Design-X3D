"""Deterministic, local review of analytic patches on a cleaned triangle mesh."""
import base64
import numpy as np
from scipy.optimize import least_squares
from scipy.spatial import cKDTree
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from recognise import basis, canonical


def norms(p):
    return np.linalg.norm(p,axis=1)


def component(f, ids, area):
    # Reject isolated votes and disconnected portions of the same infinite surface.
    nodes,tri = np.unique(f[ids],return_inverse=True)
    a,b,c = tri.reshape(-1,3).T
    edges = np.r_[a,b],np.r_[b,c]
    graph = coo_matrix((np.ones(len(a)*2),edges),shape=(len(nodes),)*2)
    _,labels = connected_components(graph,directed=False)
    score = np.bincount(labels[a],weights=area[ids])
    return ids[labels[a]==score.argmax()]


def radial(p,o,z):
    d = p-o
    return d-(d@z)[:,None]*z


def cylinder_points(p,n,o,z,r,t):
    v = radial(p,o,z)
    return (abs(norms(v)-r)<t)&(abs(np.sum(v*n,1))>.89*r)&(abs(n@z)<.26)


def proposals(p,n,span,tol,rng):
    # Use both nearby and independent pairs of surface normals for small and large patches.
    a,b = rng.integers(len(p),size=(2,65000))
    near = cKDTree(p)
    targets = p[a[:24000]]+rng.normal(0,.045*span,(24000,3))
    b[:len(targets)] = near.query(targets)[1]
    u,v = n[a],n[b]
    det = np.cross(u,v)
    choose = norms(det)>.54
    axis = det[choose]/norms(det[choose])[:,None]
    p1,p2 = p[a[choose]],p[b[choose]]
    u,v = u[choose],v[choose]
    r = np.sum((p1-p2)*(u-v),1)/norms(u-v)**2
    err = norms(np.cross(p1-p2-r[:,None]*(u-v),axis))
    take = np.flatnonzero((err<4*tol)&(abs(r)>.012*span)&(abs(r)<.43*span))
    take = rng.permutation(take)[:2400]
    for i in take:
        yield p1[i]-u[i]*r[i],axis[i],abs(r[i])


def refine(p,o,z,r,tol):
    # Keep the axis free. Endpoints are limited to the supported axial band later.
    o = o+z*np.median((p-o)@z)
    frame = basis(z)
    def pose(k):
        d = z+k[2:4]@frame[:2]
        return o+k[:2]@frame[:2],canonical(d/np.linalg.norm(d)),k[4]
    def err(k):
        c,axis,radius = pose(k)
        return norms(radial(p,c,axis))-radius
    return pose(least_squares(err,[0,0,0,0,r],loss='soft_l1',f_scale=tol*.35,max_nfev=18).x)


def cylinders(v,f,p,n,area,used,span,tol,rng):
    sample = rng.choice(len(p),size=30000,p=area/area.sum())
    q,m = p[sample],n[sample]
    # Rescore against unclaimed triangles after each acceptance.
    candidates = []
    for o,z,r in proposals(q,m,span,tol,rng):
        hits = np.flatnonzero(cylinder_points(q[:4500],m[:4500],o,z,r,tol*2.7))
        if len(hits)>=22:
            candidates.append((hits,o,z,r))
    count = 0
    attempted = np.zeros(4500,bool)
    for _ in range(65):
        if not candidates or count>=14:
            return
        free = ~(attempted|used[sample[:4500]])
        scores = [free[item[0]].sum() for item in candidates]
        best = int(np.argmax(scores))
        if scores[best]<24:
            return
        hits,o,z,r = candidates.pop(best)
        attempted[hits] = True
        for width in (2.7,1.3,1):
            ids = np.flatnonzero(cylinder_points(q,m,o,z,r,tol*width)&~used[sample])
            if len(ids)<100:
                break
            o,z,r = refine(q[ids[:2200]],o,z,r,tol)
        if len(ids)<100 or not .012*span<r<.43*span:
            continue
        ids = np.flatnonzero(cylinder_points(p,n,o,z,r,tol)&~used)
        if len(ids)<65:
            continue
        ids = component(f,ids,area)
        if len(ids)<65 or area[ids].sum()<.004*area.sum():
            continue
        # Refit on a single connected band so coaxial neighbours cannot drag the axis.
        for _ in range(3):
            o,z,r = refine(p[ids[::max(1,len(ids)//2200)]],o,z,r,tol*.65)
            near = np.flatnonzero(cylinder_points(p,n,o,z,r,tol)&~used)
            if not len(near):
                ids = near
                break
            ids = component(f,near,area)
        if len(ids)<65 or not .012*span<r<.43*span or area[ids].sum()<.004*area.sum():
            continue
        axes = basis(z)
        x,y,h = ((p[ids]-o)@axes.T).T
        a,b = np.percentile(h,[.5,99.5])
        theta = np.sort(np.arctan2(y,x))
        gaps = np.diff(np.r_[theta,theta[0]+2*np.pi])
        sweep = 2*np.pi-gaps.max()
        if sweep<2.1 or b-a<.014*span or area[ids].sum()<.30*r*sweep*(b-a):
            continue
        start = theta[(gaps.argmax()+1)%len(theta)]
        direction = np.cos(start)*axes[0]+np.sin(start)*axes[1]
        rotation = np.array([direction,np.cross(z,direction),z])
        used[ids] = True
        count += 1
        yield ids,dict(form='surface',origin=(o+a*z).tolist(),axes=rotation.tolist(),
                       diameter=float(2*r),height=float(b-a),arc=float(np.degrees(sweep)))


def planes(v,f,p,n,area,used,span,tol,rng):
    sample = rng.choice(len(p),size=15000,p=area/area.sum())
    q,m = p[sample],n[sample]
    candidates = []
    for i in range(1300):
        hits = np.flatnonzero((abs(m[:5000]@m[i])>.984)&(abs((q[:5000]-q[i])@m[i])<tol*1.4))
        if len(hits)>=18:
            candidates.append((hits,q[i],m[i]))
    count = 0
    attempted = np.zeros(5000,bool)
    for _ in range(42):
        if not candidates or count>=10:
            return
        free = ~(attempted|used[sample[:5000]])
        scores = [free[item[0]].sum() for item in candidates]
        best = int(np.argmax(scores))
        if scores[best]<18:
            return
        hits,o,z = candidates.pop(best)
        attempted[hits] = True
        for scale in (1.5,1.15,1):
            pts = q[(abs(m@z)>.982)&(abs((q-o)@z)<tol*scale)&~used[sample]]
            if len(pts)<42:
                break
            o = pts.mean(0)
            z = np.linalg.eigh(np.cov(pts.T))[1][:,0]
        if len(pts)<42:
            continue
        ids = np.flatnonzero((abs(n@z)>.972)&(abs((p-o)@z)<tol)&~used)
        if len(ids)<45:
            continue
        ids = component(f,ids,area)
        if len(ids)<45 or area[ids].sum()<.003*area.sum():
            continue
        pts = p[ids]
        o = np.average(pts,weights=area[ids],axis=0)
        eig,axes = np.linalg.eigh(np.cov(pts.T,aweights=area[ids]))
        z,x = axes[:,0],axes[:,2]
        if z@n[ids].mean(0)<0:
            z = -z
        axes = np.array([x,np.cross(z,x),z])
        u,w,h = ((pts-o)@axes.T).T
        lo,hi = np.percentile([u,w],[.5,99.5],axis=1)
        size = hi-lo
        if min(size)<.017*span or area[ids].sum()<.52*size.prod() or np.std(h)>.5*tol:
            continue
        used[ids] = True
        count += 1
        yield ids,dict(form='plane',origin=(o+lo@axes[:2]).tolist(),axes=axes.tolist(),
                       width=float(size[0]),height=float(size[1]))


def discover(v,f,span):
    tri = v[f]
    p = tri.mean(1)
    n = np.cross(tri[:,1]-tri[:,0],tri[:,2]-tri[:,0])
    area = norms(n)/2
    n /= np.maximum(2*area[:,None],1e-12)
    used = np.zeros(len(f),bool)
    tol = float(np.clip(span*.001,.02,.5))
    rng = np.random.default_rng(42)
    found = list(cylinders(v,f,p,n,area,used,span,tol,rng))
    found.extend(planes(v,f,p,n,area,used,span,tol,rng))
    return found,p,n,area,tol


def saddle_samples(points,normals,run,boss):
    # In a local perpendicular frame, the rolling sphere centre runs along
    # the intersection of two cylinders offset by the trial radius.
    x,y,z = points.T
    theta = np.arctan2(y,x)
    def residual(r):
        angle = theta.copy()
        for _ in range(6):
            a,b = (boss+r)*np.cos(angle),(boss+r)*np.sin(angle)
            c = np.sqrt((run+r)**2-b*b)
            slope = -a*b/c
            angle += (-(x-a)*b+(y-b)*a+(z-c)*slope)/((boss+r)**2+slope*slope)
        d = np.column_stack((a-x,b-y,c-z))
        distance = norms(d)
        return distance-r,np.sum(d*normals,1)/np.maximum(distance,1e-10)
    lo,hi = np.zeros(len(x)),np.full(len(x),.65*boss)
    for _ in range(16):
        mid = (lo+hi)*.5
        inside = residual(mid)[0]>0
        hi[inside],lo[~inside] = mid[inside],mid[~inside]
    return mid,residual(mid),residual


def blends(cylinders,p,n,tol):
    from scipy.optimize import minimize_scalar
    # A local hypothesis only. Never infer a bore or close these two skins.
    for i,(_,a) in enumerate(cylinders):
        for j,(_,b) in enumerate(cylinders):
            R,r = a['diameter']/2,b['diameter']/2
            if r>=.9*R or r*.65<=3*tol or min(a['arc'],b['arc'])<210:
                continue
            x,z = np.array(a['axes'][2]),np.array(b['axes'][2])
            if abs(x@z)>.045:
                continue
            left,base = np.array(a['origin']),np.array(b['origin'])
            u,w = np.linalg.lstsq(np.array([x,-z]).T,base-left,rcond=None)[0]
            o = base+w*z
            # Compare the base of the observed branch with the run, regardless of stem length.
            nearest = abs(w-b['height']/2)-b['height']/2
            if (not 0<u<a['height'] or np.linalg.norm(o-left-u*x)>2*tol or
                    abs(nearest-R)>r):
                continue
            if w>b['height']/2:
                z = -z
            y = np.cross(z,x)
            y /= np.linalg.norm(y)
            axes = np.array([np.cross(y,z),y,z])
            local = (p-o)@axes.T
            h,k,l = local.T
            d1,d2 = np.hypot(h,k)-r,np.hypot(k,l)-R
            ids = np.flatnonzero((d1>.30*tol)&(d2>.30*tol)&(l>0)&(d1+d2<r*.38)&
                                 (h>-u)&(h<a['height']-u))
            if len(ids)<36:
                continue
            mid,(delta,alignment),evaluate = saddle_samples(local[ids],n[ids]@axes.T,R,r)
            valid = (alignment>.93)&(abs(delta)<.05*tol)&(mid>2*tol)
            if valid.sum()<36:
                continue
            def objective(radius):
                error,_ = evaluate(radius)
                return np.mean(np.hypot(error[valid],tol*.22))
            optimum = minimize_scalar(objective,bounds=(2*tol,r*.65),method='bounded')
            radius = float(optimum.x)
            error,alignment = evaluate(radius)
            use = valid&(abs(error)<tol)&(alignment>.92)
            if use.sum()<max(36,.75*valid.sum()) or radius<3*tol:
                continue
            selected = ids[use]
            theta = np.sort(np.arctan2(k[selected],h[selected]))
            gaps = np.diff(np.r_[theta,theta[0]+2*np.pi])
            arc = 360-np.degrees(gaps.max())
            if arc<140 or len(np.unique(np.floor(theta*6/np.pi)))<6:
                continue
            start = theta[(gaps.argmax()+1)%len(theta)]
            yield selected,dict(form='blend',origin=o.tolist(),axes=axes.tolist(),
                radius=radius,run=i,branch=j,start=float(np.degrees(start)),arc=float(arc),
                runRadius=R,branchRadius=r,errors=abs(error[use]))


def review(v,f,span):
    if len(f)<45:
        return None
    found,p,n,area,tol = discover(v,f,span)
    if not found:
        return None
    cylinders = [item for item in found if item[1]['form']=='surface']
    joints = []
    claimed = np.zeros(len(f),bool)
    # Competing supports must not independently claim the same transition.
    for ids,joint in blends(cylinders,p,n,tol):
        if claimed[ids].any():
            continue
        claimed[ids] = True
        joints.append((ids,joint))
        if len(joints)==4:
            break
    if joints and any(claimed[ids].all() for ids,_ in found):
        joints = []
    # The joint supplies a natural display frame. The CAD stays in scanner coordinates.
    frame = None
    if joints:
        joint = joints[0][1]
        rotation = np.array(joint['axes'])
        if np.mean((p-joint['origin'])@rotation[1])<0:
            rotation[:2] *= -1
        frame = dict(rotation=rotation.T.tolist(),translation=joint['origin'])
    all_items = found+joints
    labels = np.zeros(len(f),dtype=np.uint8)
    for k,(ids,feature) in enumerate(all_items,1):
        labels[ids] = k
    for k,(ids,g) in enumerate(all_items,1):
        ids = ids[labels[ids]==k]
        x,y,z = ((p[ids]-g['origin'])@np.array(g['axes']).T).T
        if g['form']=='surface':
            d = abs(np.hypot(x,y)-g['diameter']/2)
            extent = g['height']*np.radians(g['arc'])*g['diameter']/2
        elif g['form']=='plane':
            d = abs(z)
            extent = g['height']*g['width']
        else:
            d = g.pop('errors')
            extent = g['radius']*np.radians(g['arc'])*g['branchRadius']*np.pi/2
        median,p95 = np.percentile(d,[50,95])
        fill = min(1.,area[ids].sum()/extent)
        weak = fill<.4 or median>.38*tol or g.get('arc',360)<160
        strong = fill>=.59 and median<.26*tol and p95<.8*tol and g.get('arc',360)>230
        grade = 'weak' if weak else 'high' if strong and g['form']!='blend' else 'check'
        g.update(grade=grade,skip=grade=='weak',samples=len(ids),area=float(area[ids].sum()),
                 median=float(median),p95=float(p95),fill=float(fill),label=k)
    meta = dict(area=float(area.sum()),coverage=float(area[labels>0].sum()/area.sum()),
                tolerance=tol,labels=base64.b64encode(labels.tobytes()).decode('ascii'),frame=frame)
    from elbow import candidates
    plan = dict(kind='references',title='Feature review',features=[g for _,g in all_items],
                review=meta,heights=[])
    candidates(plan,p,n,area)
    return plan


def selections(plan,payload):
    """Edit a fixed set of candidates. Geometry, frames and evidence stay server-owned."""
    if not isinstance(payload,dict):
        raise ValueError('Expected dimensions and selected patches.')
    include = payload.pop('include',None)
    items = plan['features']
    if (not isinstance(include,list) or not include or len(include)>len(items) or
            any(type(i) is not int or i<1 or i>len(items) for i in include) or
            len(set(include))!=len(include)):
        raise ValueError('Select at least one valid patch.')
    for item in items:
        item['skip'] = item['label'] not in include
    for g in items:
        if g['form'] in ('blend','elbow') and not g['skip']:
            if any(items[g[k]]['skip'] for k in ('run','branch')):
                raise ValueError('The transition needs both supporting cylinders.')
            if any(label in include for label in g.get('replaces',[])):
                raise ValueError('Choose the elbow or its competing cylinders.')

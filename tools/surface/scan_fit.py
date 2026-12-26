"""Infer a compact operation sequence in scanner coordinates. No file-name heuristics."""
import sys
from pathlib import Path
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.optimize import least_squares
from scipy.spatial import QhullError

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'pipeline'))
from recognise import plane_axes, basis, section, area2d, rectangle, circle, canonical
from saddle import infer_joint
from edge_finish import corner_profile, rim_features


def lengths(x):
    return np.linalg.norm(x, axis=-1)


def normals(v, f):
    a,b,c = v[f].transpose(1,0,2)
    cross = np.cross(b-a,c-a)
    weight = lengths(cross)
    return cross / np.maximum(weight[:,None],1e-20), weight


def clean(v, faces):
    """Preserve rims and creases. Remove only tiny islands relative to the main area."""
    _,w = normals(v,faces)
    indices = np.flatnonzero(w > 1e-14)
    _,keep = np.unique(np.sort(faces[indices],axis=1),axis=0,return_index=True)
    f = faces[indices[np.sort(keep)]]
    if not len(f):
        raise ValueError('No usable triangles.')
    def linked(f):
        e = f[:,[[0,1],[1,2],[2,0]]].reshape(-1,2)
        keys = e.min(1)*np.int64(len(v)) + e.max(1)
        ix = keys.argsort()
        match = np.diff(keys[ix])==0
        return e,ix,match
    e,ix,match = linked(f)
    graph = coo_matrix((np.ones(int(match.sum()),dtype=np.uint8),
                        (ix[:-1][match]//3,ix[1:][match]//3)), shape=(len(f),len(f)))
    n,ids = connected_components(graph,directed=False)
    area = np.bincount(ids,weights=normals(v,f)[1])
    small = (np.bincount(ids)<=40) & (area < .00015*area.max())
    f = f[~small[ids]]
    e,ix,match = linked(f)
    normal,_ = normals(v,f)
    fixed = np.zeros(len(v),bool)
    # Vertices touching an edge with other than two incident triangles stay fixed.
    start = np.flatnonzero(np.r_[True,~match])
    fixed[e[ix[start[np.diff(np.r_[start,len(ix)])!=2]]]] = True
    a,b = ix[:-1][match],ix[1:][match]
    crease = (normal[a//3]*normal[b//3]).sum(1)<np.cos(np.radians(22))
    fixed[e[a[crease]]] = True
    adj = coo_matrix((np.ones(len(e)),e.T),shape=(len(v),len(v))).tocsr()
    adj = adj.maximum(adj.T)
    degree = np.maximum(1,adj.sum(axis=1).A)
    q = v.copy()
    span = float(np.ptp(v[f].reshape(-1,3),axis=0).max())
    cap = min(.1,span*.0006)
    if span<.01:
        raise ValueError('Mesh too small for millimetre reconstruction.')
    for factor in [.35,-.36]*3:
        delta = (q-v)+factor*((adj@q)/degree-q)
        delta[fixed] = 0
        q = v+delta/np.maximum(1,lengths(delta)[:,None]/cap)
    for _ in range(6):
        bad = (normals(q,f)[0]*normal).sum(1)<=0
        if not bad.any():
            break
        q[f[bad]] = v[f[bad]]
    else:
        q = v.copy()
    used,indices = np.unique(f,return_inverse=True)
    return q[used],indices.reshape(-1,3),dict(removed=len(faces)-len(f),
        islands=int(small.sum()),components=int(n-small.sum()),movement=float(lengths(q[used]-v[used]).max()),
        protected=int(fixed[used].sum()),span=span)


def write_mesh(path,v,f):
    data = np.zeros(len(f),dtype=[('n','<3f4'),('p','<f4',(3,3)),('attr','<u2')])
    data['n'] = normals(v,f)[0]
    data['p'] = v[f]
    path.write_bytes(bytes(80)+len(f).to_bytes(4,'little')+data.tobytes())


def levels(tri, tol):
    # Parallel material transitions include the bottom of blind holes and counterbores.
    a,b,c = tri.transpose(1,0,2)
    cross = np.cross(b-a,c-a)
    w = lengths(cross)
    mask = abs(cross[:,2])>.975*w
    if mask.sum()<2:
        return []
    z = tri[mask,:,2].mean(1)
    w = w[mask]
    groups = np.split(z.argsort(),np.flatnonzero(np.diff(np.sort(z))>tol*1.6)+1)
    stations = [float(np.average(z[g],weights=w[g])) for g in groups if w[g].sum()>w.sum()*.0006]
    if not 2<=len(stations)<=14 or min(np.diff(stations))<3*tol:
        return []
    if max(stations[0]-tri[:,:,2].min(),tri[:,:,2].max()-stations[-1])>3*tol:
        return []
    return stations


def classify(loop, tol):
    try:
        xy,r = circle(loop,tol)
        return dict(form='circle',xy=xy,dims=np.array([2*r]),angle=0.)
    except ValueError:
        pass
    try:
        xy,size,axes = rectangle(loop,tol)
    except ValueError:
        return corner_profile(loop,tol)
    angle = float(np.degrees(np.arctan2(*axes[0,::-1]))%180)
    return dict(form='rectangle',xy=xy,dims=size,angle=angle)


def same(a,b,tol):
    if a['form']!=b['form'] or lengths(a['xy']-b['xy'])>2*tol:
        return False
    if np.max(abs(a['dims']-b['dims']))>2*tol:
        return False
    if a['form']=='rectangle':
        period = 90 if np.ptp(a['dims'])<2*tol else 180
        return abs((a['angle']-b['angle']+period/2)%period-period/2)*max(a['dims']) < 160*tol
    return True


def layer(tri,z0,z1,tol):
    # Require consensus from multiple cross-sections, including on incomplete scans.
    samples = []
    for t in (.23,.49,.77,.34,.63):
        try:
            loops = sorted(section(tri,z0+(z1-z0)*t),key=area2d,reverse=True)
            shapes = [classify(p,tol) for p in loops]
        except (ValueError,QhullError):
            continue
        if samples:
            row = []
            remaining = shapes.copy()
            for item in samples[0]:
                idx = next((i for i,x in enumerate(remaining) if same(item,x,tol)),None)
                if idx is None:
                    return None
                row.append(remaining.pop(idx))
            if remaining:
                return None
            shapes = row
        samples.append(shapes)
        if len(samples)==3:
            break
    if len(samples)<2:
        return None
    result = samples[0]
    for i,shape in enumerate(result):
        for key in ('dims','xy'):
            shape[key] = np.median([s[i][key] for s in samples],axis=0)
    return result


def stack(tri,axes,origin,stations,tol):
    features = []
    for i,(lo,hi) in enumerate(zip(stations,stations[1:])):
        shapes = layer(tri,lo,hi,tol)
        if not shapes:
            return None
        for j,s in enumerate(shapes):
            previous = next((x for x in features if x['end']==i and x['cut']==bool(j) and same(s,x,tol)),None)
            if previous:
                previous['end'] = i+1
            else:
                features.append(dict(**s,cut=bool(j),start=i,end=i+1))
    if len(features)>40:
        return None
    center = features[0]['xy'].copy()
    for x in features:
        x['xy'] = (x['xy']-center).tolist()
        x['dims'] = x['dims'].tolist()
    finishes = rim_features(tri,features,stations,center,tol)
    base = origin+np.r_[center,stations[0]]@axes
    return dict(kind='stack',title='Section features',origin=base.tolist(),axes=axes.tolist(),
                heights=np.diff(stations).tolist(),features=features,finishes=finishes)


def loft(tri,axes,origin,stations,tol):
    """Recover a smooth, single-lobed cross-section along a capped curved body."""
    if len(stations)!=2:
        return None
    lo,hi = stations
    angles = np.arange(32)*2*np.pi/32
    profiles = []
    for t in np.linspace(.001,.999,9):
        loops = section(tri,lo+(hi-lo)*t)
        if len(loops)!=1 or not 16<=len(loops[0])<=6000:
            return None
        p = loops[0]
        xy = (p.min(0)+p.max(0))/2
        q = p-xy
        theta = np.arctan2(*q.T[::-1])
        turn = (np.roll(theta,-1)-theta+np.pi)%(2*np.pi)-np.pi
        if abs(turn).max()>.65 or abs(turn).sum()>2*np.pi+.03:
            return None
        try:
            xy,r = circle(p,tol)
            profiles.append(dict(form='circle',xy=xy.tolist(),dims=[float(2*r)]))
        except ValueError:
            radius = np.interp(angles,theta,lengths(q),period=2*np.pi)
            pts = np.stack((np.cos(angles),np.sin(angles)),axis=1)*radius[:,None]
            profiles.append(dict(form='spline',xy=xy.tolist(),pts=pts.tolist()))
    if len(set(p['form'] for p in profiles))!=1:
        return None
    return dict(kind='loft',title='Section loft',origin=(origin+lo*axes[2]).tolist(),
                axes=axes.tolist(),heights=[hi-lo],features=profiles)


def infer(v,f,span):
    tri = v[f]
    tol = float(np.clip(span*.0012,.015,.35))
    origin = (v.max(0)+v.min(0))/2
    axes = plane_axes(tri)
    joint = infer_joint(v,f,axes,tol)
    if joint:
        return joint
    for fit in (stack,loft):
        for axis in axes:
            frame = basis(axis)
            local = (tri-origin)@frame.T
            stations = levels(local,tol)
            if not stations:
                continue
            try:
                result = fit(local,frame,origin,stations,tol)
                if result:
                    return result
            except (ValueError,QhullError,np.linalg.LinAlgError):
                continue
    return None
def references(v,f,span):
    """Fit cylindrical reference surfaces from pairs of oriented samples, never cap them."""
    rng = np.random.default_rng(42)
    normals0,w = normals(v,f)
    points = v[f].mean(axis=1)
    idx = rng.choice(len(f),size=20000,p=w/w.sum())
    points,normal = points[idx],normals0[idx]
    a,b = rng.integers(len(points),size=(2,18000))
    u,vv = normal[a],normal[b]
    # At equal radius, both centres project to the same point in the normal plane.
    det = np.cross(u,vv)
    choose = lengths(det)>.64
    axis = det[choose]/lengths(det[choose])[:,None]
    p,q = points[a[choose]],points[b[choose]]
    u,vv = u[choose],vv[choose]
    r = ((p-q)*(u-vv)).sum(1)/lengths(u-vv)**2
    diff = p-q-r[:,None]*(u-vv)
    err = lengths(np.cross(diff,axis))
    take = (err<.005*span)&(abs(r)>.012*span)&(abs(r)<.43*span)
    axis,r,p,u = [s[take][:1800] for s in (axis,r,p,u)]
    origin = p-u*r[:,None]
    cap = np.clip(.001*span,.02,.5)
    def test(o,n,r,pt,nm,tol):
        dv = pt-o
        radial = dv-(dv@n)[:,None]*n
        return (abs(lengths(radial)-r)<tol)&(abs((nm*radial).sum(1))>r*.90)&(abs(nm@n)<.24)
    scores = [test(o,n,abs(rad),points[:3000],normal[:3000],3*cap).sum()
              for o,n,rad in zip(origin,axis,r)]
    found = []
    used = np.zeros(len(points),bool)
    for i in np.argsort(scores)[::-1][:150]:
        if scores[i]<22 or len(found)>=10:
            break
        o,n,rad = origin[i],axis[i],abs(r[i])
        mask = test(o,n,rad,points,normal,3*cap)&~used
        if mask.sum()<130:
            continue
        o = o+n*np.median((points[mask]-o)@n)
        axes = basis(n)
        sample = points[mask][:2000]
        def frame(k):
            return o+k[:2]@axes[:2],canonical((n+k[2:4]@axes[:2])/np.sqrt(1+k[2:4]@k[2:4])),k[4]
        def residual(k):
            c,z,rr = frame(k)
            return lengths(np.cross(sample-c,z))-rr
        k = least_squares(residual,[0,0,0,0,rad],loss='soft_l1',f_scale=cap*.25,max_nfev=20).x
        c,z,rr = frame(k)
        if not .012*span<rr<.43*span:
            continue
        if any(abs(z@a['axes'][2])>.975 and abs(2*rr-a['diameter'])<cap*5 and
               lengths(np.cross(c-a['origin'],z))<cap*5 and
               -cap < (o-a['origin'])@a['axes'][2] < a['height']+cap for a in found):
            continue
        mask = test(c,z,rr,points,normal,cap)&~used
        if mask.sum()<120:
            continue
        axes = basis(z)
        xyh = (points[mask]-c)@axes.T
        # Disjoint axial bands are separate observations. Keep the best supported band.
        order = xyh[:,2].argsort()
        bands = np.split(order,np.flatnonzero(np.diff(xyh[order,2])>span*.012)+1)
        band = max(bands,key=len)
        x,y,h = xyh[band].T
        a,b = np.percentile(h,[1,99])
        theta = np.sort(np.arctan2(y,x))
        gaps = np.diff(np.r_[theta,theta[0]+2*np.pi])
        sweep = 360-np.degrees(gaps.max())
        if len(h)<105 or sweep<140 or b-a<.014*span or lengths(xyh[band,:2]).std()>.68*cap:
            continue
        start = theta[(gaps.argmax()+1)%len(theta)]
        direction = np.cos(start)*axes[0]+np.sin(start)*axes[1]
        found.append(dict(form='surface',origin=(c+a*z).tolist(),axes=[direction.tolist(),
            np.cross(z,direction).tolist(),z.tolist()],diameter=float(2*rr),height=float(b-a),
            arc=float(sweep),samples=len(h)))
        used |= test(c,z,rr,points,normal,1.8*cap)&(((points-c)@z)>a-cap)&(((points-c)@z)<b+cap)
    if found:
        return dict(kind='references',title='Cylindrical references',features=found,heights=[])

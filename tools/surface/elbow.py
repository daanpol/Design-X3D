"""Recognise a changing-diameter quarter bend between two scanned cylinder ends.

In a local corner frame x and y point away from the intersection along the
two legs. B is the radius of the outside curve, not the pipe centreline.
Only an observed strip of the convex skin is modelled.
"""
import base64
import numpy as np
from scipy.optimize import least_squares

HALF = np.radians(68.0)


def frame(a,b,tol):
    p,q = np.array(a['origin']),np.array(b['origin'])
    d,e = np.array(a['axes'][2]),np.array(b['axes'][2])
    if abs(d@e)>np.sin(np.radians(5)):
        return None
    t,u = np.linalg.lstsq(np.array([d,-e]).T,q-p,rcond=None)[0]
    gap = np.linalg.norm((p+d*t)-(q+e*u))
    o = (p+d*t+q+e*u)/2
    r,s = a['diameter']/2,b['diameter']/2
    if gap>max(tol*3,.05*min(r,s)) or min(r,s)<.55*max(r,s):
        return None
    # Require two ends, not a branch rising from the middle of another tube.
    ends = []
    for h,v,radius in [(a['height'],t,r),(b['height'],u,s)]:
        near = abs(v-h/2)-h/2
        if near<-.15*radius or near>5*radius or h<.38*radius:
            return None
        ends.append(near)
    x = d*np.sign(a['height']/2-t)
    k = e*np.sign(b['height']/2-u)
    angle = np.degrees(np.arccos(x@k))
    z = np.cross(x,k)
    z /= np.linalg.norm(z)
    # Share the angular correction equally between the two approximated axes.
    x = x+np.cross(k,z)
    x /= np.linalg.norm(x)
    return o,np.array([x,np.cross(z,x),z]),float(angle),float(gap),ends


def sections(points,r,s,B,offset):
    x,y,z = points.T
    i,j = B-s-x,B-r-y
    theta = np.arctan2(i,j)
    t = np.clip(theta*2/np.pi,0,1)
    radius = r+(s-r)*t*t*(3-2*t)+offset*16*(t*(1-t))**2
    rho = np.hypot(i,j)-B+radius
    return theta,np.arctan2(z,rho),np.hypot(rho,z)-radius


def fit(points,normals,area,a,b,tol):
    pose = frame(a,b,tol)
    if pose is None:
        return None
    o,axes,angle,gap,(start,end) = pose
    r,s = a['diameter']/2,b['diameter']/2
    scale = min(r,s)
    # Both tangent points must lie close to the measured ends. The observed
    # axial bands often continue partway round the bend on its inner side.
    lo = max(max(r,s)*1.02,start+s-.36*scale,end+r-.36*scale)
    hi = min(start+s+1.12*scale,end+r+1.12*scale)
    if hi-lo<tol:
        return None
    local = (points-o)@axes.T
    x,y,z = local.T
    region = np.flatnonzero((x>-s*1.14)&(x<hi-s)&(y>-r*1.14)&(y<hi-r)&(abs(z)<1.17*max(r,s)))
    if len(region)<90:
        return None
    p = local[region]
    n = normals[region]@axes.T
    def measure(B,offset):
        theta,phi,err = sections(p,r,s,B,offset)
        nx,ny,nz = n.T
        alignment = -(nx*np.sin(theta)+ny*np.cos(theta))*np.cos(phi)+nz*np.sin(phi)
        use = (theta>=0)&(theta<=np.pi/2)&(abs(phi)<=HALF)&(alignment>.86)
        return use,err,theta,phi

    # Seek the ridge over multiple angular bins. Two perpendicular cylinders
    # alone cannot provide consistent intermediate normals and sections.
    noise = max(tol,.007*scale)
    best,B = 0,None
    for trial in np.linspace(lo,hi,29):
        use,err,t,_ = measure(trial,0)
        use &= (t>.22)&(t<1.35)&(abs(err)<max(.055*scale,3*noise))
        score = area[region[use]].sum()
        if score>best:
            B,best = trial,score
    if B is None:
        return None
    offset = 0.
    for width in (.095,.055,.04):
        use,err,theta,phi = measure(B,offset)
        ids = np.flatnonzero(use&(abs(err)<max(width*scale,2.4*noise)))
        if len(ids)<90:
            return None
        sample = ids[::max(1,len(ids)//2400)]
        def objective(dims):
            return sections(p[sample],r,s,*dims)[2]
        B,offset = least_squares(objective,[B,offset],loss='soft_l1',f_scale=.48*noise,
            bounds=([lo,-.18*scale],[hi,.18*scale]),max_nfev=18).x
    use,err,t,phi = measure(B,offset)
    max_gap = 2*noise
    support = use&(abs(err)<=max_gap)
    if support.sum()<90 or np.count_nonzero(support)<.65*np.count_nonzero(use):
        return None
    # Both cheeks must be observed along the turn, including its middle.
    counts = np.histogram2d(t[support],phi[support],bins=(9,6),range=((0,np.pi/2),(-HALF,HALF)))[0]
    if (counts>0).sum()<42 or np.min((counts>0).sum(1))<3:
        return None
    mid = (r+s)/2+offset
    estimate = np.pi/2*(B-mid*(1-np.sin(HALF)/HALF))*2*HALF*mid
    picked = region[support]
    if area[picked].sum()<.56*estimate:
        return None
    return picked,abs(err[support]),dict(form='elbow',origin=o.tolist(),axes=axes.tolist(),
        angle=float(angle),axisGap=gap,radius=float(B),offset=float(offset),
        half=float(np.degrees(HALF)),extent=float(estimate),limit=float(max_gap))


def candidates(plan,p,n,area,pair=None):
    """Automatic search or one user-selected pair. Keep the underlying votes for undo."""
    meta,items = plan['review'],plan['features']
    base = np.frombuffer(base64.b64decode(meta['labels']),np.uint8)
    if len(base)!=len(p):
        raise ValueError('The cleaned mesh no longer matches this revision.')
    covered = base!=0
    claimed = np.zeros(len(base),bool)
    for g in items:
        if g['form']=='elbow':
            claimed[np.frombuffer(base64.b64decode(g['faces']),'<u4')] = True
    covered |= claimed
    if pair is not None:
        if (not isinstance(pair,list) or len(pair)!=2 or
                any(type(i) is not int or not 1<=i<=len(items) or items[i-1]['form']!='surface' for i in pair)
                or pair[0]==pair[1]):
            raise ValueError('Pick two distinct cylinder patches.')
        pairs = [(pair[0]-1,pair[1]-1)]
    else:
        legs = [i for i,f in enumerate(items) if f['form']=='surface' and f['arc']>205 and f['grade']!='weak']
        pairs = [(i,j) for k,i in enumerate(legs) for j in legs[k+1:]]
    added = []
    for i,j in pairs:
        i,j = sorted([i,j],key=lambda k:(items[k]['diameter'],k))
        a,b = items[i].copy(),items[j].copy()
        if pair:
            for g in a,b:
                g['diameter'] = plan['fields'][g['d']]['value']
        result = fit(p,n,area,a,b,meta['tolerance'])
        if result is None:
            continue
        ids,errors,g = result
        if claimed[ids].any():
            continue
        # A weak fit across an elbow can explain some of the same triangles.
        # Keep it as an alternative and suppress it only while this bend is used.
        votes = np.bincount(base[ids],minlength=len(items)+1)
        replaced = [k+1 for k,f in enumerate(items) if k not in (i,j) and f['form']=='surface'
                    and f['grade']=='weak' and votes[k+1]>.6*f['samples']]
        med,tail = np.percentile(errors,[50,95])
        label = len(items)+1
        g.update(run=i,branch=j,label=label,samples=len(ids),area=float(area[ids].sum()),
            median=float(med),p95=float(tail),grade='check',skip=False,replaces=replaced,
            fill=min(1.,float(area[ids].sum()/g['extent'])),guided=bool(pair),
            faces=base64.b64encode(ids.astype('<u4').tobytes()).decode('ascii'))
        items.append(g)
        added.append(label)
        covered[ids] = claimed[ids] = True
        if len(added)>=6:
            break
    meta['coverage'] = float(area[covered].sum()/area.sum())
    return added


def guided(plan,v,f,pair):
    from history_model import parameters
    p = v[f]
    n = np.cross(p[:,1]-p[:,0],p[:,2]-p[:,0])
    area = np.linalg.norm(n,axis=1)*.5
    n /= np.maximum(2*area[:,None],1e-12)
    added = candidates(plan,p.mean(1),n,area,pair)
    if not added:
        return None
    g = plan['features'][-1]
    for k in g['replaces']:
        plan['features'][k-1]['skip'] = True
    for i in pair:
        plan['features'][i-1]['skip'] = False
    saved = plan['fields']
    parameters(plan)
    plan['fields'].update(saved)
    return added[0]

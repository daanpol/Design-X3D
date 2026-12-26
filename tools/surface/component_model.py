"""Recognise a two-end lever valve by relationships between fitted scan features.

All dimensions here are obtained in the saddle frame. The construction is an
exterior interpretation. Hidden joins are split at measured profile changes.
"""
from pathlib import Path
import base64
import json
import subprocess as sp
import numpy as np


class Unsupported(ValueError):
    pass


def require(condition,message):
    if not condition:
        raise Unsupported(message)


def measure(values,percent=50,count=12):
    require(len(values)>=count,'Too few observations for this assembly profile.')
    return float(np.percentile(values,percent))


def layout(plan,points,normals):
    F = plan['features']
    frame = plan['review']['frame']
    bends = [v for v in F if v['form']=='elbow' and not v['skip']]
    seats = [v for v in F if v['form']=='blend' and not v['skip']]
    require(len(bends)==2 and len(seats)==1 and frame,
            'Keep a barrel saddle and two opposed elbow fits selected.')
    rot = np.array(frame['rotation'])
    at = lambda v:(np.array(v)-frame['translation'])@rot
    P = at(points)
    N = normals@rot
    x,y,z = P.T
    nx,ny,nz = N.T
    h = np.hypot(x,y)
    rho = np.hypot(y,z)
    field = lambda f,k:plan['fields'][f[k]]['value']
    seat = seats[0]
    run,stem = [F[seat[k]] for k in ('run','branch')]
    R,b = field(run,'d')/2,field(stem,'d')/2
    require(.3*R<b<.83*R,'Check the two diameters at the stem.')
    planes = [f for f in F if f['form']=='plane' and not f['skip']]
    require(len(planes)>=2,'Include both faces of the lever.')
    # Fit the long parallel handle faces, its inclined web and the base.
    def face(g):
        axes = np.array(g['axes'])@rot
        c = at(g['origin'])+np.array([field(g,'w'),field(g,'h')])@axes[:2]*.5
        return c+field(g,'offset')*axes[2],axes
    flat = [g for g in planes if abs(face(g)[1][2,2])>.94 and field(g,'w')>2*R and face(g)[0][2]>1.5*R]
    require(len(flat)==2,'Expected a pair of opposed handle planes.')
    top,bottom = sorted(flat,key=lambda g:-face(g)[0][2])
    c,A = face(top)
    low,W = face(bottom)
    gauge = abs((c-low)@A[2])
    require(A[2]@W[2]<-.98 and .025*R<gauge<.35*R,'Check the parallel handle faces and thickness.')
    D = A[0,:2].copy()
    D *= np.sign(c[:2]@D)/np.linalg.norm(D)
    length = P[:,:2]@D
    width = P[:,:2]@[-D[1],D[0]]
    far = (z>c[2]-.5*R)&(length>R*2)&(abs(width)<.82*R)
    end = measure(length[far],99.96)
    half = measure(abs(width[far]),98)
    require(end>3*R and .2*R<half<.85*R,'Could not establish the lever tip.')
    # Detect the bottom face of the short heel under the spindle nut.
    heel = (abs(width)<half*1.1)&(length<half*1.45)&(h<b*1.45)
    support = heel&(nz<-.93)&(z>1.8*R)&(z<c[2]-.35*R)
    height = measure(z[support])
    crown = measure(z[h<.79*b],99.7)
    handle_roof = height+gauge
    ztop = (c[2]+low[2])/2
    slope = -float(A[2,:2]@D)/A[2,2]
    mid = height+gauge/2
    rising = (z>mid+.25*R)&(z<ztop-.25*R)&(length>half*1.5)&(length<end*.5)&(abs(width)<half)
    require(rising.sum()>40,'No measured lift between handle faces.')
    web = rising&(abs(nz)>.56)&(abs(nz)<.85)
    incline = measure(-(N[web,:2]@D)/nz[web])
    intercept = measure(z[rising]-incline*length[rising])
    require(.34<incline<2.8 and abs(slope)<.22,'The handle does not have a supported inclined web.')
    knee = (mid-intercept)/incline
    elbow = (ztop-slope*(c[:2]@D)-intercept)/(incline-slope)
    require(half<knee<elbow<end-half,'Check the measured handle bend lines.')
    # Narrow folded stop on the back of the lever.
    tab = (length<-1.08*b)&(length>-1.9*b)&(abs(width)<.64*b)&(z>1.32*R)&(z<height)
    tabEnd = -measure(length[tab],3)
    tabZ = measure(z[tab],1)
    tabWidth = measure(abs(width[tab]),95)
    nut = (h<.86*b)&(z>handle_roof)&(z<crown)
    split = measure(z[nut&(nz>.68)&(h>b*.52)&(z<handle_roof+(crown-handle_roof)*.47)])
    if not handle_roof+.4*gauge<split<crown-gauge:
        split = handle_roof+gauge
    washer = measure(h[nut&(z<split)],84)
    hexBand = nut&(z>split+gauge*.5)&(z<crown-gauge*.68)
    head = measure(h[hexBand],22)
    clock = float(np.angle(np.mean((nx[hexBand]+1j*ny[hexBand])**6))/6)
    neck = measure(h[(h<b)&(z>height-gauge*.86)&(z<height-gauge*.12)])
    post = at(stem['origin'])
    roof = float(max(post[2],(post+field(stem,'h')*(stem['axes'][2]@rot))[2]))
    require(R<roof<height-gauge and 0<neck<head<washer and head<half,'Check the actuator hardware.')
    # Barrel shoulder and wrench flats. Find the first persistent fall from
    # the main diameter on each side, then measure the end of the flats.
    legs = []
    for side in (-1,1):
        cand = [g for g in bends if side*at(g['origin'])[0]>2.5*R]
        require(len(cand)==1,'Expected an elbow on each side of the barrel.')
        g = cand[0]
        u,v = F[g['run']],F[g['branch']]
        if abs((u['axes'][2]@rot)[0])<.9:
            u,v = v,u
        r,s = field(u,'d')/2,field(v,'d')/2
        core = side*x
        corner = at(g['origin'])
        station = float(side*corner[0])
        axes = (np.array(v['axes'])@rot)[2]
        out = at(v['origin'])+axes*field(v,'h')/2-corner
        out[0] = 0
        out /= np.linalg.norm(out)
        require(abs((u['axes'][2]@rot)[0])>.985 and abs(corner[1])<.18*R and abs(corner[2])<.18*R,
                'The two legs must follow the barrel axis.')
        band = (z<-.15*R)&(abs(y)<1.17*R)&(rho>R*.93)&(rho<R*1.11)&(core>R*.5)&(core<1.38*R)
        joint = measure(core[band],97)
        for stationX in np.linspace(.74*R,1.35*R,48):
            samples = rho[(abs(core-stationX)<.013*R)&(z<-.1*R)&(abs(y)<1.17*R)]
            if len(samples)>12 and np.median(samples)<.94*R:
                joint = stationX
                break
        atLeg = at(u['origin'])
        join = min(side*atLeg[0],side*(atLeg+field(u,'h')*(u['axes'][2]@rot))[0])
        require(joint+.4*R<join<station-s,'The end fitting has no measured span.')
        flats = (core>joint+.13*R)&(core<join-.32*R)&(rho>r)&(rho<R*.98)&(abs(nx)<.13)
        phase = np.angle(np.mean((ny[flats]+1j*nz[flats])**6))/6 if flats.any() else 0
        flat = measure(rho[flats],12)
        crest = measure(rho[flats],94)
        taper = measure(core[flats],96)
        along = P@out
        radial = np.hypot(core-station,P@np.cross([1,0,0],out))
        endZone = (abs(core-station)<s*1.24)&(radial<1.22*s)&(along>0)
        lip = endZone&(radial>1.045*s)&(along>1.05*s)
        start = measure(along[lip],5)
        finish = measure(along[lip],96)
        rim = measure(radial[lip],72)
        lips = [a for a in F if a['form']=='surface' and not a['skip'] and
                1.04*s<field(a,'d')/2<1.17*s and abs(at(a['origin'])[0]-corner[0])<s*.12 and
                abs((a['axes'][2]@rot)@out)>.98]
        if lips:
            ring = max(lips,key=lambda a:a['samples'])
            h0 = at(ring['origin'])@out
            h1 = h0+field(ring,'h')*((ring['axes'][2]@rot)@out)
            start,finish = sorted([h0,h1])
            rim = field(ring,'d')/2
        extra = measure(along[endZone],99.91)
        require(start>s and finish>start and rim>s and taper<join,'Incomplete outlet collar.')
        leg = dict(side=side,station=station,joint=joint,join=join,phase=phase,flat=flat,crest=crest,
            taper=taper,r=r,s=s,axis=out.tolist(),bend=field(g,'r'),bias=field(g,'bias'),
            start=start,finish=finish,rim=rim,extra=None)
        if extra-finish>.75*s:
            adapter = endZone&(along>finish+.1*s)&(along<extra-.08*s)
            fitting = adapter&(along<finish+(extra-finish)*.35)
            shank = adapter&(along>finish+(extra-finish)*.65)
            diameter = measure(radial[fitting],74)
            foot = measure(radial[shank],78)
            bore = measure(radial[shank],12)
            require(.45*s<foot<diameter<rim*1.1,'Check the end adapter profile.')
            leg['extra'] = dict(end=extra,large=diameter,small=foot,
                step=measure(along[adapter&(radial>foot+.05*s)],95),
                opening=bore if .55*foot<bore<.92*foot else None)
        legs.append(leg)
    collarSide = max((-1,1),key=lambda sign:measure(rho[(sign*x>.53*R)&(sign*x<.86*R)&(z<0)]))
    swell = (collarSide*x>0)&(collarSide*x<R*1.2)&(z<0)&(rho>1.031*R)&(rho<1.14*R)
    collar = measure(rho[swell])
    edge = measure(collarSide*x[swell&(collarSide*x>.29*R)],5)
    require(0<edge<legs[0 if collarSide<0 else 1]['joint'],'Inconsistent barrel shoulder.')
    # Search each quadrant out at the ends. Offset stops are easily missed
    # by a section along the centreline. Avoid the folded lever at 45 degrees.
    ears = []
    for i,(axis,perp) in enumerate(((x,y),(y,-x),(-x,-y),(-y,x))):
        slab = (abs(perp)<.84*b)&(axis>1.34*b)&(axis<1.84*b)&(z>roof-.57*b)&(z<roof+.025*b)
        if slab.sum()<40:
            continue
        lo,hi = np.percentile(perp[slab],[2,98])
        depth = roof-measure(z[slab],4)
        if .2*b<hi-lo<.94*b and .12*b<depth<.55*b and max(abs(lo),abs(hi))<.96*b:
            ears.append(dict(quarter=i,reach=measure(axis[slab],93),low=float(lo),high=float(hi),depth=depth))

    # Look for broad mounting lands on the side opposite the barrel shoulder.
    # Require parallel supported flats with a common axial interval. Move the
    # split outboard so the lands remain part of the casting.
    leg = legs[0 if collarSide>0 else 1]
    core = -collarSide*x
    pads = []
    for sign in (1,-1):
        pool = (core>.47*R)&(core<1.38*R)&(abs(y)<1.12*R)&(abs(y)>.28*R)
        flat = pool&(nz*sign>.982)&(abs(z*sign-R)<.05*R)
        if flat.sum()<60:
            break
        lo,hi = np.percentile(core[flat],[1,99])
        halfwidth = measure(abs(y[flat]),99.8)
        surface = measure(sign*z[flat])
        wall = (core>lo)&(core<hi)&(abs(y)>.87*halfwidth)&(abs(y)<1.12*halfwidth)
        wall &= (sign*z>.4*R)&(sign*z<surface)&(abs(ny)>.85)
        if (wall.sum()<30 or not .36*R<halfwidth<1.06*R or not .25*R<hi-lo<.88*R
                or lo>leg['joint'] or hi<leg['joint']):
            break
        pads.append(dict(sign=sign,lo=float(lo),hi=float(hi),half=measure(abs(y[wall]),83),
                         face=surface,base=measure(sign*z[wall],5)))
    if len(pads)==2:
        tip = max(p['hi'] for p in pads)
        if leg['joint']<tip<leg['taper']-.15*R and tip-leg['joint']<.45*R:
            waist = (core>leg['joint']+.03*R)&(core<tip)&(abs(z)<.18*R)&(abs(y)<1.1*R)
            leg.update(pads=pads,shoulder=leg['joint'],waist=measure(abs(y[waist])),joint=tip)
    bandArea = (z>roof+.21*gauge)&(z<height-.6*gauge)&(h<b)
    gland = measure(h[bandArea&(z<roof+.95*gauge)],50)
    band = measure(h[bandArea],91)
    seatZ = measure(z[bandArea&(h>neck*1.25)],96)
    require(roof<seatZ<height and neck<gland<band,'Check the gland shoulder and spindle.')
    return dict(ears=ears,gland=gland,band=band,seat=seatZ,radius=R,stem=b,root=field(seat,'r'),roof=roof,edge=edge,collar=collar,
        collarSide=collarSide,legs=legs,handle=dict(angle=np.arctan2(*D[::-1]),height=height,
        crown=crown,split=split,head=head,phase=clock,washer=washer,neck=neck,gauge=gauge,
        width=half,mid=mid,knee=knee,bend=elbow,upper=incline*elbow+intercept,
        tip=end,tipZ=ztop+slope*(end-c[:2]@D),tabEnd=tabEnd,tabZ=tabZ,tabWidth=tabWidth))


def measured_map(cad,counts,cleaned,limit):
    from worker import locator_for,reference
    q,t = cleaned
    locator = locator_for(cad)
    closest = [0.,0.,0.]
    cell,sub,d = reference(0),reference(0),reference(0.)
    lengths = np.empty(len(t))
    ids = np.empty(len(t),int)
    for i,point in enumerate(q[t].mean(axis=1)):
        locator.FindClosestPoint(point,closest,cell,sub,d)
        lengths[i],ids[i] = float(d),int(cell)
    np.sqrt(lengths,out=lengths)
    # Triangle indices in the combined STL correspond to the verified files.
    labels = np.searchsorted(np.cumsum(counts),ids,side='right')+1
    labels[lengths>limit] = 0
    return labels.astype(np.uint8),lengths


def audit(root,source,cleaned,radius):
    from scan_fit import normals,write_mesh
    from worker import surface,boundary,signed_volume,digest,distances
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    from zipfile import ZipFile,ZIP_DEFLATED
    checked = json.loads((root/'checked.json').read_text())
    points,triangles,counts = [],[],[]
    nv = 0
    limit = float(np.clip(radius*.085,.15,3))
    for part in checked:
        file = root/'parts'/(part['file']+'.stl')
        v,f = surface(file)
        bad = boundary(v,f)
        tri = normals(v,f)[1]
        volume = signed_volume(v,f)
        adjacency = coo_matrix((np.ones(f.size), (f.ravel(),np.roll(f,1,axis=1).ravel())),
                               shape=(len(v),len(v)))
        islands = connected_components(adjacency,directed=False,return_labels=False)
        if bad or np.any(tri<=1e-10) or islands!=1 or abs(volume/part['volume']-1)>.005:
            raise ValueError('Mesh failed closure or volume checks for '+part['name'])
        part.update(start=sum(counts),count=len(f),badEdges=bad,shells=islands,meshVolume=volume,
                    stlHash=digest(file),stepHash=digest(file.with_suffix('.step')))
        points.append(v)
        triangles.append(f+nv)
        nv += len(v)
        counts.append(len(f))
    write_mesh(root/'cad.stl',np.vstack(points),np.vstack(triangles))
    cad = surface(root/'cad.stl',1500000)
    if boundary(*cad):
        raise ValueError('Assembly mesh has inconsistent seams.')
    err,fwd = distances(source,cad)
    _,rev = distances(cad,source)
    err.astype('<f4').tofile(root/'distance.bin')
    labels,gaps = measured_map(cad,counts,cleaned,limit)
    area = normals(*cleaned)[1]/2
    v,f = cad
    cadArea = normals(v,f)[1]/2
    # Classify the reimported faces separately from the forward scan assignment.
    centres = v[f].mean(axis=1)
    reverse,_ = distances((centres,np.empty((0,3),int)),cleaned)
    nearby = reverse<=limit
    for i,part in enumerate(checked,1):
        ids = labels==i
        rng = slice(part['start'],part['start']+part['count'])
        require(ids.sum()>=12,'Insufficient measured surface for '+part['name'])
        part.update(samples=int(ids.sum()),scanArea=float(area[ids].sum()),
                    median=float(np.median(gaps[ids])),p95=float(np.percentile(gaps[ids],95)),
                    near=float(np.average(nearby[rng],weights=cadArea[rng])))
    require(float(area[labels>0].sum()/area.sum())>=.80,
            'Insufficient scan area near the proposed assembly. Review the fits and try again.')
    encode = lambda a:base64.b64encode(a.astype('uint8').tobytes()).decode('ascii')
    with ZipFile(root/'parts.zip','w',compression=ZIP_DEFLATED) as archive:
        for part in checked:
            for ext in ('.step','.stl'):
                file = root/'parts'/(part['file']+ext)
                archive.write(file,file.name)
        archive.writestr('components.json',json.dumps(checked,indent=2))
    return dict(archiveHash=digest(root/'parts.zip'),valid=True,closed=True,solids=len(checked),faces=sum(c['faces'] for c in checked),
                triangles=sum(counts),badEdges=0,sha256=digest(root/'model.step'),meshHash=digest(root/'cad.stl'),
                volume=sum(c['volume'] for c in checked),area=sum(c['area'] for c in checked),
                forward=fwd,reverse=rev,parts=checked,assignment=encode(labels),nearby=encode(nearby),
                limit=limit,coverage=float(area[labels>0].sum()/area.sum()),
                pairs=len(checked)*(len(checked)-1)//2,clearance=radius*.0016)


def reconstruct(root,source,cleaned,plan):
    from scan_fit import normals
    from worker import FC
    q,t = cleaned
    profile = layout(plan,q[t].mean(1),normals(q,t)[0])
    data = dict(profile=profile,frame=plan['review']['frame'])
    (root/'assembly.json').write_text(json.dumps(data,allow_nan=False,indent=2))
    with (root/'components.log').open('wb') as log:
        sp.run([FC,str(Path(__file__).with_name('component_cad.py')),str(root.resolve())],
               stdout=log,stderr=sp.STDOUT,check=True)
    return audit(root,source,cleaned,profile['radius'])

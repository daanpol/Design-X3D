"""Native FreeCAD construction and independent STEP/mesh checks for each part."""
from pathlib import Path
import math
import json
import sys
import FreeCAD as App
import Part
import MeshPart

V = App.Vector
X,Y,Z = V(1,0,0),V(0,1,0),V(0,0,1)


def pose(o,d=Z):
    return App.Placement(o,App.Rotation(Z,d))


def outside_sections(leg):
    # A full circle sweep with the original centreline can fold back on
    # itself at a tight turn. Fan the section planes around an inset point
    # on the inside. Constrain the outside ridge with the measured radius.
    a,b,B,k = [leg[key] for key in ('r','s','bend','bias')]
    inset = max(min(a,b)*.13,B-2*min(a,b))
    cx,cy = b+inset,a+inset
    sx,sy = B-b,B-a
    if not (leg['station']-leg['join']>cx and leg['start']>cy):
        raise ValueError('Insufficient straight length at the bend.')
    for j in range(13):
        u = j/12
        t = u*math.pi/2
        si,co = math.sin(t),math.cos(t)
        dx,dy = cx-sx,cy-sy
        ridge = dx*si+dy*co+math.sqrt(B*B-(dx*co-dy*si)**2)
        if cx-ridge*si>sx:
            ridge = (cy+a)/co
        elif cy-ridge*co>sy:
            ridge = (cx+b)/si
        theta = math.atan2(max(0,ridge*si-dx),max(0,ridge*co-dy))*2/math.pi
        radius = a+(b-a)*theta**2*(3-2*theta)+16*k*(theta*(1-theta))**2
        if radius<=0 or ridge-2*radius<.01*min(a,b):
            raise ValueError('The inner bend would fold. Check the end diameters and mid offset.')
        yield cx-(ridge-radius)*si,cy-(ridge-radius)*co,si,co,radius


def validate(s,label):
    if (s.isNull() or not s.isValid() or len(s.Solids)!=1 or not s.Solids[0].isClosed()
            or s.Volume<=0 or len(s.Solids[0].Faces)!=len(s.Faces)):
        raise ValueError('Expected one valid closed solid for '+label)


def build(root):
    data = json.loads((root/'assembly.json').read_text())
    spec,frame = data['profile'],data['frame']
    R,b,roof = spec['radius'],spec['stem'],spec['roof']
    H = spec['handle']
    gap = R*.0008
    doc = App.newDocument('Components')
    base = App.Matrix()
    for i,row in enumerate(frame['rotation'],1):
        for j,value in enumerate(row,1):
            setattr(base,'A%d%d'%(i,j),value)
    scan = App.Placement(V(*frame['translation']),App.Rotation(base))
    parts = []

    def begin(title,direction,note):
        nonlocal group
        group = doc.addObject('App::Part','Component')
        group.Label = title
        group.Placement = scan
        parts.append(dict(name=title,direction=list(direction),note=note,group=group.Name))
    def item(kind,label):
        obj = doc.addObject('Part::'+kind,kind)
        group.addObject(obj)
        obj.Label = label
        obj.Visibility = False
        return obj
    def shape(label,geom):
        obj = item('Feature',label)
        obj.Shape = geom
        return obj
    def stock(label,r,h,o=V(),d=Z,end=None):
        if h<=0 or r<=0:
            raise ValueError('Invalid measured size for '+label)
        if end is None or abs(end-r)<1e-5:
            obj = item('Cylinder',label)
            obj.Radius = r
        else:
            obj = item('Cone',label)
            obj.Radius1,obj.Radius2 = r,end
        obj.Height = h
        obj.Placement = pose(o,d)
        return obj
    def combine(label,*features):
        obj = item('MultiFuse',label)
        obj.Shapes = list(features)
        obj.Refine = True
        return obj
    def cut(label,base,tool,common=False):
        obj = item('Common' if common else 'Cut',label)
        obj.Base,obj.Tool = base,tool
        obj.Refine = True
        return obj
    def finish(obj):
        doc.recompute()
        for f in group.Group:
            f.Visibility = f==obj
        parts[-1]['tip'] = obj.Name
        validate(obj.Shape,group.Label)
        print(group.Label,round(obj.Shape.Volume,1),flush=True)
    def hexagon(label,base,direction,u,v,phase,half,length):
        ring = [base+(u*math.cos(t)+v*math.sin(t))*(half/math.cos(math.pi/6))
                for t in (phase+math.pi/6+i*math.pi/3 for i in range(6))]
        poly = shape(label+' profile',Part.makePolygon(ring+ring[:1]))
        obj = item('Extrusion',label)
        obj.Base = poly
        obj.DirMode = 'Custom'
        obj.Dir = direction
        obj.LengthFwd = length
        obj.Solid = True
        return obj
    group = None
    left,right = spec['legs']
    begin('Valve housing',V(),'Barrel, shoulder and saddle measured. Stops and mounting flats approximated. Split faces and filled core inferred.')
    l0,r0 = [leg.get('shoulder',leg['joint']) for leg in (left,right)]
    barrel = stock('Barrel',R,l0+r0-2*gap,X*(-l0+gap),X)
    boss = stock('Stem boss',b,roof-gap)
    blank = combine('Intersecting cylinders',barrel,boss)
    doc.recompute()
    edges = [i for i,e in enumerate(blank.Shape.Edges,1) if 'BSpline' in e.Curve.TypeId]
    if not edges:
        raise ValueError('Saddle intersection unavailable.')
    blend = item('Fillet','Rolling saddle')
    blend.Base = blank
    blend.Edges = [(edges[0],spec['root'],spec['root'])]
    side = spec['collarSide']
    start = spec['edge']
    length = (left if side<0 else right)['joint']-gap-start
    shoulder = stock('Raised shoulder',spec['collar'],length,X*(side*start),X*side)
    stops = []
    for ear in spec['ears']:
        arm = item('Box','Travel stop')
        arm.Length,arm.Width,arm.Height = ear['reach'],ear['high']-ear['low'],ear['depth']
        arm.Placement = App.Placement(V(),App.Rotation(Z,ear['quarter']*90)).multiply(
            pose(V(0,ear['low'],roof-ear['depth']-gap)))
        stops.append(arm)
    for leg in spec['legs']:
        if not leg.get('pads'):
            continue
        d = leg['side']
        tip = leg['joint']-gap
        land = leg['shoulder']-2*gap
        stops.append(stock('Reduced barrel',leg['waist'],tip-land,X*(d*land),X*d))
        for pad in leg['pads']:
            a,end = pad['lo'],min(tip,pad['hi'])
            w,h = pad['half'],pad['face']-pad['base']
            z = pad['base'] if pad['sign']>0 else -pad['face']
            rounded = pad['sign']>0 and w>end-a
            r = (end-a)/2 if rounded else 0
            padBox = item('Box','Mounting land')
            padBox.Length,padBox.Width,padBox.Height = end-a,2*(w-r),h
            padBox.Placement = pose(V(a if d>0 else -end,r-w,z))
            stops.append(padBox)
            if rounded:
                for s in (-1,1):
                    stops.append(stock('Round land end',r,h,V(d*(a+r),s*(w-r),z)))
    finish(combine('Finished housing',blend,shoulder,*stops))
    for L in spec['legs']:
        sign = L['side']
        name = 'Left' if sign<0 else 'Right'
        d = X*sign
        start,taper,end = L['joint']+gap,L['taper'],L['join']-gap
        begin(name+' hex fitting',d*(1.12*R),'Flats and taper fitted to the envelope. Hidden connection faces capped.')
        prism = hexagon('Wrench flats',d*start,d,Y,Z,L['phase'],L['flat'],end-start)
        blank = stock('Corner limit',L['crest'],taper-start,d*start,d)
        cone = stock('Transition',L['crest'],end-taper,d*taper,d,L['r'])
        finish(cut('Trimmed hex fitting',prism,combine('Turned blank',blank,cone),True))
        axis = V(*L['axis'])
        origin = d*L['station']
        begin(name+' elbow',d*(2.32*R),'Outer curve and ends measured. Inner turn and filled passage inferred.')
        wires = []
        normal = (-d).cross(axis)
        for k,(x,y,si,co,radius) in enumerate(outside_sections(L)):
            profile = item('Circle','Bend section %02d'%(k+1))
            profile.Radius = radius
            # Keep the seam on the outward ridge of each section.
            direction = d*si-axis*co
            rotation = App.Rotation(direction,normal,d*co+axis*si,'XYZ')
            profile.Placement = App.Placement(origin-d*x+axis*y,rotation)
            wires.append(profile)
        turn = item('Loft','Closed reducing bend')
        turn.Sections = wires
        turn.Solid = True
        turn.Ruled = False
        doc.recompute()
        validate(turn.Shape,'Elbow sweep')
        a,s = L['r'],L['s']
        h = (origin-wires[0].Placement.Base).dot(d)
        j = (wires[-1].Placement.Base-origin).dot(axis)
        first = stock('Inlet',a,L['station']-L['join']-gap-h,d*(L['join']+gap),d)
        finishY = L['finish']-gap
        straight = stock('Outlet',s,L['start']-j,origin+axis*j,axis)
        flare = (finishY-L['start'])*.29
        ring = stock('Lip taper',s,flare,origin+axis*L['start'],axis,L['rim'])
        rim = stock('Outlet rim',L['rim'],finishY-L['start']-flare,origin+axis*(L['start']+flare),axis)
        complete = combine('Elbow and lip',first,turn,straight,ring,rim)
        finish(complete)
        if L['extra']:
            tail = L['extra']
            begin(name+' adapter',d*(2.32*R)+axis*(1.65*R),'Stepped end envelope. Threads omitted. Recess depth estimated from the scan.')
            t0,t1,t2 = L['finish']+gap,tail['step'],tail['end']
            outer = stock('Adapter shoulder',tail['large'],t1-t0,origin+axis*t0,axis)
            nose = stock('Spigot',tail['small'],t2-t1,origin+axis*t1,axis)
            adapter = combine('Stepped adapter',outer,nose)
            if tail['opening']:
                bore = stock('Visible opening',tail['opening'],(t2-t1)*.86+gap,
                             origin+axis*(t2-(t2-t1)*.86),axis)
                adapter = cut('Mouth recess',adapter,bore)
            finish(adapter)
    # Spindle continues through a punched lever and washer.
    neck,height,split = H['neck'],H['height'],H['split']
    begin('Stem collar',Z*(.9*R),'Measured stepped stem. The spindle under the handle is inferred.')
    base = stock('Stem collar',spec['gland'],spec['seat']-roof-gap,Z*(roof+gap))
    shaft = stock('Spindle',neck,split-spec['seat']-gap,Z*spec['seat'])
    rim = stock('Cap band',spec['band'],.32*(spec['seat']-roof),Z*(roof+.44*(spec['seat']-roof)))
    finish(combine('Stepped stem',base,shaft,rim))
    begin('Lever',Z*(1.85*R),'Parallel handle faces and web measured. Heel fold, tip rounding and punched hole approximated.')
    g,w = H['gauge'],H['width']
    rot = App.Rotation(Z,math.degrees(H['angle']))
    def place(pt):
        return rot.multVec(pt)
    def plate(label,points,half):
        path = [place(V(u,-half,v)) for u,v in points]
        face = shape(label+' profile',Part.makePolygon(path+path[:1]))
        strip = item('Extrusion',label)
        strip.Base = face
        strip.DirMode = 'Custom'
        strip.Dir = place(Y)
        strip.LengthFwd = 2*half
        strip.Solid = True
        return strip
    x0,x1 = H['knee'],H['bend']
    m,z1,end,z2 = H['mid'],H['upper'],H['tip'],H['tipZ']
    # Offset the neutral line on each side so the inclined web retains its gauge.
    slope = (z1-m)/(x1-x0)
    offset = g/2*math.tan(math.atan(slope)/2)
    T = g/2
    web = plate('Formed strip',[(0,m-T),(x0+offset,m-T),(x1+offset,z1-T),(end,z2-T),
        (end,z2+T),(x1-offset,z1+T),(x0-offset,m+T),(0,m+T)],w)
    heel = stock('Round pivot',w,g,Z*height)
    tab = plate('Folded stop',[(-w*.6,height),(-H['tabEnd']+g,height),(-H['tabEnd']+g,H['tabZ']),
        (-H['tabEnd'],H['tabZ']),(-H['tabEnd'],height+g),(-w*.6,height+g)],H['tabWidth'])
    cutter = item('Box','Tip trim')
    cutter.Length,cutter.Width,cutter.Height = w*2,w*4,g*6
    cutter.Placement = App.Placement(place(V(end-w,-2*w,z2-3*g)),rot)
    curve = stock('Tip radius',w,8*g,place(V(end-w,0,z2-4*g)))
    rounding = cut('Outside tip',cutter,curve)
    outline = cut('Rounded tip',web,rounding)
    pivot = stock('Spindle clearance',neck+gap,g*3,Z*(height-g))
    finish(cut('Punched lever',combine('Blank with stop',outline,heel,tab),pivot))
    begin('Washer',Z*(2.85*R),'Outside ring measured. The hidden inner diameter follows the spindle.')
    rise = height+g+gap
    washer = stock('Washer stock',H['washer'],split-rise-gap,Z*rise)
    hole = stock('Washer bore',neck+gap,split-height,Z*height)
    finish(cut('Washer ring',washer,hole))
    begin('Retaining head',Z*(3.52*R),'Hex envelope inferred from the top band. Threads and internal socket omitted.')
    head = hexagon('Top flats',Z*(split+gap),Z,X,Y,H['phase'],H['head'],H['crown']-split-gap)
    finish(head)
    publish(root,doc,parts,scan,R)


def publish(root,doc,parts,scan,R,verify=None):
    """Check all bodies after native and exchange round trips, including unedited ones."""
    doc.recompute()
    doc.saveAs(str(root/'model.FCStd'))
    App.closeDocument(doc.Name)
    doc = App.openDocument(str(root/'model.FCStd'))
    doc.recompute()
    if any('Invalid' in obj.State for obj in doc.Objects):
        raise ValueError('Native history failed to recompute.')
    solids = []
    for info in parts:
        shape = doc.getObject(info['tip']).Shape
        validate(shape,info['name'])
        s = shape.Solids[0].copy()
        s.Placement = doc.getObject(info['group']).Placement.multiply(s.Placement)
        validate(s,info['name'])
        solids.append(s)
    Part.makeCompound(solids).exportStep(str(root/'model.step'))
    reopened = Part.read(str(root/'model.step'))
    if (len(reopened.Solids)!=len(parts) or not reopened.isValid() or
            sum(len(s.Faces) for s in reopened.Solids)!=len(reopened.Faces)):
        raise ValueError('Unexpected solids or loose faces in assembly STEP.')
    folder = root/'parts'
    folder.mkdir(exist_ok=True)
    remaining = list(reopened.Solids)
    checked = []
    for i,(info,source) in enumerate(zip(parts,solids)):
        # STEP readers may reorder components. Match by centroid and volume.
        ix = min(range(len(remaining)),key=lambda j:(remaining[j].CenterOfMass-source.CenterOfMass).Length)
        s = remaining.pop(ix)
        name = '%02d-%s'%(i+1,info['name'].lower().replace(' ','-'))
        validate(s,name)
        if ((s.CenterOfMass-source.CenterOfMass).Length>.002 or abs(s.Volume/source.Volume-1)>.0001):
            raise ValueError('STEP round trip mismatch for '+name)
        file = folder/(name+'.step')
        s.exportStep(str(file))
        piece = Part.read(str(file))
        validate(piece,name)
        piece = piece.Solids[0]
        if ((s.CenterOfMass-piece.CenterOfMass).Length>.002 or abs(s.Volume/piece.Volume-1)>.0001):
            raise ValueError('Individual STEP round trip mismatch for '+name)
        if verify:
            verify(info,piece)
        mesh = MeshPart.meshFromShape(Shape=piece,LinearDeflection=.00048*R,
                                     AngularDeflection=.125,Relative=False)
        mesh.write(str(folder/(name+'.stl')))
        info.update(file=name,faces=len(s.Faces),volume=s.Volume,area=s.Area,
                    center=list(scan.inverse().multVec(s.CenterOfMass)),closed=True)
        for other in checked:
            if s.BoundBox.intersect(other.BoundBox):
                overlap = s.common(other)
                if not overlap.isNull() and abs(overlap.Volume)>max(1e-6,R**3*1e-8):
                    raise ValueError('Interference at '+name+' (%g mm3)'%overlap.Volume)
        checked.append(s)
    (root/'checked.json').write_text(json.dumps(parts))


if __name__=='__main__':
    build(Path(sys.argv[1]).resolve())

"""FreeCAD worker. Local dimensions in mm, all published solids in scanner coordinates."""
import json
import math
from pathlib import Path
import sys
import traceback
import FreeCAD as App
import Part
import MeshPart

V=App.Vector
Z=V(0,0,1)
Y=V(0,1,0)


def check(ok,message):
    if not ok:
        raise ValueError(message)


def solid(s):
    check(not s.isNull() and s.isValid() and len(s.Solids)==1,'Expected one valid solid.')
    body=s.Solids[0].copy()
    check(len(body.Shells)==1 and body.Shells[0].isClosed() and body.Volume>0,
          'Disconnected material, a trapped cavity or an open shell.')
    return body


def moved(shape,pose):
    s=shape.copy()
    s.Placement=pose.multiply(s.Placement)
    return s


def sections(L,W,H,margin,wall,family,amount):
    # A variable interior removes more area where bending moment is low.
    # Integrate each pair of linearly varying dimensions exactly.
    n=14
    xs=[-L/2+margin+(L-2*margin)*i/n for i in range(n+1)]
    web=wall if family=='twin' else 0
    def profile(q):
        rows=[]
        for x in xs:
            m=(.5-x/L)**2
            lo,hi=0.,1.
            for _ in range(32):
                a=(lo+hi)/2
                if m*a<q*(1-a*a)**2:
                    lo=a
                else:
                    hi=a
            w=min(W*math.sqrt(a),W-(wall if family=='flange' else 2*wall+web))
            h=min(H*math.sqrt(a),H-2*wall)
            rows.append((x,w,h))
        # Carry the last two stations at constant height across the vent.
        # Integrate the straight landing in the volume budget.
        if family!='flange' and rows[-2][2]<rows[-1][2]:
            rows[-1]=(rows[-1][0],*rows[-2][1:])
        v=sum((b-x)*(2*w*h+w*d+c*h+2*c*d)/6 for (x,w,h),(b,c,d) in zip(rows,rows[1:]))
        return v,rows
    lo,hi=0,100.
    check(profile(hi)[0]>=amount,'Material budget conflicts with minimum skin and locked pads.')
    for _ in range(36):
        mid=(lo+hi)/2
        if profile(mid)[0]<amount:
            lo=mid
        else:
            hi=mid
    return profile(hi)[1]


class History:
    def __init__(self,doc,pose,base):
        self.doc=doc
        self.group=doc.addObject('App::Part','Replacement')
        self.group.Placement=pose
        self.tip=self.add('Feature','RecoveredSTEP')
        self.tip.Shape=base
        self.cuts=[]

    def add(self,kind,name):
        obj=self.doc.addObject('Part::'+kind,name)
        self.group.addObject(obj)
        return obj

    def cut(self,tool):
        cut=self.add('Cut','Remove')
        cut.Base=self.tip
        cut.Tool=tool
        self.tip.Visibility=False
        tool.Visibility=False
        self.tip=cut
        self.cuts.append(tool.Name)

    def box(self,name,p,size):
        tool=self.add('Box',name)
        tool.Length,tool.Width,tool.Height=size
        tool.Placement=App.Placement(V(*p),App.Rotation())
        self.cut(tool)

    def cylinder(self,name,p,r,h,axis=Z):
        tool=self.add('Cylinder',name)
        tool.Radius,tool.Height=r,h
        tool.Placement=App.Placement(V(*p),App.Rotation(Z,axis))
        self.cut(tool)

    def tapered_corner(self,x,y,start,end,half,H):
        # Intersection of a sloping cut and a flat land. The land keeps
        # material right to the original end of the component.
        sx=math.copysign(1,x)
        sy=math.copysign(1,y)
        d=abs(y)-half
        diagonal=self.add('Box','Taper')
        length=2*(abs(x)+abs(y))
        diagonal.Length=diagonal.Width=2*length
        diagonal.Height=H+2
        n=V(sx*d,sy*(end-start),0)
        n.normalize()
        origin=V(sx*end,sy*half,-H/2-1)-V(-n.y,n.x,0)*length
        diagonal.Placement=App.Placement(origin,App.Rotation(Z,math.degrees(math.atan2(n.y,n.x))))
        land=self.add('Box','EndLand')
        land.Length=2*abs(x)+4
        land.Width=d+2
        land.Height=H+4
        land.Placement=App.Placement(V(-abs(x)-2,half if y>0 else y-2,-H/2-2),App.Rotation())
        tool=self.add('Common','TaperLimit')
        tool.Base=diagonal
        tool.Tool=land
        diagonal.Visibility=land.Visibility=False
        self.cut(tool)

    def corner(self,x,y,d,H):
        side=math.copysign(1,x)
        top=math.copysign(1,y)
        tool=self.add('Box','Corner')
        tool.Length=tool.Width=2*d
        tool.Height=H+2
        n=V(side,top,0)
        origin=V(x-side*d/2,y-top*d/2,-H/2-1)-V(-top,side,0)*(d/math.sqrt(2))
        tool.Placement=App.Placement(origin,App.Rotation(Z,math.degrees(math.atan2(n.y,n.x))))
        self.cut(tool)

    def duct(self,rows,name):
        profiles=[]
        for x,y0,y1,h in rows:
            # The placement of each profile remains editable in the loft.
            points=[V(0,y,z) for y,z in [(y0,-h/2),(y1,-h/2),(y1,h/2),(y0,h/2)]]
            p=self.add('Feature','Section')
            p.Shape=Part.makePolygon(points+points[:1])
            p.Placement=App.Placement(V(x,0,0),App.Rotation())
            p.Visibility=False
            profiles.append(p)
        tool=self.add('Loft',name)
        tool.Sections=profiles
        tool.Ruled=True
        tool.Solid=True
        self.cut(tool)


def beam(tree,stock,lock,wall,family,amount):
    L,W,H=stock['size']
    rows=sections(L,W,H,lock+.08,wall,family,amount)
    if family=='spar':
        tree.duct([(x,-w/2,w/2,h) for x,w,h in rows],'Taper')
    elif family=='twin':
        for s in (-1,1):
            tree.duct([(x,s*wall/2,s*(wall+w)/2,h) for x,w,h in rows],'Cell')
    else:
        for s in (-1,1):
            tree.duct([(x,s*(W-w)/2,s*(W/2+1),h) for x,w,h in rows],'Relief')
    if family!='flange':
        r=max(1.7,wall*.95)
        x=rows[-1][0]-2*r-wall
        check(x-r>rows[0][0]+wall and H/2-r>wall,'No safe room for a through vent.')
        tree.cylinder('PowderPort',(x,-W/2-1,0),r,W+2,Y)
    return dict(sections=rows,ventRadius=r if family!='flange' else None)


def plate(tree,stock,lock,wall,family,amount):
    L,W,H=stock['size']
    holes=sorted(stock['holes'],key=lambda h:h['xy'][0])
    if family=='swept':
        # Start from a dimensionless side profile. Scale each inset from
        # the end face by the same factor to keep the specified cut volume.
        half=.56*wall
        rows=[(.34*L/2,W/2),(.59*L/2,.78*W/2),(.80*L/2,.48*W/2),(.87*L/2,half)]
        area=sum((L-x-u)*(y-v)/2 for (x,y),(u,v) in zip(rows,rows[1:]))
        factor=amount/(4*H*area)
        contour=[(L/2-factor*(L/2-x),y) for x,y in rows]
        check(contour[0][0]>wall and L/2-contour[-1][0]>wall and rows[-2][1]>half+wall,
              'Too little space to fit a swept shoulder and solid end land.')
        for sign in (-1,1):
            for top in (-1,1):
                points=contour+[(L/2+1,half),(L/2+1,W/2+1),(contour[0][0]-1,W/2+1)]
                profiles=[]
                for z in (-H/2-1,H/2+1):
                    pp=[V(sign*x,top*y,z) for x,y in points]
                    profile=tree.add('Feature','ShoulderProfile')
                    profile.Shape=Part.makePolygon(pp+pp[:1])
                    profile.Visibility=False
                    profiles.append(profile)
                tool=tree.add('Loft','SweptShoulder')
                tool.Sections=profiles
                tool.Solid=tool.Ruled=True
                tree.cut(tool)
        return dict(contour=contour,land=2*half)
    if family=='steps':
        # Leave the web between supports intact as far as possible. Each
        # outboard cut first stops outside the end sleeve, then steps over it.
        half=wall*.55
        lands=[]
        for sign,hole in zip([-1,1],[holes[0],holes[-1]]):
            r=hole['radius']+max(wall,lock)+.12
            edge=sign*hole['xy'][0]+r
            roof=abs(hole['xy'][1])+r
            area=amount/(4*H)
            check(W/2-roof>wall,'Insufficient room above the end sleeves.')
            width=min(L/2-edge,.72*area/(W/2-half))
            edge=L/2-width
            start=edge-(area-width*(W/2-half))/(W/2-roof)
            check(width>=wall and W/2-roof>wall and edge-start>wall and start>wall,
                  'Insufficient space for stepped end lands.')
            for y in [-1,1]:
                tree.box('EndTrim',(edge if sign>0 else -L/2-1,half if y>0 else -W/2-1,-H/2-1),
                         (width+1,W/2-half+1,H+2))
                tree.box('Relief',(start if sign>0 else -L/2-1,roof if y>0 else -W/2-1,-H/2-1),
                         (L/2-start+1,W/2-roof+1,H+2))
            lands.append(dict(outer=edge,inner=start,roof=roof,width=2*half))
        return dict(lands=lands)
    if family=='shoulders':
        d=math.sqrt(amount/(2*H))
        if min(L,W)-2*d<=wall:
            half=.8*wall
            span=W/2-half
            area=amount/(4*H)
            tail=.42*(L/2-max(abs(h['xy'][0]) for h in holes))
            end=L/2-tail
            start=end-2*(area/span-tail)
            check(start>wall and end-start>wall and tail>wall,'Taper leaves inadequate material.')
            for sign in (-1,1):
                for top in (-1,1):
                    for h in holes:
                        x,y=h['xy']
                        clearance=((end-sign*x)*span+(half-top*y)*(end-start))/math.hypot(span,end-start)
                        check(clearance-h['radius']>=max(lock,wall),'Taper would enter a protected ring.')
                    tree.tapered_corner(sign*L/2,top*W/2,start,end,half,H)
            return dict(start=start,end=end,land=2*half)
        for x in (-L/2,L/2):
            for y in (-W/2,W/2):
                check(all((abs(x-h['xy'][0])+abs(y-h['xy'][1])-d)/math.sqrt(2)-h['radius']>=max(wall,lock)
                          for h in holes),'A corner cut would approach a locked interface.')
                tree.corner(x,y,d,H)
        return dict(chamfer=d)
    offset=max(wall,lock)+.12
    spans=[(a['xy'][0]+a['radius']+offset,b['xy'][0]-b['radius']-offset) for a,b in zip(holes,holes[1:])]
    check(all(hi-lo>wall for lo,hi in spans),'No open span between sleeves.')
    length=sum(b-a for a,b in spans)
    depth=amount/(length*(W if family=='channel' else H))
    r=math.sqrt(amount/(math.pi*H*len(spans)))
    for a,b in spans:
        if family=='rails':
            check(depth<=W-2*wall,'Too little material for the side rails.')
            tree.box('Window',(a,-depth/2,-H/2-1),(b-a,depth,H+2))
        elif family=='channel':
            check(wall<=depth<=H-2*wall,'Too little material for two skins or tool access.')
            tree.box('Channel',(a,-W/2-1,-depth/2),(b-a,W+2,depth))
        else:
            x=(a+b)/2
            check(2*r+wall<=W and abs(x)+r<L/2-wall,'Opposed scallops leave an undersized waist.')
            for sign in (-1,1):
                y=sign*W/2
                check(all(math.hypot(x-h['xy'][0],y-h['xy'][1])-r-h['radius']>=lock for h in holes),
                      'A scallop would cut a protected sleeve.')
                tree.cylinder('Scallop',(x,y,-H/2-1),r,H+2)
    return dict(spans=spans,depth=depth if family!='waist' else None,radius=r if family=='waist' else None)


def protected(stock,lock):
    L,W,H=stock['size']
    if not stock['holes']:
        for x in [-L/2,L/2-lock]:
            yield Part.makeBox(lock,W,H,V(x,-W/2,-H/2))
    for h in stock['holes']:
        r=h['radius']
        p=V(*h['xy'],-H/2)
        yield Part.makeCylinder(r+lock,H,p).cut(Part.makeCylinder(r,H,p))


def generate(job,out,family):
    stock=job['stock']
    spec=job['brief']
    axes=stock['axes']
    pose=App.Placement(V(*stock['center']),App.Rotation(V(*axes[0]),V(*axes[1]),V(*axes[2]),'ZXY'))
    base=moved(solid(Part.read(job['step'])),pose.inverse())
    check(abs(base.Volume-job['volume'])<.001,'STEP volume mismatch.')
    lock=spec['lock']
    # Extra margin on modelled walls covers rounding at tessellation.
    wall=spec['wall']+.1
    fraction=[.82,1.,1.12][spec['generation']]*spec['saving']/100+.0003
    amount=fraction*base.Volume
    doc=App.newDocument()
    try:
        tree=History(doc,pose,base)
        design=beam if job['kind']=='beam' else plate
        params=design(tree,stock,lock,wall,family,amount)
        doc.recompute()
        tip=tree.tip.Name
        solid(tree.tip.Shape)
        doc.saveAs(str(out/'model.FCStd'))
    finally:
        App.closeDocument(doc.Name)
    doc=App.openDocument(str(out/'model.FCStd'))
    try:
        doc.recompute()
        obj=doc.getObject(tip)
        actual=solid(moved(obj.Shape,doc.Replacement.Placement))
        actual.exportStep(str(out/'model.step'))
    finally:
        App.closeDocument(doc.Name)
    checked=solid(Part.read(str(out/'model.step')))
    check(abs(actual.Volume-checked.Volume)<.001 and (actual.CenterOfMass-checked.CenterOfMass).Length<1e-5,
          'STEP round trip changed mass or registration.')
    local=moved(checked,pose.inverse())
    loss=[p.cut(local).Volume for p in protected(stock,lock)]
    check(max(loss)<.001,'A protected interface changed on STEP readback.')
    check(local.Volume<base.Volume-.01,'No material was removed.')
    mesh=MeshPart.meshFromShape(Shape=checked,LinearDeflection=.01,AngularDeflection=.10,Relative=False)
    mesh.write(str(out/'cad.stl'))
    return dict(volume=checked.Volume,tip=tip,cuts=tree.cuts,parameters=params,lockLossMm3=loss,
                faces=len(checked.Faces),closed=True,wallAllowance=wall)


def main(root):
    job=json.loads((root/'search.json').read_text())
    for name,key in zip(job['families'],job['ids']):
        out=root.parent/key
        out.mkdir()
        try:
            result=generate(job,out,name)
        except Exception as exc:
            traceback.print_exc()
            result={'error':str(exc) or 'The CAD kernel rejected this solid.'}
        (out/'result.json').write_text(json.dumps(result,allow_nan=False))


if __name__=='__main__':
    main(Path(sys.argv[1]))

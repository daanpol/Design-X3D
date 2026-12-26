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
    if family=='shoulders':
        d=math.sqrt(amount/(2*H))
        check(min(L,W)-2*d>wall,'Corner cuts would meet at the edge.')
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

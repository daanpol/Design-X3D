"""Verify the assembled STEP and its full-depth, constant-section member in the scanner frame."""
from pathlib import Path
import math
import json
import sys
import FreeCAD as App
import Part
from component_cad import publish
from redesign_cad import solid,check

V=App.Vector


def circles(s):
    return [e.Curve for e in s.Edges if isinstance(e.Curve,Part.Circle)
            and abs(e.Length-2*math.pi*e.Curve.Radius)<.0001]


def mouth_edges(shape,stock):
    r=[]
    X,Y,Z=[V(*a) for a in stock['axes']]
    for h in stock['holes']:
        center=V(*stock['center'])+X*h['xy'][0]+Y*h['xy'][1]
        mouths=[]
        for sign in (-1,1):
            p=center+Z*(sign*stock['size'][2]/2)
            matches=[c for c in circles(shape) if (c.Center-p).Length<.001 and abs(c.Radius-h['radius'])<.001
                     and abs(c.Axis.dot(Z))>.9999999]
            check(len(matches)==1,'A registered bore mouth is missing or changed.')
            c=matches[0]
            mouths.append(dict(center=list(c.Center),radius=c.Radius,error=(c.Center-p).Length+abs(c.Radius-h['radius'])))
        r.append(mouths)
    return r


def fit(shape,stock,hole,pair,shaft):
    Z=V(*stock['axes'][2])
    cs=circles(shape)
    rod=[c for c in cs if abs(c.Radius-shaft['radius'])<.001]
    check(len(rod)==2,'Cannot confirm a full-length shaft.')
    v=rod[0].Axis
    cos=v.dot(Z)
    check(abs(cos)>.9994,'Unexpected mate axis.')
    low,high=sorted(c.Center.dot(Z) for c in rod)
    clear=[]
    for mouth in pair:
        p=V(*mouth['center'])
        check(low<=p.dot(Z)<=high,'A shaft no longer spans both mouths.')
        at=rod[0].Center+v*((p-rod[0].Center).dot(Z)/cos)
        d=(at-p).Length
        # The oblique shaft section lies between the inscribed and
        # circumscribed circles of the ellipse at this mouth.
        gap=[mouth['radius']-d-rod[0].Radius/abs(cos),mouth['radius']+d-rod[0].Radius]
        check(gap[0]>0 and max(abs(g-hole['clearance']) for g in gap)<=.1,'Radial clearance out of bounds.')
        clear.append(gap)
    heads=[c for c in cs if c.Radius>hole['radius'] and abs(c.Axis.dot(Z))>.9994]
    check(len(heads)==2,'Check the mating head manually.')
    head=min(heads,key=lambda c:abs((c.Center-V(*hole['center'])).dot(Z)))
    spread=head.Radius*math.sqrt(max(0,1-head.Axis.dot(Z)**2))
    axial=abs((head.Center-V(*hole['center'])).dot(Z))-hole['half']
    check(axial-spread>0,'Insufficient clearance under head.')
    return dict(mate=hole['mate'],mouthGaps=clear,headGap=[axial-spread,axial+spread])


def section_check(shape,stock,brief):
    # This gate is deliberately restricted to through-cut prismatic solids.
    Z=V(*stock['axes'][2])
    H=stock['size'][2]
    base=V(*stock['center'])
    faces=[]
    for f in shape.Faces:
        s=f.Surface
        check(isinstance(s,(Part.Plane,Part.Cylinder)),'Only plane and cylindrical through features are checked.')
        alignment=abs(s.Axis.dot(Z))
        if isinstance(s,Part.Cylinder):
            check(alignment>.9999999,'Transverse cutter requires a separate manufacturing review.')
        elif alignment>.9999999:
            check(abs(abs((f.CenterOfMass-base).dot(Z))-H/2)<.0001,'Internal shelf or blind cut.')
            faces.append(f)
        else:
            check(alignment<1e-6,'Oblique wall requires a separate manufacturing review.')
    check(len(faces)==2 and all(abs(f.Area*H-shape.Volume)<.001 for f in faces),
          'A single constant section with through features is required.')
    gaps=[]
    for i,e in enumerate(faces[0].Edges):
        for other in faces[0].Edges[:i]:
            if any((v.Point-w.Point).Length<1e-5 for v in e.Vertexes for w in other.Vertexes):
                continue
            gaps.append(e.distToShape(other)[0])
    least=min([H]+gaps)
    check(least>=brief['wall'],'Non-adjacent boundary spacing below the minimum wall.')
    return dict(spacing=least,thickness=H,axis=list(Z),through=True,
                build='Flat on the fitted base. Review underside support, heat and finishing allowance.')


def build(root):
    job=json.loads((root/'fit.json').read_text())
    stock=job['stock']
    idx=job['index']
    parts=job['parts']
    source=Path(job['source'])
    doc=App.openDocument(str(Path(job['child'])/'model.FCStd'))
    registered=[]
    for j,p in enumerate(parts):
        if j==idx:
            group=doc.Replacement
            tip=doc.getObject(job['tip'])
            ref=solid(Part.read(str(Path(job['child'])/'model.step')))
        else:
            ref=solid(Part.read(str(source/'parts'/(p['file']+'.step'))))
            group=doc.addObject('App::Part','Neighbour')
            group.Label=p['name']
            tip=doc.addObject('Part::Feature','Reference')
            tip.Shape=ref
            group.addObject(tip)
        p.update(group=group.Name,tip=tip.Name)
        registered.append(ref)
    publish(root,doc,parts,App.Placement(),10)
    readback=json.loads((root/'checked.json').read_text())
    solids=[]
    for old,p in zip(registered,readback):
        current=solid(Part.read(str(root/'parts'/(p['file']+'.step'))))
        check(abs(old.Volume-current.Volume)<.001 and old.cut(current).Volume<.001,
              'A placed body changed on assembly round trip.')
        solids.append(current)
    shape=solids[idx]
    holes=mouth_edges(shape,stock)
    mates=[]
    for h in parts[idx]['cylinders']:
        if not h.get('mate'):
            continue
        j=h['mate']-1
        shaft=next(c for c in parts[j]['cylinders'] if c.get('mate')==idx+1 and not c['cut'])
        pair=min(holes,key=lambda pp:((V(*pp[0]['center'])+V(*pp[1]['center']))*.5-V(*h['center'])).Length)
        mates.append(fit(solids[j],stock,h,pair,shaft))
    pairs=[]
    for j,p in enumerate(solids):
        for k,q in enumerate(solids[:j]):
            gap=p.distToShape(q)[0]
            check(gap>1e-5,'Touching bodies require a contact review.')
            pairs.append(dict(parts=[k+1,j+1],distance=gap))
    result=dict(mouths=holes,mates=mates,pairs=pairs,process=section_check(shape,stock,job['brief']))
    (root/'fit-result.json').write_text(json.dumps(result,allow_nan=False))


if __name__=='__main__':
    build(Path(sys.argv[1]).resolve())

"""Reopen the delivered STEP through FreeCAD independently of Meshsmith."""
import json
from pathlib import Path
import sys
import FreeCAD
import Part
import MeshPart


def saddle_radius(face,span):
    """Recognise a rolling fillet from circular sections and opposite principal curvatures."""
    s = face.Surface
    if not isinstance(s, Part.BSplineSurface) or s.UDegree!=2 or s.NbUPoles!=3 or s.VDegree<3:
        return None
    u0,u1,v0,v1 = face.ParameterRange
    radii = []
    try:
        for t in (.2,.5,.8):
            v = v0+t*(v1-v0)
            a,b = face.curvatureAt((u0+u1)/2,v)
            if a*b>=0:
                return None
            points = [face.valueAt(u,v) for u in (u0,(u0+u1)/2,u1)]
            radii.append(Part.Arc(*points).toShape().Curve.Radius)
    except (Part.OCCError,ValueError,RuntimeError,AttributeError):
        return None
    r = sum(radii)/len(radii)
    if 0<r<span*.1 and max(radii)-min(radii)<.02*r:
        return r
    return None


folder=Path(sys.argv[1])
shape=Part.read(str(folder/'model.step'))
if shape.isNull() or not shape.Faces:
    raise ValueError('STEP contains no faces')
faces=shape.Faces
solids=shape.Solids
bounds=shape.BoundBox
# FreeCAD can include the control polygon in a curved B-spline bounding box.
span=float(sys.argv[2])
deflection=max(.001, span*0.00012)
multi=(folder/'regions.json').exists()
plan = (folder/'plan.json').is_file() and json.loads((folder/'plan.json').read_text()).get('kind')
inspect_blends = plan in ('library','joint')
mesh=MeshPart.meshFromShape(Shape=shape,LinearDeflection=deflection,AngularDeflection=.14,Relative=False,Segments=multi or inspect_blends)
if not 0<mesh.CountFacets<=1500000:
    raise ValueError('STEP tessellation outside the supported range')
mesh.write(str(folder/'cad.stl'))
cylinders=[]
for f in faces:
    s=f.Surface
    if isinstance(s, Part.Cylinder):
        cylinders.append(dict(axis=list(s.Axis),center=list(s.Center),radius=s.Radius,area=f.Area))
# A solid plus loose faces must never get the same status as one closed part.
closed=bool(solids) and all(s.isClosed() and s.isValid() for s in solids) and sum(len(s.Faces) for s in solids)==len(faces)
data=dict(freecad='.'.join(FreeCAD.Version()[:3]),valid=shape.isValid(),closed=closed,solids=len(solids),
          faces=len(faces),volume=sum(abs(s.Volume) for s in solids) if closed else None,area=shape.Area,
          cylinders=cylinders,deflection=deflection,triangles=mesh.CountFacets)
if plan=='joint':
    from passage_check import audit_passages
    data['passages'] = audit_passages(shape,folder)
if inspect_blends and mesh.countSegments()==len(faces):
    # These are surface-type hints, not reconstructed history for an imported assembly.
    groups = {'fillet':[], 'chamfer':[]}
    for i,f in enumerate(faces):
        u,v,a,b = f.ParameterRange
        s = f.Surface
        radius = saddle_radius(f,span)
        kind = 'fillet' if radius else None
        if isinstance(s, Part.Toroid) and s.MinorRadius < span*.025:
            kind = 'fillet'
        if isinstance(s, Part.Cylinder) and s.Radius < span*.012 and v-u<3.2:
            kind = 'fillet'
        if isinstance(s, Part.Cone) and .42 < abs(s.SemiAngle) < 1.18 and b-a < span*.025:
            kind = 'chamfer'
        if kind:
            ids = list(mesh.getSegment(i))
            if ids and ids[-1]-ids[0]+1==len(ids):
                if radius:
                    data.setdefault('saddles',[]).append(dict(radius=radius,start=ids[0],end=ids[-1]+1))
                groups[kind].append([ids[0],ids[-1]+1])
    if plan=='library':
        data['surfaceHints'] = [dict(finish=k,ranges=r) for k,r in groups.items() if r]
if multi:
    from seams import audit
    data['regions']=audit(folder,shape,mesh)
(folder/'readback.json').write_text(json.dumps(data,allow_nan=False),encoding='utf-8')

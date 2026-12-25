"""Reopen the delivered STEP through FreeCAD independently of Meshsmith."""
import json
from pathlib import Path
import sys
import FreeCAD
import Part
import MeshPart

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
mesh=MeshPart.meshFromShape(Shape=shape,LinearDeflection=deflection,AngularDeflection=.14,Relative=False,Segments=multi)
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
if multi:
    from seams import audit
    data['regions']=audit(folder,shape,mesh)
(folder/'readback.json').write_text(json.dumps(data,allow_nan=False),encoding='utf-8')

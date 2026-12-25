"""Conservative faceted fallback from the exact selected STL. FreeCAD Python."""
import sys
from pathlib import Path
import FreeCAD
import Mesh
import Part

root=Path(sys.argv[1])
mesh=Mesh.Mesh(str(root/'source.stl'))
if mesh.CountFacets>20000 or not mesh.isSolid():
    raise ValueError('Faceted fallback needs one closed STL up to 20,000 triangles.')
shape=Part.Shape()
shape.makeShapeFromMesh(mesh.Topology,1e-6)
if len(shape.Shells)!=1 or not shape.Shells[0].isClosed():
    raise ValueError('The selected mesh does not form one closed shell.')
solid=Part.makeSolid(shape.Shells[0])
if not solid.isValid() or not solid.isClosed() or solid.Volume<=0:
    raise ValueError('Invalid faceted solid.')
solid.exportStep(str(root/'model.step'))

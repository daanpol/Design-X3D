"""Conservative faceted fallback from the exact selected STL. FreeCAD Python."""
import sys
from pathlib import Path
import FreeCAD
import Mesh
import Part

root=Path(sys.argv[1])
mesh=Mesh.Mesh(str(root/'source.stl'))
if mesh.CountFacets > 20000:
    raise ValueError('Faceted fallback supports up to 20,000 triangles.')
shape=Part.Shape()
shape.makeShapeFromMesh(mesh.Topology,1e-6)
if len(shape.Shells) != 1 or len(shape.Shells[0].Faces) != mesh.CountFacets:
    raise ValueError('Expected one connected shell with all source faces.')
if not mesh.isSolid():
    shell = shape.Shells[0]
    if shell.isClosed() or not shell.isValid():
        raise ValueError('Expected a valid open shell.')
    shell.exportStep(str(root/'model.step'))
    sys.exit(0)
if not shape.Shells[0].isClosed():
    raise ValueError('The selected mesh does not form one closed shell.')
solid=Part.makeSolid(shape.Shells[0])
if not solid.isValid() or not solid.isClosed() or solid.Volume<=0:
    raise ValueError('Invalid faceted solid.')
solid.exportStep(str(root/'model.step'))

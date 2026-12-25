"""Generate original test geometry with FreeCAD's Python. Millimetres, Z up."""
import sys
from pathlib import Path
import math
import FreeCAD as App
import Part
import MeshPart

v=App.Vector
root=Path(sys.argv[1])
root.mkdir(parents=True,exist_ok=True)
housing=Part.makeBox(110,62,14,v(-55,-31,0)).fuse(Part.makeCylinder(25,24))
for x in (-43,43):
    for y in (-20,20):
        housing=housing.cut(Part.makeCylinder(4,16,v(x,y,-1)))
housing=housing.cut(Part.makeCylinder(12,26,v(0,0,-1))).cut(Part.makeCylinder(17,9,v(0,0,16)))
housing=housing.removeSplitter()
assert housing.isValid() and len(housing.Solids)==1
MeshPart.meshFromShape(Shape=housing,LinearDeflection=.04,AngularDeflection=.135,Relative=False).write(str(root/'bearing.stl'))
# Open doubly curved skin. Its boundary is intentional.
surface=Part.BSplineSurface()
surface.interpolate([[v(1200*i/14, 640*j/12, 72*math.sin(math.pi*i/14)+55*math.sin(math.pi*j/12)+22*math.sin(3*math.pi*j/12)*(i/14)**2) for j in range(13)] for i in range(15)])
MeshPart.meshFromShape(Shape=surface.toShape(),LinearDeflection=.12,AngularDeflection=.08,Relative=False).write(str(root/'skin.stl'))

import sys
from pathlib import Path
import math
import FreeCAD as App
import MeshPart,Part
V=App.Vector
root=Path(sys.argv[1])
root.mkdir(parents=True,exist_ok=True)
def write(name,s):
    s.rotate(V(),V(2,-3,1),66)
    s.translate(V(63,-51,38))
    MeshPart.meshFromShape(Shape=s,LinearDeflection=.01,AngularDeflection=.09,Relative=False).write(str(root/(name+'.stl')))
s=Part.makeCylinder(20,8).fuse(Part.makeCylinder(12,40))
s=s.cut(Part.makeCylinder(6,42,V(0,0,-1))).removeSplitter()
write('spindle',s)
s=Part.makeBox(75,42,12,V(-37.5,-21,0))
for x in (-25,25):
    s=s.cut(Part.makeCylinder(5,14,V(x,0,-1)))
write('plate',s)
for a,name in ((1,'horn'),(.62,'oval')):
    wires=[]
    for i,r in enumerate([14,18,16,12,15]):
        e=Part.Ellipse(V(2*i,0,10*i),r,r*a).toShape()
        wires.append(Part.Wire([e]))
    write(name,Part.makeLoft(wires,True,False))
s=Part.makeBox(90,48,14,V(-45,-24,0))
s=s.makeFillet(6,[e for e in s.Edges if abs(e.Length-14)<.01])
s=s.makeChamfer(1.5,[e for e in s.Edges if e.BoundBox.ZMin>13.999])
for x in (-27,27):
    s=s.cut(Part.makeCylinder(6,16,V(x,0,-1)))
s=s.makeChamfer(1,[e for e in s.Edges if e.BoundBox.ZMin>13.999 and abs(e.Length-12*math.pi)<.001])
write('flange',s)
s=Part.makeCylinder(22,16).cut(Part.makeCylinder(8,16))
s=s.makeFillet(2.5,[e for e in s.Edges if e.BoundBox.ZMin>15.999 and abs(e.Length-44*math.pi)<.001])
s=s.makeChamfer(1.2,[e for e in s.Edges if e.BoundBox.ZMax<.001 and abs(e.Length-16*math.pi)<.001])
write('washer',s)
s=Part.makeBox(72,40,9)
s=s.makeChamfer(4,[e for e in s.Edges if abs(e.Length-9)<.001])
write('bevel',s)

s=Part.makeBox(100,64,16,V(-50,-32,0))
s=s.makeFillet(9,[e for e in s.Edges if abs(e.Length-16)<.001])
s=s.makeChamfer(1.6,[e for e in s.Edges if e.BoundBox.ZMin>15.999])
s=s.cut(Part.makeCylinder(16,18,V(0,0,-1)))
s=s.makeFillet(2.5,[e for e in s.Edges if e.BoundBox.ZMin>15.999 and abs(e.Length-32*math.pi)<.001])
for x in (-37,37):
    for y in (-20,20):
        s=s.cut(Part.makeCylinder(4.5,18,V(x,y,-1)))
s=s.makeChamfer(1,[e for e in s.Edges if e.BoundBox.ZMin>15.999 and abs(e.Length-9*math.pi)<.001])
MeshPart.meshFromShape(Shape=s,LinearDeflection=.01,AngularDeflection=.09,Relative=False).write(str(root/'mount.stl'))

# Rotated, off-centre perpendicular joint and a sharp negative control.
for i,r in enumerate([2.7,1.4,0]):
    a=Part.makeCylinder(20,82,V(-34,0,0),V(1,0,0))
    a.rotate(V(),V(1,0,0),180)
    s=a.fuse(Part.makeCylinder(11,37))
    if r:
        e=next(e for e in s.Edges if 'BSpline' in e.Curve.TypeId)
        s=s.makeFillet(r,[e])
    assert s.isValid()
    write('joint'+str(i),s)

# Independent tee stock. Through, capped and blind branches share the same exterior.
def tee(name, length, offset, height, main, boss, fillet, run, branch, bottom=0, baffle=False):
    barrel = Part.makeCylinder(main,length,V(-offset,0,0),V(1,0,0))
    barrel.rotate(V(),V(1,0,0),180)
    s = barrel.fuse(Part.makeCylinder(boss,height))
    edge = next(e for e in s.Edges if 'BSpline' in e.Curve.TypeId)
    s = s.makeFillet(fillet,[edge])
    s = s.cut(Part.makeCylinder(run,length+4,V(-offset-2,0,0),V(1,0,0)))
    if branch:
        s = s.cut(Part.makeCylinder(branch,height+2-bottom,V(0,0,bottom)))
    if baffle:
        s = s.fuse(Part.makeCylinder(run+1,2,V(25,0,0),V(1,0,0)))
    assert s.isValid() and len(s.Solids)==1
    write(name,s)

tee('tee',106,42,54,26,15.5,3.6,19,10.8)
tee('thin',88,48,39,20,10,1.8,17,7.2)
tee('barrel',92,37,48,23,12,2.4,16,0)
tee('blind',106,42,54,26,15.5,3.6,19,10.8,23)
tee('blocked',106,42,54,26,15.5,3.6,19,10.8,0,True)

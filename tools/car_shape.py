"""A closed parametric hatchback with fixed wheels. Dimensions are millimetres."""
from pathlib import Path
import sys
import struct

import numpy as np
from scipy.interpolate import PchipInterpolator

sys.path.append(str(Path(__file__).resolve().parents[1]/".work"/"car-lib"))
import manifold3d as m


AXLES = (825,3475)
BOUNDS = (0,-900,0,4300,900,1450)
PARAMS = ("nose","screen","drop","tuck","glass","bonnet")
SMOOTH = ("rounding","sweep","slope","tail","floor","shoulder")
# All profiles share the widest section at x=2250.
BASE = [0.,0.,0.,0.,0.,0.]


def sections(params, smooth=False, broad=False):
    nose,screen,drop,tuck,glass,bonnet = params
    x = np.arange(0,4301,25)
    def curve(xs,ys):
        return PchipInterpolator(xs,ys)(x)
    roof = curve([0,125,450,1110-430*screen,1490,1900,2250,2775,3100,3460,3830,4175,4300],
                 [690-245*nose,805-175*nose,835-75*nose+40*bonnet,865+60*bonnet,
                  1280+110*screen,1436,1450,1440,1425-18*drop,1410-103*drop,
                  1388-232*drop,1310-325*drop,1175-306*drop])
    width = curve([0,150,500,1300,2250,3000,3500,3950,4300],
                  [790-165*nose,858-68*nose,881,893,900,896,883-12*tuck,870-56*tuck,835-165*tuck])
    # Fullest roof section fixes the frontal outline. Glass varies fore and aft.
    fraction = np.minimum(1,np.abs(x-2250)/900)
    crown = width*(.853-(.098-.098*glass)*fraction)
    sill = np.minimum(roof-100,800)
    bottom = 158+np.maximum(0,(x-3450)/850)**2*75*drop + np.maximum(0,(425-x)/425)**2*62*nose
    if smooth:
        # A continuous hood and screen and a truncated tail. The entire middle
        # ring stays unchanged, with the original 158 mm minimum underbody gap.
        rounding,sweep,slope,tail,floor,shoulder=params
        roof=curve([0,50,175,450,900,1350,1750,2250,2550,3000,3500,4000,4300],
                   [630-165*rounding,720-135*rounding,815-95*rounding,
                    855+87*sweep,1020+132*sweep,1255+80*sweep,1410,1450,1445,
                    1430-56*slope,1410-154*slope,1375-255*slope,1350-304*slope])
        width=curve([0,50,175,400,700,1400,2250,2750,3250,3750,4300],
                    [680-295*rounding,765-112*rounding,830-42*rounding,875,
                     893,898,900,898-14*tail,893-54*tail,886-105*tail,875-165*tail])
        bottom=curve([0,120,350,825,2250,3050,3500,4300],
                     [226+62*rounding,180,158,158,158,158,158+23*floor,158+137*floor])
        crown=width*(.853-.045*(1-shoulder)*fraction)
        sill=np.minimum(roof-100,800)
    belt = sill+(roof-sill)*.80
    # Half of a ring, from the belly outwards up the passenger side.
    half = [(0*width,bottom),(.84*width,bottom),(.95*width,bottom+24),
            (.993*width,np.minimum(bottom+77,bottom+.32*(sill-bottom))),(width,.5*(bottom+sill)),(.996*width,sill-35),
            (.978*width,sill),(.94*width,sill+.09*(roof-sill)),
            (crown+.04*width,belt),(crown,roof-35),(.89*crown,roof-10),(0*width,roof)]
    # At short sections the upper belt cannot sit higher than the roof bevel.
    half[8]=(crown+.04*width,np.minimum(belt,roof-50))
    if broad:
        # A broader crown adds material near the roof centre while the peak
        # height and wheel positions remain unchanged.
        blend=np.exp(-((x-2250)/560)**4)
        half[10]=(.89*crown,roof-10+7*blend)
    profile=half+[(-y,z) for y,z in half[-2:0:-1]]
    return np.stack([np.column_stack((x,y,z)) for y,z in profile],axis=1)


def shell(params,smooth=False,broad=False):
    points=sections(params,smooth,broad)
    n,k=points.shape[:2]
    faces=[]
    for i in range(n-1):
        for j in range(k):
            a=i*k+j
            b=i*k+(j+1)%k
            faces.extend(((a,b,a+k),(b,b+k,a+k)))
    for j in range(1,k-1):
        faces.extend(((0,j+1,j),((n-1)*k,(n-1)*k+j,(n-1)*k+j+1)))
    mesh=m.Mesh(points.astype(np.float32).reshape(-1,3),np.array(faces,dtype=np.uint32))
    return m.Manifold(mesh)


def cylinder(x,y,r,width):
    return m.Manifold.cylinder(width,r,-1,64,True).rotate((90,0,0)).translate((x,y,322))


def car(params,smooth=False,broad=False):
    if len(params)!=6 or not all(0<=v<=1 for v in params):
        raise ValueError("Car design variables must lie between zero and one.")
    body=shell(params,smooth,broad)
    for x in AXLES:
        for sign in (-1,1):
            body-=cylinder(x,sign*850,362,406)
            body+=cylinder(x,sign*704,97,212)
            body+=cylinder(x,sign*791,322,218)
    if body.volume()<=0 or len(body.decompose())!=1 or not np.allclose(body.bounding_box(),BOUNDS,atol=.001,rtol=0):
        raise ValueError("The car must be a single solid with the original envelope.")
    # Keep a 1500 x 1220 x 960 passenger box completely enclosed.
    cabin=m.Manifold.cube((1500,1220,960)).translate((1500,-610,260))
    if (cabin-body).volume()>.01:
        raise ValueError("The passenger box intersects the exterior.")
    return body


def stl(body):
    mesh=body.to_mesh()
    tri=mesh.vert_properties[mesh.tri_verts,:3]
    normal=np.cross(tri[:,1]-tri[:,0],tri[:,2]-tri[:,0])
    length=np.linalg.norm(normal,axis=1)
    if not np.all(length>0):
        raise ValueError("Degenerate triangle in car mesh.")
    records=np.zeros(len(tri),dtype=[("n","<3f4"),("xyz","<9f4"),("attribute","<u2")])
    records["n"]=normal/length[:,None]
    records["xyz"]=tri.reshape(-1,9)
    return bytes(80)+struct.pack("<I",len(tri))+records.tobytes()

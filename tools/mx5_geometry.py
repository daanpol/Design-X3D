"""Parametric implicit wishbone. Concept interfaces, not replacement dimensions."""
from pathlib import Path
import json
import sys
import numpy as np
import pyvista as pv
from tet_mesh import surface
from mx5_loads import study

# axis, bore radius, start and end of positive axial contact band
# (mirrored except for continuous bands starting at 0)
PORTS = dict(front=[0,14,0,18],rear=[0,14,0,18],ball=[2,17,0,14],
             spring=[0,7,18,28],bar=[2,6,0,9])
# Front and trailing leg half-widths and heights, rear split, tie width, outer depth.
VARIANTS = [
    ("Full web",   29,23,26,22,0, 0,26),
    ("Open fork",  22,24,18,20,0, 0,27),
    ("Split heel", 19,25,15,19,12,0,28),
    ("Bridge",     20,26,15,18,0,12,30),
    ("Twin rib",   17,25,14,18,11,10,31),
    ("Deep spine", 18,29,17,22,0, 0,33),
    ("Fan",        17,29,13,19,11,0,33),
    ("Arch",       20,28,15,20,0, 9,32),
    ("Blade",      14,31,12,24,0, 0,34),
    ("Blade fork", 14,32,12,22,10,0,34),
]


def blend(a,b,w):
    if not w:
        return np.minimum(a,b)
    return np.minimum(a,b)-.25/w*np.maximum(w-np.abs(a-b),0)**2


def build(path,points,spec,h=1.2,blank=False,relief=None):
    name,fw,fh,rw,rh,split,bridge,tip = spec
    F,R,B,D,L = [np.asarray(points[k],float) for k in PORTS]
    # The design assumes a common X hinge and a flat nominal lower arm.
    if np.any(F!=0) or np.any(R[1:]!=0) or R[0]>=-240 or B[2]!=0 or D[2]<17:
        raise ValueError("Check layout")
    phase = .071 if spec in VARIANTS[:3] else .314
    start = np.array([-380,-40,-55],float)+phase
    shape = np.ceil(([100,400,60]-start)/h).astype(int)
    x,y,z = [a.astype('f') for a in np.ogrid[tuple(slice(start[i],start[i]+h*n-.01,h) for i,n in enumerate(shape))]]
    xyz = [x,y,z]
    phi = np.full(shape,1e3,dtype='f')
    def leg(a,b,w1,w2,d1,d2,k=10,offset=-3):
        nonlocal phi
        a,b = np.array(a)[:2],np.array(b)[:2]
        dx,dy = (b-a)[:2]
        t=np.clip(((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy),0.,1.)
        r2=(x-a[0]-t*dx)**2+(y-a[1]-t*dy)**2
        w=w1+(w2-w1)*t
        d=d1+(d2-d1)*t
        # Rounded superellipse. Increase section depth without filling the bay.
        f=((r2/(w*w))**1.5+(np.abs(z-offset)/d)**3)**(1/3)
        phi=blend(phi,(f-1)*np.minimum(w,d),k)
    neck=D[:2]+[0,-27]
    toe=B[:2]+[-6,-28]
    knee=R[:2]+[88,128]
    elbow=D[:2]+[-72,-6]
    leg(F[:2]+[0,16],neck,19,fw,15,fh)
    leg(neck,toe,fw+2,29,fh,tip,13,-6)
    leg(toe,B,28,23,tip*.85,16,9)
    leg(R[:2]+[6,14],knee,19,rw,15,rh)
    leg(knee,elbow,rw,rw+2,rh,rh+2,12)
    if split:
        leg(elbow,neck,rw+2,19,rh+1,fh,13)
        leg(knee+[15,13],toe,split,split+6,rh*.70,tip*.73,10)
    else:
        leg(elbow,toe,rw+2,24,rh+2,tip*.88,14)
    if bridge:
        leg(knee+[18,6],[-125,96],bridge+1,bridge,13,14,9)
        leg([-125,96],[0,132],bridge,bridge+4,14,17,9)
    leg([0,L[1]-9],L,19,12,17,11,9,0)
    # A fork for the coilover eye with two ears and a relieved floor.
    for sign in (-1,1):
        a=D[:2]+[sign*23,0]
        leg(neck,a,19,10.5,fh*.84,24,9,-3)
        leg(a,toe,11,23,24,tip*.87,8,-4)
        if relief and relief["rib"]:
            # Run a tapered buttress into the outboard face of each lug.
            side=relief["rib"]
            foot=D[:2]+[sign*(22+side*.4),-19]
            leg(D[:2]+[sign*6,-68],foot,10,side,21,28,12,-1)
            leg(foot,a,side,10,27,19,10,2)
    def cyl(c,axis,r,half,fillet=0):
        radial=np.sqrt(sum((xyz[i]-c[i])**2 for i in range(3) if i!=axis))-r+fillet
        axial=np.abs(xyz[axis]-c[axis])-half+fillet
        return np.minimum(np.maximum(radial,axial),0)+np.sqrt(np.maximum(radial,0)**2+np.maximum(axial,0)**2)-fillet
    for c,axis,r,half in [(F,0,26,25),(R,0,26,25),(B,2,30,20),(D,0,17,32),(L,2,15,13)]:
        phi=blend(phi,cyl(c,axis,r,half,2),8)
    # Machine boss faces and radial bores after the structural blends.
    for key,c,r,half in [('front',F,24,25),('rear',R,24,25),('ball',B,28,20),
                          ('spring',D,15,32),('bar',L,13,13)]:
        axis,inner,*_=PORTS[key]
        radial=np.sqrt(sum((xyz[i]-c[i])**2 for i in range(3) if i!=axis))
        axial=np.abs(xyz[axis]-c[axis])
        # A vertical spotface must extend to free space, even with deeper ribs.
        recess=np.minimum(r-radial,axial-half)
        if axis==0:
            recess=np.minimum(recess,half+16-axial)
        phi=np.maximum(phi,recess)
        if not blank:
            phi=np.maximum(phi,np.minimum(inner-radial,half+5-axial))
    # Clear the eye between the lugs, including its access from above.
    u=np.abs(x-D[0])-15
    corner=relief["corner"] if relief else 6
    v=np.abs(y-D[1])-(23+(corner-6)*.52)
    w=1-z
    slot= -blend(-u,-v,corner)
    slot= -blend(-slot,-w,8)
    phi=np.maximum(phi,-slot)
    grid=pv.ImageData(dimensions=shape,spacing=(h,)*3,origin=start)
    # Avoid isovalues that coincide exactly with a grid corner in float32.
    if phase!=.071:
        phi[np.abs(phi)<.0008]=.0008
    grid.point_data["d"]=phi.ravel(order='F')
    body=grid.contour([0],method="flying_edges").clean().triangulate(pass_lines=False,pass_verts=False)
    body=pv.PolyData(body.points,body.faces)
    body=body.decimate_pro(.74,preserve_topology=True,boundary_vertex_deletion=False).clean()
    if body.n_open_edges or body.connectivity().cell_data['RegionId'].max()!=0:
        edges=body.extract_feature_edges(feature_edges=False,manifold_edges=False)
        raise ValueError(("Open or disconnected",name,body.n_open_edges,edges.points[:10]))
    body=body.compute_normals(auto_orient_normals=True,consistent_normals=True,split_vertices=False)
    body.save(path,binary=True)
    p,t,key=surface(path)
    a,b,c=p[t].transpose(1,0,2)
    vol=np.sum(a*np.cross(b,c))/6
    edges=np.sort(t[:,[[0,1],[1,2],[2,0]]].reshape(-1,2),axis=1)
    if vol<=0 or np.any(np.unique(edges,axis=0,return_counts=True)[1]!=2):
        raise ValueError("Check finished STL")
    return dict(name=name,parameters=list(spec[1:]),hash=key,volume=vol,mass=vol*.0000027,
                faces=len(t),vertices=len(p),pitch=h)


def generate(folder):
    run=study()
    if run!=json.loads((folder/"loads.json").read_text()):
        raise ValueError("Run mx5_loads.py for this geometry first")
    dest=folder/"parts.json"
    parts=json.loads(dest.read_text())["parts"] if dest.exists() else []
    for i,spec in enumerate(VARIANTS):
        if i<len(parts):
            if surface(folder/f"{i}.stl")[2]!=parts[i]["hash"] or list(spec[1:])!=parts[i]["parameters"]:
                raise ValueError("Stale geometry. Use a new directory.")
            continue
        part=build(folder/f"{i}.stl",run["points"],spec)
        parts.append(part)
        print(i,part["name"],round(part["mass"],3),part["faces"],flush=True)
        (folder/"parts.json").write_text(json.dumps(dict(ports=PORTS,parts=parts),indent=2))


if __name__=="__main__":
    generate(Path(sys.argv[1]))

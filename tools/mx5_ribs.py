"""Solid, open-section design space around the NA wishbone's five locked axes."""
import json
from pathlib import Path
import subprocess
import sys
import numpy as np
import pyvista as pv
from mx5_geometry import PORTS, blend
from mx5_loads import study
from tet_mesh import surface

TI = dict(name="Ti-6Al-4V",E=113800.,nu=.34,density=4430.)
ROOT = Path(__file__).resolve().parents[1]
# Front half width, depth, web, rear width and depth, fork width, drop,
# bow and route. The truss interpretation is described in blank().
SEEDS = [
    ("Straight", 10,26,10, 10,14, 11,23, 0),
    ("Flanged",  12,29, 5,  9,15, 11,26, 0),
    ("Arched",   11,30, 5,  9,14, 11,26,28),
    ("Narrow",    9,26, 4,  8,12,  9,23, 0),
    ("Direct",   10,26,10,  9,15, 11,23, 0,"toe"),
    ("Chord",    12,31, 5,  9,18, 11,27, 0,"toe"),
    ("Light",    10,30, 4,  8,14,  9,25, 0,"toe"),
    ("Girder",   12,35, 5,  9,22, 12,30, 0,"girder"),
    ("Space frame", 8,25,5.5, 10,0,9,29,1,"truss"),
    ("Twin truss",  8,25,5.5,  6,20,9,30,1,"truss"),
    ("Tall truss",  8,31,5,    6,25,9,33,1,"truss"),
    ("Tie rod",   7.5,31,5,    9,0,9,33,1,"truss"),
]


def blank(path,points,spec,h=1.2):
    _,width,height,waist,back,depth,fork,drop,bow=spec[:9]
    route=spec[9] if len(spec)>9 else "ear"
    F,R,B,D,L=[np.asarray(points[k],float) for k in PORTS]
    start=np.array([-368,-34,-54])+.317
    shape=np.ceil(([88,386,54]-start)/h).astype(int)
    axes=[(s+np.arange(n)*h).astype("f") for s,n in zip(start,shape)]
    phi=np.full(shape,1e3,dtype="f")

    def box(a,b,pad,fn):
        lo=np.maximum(np.floor((np.minimum(a,b)-pad-start[:2])/h).astype(int),0)
        hi=np.ceil((np.maximum(a,b)+pad-start[:2])/h).astype(int)
        idx=tuple(slice(i,j) for i,j in zip(lo,hi))
        x,y,z=axes[0][idx[0],None,None],axes[1][None,idx[1],None],axes[2][None,None,:]
        phi[idx]=fn(phi[idx],x,y,z)

    def rib(a,b,w0,w1,d0,d1,mid0=0,mid1=0,web=None,k=9):
        a,b=np.array(a[:2]),np.array(b[:2])
        dx,dy=b-a
        def add(f,x,y,z):
            t=np.clip(((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy),0.,1.)
            r=np.hypot(x-a[0]-t*dx,y-a[1]-t*dy)
            w=w0+(w1-w0)*t
            d=d0+(d1-d0)*t
            u=np.abs(z-mid0-(mid1-mid0)*t)
            # Round the flange ends. Across the web taper back towards the
            # neutral axis, with extra stock near both rib junctions.
            if web is not None:
                relief=np.clip((.83-u/d)*2.8,0,1)
                root=np.clip(7*t,0,1)*np.clip(8*(1-t),0,1)
                w=w-np.maximum(w-web,0)*relief**2*(3-2*relief)*root
            q=((r/w)**3+(u/d)**3)**(1/3)-1
            return blend(f,q*np.minimum(w,d),k)
        box(a,b,max(w0,w1)+2*k+8,add)

    neck=D[:2]+[0,-45]
    aft=D[:2]+[-23,0]
    fore=D[:2]+[23,0]
    if route=="truss":
        # Chord radii, half-height, diagonal radii, rear chord, rear height,
        # outboard radius, keel depth and lateral spread are independent.
        def brace(a,b,r,s=None,k=5):
            a,b=np.array(a,float),np.array(b,float)
            v=b-a
            def span(f,x,y,z):
                q=[x-a[0],y-a[1],z-a[2]]
                t=np.clip(sum(d*w for d,w in zip(q,v))/(v@v),0.,1.)
                radial=np.sqrt(sum((d-t*w)**2 for d,w in zip(q,v)))
                return blend(f,radial-r-t*((s or r)-r),k)
            box(a[:2],b[:2],max(r,s or r)+2*k+3,span)
        # Diagonals alternate in elevation and support the outboard bosses.
        for sign in (-1,1):
            root=[0,13,sign*13]
            startp=[1,66,sign*(height-4)]
            link=[3,140,sign*height]
            endp=[4,197,sign*height]
            brace(root,startp,width+1,width)
            brace(startp,link,width)
            brace(link,endp,width,width+1)
            if sign<0:
                brace(startp,[3,140,height],waist)
            else:
                brace(root,[1,66,4-height],waist)
                brace(link,[4,197,-height],waist)
            brace(link,L,waist+1,waist+2)
            # Rear strut follows the ball-joint line. The final diagonal
            # joins into the shoulder to reduce outboard cantilever motion.
            if depth:
                chain=[[-313,12,sign*11],[-238,83,sign*depth],[-155,162,sign*depth],
                       [-77,237,sign*depth],[14,324,sign*11]]
                for m,(a,b) in enumerate(zip(chain,chain[1:])):
                    brace(a,b,back+.4,back)
                    if (m%2==0)==(sign==1):
                        brace(a,[*b[:2],-b[2]],waist-.3)
            elif sign==1:
                brace([-313,12,0],[22,332,0],back,back)
        hull=[13,248,-drop]
        tip=[32,326,-13]
        brace([4,197,-height],hull,fork+2,fork+3,8)
        brace(hull,tip,fork+3,fork+1,8)
        for side in (-1,1):
            eye=[4+side*24,246,22]
            head=[4+side*24,218,23]
            toe=[30+side*9,324,12]
            brace([4,197,height],head,fork+1,fork,7)
            brace(head,eye,fork)
            brace(eye,[4+side*24,277,19],fork)
            brace([4+side*24,277,19],toe,fork,fork+1)
            brace(eye,[4+side*(14+bow),246,-drop+4],fork+1,fork+1,7)
            brace([4+side*(14+bow),246,-drop+4],hull,fork+1)
            brace([4+side*(14+bow),246,-drop+4],toe,waist+1,waist+2)
        if len(spec)>10:
            # Support the hot rear-chord / clevis junction at both elevations.
            # The spring slot and all five cutters take priority over new braces.
            station,radius=spec[10:]
            frac=(station-237)/(324-237)
            for side in (-1,1):
                node=[-77+91*frac,station,side*(depth+(11-depth)*frac)]
                target=[-20,256,22] if side>0 else [-11,246,-drop+4]
                brace(node,target,radius,radius+1,8)
    else:
        rib(F[:2]+[0,12],neck,width,width+1,15,height,0,-2,waist)
        # Taper the unloaded end of the stabiliser branch.
        rib([2,L[1]],L,12,9,13,9,0,0,k=7)
        a=R[:2]+[10,12]
        if route=="girder":
            rib(a,B,back,back+3,17,depth,0,-1,5)
        elif route=="toe":
            rib(a,B,back,back,14,depth,0,-1)
        elif bow:
            knee=.52*a+.48*aft+[-.6*bow,.8*bow]
            rib(a,knee,back+2,back,14,depth)
            rib(knee,aft,back,back+1,depth,depth+5,0,-1)
        else:
            rib(a,aft,back+1,back,13,depth+3,0,-1)
        for sign,ear in [(-1,aft),(1,fore)]:
            rib(neck,ear,width+1,fork,height,drop,-2,-2,k=10)
            rib(ear,B,fork,13,drop,17,-2,-2,k=10)
        # Solid floor under the damper eye provides torsional continuity.
        rib(neck,D,12,18,11,9,-11,-13,k=6)
        rib(D,B,18,12,9,11,-13,-6,k=6)
    # Original face widths, bores, clevis gap, axes and pin centres.
    for key,c,r,half,seat in [('front',F,24.5,25,24),('rear',R,24.5,25,24),
                               ('ball',B,28.5,20,28),('spring',D,16,32,15),('bar',L,13.5,13,13)]:
        ax=PORTS[key][0]
        def boss(f,x,y,z):
            q=[x-c[0],y-c[1],z-c[2]]
            radial=np.hypot(q[(ax+1)%3],q[(ax+2)%3])
            axial=np.abs(q[ax])
            v=radial-r+1.6
            w=axial-half+1.6
            hub=np.minimum(np.maximum(v,w),0)+np.hypot(np.maximum(v,0),np.maximum(w,0))-1.6
            f=blend(f,hub,7)
            recess=np.minimum(seat-radial,axial-half)
            if ax==0:
                recess=np.minimum(recess,half+16-axial)
            return np.maximum(f,recess)
        box(c[:2],c[:2],60,boss)
    def slot(f,x,y,z):
        u=np.abs(x-D[0])-15
        v=np.abs(y-D[1])-28.2
        q=-blend(-u,-v,16)
        q=-blend(-q,z-1,8)
        return np.maximum(f,-q)
    box(D[:2],D[:2],54,slot)
    phi[np.abs(phi)<.0008]=.0008
    grid=pv.ImageData(dimensions=shape,spacing=(h,)*3,origin=start)
    grid.point_data["d"]=phi.ravel(order="F")
    if route!="ear":
        from skimage.measure import marching_cubes
        p,t,_,_=marching_cubes(phi,0,spacing=(h,)*3,allow_degenerate=False)
        raw=pv.PolyData(p+start,np.column_stack([np.full(len(t),3),t]))
    else:
        raw=grid.contour([0],method="flying_edges").clean()
    full=pv.PolyData(raw.points,raw.faces)
    for reduction in [.75,.61,.45,0]:
        mesh=full.decimate_pro(reduction,preserve_topology=True).clean() if reduction else full
        if not mesh.n_open_edges:
            break
    if mesh.n_open_edges or mesh.connectivity().cell_data['RegionId'].max()!=0:
        raise ValueError((spec,"Check fillets and connectivity",mesh.n_open_edges,
                          mesh.extract_feature_edges(feature_edges=False,manifold_edges=False).points[:5],
                          np.bincount(mesh.connectivity().cell_data["RegionId"])[:6]))
    mesh.compute_normals(auto_orient_normals=True,consistent_normals=True,split_vertices=False).save(path,binary=True)


def machine(folder,i,spec,material=TI):
    folder.mkdir(exist_ok=True,parents=True)
    file=folder/"parts.json"
    if not file.exists():
        (folder/"loads.json").write_text(json.dumps(study()))
        file.write_text(json.dumps(dict(material=material,ports=PORTS,parts=[])))
    manifest=json.loads(file.read_text())
    if manifest["material"]!=material or manifest["ports"]!=PORTS or json.loads((folder/"loads.json").read_text())!=study():
        raise ValueError("Material, interfaces or loads changed. Start a new study.")
    parts=manifest["parts"]
    if i<len(parts):
        rec=parts[i]
        if rec["parameters"]!=list(spec[1:]) or rec["hash"]!=surface(folder/f"{i}.stl")[2]:
            raise ValueError("Stale geometry")
        return rec
    if i!=len(parts):
        raise ValueError("Build candidates in sequence")
    blank(folder/f"blank{i}.stl",study()["points"],spec)
    subprocess.run(["node",ROOT/"tools/mx5_cut.mjs",folder,str(i)],cwd=ROOT,check=True)
    path=folder/f"{i}.stl"
    p,t,key=surface(path)
    a,b,c=p[t].transpose(1,0,2)
    vol=np.sum(a*np.cross(b,c))/6
    edges=np.sort(t[:,[[0,1],[1,2],[2,0]]].reshape(-1,2),axis=1)
    if vol<=0 or np.any(np.unique(edges,axis=0,return_counts=True)[1]!=2):
        raise ValueError("Invalid STL edges")
    rec=dict(hash=key,name=spec[0],parameters=list(spec[1:]),volume=vol,mass=vol*material["density"]*1e-9,
             vertices=len(p),faces=len(t),pitch=1.2)
    parts.append(rec)
    file.write_text(json.dumps(manifest,indent=2))
    print(i,spec[0],round(rec["mass"],3),rec["faces"],flush=True)
    return rec


if __name__=="__main__":
    for i,seed in enumerate(SEEDS):
        machine(Path(sys.argv[1]).resolve(),i,seed)

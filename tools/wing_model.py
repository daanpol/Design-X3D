"""Loft the selected airframes and send actual watertight solids to Design X3D."""
import argparse
import json
import uuid
import numpy as np
from car_study import ROOT, post
from car_shape import m, stl
from wing_aero import section, pod, HALF
from wing_check import panel, check


def loft(grid):
    n,k,_=grid.shape
    vertices=list(grid.reshape(-1,3))
    faces=[]
    for i in range(n-1):
        for j in range(k):
            a=i*k+j
            b=i*k+(j+1)%k
            faces.extend(((a,b,b+k),(a,b+k,a+k)))
    for i in [0,n-1]:
        ix=len(vertices)
        vertices.append(grid[i].mean(axis=0))
        for j in range(k):
            a=i*k+j
            b=i*k+(j+1)%k
            faces.append((ix,a,b) if i else (ix,b,a))
    xyz=np.array(vertices,dtype=np.float32)*1000
    tri=np.array(faces,dtype=np.uint32)
    a,b,c=xyz[tri].transpose(1,0,2)
    if np.sum(np.cross(a,b)*c)<0:
        tri=tri[:,[0,2,1]].copy()
    solid=m.Manifold(m.Mesh(xyz,tri))
    if solid.volume()<=0:
        raise ValueError(f"Bad loft {solid.status()}")
    return solid


def model(r):
    root,taper,sweep,twist,foil,nose,w,h=r["params"]
    slope=np.tan(np.radians(sweep))
    mount=r["mount"]
    x=.5-.5*np.cos(np.linspace(0,np.pi,65))
    up,lo=section(foil,x)
    u,z=np.r_[x[:0:-1],x]-.25,np.r_[up[:0:-1],lo]
    def station(y):
        if "cage" in r:
            from wing_cage import stations
            return stations(r,r["cage"],abs(y))
        f=abs(y)/HALF
        return .25*root+slope*abs(y),0.,root*(1-(1-taper)*f),np.deg2rad(twist*f)
    def wing(y):
        q,h0,c,t=station(y)
        xx=q+c*(u*np.cos(t)-z*np.sin(t))
        return np.column_stack((xx,y+0*u,h0+c*(z*np.cos(t)+u*np.sin(t))))
    body=loft(np.array([wing(y) for y in np.linspace(-HALF,HALF,121 if "cage" in r else 45)]))
    theta=np.arange(48)*np.pi/24
    def ring(t):
        return np.column_stack((t*(mount+nose)-nose+theta*0,.5*w*pod(t)*np.cos(theta),.5*h*pod(t)*np.sin(theta)))
    body+=loft(np.array([ring(t) for t in np.linspace(.001,.999,80)]))
    # Twin swept tip plates, a short motor mount and a single rear motor envelope.
    for sign in (-1,1):
        start,base,c,_=station(.746)
        def fin(t):
            local=c if "cage" in r else root*taper
            return np.column_stack((start+(.34+.36*t)*local+(.43-.27*t)*local*np.cos(theta),
                                    sign*(.746+.0028*np.sin(theta)),0*theta+base-.003+.085*t))
        body+=loft(np.array([fin(0.),fin(1.)]))
    def hub(a,b,radius):
        return m.Manifold.cylinder((b-a)*1000,radius,-1,48).rotate((0,90,0)).translate((a*1000,0,0))
    body+=hub(mount-.043,mount+.002,12)
    body+=hub(mount,mount+.028,13.85)
    body+=hub(mount+.025,mount+.044,3.8)
    # A display propeller locates the disc. Use the measured propeller curves for power.
    for sign in (-1,1):
        def blade(rad):
            f=rad/.1143
            angle=np.arctan2(.1524,2*np.pi*rad)
            a=(.005+.008*np.sin(np.pi*f)-.003*f)*np.cos(theta)
            b=.0017*np.sin(theta)
            t=a*np.cos(angle)+b*np.sin(angle)
            return np.column_stack((mount+.038+a*np.sin(angle)-b*np.cos(angle),
                                    sign*(.94*rad-.341*t),sign*(.341*rad+.94*t)))
        body+=loft(np.array([blade(rad) for rad in np.linspace(.002,.1143,24)]))
    if len(body.decompose())!=1 or abs(body.bounding_box()[4]-750)>.001:
        raise ValueError("Airframe is not one closed 1.5 m solid.")
    pack=m.Manifold.cube((106.5,35,21.5),True).translate((1000*r["pack"],0,0))
    if (pack-body).volume()>.001:
        raise ValueError("Battery protrudes from the outer mould line.")
    return body


def publish_solid(base,r):
    solid=model(r)
    report=post(base+"/geometry/inspect?format=stl&tolerance=.03",stl(solid))
    src=report["source"]
    if not src["closed"] or src["components"]!=1 or abs(src["volume_mm3"]/solid.volume()-1)>.0005:
        raise ValueError("STL validation failed")
    r["geometry"]=report["id"]


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port",type=int,default=5230)
    parser.add_argument("--cage",action="store_true")
    parser.add_argument("--birds",action="store_true")
    args=parser.parse_args()
    if args.birds:
        args.cage=True
    base="http://127.0.0.1:"+str(args.port)
    kind="birds" if args.birds else "cage" if args.cage else "search"
    study=json.loads((ROOT/".work"/f"wing-{kind}.json").read_text())
    for r in study["rows"]:
        if not args.cage:
            angle,cp,sm,cdi=check(panel(r["params"],20),r["cl"])
            r["vlm"]=dict(alpha=angle,cg=cp*r["mac"],sm=sm,cdi=cdi)
        publish_solid(base,r)
        print(r["title"],r["geometry"],flush=True)
    study["id"]=uuid.uuid4().hex
    target=ROOT/"out/geometry"/study["id"]
    target.mkdir()
    (target/"report.json").write_text(json.dumps(study,allow_nan=False))
    print(base+("/wing-cage.html?study=" if args.cage else "/wing.html?study=")+study["id"])


if __name__=="__main__":
    main()

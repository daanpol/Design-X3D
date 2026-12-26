"""Independent deterministic test instruments. No fitting or CAD runtime imports.

Only inputs/*.stl go to the server. Keep held-out exact meshes, surfaces and
registration in the scoring directory. Geometry and dimensions in mm.
"""
import argparse
import hashlib
import json
from pathlib import Path
import numpy as np
from scipy.spatial.transform import Rotation


class Shape:
    def __init__(self):
        self.pts = {}
        self.faces = []

    def node(self, p):
        return self.pts.setdefault(tuple(np.round(p, 9)), len(self.pts))

    def quad(self, a, b, c, d):
        a,b,c,d = [self.node(p) for p in (a,b,c,d)]
        for t in ((a,b,c),(c,d,a)):
            if len(set(t))==3:
                self.faces.append(t)

    def mesh(self):
        return np.array(list(self.pts)),np.array(self.faces)


def boom():
    # Rectilinear samples every 2 mm. Weld the six grids before adding noise.
    obj = Shape()
    size = [80,20,16]
    for k in range(3):
        i,j = (k+1)%3,(k+2)%3
        for sign in (-1,1):
            o = np.array([0.,-20.,-16.])
            if sign>0:
                o[k] += 2*size[k]
            u,v = 2*np.eye(3)[[i,j]]
            for a in range(size[i]):
                for b in range(size[j]):
                    p = o+a*u+b*v
                    points = [p,p+u,p+u+v,p+v]
                    obj.quad(*(points if sign>0 else points[::-1]))
    return obj.mesh()


def support():
    # Three adjoining bays. Each quad ring runs from the cylindrical
    # clearance wall to the rectangular skin, without a Boolean kernel.
    obj = Shape()
    for x,r in ((-36,5.25),(0,7.),(36,5.25)):
        corners=np.array([[-18,-23],[18,-23],[18,23],[-18,23]])
        p=np.vstack([np.linspace(a,b,24,endpoint=False) for a,b in zip(corners,np.roll(corners,-1,axis=0))])
        rim=p*r/np.linalg.norm(p,axis=1)[:,None]
        rings=np.linspace(rim,p,11)+[x,0]
        def at(xy,z):
            return np.r_[xy,z]
        for j in range(len(p)):
            k=(j+1)%len(p)
            for a,b in zip(rings,rings[1:]):
                for z in (-7,7):
                    q=[at(a[j],z),at(b[j],z),at(b[k],z),at(a[k],z)]
                    obj.quad(*(q if z>0 else q[::-1]))
            for ring,outside in ((rings[0],False),(rings[-1],True)):
                if outside and j//24 in (1,3) and abs((ring[j,0]+ring[k,0])/2)<53:
                    continue
                a,b=ring[[j,k]] if outside else ring[[k,j]]
                for z in range(-7,7):
                    obj.quad(at(a,z),at(b,z),at(b,z+1),at(a,z+1))
    return obj.mesh()


def shoulder_bolt(x):
    # Idealised shoulder, flat head and shank. Threads are outside the study.
    obj=Shape()
    t=np.arange(96)*np.pi/48
    def circle(r,z):
        return np.c_[x+r*np.cos(t),r*np.sin(t),np.full(len(t),z)]
    profile=[(0,-12),(5,-12),(5,7.3),(8,7.3),(8,12.3),(0,12.3)]
    for a,b in zip(profile,profile[1:]):
        p,q=circle(*a),circle(*b)
        for j in range(len(t)):
            k=(j+1)%len(t)
            obj.quad(p[j],p[k],q[k],q[j])
    return obj.mesh()


def write(path,tri):
    n=np.cross(tri[:,1]-tri[:,0],tri[:,2]-tri[:,0])
    data=np.zeros(len(tri),dtype=[('normal','<3f4'),('tri','<f4',(3,3)),('attr','<u2')])
    data['tri']=tri
    data['normal']=n/np.linalg.norm(n,axis=1)[:,None]
    raw=bytes(80)+len(tri).to_bytes(4,'little')+data.tobytes()
    with path.open('xb') as file:
        file.write(raw)
    return hashlib.sha256(raw).hexdigest()


def generate(root):
    root=Path(root)
    scans,truth=root/'inputs',root/'held-out'
    for d in (scans,truth):
        d.mkdir(exist_ok=False,parents=True)
    for name,components,seed,sd,euler,offset in [
        ('boom',[boom()],54673,.014,[0,0,0],[17.25,-8.5,31.125]),
        ('bolted',[support(),shoulder_bolt(-36),shoulder_bolt(36)],41921,.006,[13,-27,34],[-52,29,44])]:
        matrix=Rotation.from_euler('xyz',euler,degrees=True).as_matrix()
        rng=np.random.default_rng(seed)
        ref=dict(rotation=matrix.tolist(),translation=offset,seed=seed,noiseSigma=sd,parts=[])
        meshes=[]
        for i,(v,f) in enumerate(components):
            p=v@matrix.T+offset
            jitter=rng.normal(0,sd,p.shape)
            clean=p[f]
            scan=(p+jitter)[f]
            normal=lambda tri:np.cross(tri[:,1]-tri[:,0],tri[:,2]-tri[:,0])
            assert np.all((normal(clean)*normal(scan)).sum(axis=1)>0)
            ref['parts'].append(write(truth/(name+str(i)+'.stl'),clean))
            meshes.append(scan)
        triangles=np.vstack(meshes)
        rng.shuffle(triangles,axis=0)
        ref['sha256']=write(scans/(name+'.stl'),triangles)
        ref['triangles']=len(triangles)
        (truth/(name+'.json')).write_text(json.dumps(ref,indent=2))
        print(name,len(triangles),ref['sha256'])


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('destination',type=Path)
    generate(parser.parse_args().destination)

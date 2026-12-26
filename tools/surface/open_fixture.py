"""Synthetic open scan with a rolling fillet and an independent planar patch."""
import numpy as np
from scipy.spatial.transform import Rotation


def open_scan():
    vertices, triangles = [], []
    def grid(x,y,z,reverse=False,cut=False):
        pts = np.stack([x,y,z],axis=-1).reshape(-1,3)
        idx = np.arange(len(pts)).reshape(x.shape)
        a,b,c,d = [part.ravel() for part in (idx[:-1,:-1],idx[:-1,1:],idx[1:,1:],idx[1:,:-1])]
        faces = np.vstack([np.column_stack([a,b,c]),np.column_stack([a,c,d])])
        if cut:
            u,v,w = pts[faces].mean(1).T
            faces = faces[(w<0)|(np.hypot(u,v)>14)]
        triangles.append((faces[:,::-1] if reverse else faces)+sum(map(len,vertices)))
        vertices.append(pts)

    t,h = np.meshgrid(np.linspace(-2.95,2.95,161),np.linspace(-45,45,91))
    grid(h,-22*np.sin(t),22*np.cos(t),cut=True)
    t,h = np.meshgrid(np.linspace(-2.9,2.9,99),np.linspace(24.4,48,30))
    grid(11*np.cos(t),11*np.sin(t),h)

    # Offset-locus arcs between the two orthogonal supports, with a missing sector.
    t,v = np.meshgrid(np.linspace(-2.45,2.45,99),np.linspace(.01,.99,19))
    r = 2.2
    x,y = (11+r)*np.cos(t),(11+r)*np.sin(t)
    z = np.sqrt((22+r)**2-y*y)
    d = np.array([-(1-v)*np.cos(t),-(1-v)*np.sin(t)-v*y/(22+r),-v*z/(22+r)])
    grid(*(np.array([x,y,z])+r*d/np.linalg.norm(d,axis=0)),reverse=True)
    x,y = np.meshgrid(np.linspace(-22,22,44),np.linspace(-9,9,24))
    grid(x,y,55+0*x)
    pts = np.vstack(vertices)
    pts += np.random.default_rng(42).normal(0,.002,pts.shape)
    return Rotation.from_rotvec([.4,-.23,.7]).apply(pts)+[5,7,9],np.vstack(triangles)


if __name__=='__main__':
    from pathlib import Path
    from scan_fit import write_mesh
    import sys
    write_mesh(Path(sys.argv[1]),*open_scan())

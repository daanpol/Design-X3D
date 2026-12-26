"""Synthetic outside skin of a quarter bend with two straight connections."""
import numpy as np
from scipy.spatial.transform import Rotation


def quarter_scan(curved=True, reduced=True, scale=1):
    points,triangles = [],[]
    def grid(x,y,z,reverse=False):
        offsets = np.arange(x.size).reshape(x.shape)+sum(map(len,points))
        points.append(np.stack([x,y,z],axis=-1).reshape(-1,3))
        a,b,c,d = [p.ravel() for p in (offsets[:-1,:-1],offsets[:-1,1:],offsets[1:,1:],offsets[1:,:-1])]
        ids = np.vstack([np.column_stack([a,b,c]),np.column_stack([a,c,d])])
        triangles.append(ids[:,::-1] if reverse else ids)
    r,s = 8,11 if reduced else 8
    B = 28
    t,l = np.meshgrid(np.linspace(-2.87,2.87,115),np.linspace(.2,35,38))
    grid(B-s+l,-r*np.cos(t),-r*np.sin(t))
    grid(-s*np.cos(t),B-r+l,s*np.sin(t))
    if curved:
        # Use a cosine transition here, distinct from the cubic fitted law.
        a,p = np.meshgrid(np.linspace(0,np.pi/2,75),np.linspace(-1.35,1.35,45))
        f = r+(s-r)*np.sin(a)**2
        h = B-f*(1-np.cos(p))
        grid(B-s-h*np.sin(a),B-r-h*np.cos(a),f*np.sin(p),True)
    xyz = np.vstack(points)
    xyz += np.random.default_rng(59).normal(0,.006,xyz.shape)
    return Rotation.from_rotvec([.64,.42,-.9]).apply(xyz*scale)+[8,-3,26],np.vstack(triangles)


if __name__=='__main__':
    from pathlib import Path
    from scan_fit import write_mesh
    import sys
    write_mesh(Path(sys.argv[1]),*quarter_scan())

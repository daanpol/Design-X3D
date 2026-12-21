"""Build a volume mesh directly from one machined binary STL, in millimetres."""
from pathlib import Path
import hashlib
import time

import numpy as np


def surface(path):
    data = Path(path).read_bytes()
    if len(data) < 134 or int.from_bytes(data[80:84], "little") * 50 + 84 != len(data):
        raise ValueError("Expected a complete binary STL")
    tri = np.frombuffer(data, dtype=[("n", "<3f4"), ("p", "<f4", (3, 3)), ("a", "<u2")], offset=84)["p"]
    if not np.isfinite(tri).all():
        raise ValueError("Non-finite STL")
    v, f = np.unique(tri.reshape(-1, 3), axis=0, return_inverse=True)
    return v.astype(float), f.reshape(-1, 3).astype(np.int32), hashlib.sha256(data).hexdigest()


def generate(src, dst, size, tol):
    import pytetwild
    t0 = time.perf_counter()
    v, f, key = surface(src)
    if not (size>0 and tol>0 and np.isfinite(size+tol)):
        raise ValueError("Invalid edge size or surface tolerance")
    print("Meshing", key[:10], size, tol, flush=True)
    p, t = pytetwild.tetrahedralize(v, f, edge_length_abs=size, epsilon=tol/np.linalg.norm(np.ptp(v, axis=0)),
                                  num_threads=8, num_opt_iter=18, vtk_ordering=True)
    p, t = np.asarray(p, float), np.asarray(t, np.int32)
    a, b, c, d = p[t].transpose(1, 0, 2)
    vol = np.einsum("ij,ij->i", b-a, np.cross(c-a, d-a))/6
    x, y, z = v[f].transpose(1, 0, 2)
    ref = np.einsum("ij,ij->", x, np.cross(y, z))/6
    print(len(p), len(t), vol.min(), vol.sum(), ref, "time", round(time.perf_counter()-t0, 2), flush=True)
    if vol.min() <= 0 or ref <= 0 or abs(vol.sum()/ref-1) > .01:
        raise ValueError("Check orientation, element volume or STL volume drift")
    np.savez(dst, p=p, t=t, key=key, size=size, tol=tol, vol=vol.sum(), ref=ref)


if __name__ == "__main__":
    import sys
    generate(*sys.argv[1:3], *map(float, sys.argv[3:5]))

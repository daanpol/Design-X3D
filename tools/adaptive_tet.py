"""Nested local h-refinement on a single tagged, piecewise planar STL approximation."""
import base64
import gzip
import struct
import numpy as np
import ngsolve as ng
from scipy.spatial import cKDTree

# Fractional changes, in addition to the absolute location test in model units.
LIMITS = dict(peak=.02, p95=.02, maxMove=.005)
MAX_PASSES = 3
MAX_CELLS = 260000


def surface_layer(p, t, fields):
    """Indexed boundary with one adjacent element-centre value per face and load."""
    triangles = t[:, [[1,2,3], [0,3,2], [0,1,3], [0,2,1]]].reshape(-1,3)
    _, first, count = np.unique(np.sort(triangles, axis=1), axis=0, return_index=True, return_counts=True)
    first = first[count == 1]
    ids, faces = np.unique(triangles[first].ravel(), return_inverse=True)
    chunks = [struct.pack("<4I", 1, len(ids), len(first), len(fields)),
              p[ids].astype("<f4").tobytes(), faces.astype("<u4").tobytes()]
    chunks.extend(vm[first//4].astype("<f4").tobytes() for vm in fields)
    return base64.b64encode(gzip.compress(b"".join(chunks), compresslevel=3, mtime=0)).decode("ascii")


def regions_of_interest(centers, vm, h):
    # Include separated competing local maxima. A peak can switch between
    # symmetric corners before its magnitude changes appreciably.
    top = np.argsort(-vm)[:min(4096, len(vm))]
    sites = []
    for i in top:
        if vm[i] < .8 * vm[top[0]]:
            break
        if all(np.linalg.norm(centers[i] - x) > 2*h for x in sites):
            sites.append(centers[i])
            if len(sites) == 3:
                break
    return np.asarray(sites).tolist()


def requests(job, checks):
    mode = job.get("refinement", "off")
    if mode not in ("off", "auto", "always"):
        raise ValueError("Invalid refinement mode")
    if mode == "off":
        return [], []
    reference = job.get("reference")
    if reference is None and mode == "always":
        return ["requested"], []
    if not isinstance(reference, list) or len(reference) != len(checks):
        raise ValueError("Missing reference cases")
    reasons, sites = [], []
    for i, (a, b) in enumerate(zip(reference, checks), 1):
        for key in ("peak", "maxMove"):
            if not isinstance(a.get(key), (int, float)) or not 0 < a[key] < np.inf:
                raise ValueError("Invalid reference value")
            ceiling = job.get("ceilings", {}).get(key)
            if ceiling is not None and (not isinstance(ceiling, (float, int)) or not 0 < ceiling < np.inf):
                raise ValueError("Invalid design limit")
            crosses = ceiling is not None and ((a[key] <= ceiling) != (b[key] <= ceiling))
            if crosses or abs(b[key]/a[key]-1) > .02:
                reasons.append(f"LC{i} {key}")
        if a.get("peakAt") is not None:
            site = np.asarray(a["peakAt"], float)
            if site.shape != (3,) or not np.isfinite(site).all():
                raise ValueError("Invalid peak position")
            if not b.get("uniform") and np.linalg.norm(site-b["peakAt"]) > 2*job["h"]:
                reasons.append(f"LC{i} location")
            sites.append(site.tolist())
    if mode == "always" and not reasons:
        reasons.append("requested")
    return reasons, sites


def mark(centers, checks, anchors, h):
    # Each current P2 peak, each initial peak and each H8 peak gets a
    # neighbourhood. Bound the number of marked elements per site. Closure
    # may refine further elements to preserve conformity.
    tree = cKDTree(centers)
    focus = [p for c in checks for p in c["sites"]] + anchors
    distance, ids = tree.query(focus, k=min(len(centers), 42))
    mask = np.zeros(len(centers), bool)
    mask[ids[distance <= 1.5*h]] = True
    mask[tree.query([c["peakAt"] for c in checks])[1]] = True
    return mask


def compare(before, after, h):
    deltas = []
    for a, b in zip(before, after, strict=True):
        change = {k: abs(b[k]/a[k]-1) for k in LIMITS}
        change["shift"] = float(np.linalg.norm(np.subtract(b["peakAt"], a["peakAt"])))
        change["stable"] = bool(change["shift"] <= h and all(change[k] <= v for k,v in LIMITS.items()))
        deltas.append(change)
    return deltas


def solve_series(mesh, job, patches, regions, level_solver):
    h = job["h"]
    if not 0 < h < np.inf:
        raise ValueError("Invalid design pitch")
    levels, streak, marked, layers = [], 0, 0, []
    volume = ng.Integrate(1,mesh)
    for step in range(MAX_PASSES+1):
        p = mesh.ngmesh.Coordinates().copy()
        t = mesh.ngmesh.Elements3D().NumPy()["nodes"][:,[0,2,1,3]]-1
        if len(t) != mesh.ne or not np.isclose(ng.Integrate(1,mesh), volume, rtol=1e-8, atol=1e-10):
            raise ValueError("Refinement changed the volume")
        for patch, name in zip(patches, regions, strict=True):
            area = ng.Integrate(1,mesh,definedon=mesh.Boundaries(name))
            if not np.isclose(area, patch["area"], rtol=1e-8, atol=1e-10):
                raise ValueError("Refinement changed the fixture area")
        result, fields = level_solver(mesh, p, t, job, patches, regions)
        checks = result["checks"]
        if not step:
            triggers, anchors = requests(job, checks)
            if not triggers:
                return result
            anchors.extend(c["peakAt"] for c in checks)
        deltas = compare(levels[-1]["checks"], checks, h) if step else []
        if step:
            # Confirm that the cell at each previous maximum actually shrank.
            prior = levels[-1]["checks"]
            hit = mesh(*np.asarray([a["peakAt"] for a in prior]).T)["nr"]
            if (hit < 0).any():
                raise ValueError("Lost a previous peak during refinement")
            points = p[t[hit]]
            sizes = np.cbrt(np.linalg.det(points[:,1:]-points[:,:1])/6)
            for delta, a, size in zip(deltas, prior, sizes, strict=True):
                delta["refinedSize"] = float(size)
                delta["stable"] = delta["stable"] and bool(size < .99*a["localSize"])
        layers.append(surface_layer(p, t, fields))
        streak = streak+1 if deltas and all(c["stable"] for c in deltas) else 0
        levels.append(dict(cells=mesh.ne, dofs=result["dofs"], marked=marked, checks=checks, changes=deltas))
        if streak >= 2:
            status = "stable"
            break
        if step == MAX_PASSES:
            status = "pass limit"
            break
        mask = mark(p[t].mean(axis=1), checks, anchors, h)
        marked = int(mask.sum())
        previous = mesh.ne
        for el in mesh.Elements():
            mesh.SetRefinementFlag(el, bool(mask[el.nr]))
        mesh.Refine()
        if mesh.ne <= previous:
            status = "no growth"
            break
        if mesh.ne > MAX_CELLS:
            status = "cell limit"
            break
    result["layers"] = layers
    result["convergence"] = dict(levels=levels, triggers=triggers, status=status,
        streak=streak, limits=dict(**LIMITS, shift=h), maxPasses=MAX_PASSES, maxCells=MAX_CELLS)
    return result

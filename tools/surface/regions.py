"""Recognise joined planes, cylindrical strips and bounded freeform bands from an indexed mesh."""

import json
from collections import defaultdict

import numpy as np
from panel import rims
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components


def check(ok, message):
    if not ok:
        raise ValueError(message)


def unit(x):
    length = np.linalg.norm(x)
    check(length > 1e-10, "Degenerate direction.")
    return x / length


def frame(axis):
    u = unit(np.cross(axis, np.eye(3)[np.argmin(abs(axis))]))
    return np.array([u, np.cross(axis, u)])


def components(n, pairs):
    a, b = np.asarray(pairs, dtype=int).reshape(-1, 2).T
    graph = coo_matrix((np.ones(len(a)), (a, b)), shape=(n, n))
    return connected_components(graph, directed=False, return_labels=True)


def bins(labels):
    out = defaultdict(list)
    for i, key in enumerate(labels):
        out[key].append(i)
    return {k: np.asarray(v) for k, v in out.items()}


def circle(xy):
    mid = xy.mean(axis=0)
    q = xy - mid
    m = np.column_stack([2 * q, np.ones(len(q))])
    sol, _, rank, _ = np.linalg.lstsq(m, (q * q).sum(axis=1), rcond=None)
    check(rank == 3, "Collinear arc samples.")
    r = np.linalg.norm(q - sol[:2], axis=1)
    return mid + sol[:2], r.mean(), np.max(abs(r - r.mean()))


def adjacency(v, f):
    edges = np.vstack((f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]))
    a, b = edges.T
    key = np.minimum(a, b) * len(v) + np.maximum(a, b)
    order = key.argsort()
    same = np.flatnonzero(np.diff(key[order]) == 0)
    left, right = order[same], order[same + 1]
    check(
        not np.any(np.diff(same) == 1) and np.all(a[left] == b[right]),
        "Resolve non-manifold edges and inconsistent winding first.",
    )
    return np.column_stack([left % len(f), right % len(f)]), edges[left], len(edges) - 2 * len(left)


def strip_neighbors(p, q, ends, eps):
    # A true cylindrical tessellation has straight generators. In a transverse
    # section two adjacent rectangular facets reduce to three points on a circle.
    line = ends[-1] - ends[0]
    axis = unit(line)
    xy = frame(axis)
    ref = ends[0] @ xy.T
    side = []
    for pts in (p, q):
        u = pts @ xy.T
        d = np.linalg.norm(u - ref, axis=1)
        if d.max() < eps * 4:
            return
        outer = u[d > eps]
        if np.ptp(outer, axis=0).max() > eps * 2:
            return
        side.append(outer.mean(axis=0))
    tri = np.array([side[0], ref, side[1]])
    if np.linalg.cond(tri[::2] - ref) > 4000:
        return
    c, r, _ = circle(tri)
    return axis, c @ xy, r


def cylinder(points, axis, eps):
    basis = frame(axis)
    p = points @ basis.T
    c, r, err = circle(p)
    check(err <= eps * 2, "The cylindrical strips do not share one radius.")
    z = points @ axis
    # Identify the angular range across the largest unsampled interval.
    angles = np.sort(np.arctan2(*(p - c).T[::-1]))
    gaps = np.diff(np.r_[angles, angles[0] + 2 * np.pi])
    i = np.argmax(gaps)
    start = angles[(i + 1) % len(angles)]
    full = gaps[i] < 2.8 * np.median(gaps[gaps * r > eps * 2])
    if not full:
        check(gaps[i] > 0.1, "Ambiguous cylindrical interval.")
    width = 2 * np.pi if full else 2 * np.pi - gaps[i]
    x = np.array([np.cos(start), np.sin(start)]) @ basis
    center = c @ basis + z.min() * axis
    return {
        "kind": "cylinder" if full else "bend",
        "axis": axis,
        "center": center,
        "radius": r,
        "height": np.ptp(z),
        "start": x,
        "sweep": width,
        "fit": err,
    }


def segment(v, f):
    pairs, lines, border = adjacency(v, f)
    check(components(len(f), pairs)[0] == 1, "Use one connected component at a time.")
    a, b, c = v[f].transpose(1, 0, 2)
    vectors = np.cross(b - a, c - a)
    area = np.linalg.norm(vectors, axis=1)
    check(area.min() > 1e-10, "Remove degenerate triangles before fitting.")
    normals = vectors / area[:, None]
    cos = np.sum(normals[pairs[:, 0]] * normals[pairs[:, 1]], axis=1)
    flat = cos > np.cos(np.deg2rad(0.014))
    count, group = components(len(f), pairs[flat])
    islands = bins(group)
    scale = np.linalg.norm(np.ptp(v, axis=0))
    eps = max(scale * 1e-6, np.abs(v).max() * 2.5e-7, 1e-5)
    # Ignore tiny freeform fragments when looking for planar strips.
    broad = np.bincount(group) >= 2
    possible = (cos > 0.76) & (cos < np.cos(np.deg2rad(0.10))) & broad[group[pairs]].all(axis=1)
    bridges = defaultdict(list)
    for (i, j), e in zip(group[pairs[possible]], lines[possible]):
        if i != j:
            bridges[min(i, j), max(i, j)].append(e)
    cache = {}

    def pts(i):
        if i not in cache:
            cache[i] = v[np.unique(f[islands[i]])]
        return cache[i]

    # Neighbouring facet pairs vote for the same cylinder. They must agree on
    # axis, centre line and radius before the entire strip is fitted together.
    runs = defaultdict(list)
    for (i, j), es in bridges.items():
        ends = v[np.unique(es)]
        ends = ends[np.argsort(ends[:, np.argmax(np.ptp(ends, axis=0))])]
        proposal = strip_neighbors(pts(i), pts(j), ends, eps)
        if proposal:
            runs[i].append((j, proposal))
            runs[j].append((i, proposal))
    joins = []
    for i, near in runs.items():
        if len(near) != 2:
            continue
        (j, (u, c1, r1)), (k, (w, c2, r2)) = near
        tol = 0.04 * min(r1, r2)
        if abs(u @ w) > 0.99999 and abs(r1 - r2) < tol and np.linalg.norm(c1 - c2) < tol:
            joins += [(i, j), (i, k)]
    _, tag = components(count, joins)
    assigned = np.full(len(f), -1)
    parts = []

    def add(idx, data):
        assigned[idx] = len(parts)
        parts.append((idx, data))

    # Include the last strip even when its chord and the first few samples
    # of a neighbouring panel happen to be coplanar within the normal tolerance.
    adj = defaultdict(list)
    for a, b in pairs:
        adj[a].append(b)
        adj[b].append(a)
    for row in bins(tag).values():
        if len(row) < 5:
            continue
        idx = np.concatenate([islands[j] for j in row])
        # Average normals from each flat facet to avoid short-edge roundoff.
        directions = np.array([unit(vectors[islands[j]].sum(axis=0)) for j in row])
        axis = np.linalg.svd(directions, full_matrices=False)[2][-1]
        data = cylinder(v[np.unique(f[idx])], axis, eps)
        if data["sweep"] < 0.2:
            continue
        queue = idx.tolist()
        seen = set(queue)
        center = data["center"]
        for face in queue:
            for nbr in adj[face]:
                if nbr in seen or assigned[nbr] >= 0:
                    continue
                seen.add(nbr)
                q = v[f[nbr]] - center
                z = q @ axis
                error = np.linalg.norm(q - np.outer(z, axis), axis=1) - data["radius"]
                if abs(error).max() < eps and z.min() >= -eps and z.max() <= data["height"] + eps:
                    queue.append(nbr)
        idx = np.array(queue)
        check(np.all(assigned[idx] < 0), "Conflicting cylinder regions.")
        add(idx, cylinder(v[np.unique(f[idx])], axis, eps))

    # Meaningful connected coplanar regions and isolated sharp cap faces.
    for j, idx in islands.items():
        idx = idx[assigned[idx] < 0]
        if area[idx].sum() < area.sum() * 0.002:
            continue
        if len(idx) == 1:
            continue
        p = v[np.unique(f[idx])]
        n = unit(vectors[idx].sum(axis=0))
        mid = p.mean(axis=0)
        if abs((p - mid) @ n).max() <= eps:
            # Thin cap triangles can have inaccurate normals after an STL
            # rotation. Accept neighbours only if all three points fit.
            queue = idx.tolist()
            seen = set(queue)
            for face in queue:
                for nbr in adj[face]:
                    if nbr not in seen and assigned[nbr] < 0:
                        seen.add(nbr)
                        if abs((v[f[nbr]] - mid) @ n).max() <= eps:
                            queue.append(nbr)
            add(np.array(queue), {"kind": "plane", "axis": n, "center": mid})

    rest = assigned < 0
    if np.any(rest):
        inner = rest[pairs].all(axis=1) & (cos > 0.85)
        unknown = np.flatnonzero(rest)
        _, region = components(len(f), pairs[inner])
        for local in bins(region[unknown]).values():
            idx = unknown[local]
            check(len(idx) >= 50, "An unsupported sliver or transition remains.")
            add(idx, {"kind": "spline"})
    check(
        1 < len(parts) <= 128,
        "Expected 2–128 distinguishable regions. Try the single-panel or freeform fit.",
    )
    neighbors = defaultdict(lambda: defaultdict(list))
    for (i, j), edge in zip(assigned[pairs], lines):
        if i != j:
            neighbors[i][j].append(edge)
            neighbors[j][i].append(edge)
    return parts, neighbors, assigned, border, eps


def planar(v, faces, data, eps):
    local = frame(data["axis"])
    ox = data["center"]
    uv = (v - ox) @ local.T
    curves = []
    for loop in rims(faces, uv):
        pts = uv[loop]
        if len(pts) >= 10:
            c, r, err = circle(pts)
            angles = np.sort(np.arctan2(*(pts - c).T[::-1]))
            if err <= eps and np.diff(np.r_[angles, angles[0] + 2 * np.pi]).max() < 0.75:
                curves.append({"center": ox + c @ local, "radius": r})
                continue
        left, right = pts - np.roll(pts, 1, axis=0), np.roll(pts, -1, axis=0) - pts
        turns = abs(left[:, 0] * right[:, 1] - left[:, 1] * right[:, 0])
        keep = turns > eps * np.linalg.norm(left + right, axis=1)
        check(np.sum(keep) >= 3, "Cannot simplify planar rim.")
        curves.append({"points": ox + pts[keep] @ local})
    data["curves"] = curves


def panel_band(v, faces, adj, parts, eps):
    # A local coordinate frame for each freeform bridge. Keep the two
    # straight shared sides exact, then test higher-order join constraints.
    from scipy.interpolate import BSpline

    check(len(adj) == 2, "Freeform band needs two distinct neighbours.")
    edges = [v[np.unique(ids)] for ids in adj.values()]
    mids = [line.mean(axis=0) for line in edges]
    along = np.linalg.svd(edges[0] - mids[0], full_matrices=False)[2][0]
    p0, p1 = mids
    across = unit((p1 - p0) - along * ((p1 - p0) @ along))
    normal = np.cross(across, along)
    frame3 = np.array([across, along, normal])
    points = v[np.unique(faces)]
    a, b, c = v[faces].transpose(1, 0, 2)
    normals = np.cross(b - a, c - a)
    orient = np.sign(normals.sum(axis=0) @ normal)
    check(
        np.all(normals @ normal * orient > 0.15 * np.linalg.norm(normals, axis=1)),
        "A freeform band folds across its projection.",
    )
    width = (p1 - p0) @ across
    local = (points - p0) @ frame3.T
    lo, hi = local[:, 1].min(), local[:, 1].max()
    extent = hi - lo
    check(
        len(rims(faces, (v - p0) @ frame3[:2].T * np.array([1, orient]))) == 1,
        "Use the trimmed panel tool for perforated freeform faces.",
    )
    links = []
    for i, (line, neighbor) in enumerate(zip(edges, adj)):
        q = (line - p0) @ frame3.T
        check(
            max(
                abs(q[:, 0] - i * width).max(),
                abs(q[:, 2]).max(),
                abs(q[:, 1].min() - lo),
                abs(q[:, 1].max() - hi),
            )
            < eps * 3,
            "Expected parallel straight seams spanning the panel.",
        )
        d = parts[neighbor][1]
        if d["kind"] == "plane":
            n = d["axis"]
        elif d["kind"] == "bend":
            mid = mids[i] - d["center"]
            n = unit(mid - (mid @ d["axis"]) * d["axis"])
        else:
            raise ValueError("Unsupported freeform neighbour.")
        check(abs(n @ normal) > 0.3, "The inferred tangent is too steep.")
        slope = -(n @ across) / (n @ normal)
        curvature = 0 if d["kind"] == "plane" else -1 / (d["radius"] * (n @ normal) ** 3)
        links.append((slope, curvature))

    uv = (local[:, :2] - [0, lo]) / [width, extent]
    check(uv.min() > -eps and uv.max() < 1 + eps, "Freeform boundaries leave the local frame.")
    # A rectangle in parameter space must also be bounded by four real edges.
    for loop in rims(faces, (v - p0) @ frame3[:2].T * np.array([1, orient])):
        q = (v[loop] - p0) @ frame3[:2].T
        check(
            np.all(np.minimum(abs(q - [0, lo]), abs(q - [width, hi])).min(axis=1) < eps * 3),
            "This bridge has a nonrectangular footprint.",
        )

    degree = 5
    knots = np.linspace(0, 1, 9)
    t = np.r_[[0.0] * degree, knots, [1.0] * degree]
    size = len(t) - degree - 1
    basis = BSpline(t, np.eye(size), degree)
    g = np.array([t[i + 1 : i + degree + 1].mean() for i in range(size)])
    sample = np.linspace(0, len(points) - 1, min(len(points), 24000), dtype=int)
    u, y = uv[sample].T
    design = (basis(u)[:, :, None] * basis(y)[:, None, :]).reshape(len(u), -1)
    target = local[sample, 2]

    def solve(order):
        cp = np.zeros((size, size))
        for end, (slope, d2) in enumerate(links):
            for d, delta in enumerate([0, slope * width, d2 * width**2][: order + 1]):
                j = size - d - 1 if end else d
                weights = basis(end, nu=d)
                cp[j] = (delta - weights @ cp) / weights[j]
        free = slice(order + 1, -order - 1)
        m = design.reshape(-1, size, size)[:, free, :].reshape(len(u), -1)
        x, _, rank, _ = np.linalg.lstsq(m, target - design @ cp.ravel(), rcond=1e-9)
        check(rank == m.shape[1], "Too few independent panel samples.")
        cp[free] = x.reshape(-1, size)
        return cp, float(abs(design @ cp.ravel() - target).max())

    coeff, err = solve(0)
    order = 0
    for level in (1, 2):
        test, residual = solve(level)
        if residual > err + max(eps * 10, 0.003):
            break
        coeff, err, order = test, residual, level
    check(err < 0.08, "Panel error exceeds the fit budget.")
    grid = np.stack(np.meshgrid(g * width, lo + g * extent, indexing="ij"), axis=-1)
    return {
        "poles": p0 + np.dstack((grid, coeff)) @ frame3,
        "knots": knots,
        "degree": degree,
        "constraint": order,
        "fit": err,
        "reverse": orient < 0,
    }


def prepare(source, folder):
    v, f = source
    parts, ns, ids, border, eps = segment(v, f)
    for i, (idx, data) in enumerate(parts):
        if data["kind"] == "plane":
            planar(v, f[idx], data, eps)
        elif data["kind"] == "spline":
            data.update(panel_band(v, f[idx], ns[i], parts, eps))
        else:
            a, b, c = v[f[idx]].transpose(1, 0, 2)
            data["reverse"] = np.sum(np.cross(b - a, c - a) * (a - data["center"])) < 0
    joins = []

    def side(d, pt):
        if d["kind"] == "plane":
            return d["axis"]
        offset = pt - d["center"]
        return unit(offset - (offset @ d["axis"]) * d["axis"])

    for i, neighbors in ns.items():
        for j, edges in neighbors.items():
            if j <= i:
                continue
            left, right = parts[i][1], parts[j][1]
            if "spline" in (left["kind"], right["kind"]):
                order = max(left.get("constraint", 0), right.get("constraint", 0))
            else:
                point = v[edges[0][0]]
                order = int(abs(side(left, point) @ side(right, point)) > 0.99999)
            joins.append([int(i), int(j), int(order)])
    # Store only source triangle labels. The reader maps them to the new
    # STEP face order after independently matching all surfaces.
    (folder / "labels.bin").write_bytes(ids.astype(np.uint8).tobytes())
    result = {
        "pieces": [d for _, d in parts],
        "solid": border == 0,
        "neighbors": joins,
        "tolerance": eps,
    }
    (folder / "regions.json").write_text(
        json.dumps(result, default=lambda q: q.tolist(), allow_nan=False)
    )
    return result

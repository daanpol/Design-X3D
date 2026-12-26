"""Fit one smooth tensor-product height field and retain its measured trims."""
import json

import numpy as np


def spline_basis(u, knots):
    # Cox-de Boor evaluation, cubic with clamped end knots.
    k = np.asarray([0.] * 3 + knots + [1.] * 3)
    x = u[:, None]
    b = ((x >= k[:-1]) & (x < k[1:])).astype(float)
    for degree in range(1, 4):
        width = b.shape[1] - 1
        left = k[degree:degree + width] - k[:width]
        right = k[degree + 1:] - k[1:width + 1]
        a = (x - k[:width]) / np.where(left, left, 1)
        z = (k[degree + 1:] - x) / np.where(right, right, 1)
        b = a * b[:, :-1] + z * b[:, 1:]
    return b, (k[1:-3] + k[2:-2] + k[3:-1]) / 3


def rims(faces, uv):
    edges = np.vstack([faces[:, [i, (i + 1) % 3]] for i in range(3)])
    a, b = edges.T
    _, index, inverse, counts = np.unique(
        np.minimum(a, b) * len(uv) + np.maximum(a, b),
        return_index=True, return_inverse=True, return_counts=True)
    orientation = np.bincount(inverse.ravel(), weights=np.sign(a-b))
    if (counts > 2).any() or orientation[counts == 2].any():
        raise ValueError('Resolve non-manifold and winding errors first.')
    border = edges[index[counts == 1]]
    links = dict(border.tolist())
    if not 3 <= len(border) <= 4096 or len(links) != len(border):
        raise ValueError('Expected simple boundaries with at most 4,096 total edges.')
    result = []
    while links:
        start = cur = next(iter(links))
        loop = []
        while cur in links:
            loop.append(cur)
            cur = links.pop(cur)
        if cur != start or len(loop) < 3:
            raise ValueError('Branched or degenerate rim.')
        x, y = uv[loop].T
        area = x @ np.roll(y, -1) - y @ np.roll(x, -1)
        result.append((area, loop))
    if sum(area > 0 for area, _ in result) != 1:
        raise ValueError('Only one continuous panel with one outside boundary is supported.')
    return [loop for _, loop in sorted(result, reverse=True)]


def fit_guided(design, z, w, greville):
    # A rotated, curved outline or a vent may leave some basis functions
    # completely unobserved. Extend smoothly into those masked areas by
    # penalising changes of slope. Affine planes have zero penalty.
    n = len(greville)
    gradient = np.diff(np.eye(n), axis=0) / np.diff(greville)[:, None] / (n - 3)
    bend = np.diff(gradient, axis=0)
    penalty = np.vstack([np.kron(np.eye(n), bend), np.kron(bend, np.eye(n)),
                         np.kron(gradient, gradient)])
    m = np.vstack([design * w[:, None], 0.035 * penalty])
    rhs = np.r_[z*w, np.zeros(len(penalty))]
    return np.linalg.lstsq(m, rhs, rcond=1e-10)


def prepare(source, folder, guided=False):
    points, faces = source
    a, b, c = points[faces].transpose(1, 0, 2)
    normals = np.cross(b-a, c-a)
    n = normals.sum(axis=0)
    if np.linalg.norm(n) < 1e-10:
        raise ValueError('Expected a single open panel.')
    n /= np.linalg.norm(n)
    if np.any(normals @ n <= 0.05 * np.linalg.norm(normals, axis=1)):
        raise ValueError('An overhang or fold prevents a single height field.')
    center = points.mean(axis=0)
    p = points-center
    # Prefer the principal in-plane direction to keep the fitting grid stable on rotation.
    flat = p - np.outer(p @ n, n)
    u = np.linalg.eigh(flat.T @ flat)[1][:, -1]
    frame = np.array([u, np.cross(n, u), n])
    local = p @ frame.T
    xy = local[:, :2]
    width = np.ptp(xy, axis=0)
    origin = xy.min(axis=0) - 0.01 * width
    extent = width * 1.02
    uv = (xy - origin) / extent
    loops = rims(faces, uv)
    edges = np.concatenate(loops)
    # Include every trim vertex even for large inputs. Emphasise the measured
    # boundaries but let independent STEP readback decide whether they survived.
    ids = np.unique(np.r_[edges, np.linspace(0, len(p)-1, min(len(p), 20000), dtype=int)])
    if guided:
        pins = np.fromfile(folder/'pins.bin', dtype=np.uint8)
        if len(pins) != len(points) or not np.all(pins[edges] == 1):
            raise ValueError('Guided fit needs a pin on every trim point.')
        fixed = np.flatnonzero(pins)
        if len(fixed) > 40000:
            raise ValueError('Too many protected points for one patch.')
        regular = np.linspace(0, len(p)-1, min(len(p), 20000, 40000-len(fixed)), dtype=int)
        ids = np.union1d(regular, fixed)
        w = np.where(pins[ids], 5., 1.)
    else:
        w = np.where(np.isin(ids, edges), 5., 1.)
    knots = np.linspace(0, 1, 11).tolist()
    bu, g = spline_basis(uv[ids, 0], knots)
    bv, _ = spline_basis(uv[ids, 1], knots)
    m = (bu[:, :, None] * bv[:, None, :]).reshape(len(ids), -1)
    if guided:
        coefs, _, rank, _ = fit_guided(m, local[ids, 2], w, g)
    else:
        coefs, _, rank, _ = np.linalg.lstsq(m*w[:,None], local[ids, 2]*w, rcond=1e-9)
    if rank != m.shape[1] or np.max(np.abs(coefs)) > 2 * np.max(width):
        raise ValueError('Insufficient coverage for a stable panel fit.')
    grid = np.stack(np.meshgrid(g, g, indexing='ij'), axis=-1) * extent + origin
    poles = np.dstack((grid, coefs.reshape(len(g), len(g)))) @ frame + center
    data = {'knots': knots, 'poles': poles.tolist(), 'loops': [uv[loop].tolist() for loop in loops]}
    (folder/'panel.json').write_text(json.dumps(data, allow_nan=False))

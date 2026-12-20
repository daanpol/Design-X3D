"""Small, deterministic Gaussian-process search over admissible panel changes."""
import numpy as np
from panel_fit import basis


def factor(n):
    """Factor the cubic spline Gram matrix on [0,1] with exact degree-six quadrature."""
    spans = n - 3
    x, w = np.polynomial.legendre.leggauss(4)
    t = ((np.arange(spans)[:, None] + (x+1)/2) / spans).ravel()
    b = basis(n)(t)
    return np.linalg.cholesky((b.T * np.tile(w/(2*spans), spans)) @ b)


def features(shifts, shape):
    # Euclidean distances here are RMS surface movements in the shared UV frame.
    h, w = shape
    values = np.asarray(shifts, dtype=float).reshape(-1, h, w)
    return (factor(h).T @ values @ factor(w)).reshape(len(values), -1)


def pool(doc, config, free):
    """Smooth global crown, streamwise bias and shoulder curvature, then clip to the box."""
    h, w = free.shape
    y, x = np.mgrid[0:h, 0:w]
    crown = np.sin(np.pi*x/(w-1)) * np.sin(np.pi*y/(h-1)) * free
    extent = np.asarray(doc["points"])[:, "XYZ".index(config["axis"])].reshape(h, w)
    axial = (extent - np.mean(extent[free])) / max(np.ptp(extent), 1e-8)
    cross = 2*y/(h-1)-1 if np.ptp(extent, axis=1).max() >= np.ptp(extent, axis=0).max() else 2*x/(w-1)-1
    shoulder = cross**2 - np.average(cross**2, weights=crown)
    modes = np.stack([crown, crown*axial, crown*shoulder]).reshape(3, -1)
    strength = np.abs(modes).max(axis=1)
    modes /= np.where(strength > 1e-8, strength, 1)[:, None]
    a = np.linspace(-1, 1, 17)
    b = np.linspace(-1, 1, 5)
    params = np.stack(np.meshgrid(a, a, b, indexing="ij"), axis=-1).reshape(-1, 3)
    shifts = np.clip(params @ modes, -1., 1.) * config["limit"]
    # Pinned or very sparse cages can map many coefficients to a single shape.
    _, ids = np.unique(np.round(shifts, 8), axis=0, return_index=True)
    return shifts[ids]


def kernel(a, b):
    # Matérn 5/2 covariance with a fixed length scale of 24% of the move limit.
    d2 = (a*a).sum(1)[:, None] + (b*b).sum(1)[None, :] - 2*a@b.T
    r = np.sqrt(5*np.maximum(d2, 0))/.24
    return (1 + r + r*r/3) * np.exp(-r)


def posterior(x, y, noise_n, queries, reference):
    """Return estimates and model spreads in N, never CFD measurements."""
    center = y.mean()
    scale = max(float(y.std()), .05*reference)
    noise = noise_n / scale
    chol = np.linalg.cholesky(kernel(x, x) + np.diag(noise**2 + 1e-9))
    weights = np.linalg.solve(chol, kernel(x, queries))
    mean = center + weights.T @ np.linalg.solve(chol, y-center)
    spread = scale * np.sqrt(np.maximum(0, 1 - (weights*weights).sum(0)))
    return mean, spread


def cost(rms, config, base_drag):
    """Optional drag-equivalent charge for changing the original shape."""
    return base_drag * (config.get("penalty", 0)/100) * (rms/config["limit"])


def noise(rows):
    return np.array([r["drag"] * np.clip(r["drift"]/100, .005, .10) for r in rows])


def correction(rows, fine, x, queries):
    """Estimate fine minus coarse drag using only paired observations."""
    ids = [r["index"] for r in fine]
    paired = [rows[i] for i in ids]
    delta = np.array([f["drag"]-c["drag"] for f, c in zip(fine, paired)])
    uncertainty = np.hypot(noise(paired), noise(fine))
    return posterior(x[ids], delta, uncertainty, queries, fine[0]["drag"])


def suggest(doc, config, rows, free, fine=(), accept=None):
    choices = pool(doc, config, free)
    past = np.array([r["shift"] for r in rows])
    available = np.ones(len(choices), dtype=bool)
    for seen in past:
        available &= np.max(np.abs(choices-seen), axis=1) > 1e-7
    choices = choices[available]
    if not len(choices):
        raise ValueError("No untested shape remains within the current limits.")
    x = features(past, free.shape) / config["limit"]
    q = features(choices, free.shape) / config["limit"]
    y = np.array([r["drag"] for r in rows])
    mean, spread = posterior(x, y, noise(rows), q, y[0])
    target, uncertainty = mean, spread
    if fine:
        bias, bias_spread = correction(rows, fine, x, q)
        target = mean + bias
        uncertainty = np.hypot(spread, bias_spread)
    # First seek low predicted drag, then put more weight on unexplored shapes.
    exploit = len(rows) % 2 == 1
    beta = .55 if exploit else 1.4
    charge = cost(np.linalg.norm(q, axis=1)*config["limit"], config, fine[0]["drag"] if fine else y[0])
    order = np.argsort(target + charge - beta * uncertainty, kind="stable")
    for skipped, idx in enumerate(order):
        if accept is None or accept(choices[idx]):
            pick = int(idx)
            break
    else:
        raise ValueError("No untested proposal passed the engineering limits. No GPU run started.")
    forecast = dict(method="Matern52", samples=len(rows), considered=len(choices),
                    mean_n=float(mean[pick]), spread_n=float(spread[pick]), beta=beta)
    if accept is not None:
        forecast["rejected"] = skipped
    if fine:
        forecast.update(pairs=len(fine), correction_n=float(bias[pick]),
                        fine_mean_n=float(target[pick]), fine_spread_n=float(uncertainty[pick]))
    return choices[pick], forecast, "Refine" if exploit else "Explore"

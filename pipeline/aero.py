"""Linear, incompressible vortex lattice for thin camber sheets. Distances in mm."""
import math
import time

import numpy as np
from scipy.optimize import lsq_linear
from panel_fit import basis, validate

GRIDS = ((32, 8), (64, 14), (96, 20))
DENSITY = 1.225
MAX_DRIFT_PCT = 2.
MAX_SLOPE = .28


def conditions(settings):
    def number(key, low, high):
        x = settings.get(key)
        if type(x) not in (float, int) or not low <= x <= high:
            raise ValueError(f"{key} must be between {low} and {high}")
        return float(x)
    backend = settings.get("backend", "auto")
    if backend not in ("auto", "cpu", "cuda"):
        raise ValueError("Choose auto, cpu or cuda")
    return dict(speed=number("speed", 3, 70), target=number("target", .1, .8),
                travel=number("travel", .1, 25), backend=backend)


def engine(backend):
    if backend != "cpu":
        try:
            import torch
            if torch.cuda.is_available():
                return torch
        except (ImportError, OSError):
            pass
        if backend == "cuda":
            raise ValueError("CUDA requires a compatible PyTorch installation. Select CPU or Auto.")
    return None


def influence(a, b, p):
    """Normal speed from unit horseshoes with semi-infinite wakes along the chord."""
    xa, ya = p[:, 0:1]-a[:, 0], p[:, 1:2]-a[:, 1]
    xb, yb = p[:, 0:1]-b[:, 0], p[:, 1:2]-b[:, 1]
    ra, rb = (xa*xa+ya*ya)**.5, (xb*xb+yb*yb)**.5
    bound = (xa*yb-ya*xb)*(ra+rb)/(ra*rb*(ra*rb+xa*xb+ya*yb))
    return (bound + (1+xb/rb)/yb - (1+xa/ra)/ya)/(4*math.pi)


def solve(a, b, p, rhs, gpu):
    if gpu is None:
        matrix = influence(a, b, p)
        answer = np.linalg.solve(matrix, rhs)
        residual = np.max(abs(matrix @ answer - rhs))
    else:
        tensor = lambda x: gpu.as_tensor(x, device="cuda", dtype=gpu.float64)
        matrix = influence(tensor(a), tensor(b), tensor(p))
        inputs = tensor(rhs)
        answer = gpu.linalg.solve(matrix, inputs)
        residual = (matrix @ answer-inputs).abs().max().item()
        answer = answer.cpu().numpy()
    if not residual < 1e-8:
        raise ValueError("Flow solve residual too high. Check the wing grid.")
    return answer, float(residual)


def prepare(doc):
    validate(doc)
    rows, cols = doc["rows"], doc["cols"]
    xyz = np.asarray(doc["points"]).reshape(rows, cols, 3)
    x = xyz[:, :, 0].mean(axis=0)
    span = x[-1]-x[0]
    if span <= 0 or np.max(abs(xyz[:, :, 0]-x)) > span*1e-5 or np.min(np.diff(x)) <= 0:
        raise ValueError("Use a wing with span along +X and constant X down each column. Try Tapered wing.")
    if np.min(np.diff(xyz[:, :, 1], axis=0)) < span*1e-5:
        raise ValueError("Rows must run from leading to trailing edge along +Y.")
    u = basis(cols)(np.linspace(0, 1, 2049))
    stations = u @ x
    chord = u @ (xyz[-1, :, 1]-xyz[0, :, 1])
    area = float(np.sum(np.diff(stations)*(chord[1:]+chord[:-1])/2))
    if not 2 <= span**2/area <= 20 or chord.min() < .02*span:
        raise ValueError("Use a thin wing with aspect ratio 2–20 and a finite tip chord.")
    if np.ptp(xyz[:, :, 2]) > .12*span:
        raise ValueError("Too much height variation for a planar wing study.")
    # Keep both edges, every manual pin and all planform coordinates fixed.
    free = sorted(set(range(cols, (rows-1)*cols))-set(doc["pins"]))
    return xyz, x, area, free


class Lattice:
    """One matrix factorisation serves all camber changes on this planform."""
    def __init__(self, xyz, x, area, grid):
        ns, nc = grid
        self.ns, self.nc, self.area = ns, nc, area
        rows, cols = xyz.shape[:2]
        self.rows, self.cols = rows, cols
        u = np.linspace(0, 1, 4097)
        stations = basis(cols)(u) @ x
        # Cosine spacing resolves the ends of the lifting surface.
        span = x[0]+(x[-1]-x[0])*(1-np.cos(np.linspace(0, np.pi, ns+1)))/2
        self.u = np.interp(span, stations, u)
        self.v = np.linspace(0, 1, nc+1)
        self.span = span
        self.ds = np.diff(span)
        centre = (span[:-1]+span[1:])/2
        weights = np.einsum("ij,kl->ikjl", basis(rows)(self.v), basis(cols)(self.u))
        shape = weights.reshape(nc+1, ns+1, rows*cols)
        chord = shape @ xyz[:, :, 1].ravel()
        bound = .75*chord[:-1]+.25*chord[1:]
        collocation = .25*chord[:-1]+.75*chord[1:]

        def pairs(xs, ys):
            return np.column_stack((xs.ravel(), np.tile(ys, nc)))

        self.a = pairs(bound[:, :-1], span[:-1])
        self.b = pairs(bound[:, 1:], span[1:])
        self.p = pairs((collocation[:, :-1]+collocation[:, 1:])/2, centre)
        self.dc = np.diff((chord[:, :-1]+chord[:, 1:])/2, axis=0)
        self.slope = (np.diff((shape[:, :-1]+shape[:, 1:])/2, axis=0)
                      / self.dc[:, :, None]).reshape(nc*ns, -1)
        # Half the far-wake downwash. Symmetrise the quadratic drag form.
        wake = (1/(centre[:, None]-span[1:])-1/(centre[:, None]-span[:-1]))/(4*np.pi)
        energy = -2*self.ds[:, None]*wake/area
        self.energy = (energy+energy.T)/2

    def trim(self, z, target, gpu):
        # z[:,0] is the baseline. Other columns are linear perturbations.
        slopes = self.slope @ z
        rhs = np.column_stack((slopes, -np.ones(len(self.p))))
        flow, residual = solve(self.a, self.b, self.p, rhs, gpu)
        lift = 2*self.ds @ flow.reshape(self.nc, self.ns, -1).sum(axis=0)/self.area
        if not lift[-1] > 0:
            raise ValueError("Invalid lift slope")
        alpha = -lift[:-1]/lift[-1]
        alpha[0] += target/lift[-1]
        gamma = flow[:, :-1]+flow[:, -1:]*alpha
        return gamma.reshape(self.nc, self.ns, -1), np.degrees(alpha), residual

    def metrics(self, gamma):
        strips = gamma.sum(axis=0)
        cl = 2*self.ds @ strips/self.area
        cdi = np.sum(strips*(self.energy @ strips), axis=0)
        if not np.all(np.isfinite(cdi) & (cdi > 0)):
            raise ValueError("Invalid wake loading")
        return cl, cdi


def candidates(coarse, z, free, travel, target, gpu):
    # The linear boundary condition makes induced drag a quadratic function
    # of control displacement at constant lift. Solve bounded least squares
    # directly at three displacement budgets, without a stochastic search.
    variables = np.eye(len(z))[:, free]
    response, _, residual = coarse.trim(np.column_stack((z, variables)), target, gpu)
    factor = np.linalg.cholesky(coarse.energy).T @ response.sum(axis=0)
    designs = [z]
    if free:
        # Penalise abrupt differences between adjacent control movements.
        net = variables.reshape(coarse.rows, coarse.cols, -1)
        bends = [np.diff(net, n=2, axis=k).reshape(-1,len(free)) for k in (0,1)]
        penalty = np.vstack((.12*np.eye(len(free)), .32*bends[0], .22*bends[1]))/np.ptp(coarse.span)
        lhs = np.vstack((factor[:, 1:], penalty))
        rhs = np.r_[-factor[:, 0], np.zeros(len(penalty))]
        for fraction in (.25, .5, 1.):
            limit = travel*fraction
            fit = lsq_linear(lhs, rhs, bounds=(-limit, limit), method="bvls", tol=1e-12)
            if not fit.success:
                raise ValueError("Bounded camber search did not converge")
            trial = z+variables @ fit.x
            if all(np.max(abs(trial-other)) > 1e-7 for other in designs):
                designs.append(trial)
    return np.column_stack(designs), response, residual


def study(doc, settings):
    start = time.perf_counter()
    setup = conditions(settings)
    xyz, x, area, free = prepare(doc)
    gpu = engine(setup["backend"])
    z = xyz[:, :, 2].ravel()
    speed, target = setup["speed"], setup["target"]
    dynamic = .5*DENSITY*speed**2
    coarse = Lattice(xyz, x, area, GRIDS[0])
    designs, response, residual = candidates(coarse, z, free, setup["travel"], target, gpu)
    gamma = response[:, :, :1]+response[:, :, 1:] @ (designs-z[:, None])[free]
    _, first = coarse.metrics(gamma)
    checks = [dict(grid=GRIDS[0], residual=residual, cdi=first.tolist())]
    for grid in GRIDS[1:]:
        lattice = Lattice(xyz, x, area, grid)
        gamma, alpha, residual = lattice.trim(
            np.column_stack((z, designs[:, 1:]-z[:, None])), target, gpu)
        gamma[:, :, 1:] += gamma[:, :, :1]
        alpha[1:] += alpha[0]
        cl, cdi = lattice.metrics(gamma)
        checks.append(dict(grid=grid, residual=residual, cdi=cdi.tolist()))

    if np.max(abs(cl-target)) > 1e-7:
        raise ValueError("Trim did not reproduce the requested lift coefficient")
    pressures = 2*dynamic*gamma/lattice.dc[:, :, None]
    slope = np.max(abs(lattice.slope @ designs), axis=0)
    if slope[0] > MAX_SLOPE:
        raise ValueError("Base camber is too steep for this thin-wing model. Reduce slope or try Tapered wing.")
    cases = []
    for i, shape in enumerate(designs.T):
        drift = abs(checks[-2]["cdi"][i]/cdi[i]-1)*100
        flags = []
        if drift > MAX_DRIFT_PCT:
            flags.append("Grid drift exceeds 2%")
        if abs(alpha[i]) > 8:
            flags.append("Trim exceeds ±8°. Reduce the target or adjust the camber.")
        if slope[i] > MAX_SLOPE:
            flags.append("Camber slope exceeds 0.28")
        cases.append(dict(index=i, z=shape.tolist(), travel_mm=float(np.max(abs(shape-z))),
                          cl=float(cl[i]), cdi=float(cdi[i]), alpha_deg=float(alpha[i]),
                          drag_n=float(dynamic*area*1e-6*cdi[i]), drift_pct=float(drift),
                          saving_pct=float(100*(1-cdi[i]/cdi[0])), flags=flags,
                          load_n_m=(2*dynamic*gamma[:, :, i].sum(axis=0)*.001).tolist(),
                          pressure_pa=pressures[:, :, i].tolist()))
    eligible = [case for case in cases if not case["flags"]]
    best = min(eligible, key=lambda case: case["cdi"], default=None)
    # Do not reward extra movement when the gain is smaller than the observed
    # change between the two densest meshes. This is a heuristic, not a bound.
    pick = None
    if best:
        margin = abs(best["cdi"]-checks[-2]["cdi"][best["index"]])
        pick = min((c for c in eligible if c["cdi"] <= best["cdi"]+margin),
                   key=lambda c: c["travel_mm"])["index"]
    return dict(settings=setup, engine="CUDA · "+gpu.cuda.get_device_name() if gpu else "CPU · NumPy",
                method="Linear VLM", density=DENSITY, area_mm2=area, span_mm=float(x[-1]-x[0]),
                lift_n=dynamic*area*1e-6*target, pins=doc["pins"], free=free, checks=checks,
                u=lattice.u.tolist(), v=lattice.v.tolist(), stations_mm=lattice.span.tolist(),
                cases=cases, best=best["index"] if best else None, pick=pick,
                seconds=time.perf_counter()-start)


def apply_case(doc, result, index):
    """Reconstruct from the immutable base. Never accept coordinates from the browser."""
    if type(index) is not int or not 1 <= index < len(result["cases"]):
        raise ValueError("Select a wing variation")
    case = result["cases"][index]
    if case["flags"]:
        raise ValueError("Resolve the flow checks before saving this variation")
    _, _, _, free = prepare(doc)
    if result["free"] != free or result["pins"] != doc["pins"]:
        raise ValueError("Pin conflict. Start a new study with the current cage.")
    points = [p.copy() for p in doc["points"]]
    for key, z in enumerate(case["z"]):
        if key not in free and points[key][2] != z:
            raise ValueError("The proposed change would move a pin or an edge.")
        if abs(z-points[key][2]) > result["settings"]["travel"]+1e-8:
            raise ValueError("The proposed change exceeds the movement limit.")
        if key in free:
            points[key][2] = z
    return {**doc, "points":points}

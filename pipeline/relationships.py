"""Revision-local design intent. Recognising a pattern never moves a hole."""
import math


def detect_circles(holes, measured, tolerance):
    """Group concentric positional patterns, without snapping noisy coordinates."""
    rings = []
    for h in sorted(holes, key=lambda x: math.hypot(*x["xy_mm"])):
        x, y = h["xy_mm"]
        r = math.hypot(x, y)
        if r <= 4*tolerance:
            continue
        if not rings or r-rings[-1][0][0] > tolerance:
            rings.append([])
        rings[-1].append((r, math.atan2(y, x), h))
    result = []
    for ring in rings:
        n = len(ring)
        if n < 3:
            continue
        diameters = [measured[h["id"]] for _, _, h in ring]
        radius = sum(r for r, _, _ in ring)/n
        angles = sorted(a for _, a, _ in ring)
        gaps = [b-a for a, b in zip(angles, angles[1:]+[angles[0]+math.tau])]
        # Limit the worst pitch deviation in both mm and fraction of a station.
        gap_error = max(abs(gap-math.tau/n) for gap in gaps)
        if (max(diameters)-min(diameters) > min(tolerance, .01*min(diameters))
                or gap_error > min(tolerance/radius, .01*math.tau/n)):
            continue
        key = f"pcd_{len(result)+1:02}"
        xy = {h["id"]: list(h["xy_mm"]) for _, _, h in ring}
        result.append(dict(id=key, members=sorted(xy), source_xy_mm=xy,
                           source_pcd_mm=2*radius, step_deg=360/n))
    return result


def describe(report):
    """Attach stable identities and relationships, also for pre-v0.3 revisions."""
    if report["status"] != "ready":
        return report
    model = report["model"]
    dims = model["dimensions"]
    measured = report.setdefault("measured", dims.copy())
    if "patterns" not in model:
        tol = report.get("tolerance_mm", .08)
        model["patterns"] = detect_circles(model["holes"], measured, tol)
        for group in model["patterns"]:
            key = group["id"]
            measured[key] = dims[key] = group["source_pcd_mm"]
    root = report.get("root", report["id"])
    model["feature_ids"] = {key: f"{root}/{key}" for key in dims}
    report.setdefault("protected", [])
    report["version"] = 3
    return report


def dependencies(model, key):
    """A pitch change moves all the cylindrical walls on that circle."""
    for group in model["patterns"]:
        if key == group["id"]:
            return [key, *group["members"]]
    if model["kind"] == "loft":
        if key == "height":
            return [key, "middle_diameter", "upper_diameter"]
        if key.endswith(("_x","_y")):
            return [key, key.split("_")[0]+"_diameter"]
    return [key]


def apply_edits(report, changes, mode, protected=None):
    """Return conflicts before changing any part of a proposed revision."""
    model = report["model"]
    dims = model["dimensions"]
    if mode not in ("manual", "propose") or not isinstance(changes, dict):
        raise ValueError("Specify manual or proposed dimension changes")
    if protected is not None:
        if mode != "manual":
            raise ValueError("Only a manual revision can change protection")
        if not isinstance(protected, list) or not all(isinstance(k, str) and k in dims for k in protected):
            raise ValueError("Select known features to protect")
    else:
        protected = report["protected"]
    protected = sorted(set(protected))
    for key, value in changes.items():
        if key not in dims or type(value) not in (int, float) or not math.isfinite(value):
            raise ValueError("Use finite numbers for known dimensions")
    changed = {k: v for k, v in changes.items() if v != dims[k]}
    if not changed and protected == report["protected"]:
        raise ValueError("No dimensions or protections changed")
    if mode == "propose":
        conflicts = []
        for key, value in changed.items():
            pins = sorted(set(dependencies(model, key)).intersection(protected))
            if key in report["locked"] or pins:
                conflicts.append(dict(dimension=key, locked_mm=dims[key], proposed_mm=value,
                                      protected_by=pins))
        if conflicts:
            return dict(status="conflict", parent=report["id"], conflicts=conflicts, proposed=changed)
    else:
        report["locked"] = sorted(set(report["locked"]) | set(changed))
    report["protected"] = protected
    report["changes"] = changed
    dims.update(changed)
    for group in model["patterns"]:
        if group["id"] not in changed:
            continue
        scale = dims[group["id"]]/group["source_pcd_mm"]
        for hole in model["holes"]:
            if hole["id"] in group["members"]:
                original = group["source_xy_mm"][hole["id"]]
                hole["xy_mm"] = [c*scale for c in original]

"""The authority for edits and a low-cost section model for the gauge adapter."""
import math
import numpy as np


def require(condition, message):
    if not condition:
        raise ValueError(message)


def positive(x):
    return type(x) in (float, int) and math.isfinite(x) and x > 0


def validate(spec, machine):
    require(spec["version"] == "0.1" and spec["model"] == "annular-gauge" and
            spec["units"] == "mm" and spec["frame"] == "right-handed Z up", "Unsupported model or coordinates")
    require(spec["autonomy"] in ("manual", "assist", "auto"), "Unknown autonomy setting")
    d = spec["dimensions_mm"]
    require(set(d) == {"OD","Bore","H","Rim"} and isinstance(spec["locked"], list)
            and set(spec["locked"]) <= d.keys() and spec["request_mm"].keys() <= d.keys(), "Unknown feature")
    search, mat, case = spec["search"], spec["material"], spec["case"]
    require(all(positive(v) for v in [*d.values(), *spec["request_mm"].values(), search["min_OD"], search["max_OD"], search["increment"],
            *machine["travel_mm"], spec["min_land_mm"], mat["E_MPa"], mat["density_g_cm3"],
            case["load_N"], case["max_displacement_mm"], *spec["limits"].values()]), "Invalid dimension or property")
    require(len(machine["travel_mm"]) == 3 and 0 < mat["nu"] < .5, "Invalid profile")
    require((d["OD"]-d["Bore"])/2 > d["Rim"] and d["H"] > d["Rim"], "Invalid starting geometry")
    require(0 <= search["headroom_pct"] < 100, "Invalid screening reserve")
    require(0 <= (search["max_OD"]-search["min_OD"])/search["increment"] < 100000,
            "Search must have between 1 and 100000 samples")
    for key in ("voxel_mm","mesh_mm"):
        a,b = spec[key]
        require(positive(a) and positive(b) and a>b, f"Use coarse then fine spacing for {key}")


def screen(spec, dims, diameters, backend):
    """Integrate axial flexibility and volume along the quarter-round top edge."""
    device = "cpu"
    if backend != "cpu":
        try:
            import torch
            if torch.cuda.is_available():
                device = "cuda"
        except ImportError:
            pass
    require(backend != "cuda" or device == "cuda", "CUDA requested but unavailable")
    h, r, bore = dims["H"], dims["Rim"], dims["Bore"]
    require(h>r and min(diameters)>bore+2*r, "Fillet does not fit the requested profile")
    # Midpoint quadrature. A(z) is constant below the fillet.
    z = (np.arange(128)+.5)*r/128
    loss = r-np.sqrt(r*r-z*z)
    radius = np.asarray(diameters, dtype=np.float64)[:,None]/2
    if device == "cuda":
        radius = torch.as_tensor(radius,device=device)
        loss = torch.as_tensor(loss,device=device)
    area = math.pi*((radius-loss)**2-(bore/2)**2)
    base = math.pi*(radius[:,0]**2-(bore/2)**2)
    volume = base*(h-r)+r*area.mean(1)
    displacement = ((h-r)/base+r*(1/area).mean(1))*spec["case"]["load_N"]/spec["material"]["E_MPa"]
    if device == "cuda":
        volume, displacement = volume.cpu().numpy(), displacement.cpu().numpy()
    return device, volume, displacement


def plan(spec, machine, backend="auto"):
    validate(spec, machine)
    source, locks = spec["dimensions_mm"], spec["locked"]
    conflicts = {k:v for k,v in spec["request_mm"].items() if k in locks and v != source[k]}
    manual = spec["autonomy"]=="manual"
    dims = source.copy() if manual else {**source, **{k:v for k,v in spec["request_mm"].items() if k not in locks}}
    s = spec["search"]
    candidates = s["min_OD"]+np.arange(int((s["max_OD"]-s["min_OD"])/s["increment"]+1e-8)+1)*s["increment"]
    if manual:
        candidates = np.array([source["OD"]])
    elif "OD" in spec["request_mm"] and "OD" not in locks:
        candidates = np.array([dims["OD"]])
    elif "OD" in locks:
        candidates = np.unique(np.append(candidates,source["OD"]))
    candidates = candidates[candidates > dims["Bore"]+2*dims["Rim"]]
    if not candidates.size:
        return dict(state="conflict" if conflicts else "infeasible", backend="none", samples=0,
                    feasible=0,proposed_mm=None,conflicts_mm=conflicts,selected_mm=source.copy())
    device, volumes, disp = screen(spec, dims, candidates, backend)
    w, d, h = machine["travel_mm"]
    clearance = (candidates-dims["Bore"])/2-dims["Rim"]
    limit = spec["case"]["max_displacement_mm"]*(1-s["headroom_pct"]/100)
    mask = ((disp <= limit) & (clearance >= spec["min_land_mm"]) &
            (candidates <= min(w,d)) & (dims["H"] <= h))
    if machine["process"] == "mill":
        mask &= (machine["tool_diameter_mm"] <= dims["Bore"] and machine["reach_mm"] >= dims["H"])
    elif machine["process"] != "FFF":
        raise ValueError("Unknown process")
    permitted = mask.copy()
    if "OD" in locks:
        permitted &= np.isclose(candidates, source["OD"], atol=1e-10, rtol=0)
    valid = np.flatnonzero(permitted)
    candidate = None
    if valid.size:
        i = valid[np.argmin(volumes[valid])]
        candidate = {**dims,"OD":source["OD"] if "OD" in locks else float(candidates[i])}
    elif mask.any() and "OD" in locks:
        conflicts.setdefault("OD",float(candidates[np.flatnonzero(mask)[0]]))
    apply = spec["autonomy"] == "auto" and candidate is not None and not conflicts
    selected = candidate if apply else source.copy()
    require(all(selected[k] == source[k] for k in locks), "Attempt to override protected geometry")
    _,volume,u = screen(spec, selected, [selected["OD"]], device)
    if manual:
        state = "manual"
        conflicts = {}
    elif conflicts:
        state = "conflict"
    elif candidate is None:
        state = "infeasible"
    else:
        state = "selected" if apply else "proposal"
    return dict(state=state, backend=device, screening_limit_mm=limit, samples=int(candidates.size), feasible=int(valid.size),
                screen_pass=bool(valid.size and state in ("selected","manual")),
                proposed_mm=candidate if spec["autonomy"]!="manual" else None, conflicts_mm=conflicts,
                selected_mm=selected, prediction_mm=float(u[0]), volume_mm3=float(volume[0]))

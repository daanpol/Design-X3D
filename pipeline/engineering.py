"""Independent, immutable engineering screens for completed Shape search checkpoints."""
import hashlib
import json
from pathlib import Path

import numpy as np
from evolution import free_controls, key, read, score
from panel_fit import basis, grid
from panel_fem import solve


BOUNDS = dict(load=(.01,1e6), young=(1,1e6), poisson=(0,.48), density=(.01,50),
              stress=(.0001,1e5), deflection=(.000001,1e4), lift=(0,1e7),
              mass=(.001,1e9), wall=(0,1000), allowance=(0,1000),
              u0=(0,100), u1=(0,100), v0=(0,100), v1=(0,100))
MACHINES = read(Path(__file__).with_name("machines.json"))
MESHES = ((21,12,3), (28,16,4))


def settings(cfg):
    if not isinstance(cfg,dict) or set(cfg) != set(BOUNDS) | {"machine"}:
        raise ValueError("Provide the complete engineering settings.")
    if not isinstance(cfg["machine"],str) or cfg["machine"] not in (*MACHINES,"none"):
        raise ValueError("Select an available machine.")
    for name,(lo,hi) in BOUNDS.items():
        x = cfg[name]
        if type(x) not in (int,float) or not lo <= x <= hi:
            raise ValueError(f"{name} must be between {lo} and {hi}.")
    for a in ("u","v"):
        if cfg[a+"1"] <= cfg[a+"0"]:
            raise ValueError(f"Set the end of the {a.upper()} range above its start.")
    return cfg


def zone(doc, cfg, shifts):
    """Inward distance at corresponding points of the extruded underside."""
    def sample(axis, count):
        return basis(count)(np.linspace(cfg[axis+"0"], cfg[axis+"1"],65)/100)
    z = -sample("v",doc["rows"]) @ np.reshape(shifts,(doc["rows"],-1)) @ sample("u",doc["cols"]).T
    j,i = np.unravel_index(z.argmax(),z.shape)
    return dict(inward=float(z[j,i]), u=float(cfg["u0"]+i*(cfg["u1"]-cfg["u0"])/64),
                v=float(cfg["v0"]+j*(cfg["v1"]-cfg["v0"])/64))


def dimensions(doc, volume, cfg):
    direction = np.array(doc["direction"])
    p = grid(doc,19)
    t = np.linspace(0,1,65)
    u,v = basis(doc["cols"]), basis(doc["rows"])
    def evaluate(i,j):
        return np.einsum("pi,ijc,qj->pqc",v(t,j),p,u(t,i),optimize=True)
    n = np.cross(evaluate(1,0),evaluate(0,1))
    projected = (n @ direction) / np.linalg.norm(n,axis=2)
    if not np.all(projected > 0):
        raise ValueError("Cannot measure wall on this panel.")
    size = np.ptp(p,axis=(0,1)) + doc["depth"] * np.abs(direction)
    travel = MACHINES.get(cfg["machine"],{}).get("travel_mm")
    return dict(wall=float(doc["depth"]*projected.min()), mass=volume*cfg["density"]/1000,
                size=size.tolist(), travel=travel, fits=travel is None or bool(np.all(size <= travel)))


def structure(doc, cfg):
    results = [solve(doc,cfg,m) for m in MESHES]
    results[0].pop("field")
    field = results[1].pop("field")
    return dict(stress=max(r["stress"] for r in results),
                deflection=max(r["deflection"] for r in results), meshes=results, field=field)


def reject(metrics, cfg):
    failed = []
    if "inward" in metrics and metrics["inward"] > cfg["allowance"]+1e-9:
        failed.append("allowance")
    if "fits" in metrics and not metrics["fits"]:
        failed.append("machine")
    if "wall" in metrics and metrics["wall"] < cfg["wall"]-1e-9:
        failed.append("wall")
    for k in ("mass","stress","deflection","lift"):
        if k in metrics and abs(metrics[k]) > cfg[k]:
            failed.append(k)
    return failed


def gate(doc, volume, cfg):
    """Filter ranked, unbuilt proposals. Stop before an unbounded series of FE solves."""
    settings(cfg)
    solves = 0
    def accept(changes):
        nonlocal solves
        if reject(zone(doc,cfg,changes),cfg):
            return False
        points = np.array(doc["points"]) + changes[:,None]*doc["direction"]
        candidate = dict(doc,points=points.tolist())
        if reject(dimensions(candidate,volume,cfg),cfg):
            return False
        solves += 1
        if solves > 24:
            raise ValueError("The first 24 structural checks failed. Review the load and limits. No GPU run started.")
        return not reject(structure(candidate,cfg),cfg)
    return accept


def force(run,row):
    if (run.get("status") != "tunnel" or run.get("id") != row["run"]
            or run.get("parent") != row["geometry"] or run.get("input") != row["flow"]
            or run.get("drag") != row["drag"]):
        raise ValueError("The CFD record does not match the saved measurement.")
    samples = run.get("trace",[])
    n = len(samples)//8
    if not n:
        raise ValueError("Incomplete force history.")
    # Use the same two averaging windows as TunnelApi.
    window = samples[6*n:7*n]+samples[-n:]
    vertical = np.array([s["vertical"] for s in window])
    if not np.isfinite(vertical).all():
        raise ValueError("Invalid vertical force.")
    return float(vertical.mean())


def checked_panel(base, doc, row, limit):
    free = free_controls(base).ravel()
    shifts = np.asarray(row["shift"])
    if (shifts.shape != free.shape or np.any(shifts[~free] != 0)
            or not np.all(np.abs(shifts) <= limit)
            or any(base[k] != doc[k] for k in ("rows","cols","direction","pins","depth"))):
        raise ValueError("A saved shape violates the original locks or move limit.")
    expected = np.array(base["points"]) + shifts[:,None]*base["direction"]
    if not np.allclose(doc["points"],expected,rtol=0,atol=1e-8):
        raise ValueError("The panel does not match its saved control changes.")


def rank(cases):
    passing = sorted((r for r in cases if not r["failed"]), key=lambda r:r["score_n"])
    if not passing:
        return dict(leader=None, saving_pct=None, passing=0)
    original = next(r for r in cases if r["index"]==0)
    return dict(leader=passing[0]["index"], passing=len(passing),
                saving_pct=100*(1-passing[0]["drag"]/original["drag"]))


def screen(parent, out, edits):
    state = read(parent/"report.json")
    if (state.get("status") != "evolution" or state["id"] != parent.name
            or not state.get("verdict") or state["next"]):
        raise ValueError("Finish Shape search before checking its fine-grid results.")
    return assess(parent.parent,state,out,settings(edits.get("settings")))


def assess(root, state, out, cfg):
    source = root/key(state["parent"])/"panel.json"
    if hashlib.sha256(source.read_bytes()).hexdigest() != state["panel_sha256"]:
        raise ValueError("The original panel changed after the search.")
    base = read(source)
    cases = []
    for row in state["fine"]:
        if row["flow"]["width"] != 192 or row["flow"]["study"] != state["study"]:
            raise ValueError("This measurement belongs to another study or grid.")
        run = read(root.parent/"tunnel"/key(row["run"])/"report.json")
        lift = force(run,row)
        doc = read(root/key(row["geometry"])/"panel.json")
        checked_panel(base,doc,row,state["config"]["limit"])
        metrics = dict(index=row["index"], geometry=row["geometry"], run=row["run"],
                       drag=row["drag"], score_n=score(row), lift=lift,
                       **zone(doc,cfg,row["shift"]), **dimensions(doc,state["volume"],cfg),
                       **structure(doc,cfg))
        metrics["failed"] = reject(metrics,cfg)
        cases.append(metrics)
    result = dict(status="engineering", version=9, id=out.name, parent=state["id"],
                  panel_sha256=state["panel_sha256"], settings=cfg, cases=cases, **rank(cases))
    out.mkdir(parents=True)
    (out/"report.json").write_text(json.dumps(result,allow_nan=False),encoding="utf-8")
    return result

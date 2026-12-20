"""Measured multi-objective branches of a completed panel study."""
import hashlib
import json
import uuid

import numpy as np

from engineering import (checked_panel, dimensions, force, reject, settings,
                         structure, zone)
from evolution import free_controls, key, measured, read
from panel_fit import validate
from surrogate import features, noise, posterior


OBJECTIVES = ("drag", "mass", "deflection", "wall")
SENSE = np.array([1., 1., 1., -1.])
MAX_TRIALS = 12


def weights(values):
    if (not isinstance(values, list) or len(values) != 4 or
            any(type(x) is not int or not 0 <= x <= 100 for x in values) or not sum(values)):
        raise ValueError("Set at least one priority above zero.")
    return np.array(values)/sum(values)


def objectives(cases):
    return np.array([[r[k] for k in OBJECTIVES] for r in cases],dtype=float).reshape(-1,len(OBJECTIVES))*SENSE


def frontier(values):
    return [i for i,x in enumerate(values)
            if not np.any(np.all(values <= x,axis=1) & np.any(values < x,axis=1))]


def regret(values, priorities):
    width = np.ptp(values,axis=0)
    scaled = (values-values.min(0))/np.where(width > 1e-12,width,1)
    weighted = scaled*priorities
    return weighted.max(1)+.05*weighted.sum(1)


def matches(row, locks):
    return all(row["shift"][int(i)] == s for i,s in locks.items())


def classify(state):
    valid = []
    for r in state["cases"]:
        r["compatible"] = matches(r,state["locks"])
        r["pareto"] = False
        if not r["failed"] and r["compatible"]:
            valid.append(r)
    for i in frontier(objectives(valid)):
        valid[i]["pareto"] = True
    state["front"] = [r["index"] for r in valid if r["pareto"]]


def load_source(root, state):
    source = root/key(state["parent"])/"panel.json"
    if hashlib.sha256(source.read_bytes()).hexdigest() != state["panel_sha256"]:
        raise ValueError("The original panel changed after the search.")
    return read(source)


def start(root, check):
    if check.get("status") != "engineering":
        raise ValueError("Choose a completed engineering review.")
    study = read(root/key(check["parent"])/"report.json")
    if (study.get("status") != "evolution" or study["id"] != check["parent"]
            or study["panel_sha256"] != check["panel_sha256"] or not study["verdict"]
            or len(study["fine"]) != len(check["cases"])):
        raise ValueError("The review does not match the saved study.")
    base = load_source(root,study)
    cases = []
    for row, result in zip(study["fine"],check["cases"]):
        if any(row[k]!=result[k] for k in ("geometry","run","index","drag")):
            raise ValueError("The engineering case does not match the CFD record.")
        doc = read(root/key(row["geometry"])/"panel.json")
        checked_panel(base,doc,row,study["config"]["limit"])
        run = read(root.parent/"tunnel"/key(row["run"])/"report.json")
        if force(run,row)!=result["lift"]:
            raise ValueError("The lift record changed.")
        cases.append(dict(result,shift=row["shift"],depth=base["depth"],drift=row["drift"],
                          name=row["name"],failed=reject(result,check["settings"])))
    return dict(status="pareto",version=10,review=check["id"],study=study["study"],
                config=study["config"],settings=settings(check["settings"]),parent=study["parent"],
                panel_sha256=study["panel_sha256"],volume=study["volume"],domain=study["domain"],
                floor=100, depth=base["depth"], locks={}, pins=base["pins"], cases=cases,
                weights=[50]*4, trials=0, maximum=MAX_TRIALS, first=len(study["rows"]), next=None)


def setup(state, base, edits):
    anchor = next((r for r in state["cases"] if r["index"]==edits.get("anchor")),None)
    if type(edits.get("anchor")) is not int or anchor is None or not matches(anchor,state["locks"]):
        raise ValueError("Start from a measured design that preserves the branch locks.")
    floor = edits.get("floor")
    if type(floor) is not int or not 60 <= floor <= 100:
        raise ValueError("Choose a minimum depth from 60 to 100 percent.")
    if base["depth"]*floor/100 < max(.1,2*state["domain"]["pitch"]*128/192):
        raise ValueError("Increase depth to span at least two fine CFD cells.")
    free = free_controls(base).ravel()
    pins = edits.get("locks")
    if (not isinstance(pins,list) or len(pins)>len(free)
            or any(type(i) is not int or not 0<=i<len(free) or not free[i] for i in pins)):
        raise ValueError("Only interior unlocked controls can be added.")
    for i in pins:
        state["locks"][str(i)] = anchor["shift"][i]
    state["weights"] = edits.get("weights")
    state["floor"] = floor
    return anchor, weights(state["weights"])


def candidates(state, base, anchor):
    """Probe measured shapes, interpolations and smooth local changes about the chosen seed."""
    ref = np.array(anchor["shift"])
    free = free_controls(base)
    v,u = np.mgrid[0:base["rows"],0:base["cols"]]
    x = 2*u/(base["cols"]-1)-1
    y = 2*v/(base["rows"]-1)-1
    crown = ((1-x*x)*(1-y*y)*free).ravel()
    step = state["config"]["limit"]*.18
    shapes = [ref]
    for mode in (crown,crown*x.ravel()*2,crown*y.ravel()*2):
        shapes += [ref-step*mode,ref+step*mode]
    for row in state["cases"]:
        shapes += [(ref+row["shift"])/2,np.array(row["shift"])]
    def signature(shift,depth):
        return tuple(np.round(shift,8)),round(depth,8)
    seen = {signature(r["shift"],r["depth"]) for r in state["cases"]}
    limit = state["config"]["limit"]
    for raw in shapes:
        shift = np.clip(raw,-limit,limit)
        shift[~free.ravel()] = 0
        for i,s in state["locks"].items():
            shift[int(i)] = s
        for ratio in (state["floor"]/100,1.,.5+state["floor"]/200):
            depth = base["depth"]*ratio
            sig = signature(shift,depth)
            if sig not in seen:
                seen.add(sig)
                yield shift,depth


def estimate(state, base, proposals):
    """The scheduling model uses fine-grid drag, surface RMS coordinates and depth fraction."""
    def coords(rows):
        shift = features([r["shift"] for r in rows],(base["rows"],base["cols"]))
        depth = np.array([r["depth"]/base["depth"] for r in rows])
        return np.column_stack((shift/state["config"]["limit"],depth))
    cases = state["cases"]
    drag = np.array([r["drag"] for r in cases])
    return posterior(coords(cases),drag,noise(cases),coords(proposals),drag[0])


def screen(state,base,anchor,priority):
    cfg = state["settings"]
    probes = []
    tested = 0
    for changes,depth in candidates(state,base,anchor):
        points = np.array(base["points"])+changes[:,None]*base["direction"]
        pins = sorted(set(base["pins"]) | set(map(int,state["locks"])))
        doc = dict(base,points=points.tolist(),depth=depth,pins=pins)
        volume = state["volume"]*(depth/base["depth"])
        geometry = dimensions(doc,volume,cfg)
        clearance = zone(base,cfg,changes)
        # Changing depth moves the underside even if the top control net stays put.
        clearance["inward"] += depth-base["depth"]
        if reject({**geometry,**clearance},cfg):
            continue
        tested += 1
        structural = structure(doc,cfg)
        if not reject(structural,cfg):
            probes.append((doc,dict(shift=changes.tolist(),depth=depth,
                                    **geometry,**clearance,**structural)))
        if tested>=24:
            break
    if not probes:
        raise ValueError("No new shape passed the bounded search. Review the limits or choose another seed. Locks are unchanged.")
    docs,rows = zip(*probes)
    means,spreads = estimate(state,base,rows)
    # A small uncertainty allowance is used for scheduling only. Never store this as drag.
    scores = objectives([dict(r,drag=mu-.5*sd) for r,mu,sd in zip(rows,means,spreads)])
    pool = frontier(scores)
    pick = pool[int(np.argmin(regret(scores[pool],priority)))]
    trial = rows[pick]
    trial.update(forecast=dict(drag=float(means[pick]),spread=float(spreads[pick]),
                               screened=tested,passed=len(rows)),anchor=anchor["index"])
    return docs[pick],trial


def propose(root,state,out,edits,build):
    if state["next"] or state["trials"]>=MAX_TRIALS:
        raise ValueError("Finish the pending case or open an earlier branch.")
    base = load_source(root,state)
    anchor,priority = setup(state,base,edits)
    doc,trial = screen(state,base,anchor,priority)
    expected = state["volume"]*(doc["depth"]/base["depth"])
    if (not matches(trial,state["locks"]) or
            abs(validate(doc,base)["expected_volume_mm3"]/expected-1)>1e-6):
        raise ValueError("The proposal violates a lock or the requested depth.")
    checked_panel(base,dict(doc,pins=base["pins"],depth=base["depth"]),trial,state["config"]["limit"])
    index = state["first"]+state["trials"]
    dest = root/uuid.uuid4().hex
    build(doc,dest,root/state["parent"],evolution=dict(study=state["study"],checkpoint=out.name,index=index))
    flow = {k:state["config"][k] for k in ("axis","speed","cycles")}
    state["next"] = dict(trial,geometry=dest.name,index=index,name="Branch "+str(state["trials"]+1),
                         flow=dict(flow,geometry="source",width=192,study=state["study"]))


def record(root,state,run_id):
    if not state["next"]:
        raise ValueError("No pending shape.")
    run = read(root.parent/"tunnel"/key(run_id)/"report.json")
    if run.get("id") != run_id:
        raise ValueError("Invalid run ID.")
    row = measured(state,run)
    row["lift"] = force(run,row)
    row["failed"] = reject(row,state["settings"])
    state["cases"].append(row)
    state["next"] = None
    state["trials"] += 1


def branch(parent,out,edits,build):
    source = read(parent/"report.json")
    if source.get("id") != parent.name:
        raise ValueError("Invalid checkpoint.")
    action = edits.get("action")
    if action=="open":
        state = start(parent.parent,source)
    elif source.get("status")=="pareto" and action in ("propose","record"):
        state = source
        if action=="propose":
            propose(parent.parent,state,out,edits,build)
        else:
            record(parent.parent,state,edits.get("run"))
    else:
        raise ValueError("Select an engineering report or Pareto checkpoint.")
    classify(state)
    state.update(id=out.name,previous=parent.name)
    out.mkdir(parents=True)
    (out/"report.json").write_text(json.dumps(state,allow_nan=False),encoding="utf-8")
    return state

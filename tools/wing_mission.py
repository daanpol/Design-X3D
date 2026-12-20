"""Search steady trim points of one installed wing across five flight conditions."""
import argparse
from copy import deepcopy
import json
from pathlib import Path
import uuid
import numpy as np
from wing_aero import polars
from wing_flight import PHASES, EXTRA_KG, objective, evaluate
from wing_prop import ROOT, ENERGY, data
from wing_recheck import apply_edit

GRIDS = ((12, 6), (20, 8), (30, 10), (38, 12))
LIMITS = np.array([52., 25., 24., 1.8, 1.6])
# Compact basis of vertical and twist modes on the five free control rails.
MODES = np.array([
    [0,0,.06,.24,.58,.87,1.],
    [0,0,.40,1.,.75,.28,0.],
    [0,0,-.55,-.75,.25,.35,0.],
    [0,0,.46,1.,.55,.18,0.],
    [0,0,-.28,-.45,.64,.65,0.]
])


def motion(x, pins):
    move = np.array([x[:3]@MODES[:3], x[3:]@MODES[3:]])
    move[:, sorted({i%7 for i in pins})] = 0.
    return move


def seed_study(edit=None):
    if edit:
        ident = uuid.UUID(edit["study"]).hex
        doc = json.loads((ROOT/"out/geometry"/ident/"report.json").read_text())
        edited = apply_edit(doc, edit)
        base = deepcopy(doc["rows"][edit["index"]])
        locked = set(edited["pins"])
        for i, dz in enumerate(edit["offsetMm"]):
            if dz:
                locked.update(i+7*j for j in range(4))
        edited["pins"] = sorted(locked)
        base["cage"] = edited
    else:
        doc = json.loads((ROOT/".work/wing-cage.json").read_text())
        base = deepcopy(doc["rows"][-1])
    return doc["reference"], base


def acceptable(phase, result, baseline):
    return result is not None and (phase.key!="turn" or result["power"]<=1.025*baseline["power"])


def optimise(ref, base, phase, polar, curves, budget, seed):
    rng = np.random.default_rng(seed)
    trials = []
    def test(x, grid, extra=EXTRA_KG):
        return evaluate(ref,base,phase,motion(x,base["cage"]["pins"]),polar,curves,*grid,extra=extra)
    zero = np.zeros(5)
    pool = [zero]
    trace = []
    for level, grid in enumerate(GRIDS):
        baseline = test(zero,grid)
        if baseline is None:
            raise ValueError(f"{phase.name}: no trim-only comparison at {grid}. Locked rails are unchanged.")
        ranked = [(objective(phase,baseline),zero,baseline)]
        def score(x):
            r = test(x,grid)
            feasible = acceptable(phase,r,baseline)
            val = objective(phase,r) if feasible else None
            if feasible:
                ranked.append((val,x,r))
            if level==0:
                trials.append([val,*x.tolist()])
        if level==0:
            for i in range(budget):
                if i<10:
                    x = np.eye(5)[i//2]*(1 if i%2 else -1)*LIMITS*.78
                elif i<budget//2:
                    x = rng.uniform(-LIMITS,LIMITS)
                else:
                    best = sorted(ranked,key=lambda entry:entry[0])[:5]
                    anchor = best[rng.integers(len(best))][1]
                    x = np.clip(anchor+rng.normal(0,.24,5)*LIMITS,-LIMITS,LIMITS)
                score(x)
        else:
            for x in pool:
                score(x)
        ranked.sort(key=lambda t:t[0])
        # Include the unchanged trim solution at every fidelity.
        pool = [x for _,x,_ in ranked if np.any(x)][:([12,4,2,1][level])]
        trace.append(dict(panels=baseline["panelCount"],retained=len(ranked),
                          reference=objective(phase,baseline),best=ranked[0][0]))
        print(phase.name,grid,len(ranked),trace[-1]["best"],flush=True)
    _,params,winner = ranked[0]
    light = test(zero,grid,extra=0.)
    if light is None:
        raise ValueError(f"{phase.name}: no lightweight control case.")
    # Compare the same selected pose against the same matched control on the
    # preceding grid, rather than comparing independent winners.
    repeat = test(params,GRIDS[-2])
    if repeat is None:
        raise ValueError("Selected pose failed resolution check.")
    repeat_gain = trace[-2]["reference"]-objective(phase,repeat)
    trace[-2]["selected"] = objective(phase,repeat)
    return dict(name=phase.name,key=phase.key,reference=baseline,active=deepcopy(winner),light=light,
                params=params.tolist(),trials=trials,trace=trace,repeatGain=repeat_gain)


def search(budget=80, edit=None):
    ref,base = seed_study(edit)
    curves = data()
    polar = polars(5,"xlarge")
    rows = [optimise(ref,base,phase,polar,curves,budget,20261220+i)
            for i,phase in enumerate(PHASES)]
    return dict(status="wing-mission",base=base,rows=rows,energy=ENERGY,
                hardwareKg=EXTRA_KG,sourceEdit=edit,budget=budget)


def publish(d,port):
    from wing_model import publish_solid
    origin = "http://127.0.0.1:"+str(port)
    if d.get("status")!="wing-mission" or [p["key"] for p in d["rows"]]!=[p.key for p in PHASES]:
        raise ValueError("Choose a completed mission calculation.")
    for phase in d["rows"]:
        for mode in ("reference","active","light"):
            r = phase[mode]
            if (r["cg"]!=d["base"]["cg"] or r["pack"]!=d["base"]["pack"] or
                    r["mass"]!=d["base"]["mass"]+(0 if mode=="light" else d["hardwareKg"])):
                raise ValueError("A flight pose changed the installation.")
            if any(r["cage"]["points"][i]!=d["base"]["cage"]["points"][i] for i in d["base"]["cage"]["pins"]):
                raise ValueError("A locked control moved.")
            publish_solid(origin,r)
            print(phase["name"],mode,r["geometry"],flush=True)
    d["id"] = uuid.uuid4().hex
    target = ROOT/"out/geometry"/d["id"]
    target.mkdir()
    (target/"report.json").write_text(json.dumps(d,allow_nan=False))
    print(origin+"/wing-mission.html?study="+d["id"])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--trials",type=int,default=80,choices=range(12,501))
    parser.add_argument("--edit",type=Path)
    parser.add_argument("--publish",type=Path,help="Import a saved computation without running the search again.")
    parser.add_argument("--port",type=int,default=5230)
    parser.add_argument("--compute-only",action="store_true")
    args = parser.parse_args()
    if args.publish:
        if args.edit or args.compute_only:
            parser.error("Pass either an edit to analyse or saved output to publish.")
        return publish(json.loads(args.publish.read_text()),args.port)
    edit = json.loads(args.edit.read_text()) if args.edit else None
    d = search(args.trials,edit)
    path = ROOT/".work"/("wing-mission-"+uuid.uuid4().hex+".json")
    path.write_text(json.dumps(d,allow_nan=False))
    print(path)
    if not args.compute_only:
        publish(d,args.port)


if __name__=="__main__":
    main()

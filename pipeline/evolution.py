"""Bounded shape searches on saved Freeform panels, one measured case per step."""
import hashlib
import json
from pathlib import Path
import re
import uuid

import numpy as np
from panel_fit import grid, validate
from surrogate import cost, features, suggest


def read(path):
    if not path.is_file():
        raise ValueError("This study or revision is unavailable locally.")
    return json.loads(path.read_text(encoding="utf-8-sig"))


def key(value):
    if not isinstance(value, str) or not re.fullmatch("[0-9a-f]{32}", value):
        raise ValueError("Invalid run or study ID.")
    return value


def checked(config):
    if not isinstance(config, dict) or set(config) - {"method", "penalty"} != {"axis", "speed", "cycles", "rounds", "limit", "machine"}:
        raise ValueError("Choose flow, move limit, rounds and machine.")
    if (config.get("method", "pattern") not in ("pattern", "guided")
            or type(config.get("penalty", 0)) not in (int, float)
            or not 0 <= config.get("penalty", 0) <= 100):
        raise ValueError("Choose a search method and a shape penalty from 0 to 100%.")
    if (config["axis"] not in ("X", "Y", "Z") or type(config["cycles"]) is not int
            or config["cycles"] not in (1, 2, 4)
            or type(config["speed"]) not in (int, float) or not 3 <= config["speed"] <= 60
            or type(config["rounds"]) is not int or not 1 <= config["rounds"] <= 4
            or type(config["limit"]) not in (int, float) or not .1 <= config["limit"] <= 50
            or config["machine"] not in ("none", "H2D-single", "CreatBot-1000-example", "3-axis-example")):
        raise ValueError("Unsupported search settings.")
    return config


def free_controls(doc):
    free = np.ones((doc["rows"], doc["cols"]), dtype=bool)
    free[[0, -1], :] = False
    free[:, [0, -1]] = False
    free.flat[doc["pins"]] = False
    if not free.any():
        raise ValueError("All interior controls are pinned. Unpin one in Freeform to permit a change.")
    return free


def envelope(doc, config):
    # A non-rational B-spline lies in its control hull. Include both faces
    # and all permitted displacements, even at the edge of the move budget.
    net = grid(doc, 19)
    direction = np.array(doc["direction"])
    margin = free_controls(doc)[:, :, None] * config["limit"] * np.abs(direction)
    bottom = net - doc["depth"] * direction
    low = (np.minimum(net, bottom) - margin).min((0, 1))
    high = (np.maximum(net, bottom) + margin).max((0, 1))
    size = high - low
    if config["machine"] != "none":
        travel = read(Path(__file__).with_name("machines.json"))[config["machine"]]["travel_mm"]
        if np.any(size > travel):
            raise ValueError("Search envelope exceeds machine travel. Reduce the move limit or select a larger machine.")
    a = "XYZ".index(config["axis"])
    b, c = np.delete(size, a)
    pitch = max(2 * size[a], max(b, c) / .375, np.sqrt(b * c / .08)) / 128
    if doc["depth"] < 2 * pitch:
        raise ValueError(f"Depth spans fewer than two coarse cells. Use a saved panel with at least {2*pitch:.2f} mm depth for these settings.")
    return dict(center=((low + high) / 2).tolist(), size=size.tolist(), pitch=float(pitch))


def score(row):
    return row.get("score_n", row["drag"])


def pattern(doc, config, rows, free):
    """Probe opposite changes from the same incumbent before moving on."""
    rows_count, cols = free.shape
    index = len(rows)
    generation = (index + 1) // 2
    sign = 1 if index % 2 else -1
    incumbent = min(rows[:2*generation-1], key=score)
    shift = np.array(incumbent["shift"]).reshape(free.shape)
    v, u = np.mgrid[0:rows_count, 0:cols]
    weight = np.sin(np.pi * u / (cols-1)) * np.sin(np.pi * v / (rows_count-1))
    mode = "Crown"
    if generation % 2 == 0:
        coord = grid(doc, 19)[:, :, "XYZ".index(config["axis"])]
        spread = np.ptp(coord)
        tilt = (coord - (coord.max() + coord.min()) / 2) / max(spread, 1e-8)
        if np.max(np.abs((weight * tilt)[free])) > 1e-6:
            weight *= tilt
            mode = "Bias"
    weight[~free] = 0
    limit = config["limit"]
    step = limit * .65 / (2 ** ((generation-1)//2))
    changes = np.clip(shift + sign * step * weight / np.abs(weight).max(), -limit, limit)
    changes[~free] = 0
    if any(np.max(np.abs(changes.ravel() - row["shift"])) < 1e-7 for row in rows):
        # A clipped or one-dimensional search can revisit an earlier sample.
        # Bisect the interval toward the untested side instead of paying twice.
        for factor in (.5, .25, .125, -.5, -.25, -.125):
            changes = np.clip(shift + sign * step * factor * weight / np.abs(weight).max(), -limit, limit)
            if all(np.max(np.abs(changes.ravel() - r["shift"])) > 1e-7 for r in rows):
                sign *= np.sign(factor)
                break
        else:
            raise ValueError("No new direction within the remaining move budget.")
    return changes.ravel(), dict(name=mode + (" +" if sign > 0 else " −"), origin=incumbent["index"])


def proposal(doc, config, rows, fine=(), accept=None):
    free = free_controls(doc)
    if config.get("method") == "guided" and len(rows) >= 3:
        changes, forecast, name = suggest(doc, config, rows, free, fine, accept)
        info = dict(name=name, origin=None, forecast=forecast)
    else:
        changes, info = pattern(doc, config, rows, free)
    if (not np.isfinite(changes).all() or np.max(np.abs(changes)) > config["limit"]
            or np.any(changes[~free.ravel()] != 0)):
        raise ValueError("The proposed controls violate a lock or move limit.")
    points = [p if not move else (np.array(p) + move * np.array(doc["direction"])).tolist()
              for p, move in zip(doc["points"], changes)]
    trial = dict(index=len(rows), generation=(len(rows)+1)//2, shift=changes.tolist(),
                 movement_mm=float(np.linalg.norm(features(changes, free.shape))), **info)
    return dict(doc, points=points), trial


def task(state, trial, width):
    cfg = state["config"]
    flow = dict(axis=cfg["axis"], speed=cfg["speed"], cycles=cfg["cycles"],
                width=width, geometry="source", study=state["study"])
    return dict(**trial, flow=flow)


def measured(state, run):
    expected = state["next"]
    if (not expected or run.get("status") != "tunnel" or run.get("parent") != expected["geometry"]
            or run.get("input") != expected["flow"]):
        raise ValueError("This result does not match the pending candidate, grid and study.")
    if not np.isfinite(run["drag"]) or run["drag"] <= 0:
        raise ValueError("Drag is not positive and finite. Review the simulation before searching.")
    width = expected["flow"]["width"]
    if (not np.allclose(run["mask"]["center"], state["domain"]["center"], atol=1e-4, rtol=1e-6)
            or not np.isclose(run["mask"]["pitch"]*width, state["domain"]["pitch"]*128, rtol=1e-5)):
        raise ValueError("CFD domain changed during the search.")
    return dict(**expected, run=run["id"], drag=run["drag"], drift=run["drift"],
                volume_error=run["mask"]["volumeChange"], seconds=run["seconds"],
                session=run["session"], cd=run["cd"])


def verdict(rows, fine):
    coarse = min(rows, key=score)
    ranked = sorted(fine, key=score)
    best, second = ranked[:2]
    base = next(r for r in fine if r["index"] == 0)
    gap = 100 * (score(second) / score(best) - 1)
    reasons = []
    if coarse["index"] != best["index"]:
        reasons.append("The ranking changed on the finer grid.")
    if score(second) - score(best) <= max(r["drag"]*r["drift"]/100 for r in (best, second)):
        reasons.append("The gap between the two leaders falls within the observed force drift.")
    if max(r["drift"] for r in fine) > 5:
        reasons.append("Fine-grid force drift exceeds 5%. Extend the averaging time.")
    if any(abs(r["drag"] / rows[r["index"]]["drag"] - 1) > .05 for r in fine):
        reasons.append("Drag changes by more than 5% with grid size.")
    return dict(leader=best["index"], coarse=coarse["index"], gap_pct=gap,
                saving_pct=100*(1-best["drag"]/base["drag"]), warnings=reasons)


def extend(state, doc, previous):
    """Fork a completed checkpoint with exactly two new probes and one fine check."""
    cfg = state["config"]
    if not state["verdict"] or state["next"] or cfg["rounds"] >= 4:
        raise ValueError("Extend a completed study with fewer than four rounds.")
    rows, fine = state["rows"], state["fine"]
    for row in rows + fine:
        if "movement_mm" not in row:
            row["movement_mm"] = float(np.linalg.norm(features(row["shift"], (doc["rows"], doc["cols"]))))
    state["extension"] = dict(parent=previous, inherited=len(rows)+len(fine),
                              method=cfg.get("method", "pattern"), pairs=len(fine))
    state["config"] = checked(dict(cfg, method="guided", rounds=cfg["rounds"]+1))
    state.update(version=9 if state.get("screen") else 8, verdict=None)
    state.pop("engineering",None)


def finalist(rows, fine, config):
    # The second GP models the discrepancy on the previously measured pairs.
    # Replace the coarse prediction with the new observation before promoting.
    def estimate(r):
        return (r["drag"] + r["forecast"]["correction_n"]
                + cost(r["movement_mm"], config, fine[0]["drag"]))
    return min(rows[-2:], key=estimate)


def bind_screen(root, state, check):
    report = read(root/key(check)/"report.json")
    if (report.get("status") != "engineering" or report["id"] != check
            or report["parent"] != state["id"] or report["panel_sha256"] != state["panel_sha256"]):
        raise ValueError("Choose engineering checks saved for this exact checkpoint.")
    from engineering import settings
    state["screen"] = dict(id=check, settings=settings(report["settings"]))


def evolve(parent, out, edits, build_panel):
    """Append an immutable checkpoint. Never accept client-provided forces or control nets."""
    base = read(parent/"report.json")
    if not base.get("panel") or not (parent/"panel-check.json").is_file():
        raise ValueError("Start from a verified Freeform solid.")
    doc = read(parent/"panel.json")
    digest = hashlib.sha256((parent/"panel.json").read_bytes()).hexdigest()
    extending = edits.get("extend") is True
    if "check" in edits and not extending:
        raise ValueError("Engineering limits can only be attached to a completed study.")
    if extending and ("previous" not in edits or "run" in edits):
        raise ValueError("Extend a completed checkpoint without supplying a new measurement.")
    if "previous" not in edits:
        config = checked(edits.get("config"))
        domain = envelope(doc, config)
        state = dict(status="evolution", version=8, study=out.name, parent=parent.name,
                     panel_sha256=digest, previous=None, config=config, domain=domain,
                     pins=doc["pins"], free=int(free_controls(doc).sum()), rows=[], fine=[],
                     volume=base["panel"]["volume_mm3"], depth=doc["depth"], verdict=None)
        baseline = dict(index=0, generation=0, name="Original", origin=None,
                        geometry=parent.name, shift=[0.0]*len(doc["points"]), movement_mm=0.)
        state["next"] = task(state, baseline, 128)
    else:
        previous = key(edits["previous"])
        state = read(parent.parent/previous/"report.json")
        if (state.get("status") != "evolution" or state["id"] != previous
                or state["parent"] != parent.name or state["panel_sha256"] != digest):
            raise ValueError("Select a study for this exact revision.")
        state["previous"] = previous
        if extending:
            if "check" in edits:
                bind_screen(parent.parent,state,edits["check"])
            extend(state, doc, previous)
        elif not state["next"]:
            raise ValueError("This study has finished.")
        rows, fine, config = state["rows"], state["fine"], state["config"]
        if not extending:
            run_id = key(edits.get("run"))
            run = read(parent.parent.parent/"tunnel"/run_id/"report.json")
            if run.get("id") != run_id:
                raise ValueError("Invalid tunnel result.")
            trial = measured(state, run)
            group = rows if trial["flow"]["width"] == 128 else fine
            if "movement_mm" not in trial:
                trial["movement_mm"] = float(np.linalg.norm(features(trial["shift"], (doc["rows"], doc["cols"]))))
            base_force = group[0]["drag"] if group else trial["drag"]
            trial["score_n"] = trial["drag"] + cost(trial["movement_mm"], config, base_force)
            group.append(trial)
        if len(rows) < 1 + 2 * config["rounds"]:
            accept = None
            if state.get("screen"):
                from engineering import gate
                accept = gate(doc,state["volume"],state["screen"]["settings"])
            candidate, next_case = proposal(doc, config, rows, fine, accept)
            check = validate(candidate, doc)
            if abs(check["expected_volume_mm3"] / state["volume"] - 1) > 1e-6:
                raise ValueError("The proposed panel changed the material volume.")
            path = parent.parent/uuid.uuid4().hex
            build_panel(candidate, path, parent, evolution=dict(study=state["study"],
                        checkpoint=out.name, index=next_case["index"]))
            state["next"] = task(state, dict(**next_case, geometry=path.name), 128)
        else:
            if state.get("extension"):
                done = len(fine) > state["extension"]["pairs"]
                if not done:
                    target = finalist(rows, fine, config)
                    if state.get("screen"):
                        from engineering import force
                        limit = state["screen"]["settings"]["lift"]
                        passing = [r for r in rows[-2:] if abs(force(read(
                            parent.parent.parent/"tunnel"/key(r["run"])/"report.json"),r)) <= limit]
                        if len(passing) == 1:
                            target = passing[0]
            else:
                queue = [rows[0], *sorted(rows[1:], key=score)[:2]]
                done = len(fine) == len(queue)
                if not done:
                    target = queue[len(fine)]
            if done:
                state["next"] = None
                state["verdict"] = verdict(rows, fine)
            else:
                state["next"] = task(state, {k: target[k] for k in (
                    "index", "generation", "name", "origin", "shift", "geometry", "movement_mm")
                    if k in target}, 192)
    state["id"] = out.name
    if state.get("screen") and state["verdict"]:
        from engineering import assess
        report = assess(parent.parent,state,parent.parent/uuid.uuid4().hex,state["screen"]["settings"])
        state["engineering"] = {k: report[k] for k in ("id","leader","passing","saving_pct")}
    out.mkdir(parents=True)
    (out/"report.json").write_text(json.dumps(state, allow_nan=False), encoding="utf-8")
    return state

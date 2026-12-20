"""Bounded pattern search on saved Freeform panels, one measured case per step."""
import hashlib
import json
from pathlib import Path
import re
import uuid

import numpy as np
from panel_fit import grid, validate


def read(path):
    if not path.is_file():
        raise ValueError("This study or revision is unavailable locally.")
    return json.loads(path.read_text(encoding="utf-8-sig"))


def key(value):
    if not isinstance(value, str) or not re.fullmatch("[0-9a-f]{32}", value):
        raise ValueError("Invalid run or study ID.")
    return value


def checked(config):
    if not isinstance(config, dict) or set(config) != {"axis", "speed", "cycles", "rounds", "limit", "machine"}:
        raise ValueError("Choose flow, move limit, rounds and machine.")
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


def proposal(doc, config, rows):
    """Probe opposite changes from the same incumbent before moving on."""
    free = free_controls(doc)
    rows_count, cols = free.shape
    index = len(rows)
    generation = (index + 1) // 2
    sign = 1 if index % 2 else -1
    incumbent = min(rows[:2*generation-1], key=lambda r: r["drag"])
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
    points = [p if not move else (np.array(p) + move * np.array(doc["direction"])).tolist()
              for p, move in zip(doc["points"], changes.ravel())]
    candidate = dict(doc, points=points)
    trial = dict(index=index, generation=generation, name=mode + (" +" if sign > 0 else " −"),
                 origin=incumbent["index"], shift=changes.ravel().tolist())
    return candidate, trial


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
    coarse = min(rows, key=lambda x: x["drag"])
    ranked = sorted(fine, key=lambda x: x["drag"])
    best, second = ranked[:2]
    base = next(r for r in fine if r["index"] == 0)
    gap = 100 * (second["drag"] / best["drag"] - 1)
    reasons = []
    if coarse["index"] != best["index"]:
        reasons.append("The ranking changed on the finer grid.")
    if gap <= max(best["drift"], second["drift"]):
        reasons.append("The gap between the two leaders falls within the observed force drift.")
    if max(r["drift"] for r in fine) > 5:
        reasons.append("Fine-grid force drift exceeds 5%. Extend the averaging time.")
    if any(abs(r["drag"] / rows[r["index"]]["drag"] - 1) > .05 for r in fine):
        reasons.append("Drag changes by more than 5% with grid size.")
    return dict(leader=best["index"], coarse=coarse["index"], gap_pct=gap,
                saving_pct=100*(1-best["drag"]/base["drag"]), warnings=reasons)


def evolve(parent, out, edits, build_panel):
    """Append an immutable checkpoint. Never accept client-provided forces or control nets."""
    base = read(parent/"report.json")
    if not base.get("panel") or not (parent/"panel-check.json").is_file():
        raise ValueError("Start from a verified Freeform solid.")
    doc = read(parent/"panel.json")
    digest = hashlib.sha256((parent/"panel.json").read_bytes()).hexdigest()
    if "previous" not in edits:
        config = checked(edits.get("config"))
        domain = envelope(doc, config)
        state = dict(status="evolution", version=7, study=out.name, parent=parent.name,
                     panel_sha256=digest, previous=None, config=config, domain=domain,
                     pins=doc["pins"], free=int(free_controls(doc).sum()), rows=[], fine=[],
                     volume=base["panel"]["volume_mm3"], depth=doc["depth"], verdict=None)
        baseline = dict(index=0, generation=0, name="Original", origin=None,
                        geometry=parent.name, shift=[0.0]*len(doc["points"]))
        state["next"] = task(state, baseline, 128)
    else:
        previous = key(edits["previous"])
        state = read(parent.parent/previous/"report.json")
        if (state.get("status") != "evolution" or state["id"] != previous
                or state["parent"] != parent.name or state["panel_sha256"] != digest or not state["next"]):
            raise ValueError("Select an unfinished study for this exact revision.")
        state["previous"] = previous
        run_id = key(edits.get("run"))
        run = read(parent.parent.parent/"tunnel"/run_id/"report.json")
        if run.get("id") != run_id:
            raise ValueError("Invalid tunnel result.")
        trial = measured(state, run)
        rows, fine, config = state["rows"], state["fine"], state["config"]
        (rows if trial["flow"]["width"] == 128 else fine).append(trial)
        if len(rows) < 1 + 2 * config["rounds"]:
            candidate, next_case = proposal(doc, config, rows)
            check = validate(candidate, doc)
            if abs(check["expected_volume_mm3"] / state["volume"] - 1) > 1e-6:
                raise ValueError("The proposed panel changed the material volume.")
            path = parent.parent/uuid.uuid4().hex
            build_panel(candidate, path, parent, evolution=dict(study=state["study"],
                        checkpoint=out.name, index=next_case["index"]))
            state["next"] = task(state, dict(**next_case, geometry=path.name), 128)
        else:
            finalists = sorted(rows[1:], key=lambda r: r["drag"])[:2]
            queue = [rows[0], *finalists]
            if len(fine) == len(queue):
                state["next"] = None
                state["verdict"] = verdict(rows, fine)
            else:
                target = queue[len(fine)]
                state["next"] = task(state, {k: target[k] for k in (
                    "index", "generation", "name", "origin", "shift", "geometry")}, 192)
    state["id"] = out.name
    out.mkdir(parents=True)
    (out/"report.json").write_text(json.dumps(state, allow_nan=False), encoding="utf-8")
    return state

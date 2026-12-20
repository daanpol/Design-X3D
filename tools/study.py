"""Run reproducible, bounded design studies with a trusted Python solver driver."""
import argparse
import csv
import hashlib
import json
import math
from pathlib import Path
import random
import re
import subprocess
import sys


def require(condition, message):
    if not condition:
        raise ValueError(message)


def number(value):
    require(type(value) in (float, int) and math.isfinite(value), f"Invalid number {value!r}")
    return value


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def write(path, data):
    path.write_text(json.dumps(data, indent=2, allow_nan=False) + "\n", encoding="utf-8")


def validate(spec):
    require(set(spec) == {"name", "variables", "cases", "metrics", "objective"}, "Invalid study keys")
    require(isinstance(spec["name"], str) and spec["name"], "Missing study name")
    for section in ("variables", "cases", "metrics"):
        group = spec[section]
        require(isinstance(group, dict) and group, f"Empty {section}")
        for key in group:
            require(re.fullmatch(r"[a-zA-Z][a-zA-Z0-9_]*", key), f"Invalid ID {key}")
    for key, v in spec["variables"].items():
        require(set(v) == {"min", "max", "start", "unit"}, f"Invalid variable {key}")
        lo, hi, start = map(number, (v["min"], v["max"], v["start"]))
        require(lo < hi and lo <= start <= hi and isinstance(v["unit"], str), f"Check range for {key}")
    for case in spec["cases"].values():
        require(isinstance(case, dict), "Each case needs an input object")
    for key, m in spec["metrics"].items():
        require(set(m) <= {"unit", "min", "max"} and isinstance(m["unit"], str), f"Invalid metric {key}")
        lo = number(m["min"]) if "min" in m else -math.inf
        hi = number(m["max"]) if "max" in m else math.inf
        require(lo <= hi, f"Check limits for {key}")
    obj = spec["objective"]
    require(set(obj) == {"metric", "direction"} and obj["metric"] in spec["metrics"]
            and obj["direction"] in ("min", "max"), "Invalid objective")
    json.dumps(spec, allow_nan=False)


def evaluate(spec, responses):
    """Use equal case weights. A limit is a hard requirement in every case."""
    values, violations = {}, []
    for case in spec["cases"]:
        response = responses[case]
        require(response["ok"] is True, f"{case} rejected by driver")
        metrics = response["metrics"]
        require(set(metrics) == set(spec["metrics"]), f"{case} metric mismatch")
        values[case] = {}
        for name, rule in spec["metrics"].items():
            item = metrics[name]
            require(item["unit"] == rule["unit"], f"{case} {name} unit mismatch")
            value = values[case][name] = number(item["value"])
            if not rule.get("min", -math.inf) <= value <= rule.get("max", math.inf):
                violations.append(f"{case} / {name}")
    score = math.fsum(v[spec["objective"]["metric"]] / len(values) for v in values.values())
    return dict(values=values, score=number(score), violations=violations,
                status="outside" if violations else "feasible")


def rank(spec, row):
    return row["score"] * (1 if spec["objective"]["direction"] == "min" else -1)


def propose(spec, rows, budget, rng):
    """Start at the baseline, explore the box, then refine promising boundaries."""
    variables = spec["variables"]
    if not rows:
        return {k: v["start"] for k, v in variables.items()}
    feasible = [r for r in rows if r["status"] == "feasible"]
    best = min(feasible, key=lambda r: rank(spec, r)) if feasible else None
    other = [r for r in rows if r["status"] == "outside" and best and rank(spec, r) < rank(spec, best)]

    def distance(row):
        return sum(((row["parameters"][k] - best["parameters"][k]) / (v["max"] - v["min"])) ** 2
                   for k, v in variables.items())

    for attempt in range(100):
        point = {}
        refine = best and len(rows) >= max(3, budget // 3) and len(rows) % 4 and attempt < 10
        for key, v in variables.items():
            lo, hi = v["min"], v["max"]
            x = rng.uniform(lo, hi)
            if refine:
                center = best["parameters"][key]
                if other and attempt == 0 and len(rows) % 2:
                    x = (center + min(other, key=distance)["parameters"][key]) / 2
                else:
                    radius = (hi - lo) * 0.25 ** (1 + 2 * len(rows) / budget)
                    x = center + rng.gauss(0, radius)
            point[key] = max(lo, min(hi, x))
        if all(r["parameters"] != point for r in rows):
            return point
    raise ValueError("No unique point at current precision")


def solve(driver, folder, request, timeout):
    folder.mkdir(parents=True)
    write(folder / "request.json", request)
    with (folder / "solver.log").open("wb") as log:
        proc = subprocess.run([sys.executable, str(driver)], cwd=folder, stdout=log,
                              stderr=subprocess.STDOUT, timeout=timeout)
    require(proc.returncode == 0, f"Driver exited {proc.returncode}")
    return read(folder / "result.json")


def run(args):
    spec = read(args.study)
    validate(spec)
    driver = args.driver.resolve(strict=True)
    require(driver.is_file() and driver.suffix == ".py", "Specify a trusted Python driver")
    require(args.budget > 0 and number(args.timeout) > 0, "Invalid budget or timeout")
    args.out.mkdir(parents=True, exist_ok=False)
    rng = random.Random(args.seed)
    rows = []
    report = dict(format=1, study=spec, driver=driver.name,
                  driver_sha256=hashlib.sha256(driver.read_bytes()).hexdigest(),
                  budget=args.budget, seed=args.seed, candidates=rows, best=None)
    for i in range(args.budget):
        params = propose(spec, rows, args.budget, rng)
        cid = f"D{i:03d}"
        row = dict(id=cid, parameters=params)
        responses = {}
        try:
            fields = {}
            for j, (case, inputs) in enumerate(spec["cases"].items()):
                request = dict(candidate=cid, parameters=params, case=case, inputs=inputs)
                folder = args.out / cid / f"case-{j}"
                responses[case] = solve(driver, folder, request, args.timeout)
                field = folder / "field.json"
                if field.exists():
                    fields[case] = hashlib.sha256(field.read_bytes()).hexdigest()
            row.update(evaluate(spec, responses))
            if fields:
                row["field_sha256"] = fields
        except (OSError, ValueError, TypeError, KeyError, OverflowError, subprocess.TimeoutExpired) as exc:
            # Absolute paths and solver diagnostics stay local.
            (args.out / cid / "failure.txt").write_text(str(exc), encoding="utf-8")
            row.update(status="failed", failure=type(exc).__name__)
        rows.append(row)
        print(cid, row["status"], row.get("score", "see failure.txt"), flush=True)
        if i == 0 and row["status"] == "failed":
            break
    valid = [r for r in rows if r["status"] == "feasible"]
    if valid:
        report["best"] = min(valid, key=lambda r: rank(spec, r))["id"]
    write(args.out / "report.json", report)
    print("Best feasible sample", report["best"])
    return 0 if valid else 1


COLUMNS = ["report_sha256", "candidate", "case", "metric", "unit", "source", "trial", "observed", "uncertainty"]


def measurements(args):
    report = read(args.report)
    digest = hashlib.sha256(args.report.read_bytes()).hexdigest()
    predictions = {}
    for row in report["candidates"]:
        for case, values in row.get("values", {}).items():
            for metric, value in values.items():
                unit = report["study"]["metrics"][metric]["unit"]
                predictions[digest, row["id"], case, metric, unit] = number(value)
    if args.command == "template":
        target = args.candidate or report["best"]
        keys = [key for key in predictions if key[1] == target]
        require(keys, "No predictions for that candidate")
        with args.csv.open("x", encoding="utf-8", newline="") as stream:
            writer = csv.writer(stream)
            writer.writerow(COLUMNS)
            for key in keys:
                writer.writerow([*key, "bench", "1", "", ""])
        return
    comparisons, seen = [], set()
    with args.csv.open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream)
        require(reader.fieldnames == COLUMNS, "Use the template columns")
        for line, item in enumerate(reader, 2):
            key = tuple(item[k] for k in COLUMNS[:5])
            trial = (*key, item["source"], item["trial"])
            require(None not in item and None not in item.values() and key in predictions,
                    f"Line {line} does not match the report, case, metric or unit")
            require(item["source"] in ("bench", "field") and item["trial"].strip() and trial not in seen,
                    f"Invalid or duplicate trial at line {line}")
            seen.add(trial)
            if not item["observed"].strip():
                require(not item["uncertainty"].strip(), f"Missing observation at line {line}")
                continue
            observed = number(float(item["observed"]))
            uncertainty = number(float(item["uncertainty"])) if item["uncertainty"].strip() else None
            require(uncertainty is None or uncertainty >= 0, "Negative uncertainty")
            error = number(predictions[key] - observed)
            comparisons.append({**item, "observed": observed, "uncertainty": uncertainty,
                                "predicted": predictions[key], "error": error,
                                "error_pct": 100 * error / abs(observed) if observed else None})
    require(comparisons, "No observations")
    with args.out.open("x", encoding="utf-8") as stream:
        json.dump({**report, "measurements": comparisons}, stream, indent=2, allow_nan=False)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    job = commands.add_parser("run", help="Sample a design space")
    job.add_argument("study", type=Path)
    job.add_argument("--driver", type=Path, required=True)
    job.add_argument("--out", type=Path, required=True)
    job.add_argument("--budget", type=int, default=24)
    job.add_argument("--seed", type=int, default=71)
    job.add_argument("--timeout", type=float, default=300, help="Seconds per operating case")
    for name in ("template", "compare"):
        sub = commands.add_parser(name)
        sub.add_argument("report", type=Path)
        sub.add_argument("csv", type=Path)
        if name == "template":
            sub.add_argument("--candidate")
        else:
            sub.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    try:
        return run(args) if args.command == "run" else measurements(args)
    except (OSError, ValueError, KeyError, TypeError, OverflowError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    sys.exit(main())

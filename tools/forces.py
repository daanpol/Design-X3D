"""Reduce a completed CFD force log to SI metrics, preserving signs."""
import argparse
from collections import deque
import csv
import json
import math
from pathlib import Path
from statistics import fmean


def reduce_forces(path, window):
    """Compare two equal-size trailing blocks. Drift is an absolute difference."""
    if window < 2:
        raise ValueError("Use at least two samples per window")
    history = deque(maxlen=window * 2)
    last_step = -1
    done = False
    with path.open(encoding="utf-8-sig", newline="") as stream:
        for i, row in enumerate(csv.reader(stream), 1):
            if not row:
                continue
            if done:
                raise ValueError("Unexpected data after completion")
            if row == ["done"]:
                done = True
                continue
            if len(row) < 7:
                raise ValueError(f"Bad or interrupted force log at line {i}: {row[0]}")
            step = int(row[0])
            values = tuple(map(float, row[1:7]))
            if step <= last_step or not all(map(math.isfinite, values)):
                raise ValueError(f"Invalid step or force at line {i}")
            last_step = step
            history.append(values)
    if not done or len(history) < history.maxlen:
        raise ValueError("Need a completed log with two full sample windows")
    metrics = {}
    for key, series in zip(("Fx", "Fy", "Fz", "Mx", "My", "Mz"), zip(*history)):
        unit = "N" if key.startswith("F") else "N m"
        previous, current = fmean(series[:window]), fmean(series[window:])
        metrics[key] = {"value": current, "unit": unit}
        metrics[key + "_drift"] = {"value": abs(current - previous), "unit": unit}
    return metrics


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("log", type=Path)
    parser.add_argument("--window", type=int, required=True, help="Samples per averaging block")
    args = parser.parse_args()
    print(json.dumps({"ok": True, "metrics": reduce_forces(args.log, args.window)}, allow_nan=False))

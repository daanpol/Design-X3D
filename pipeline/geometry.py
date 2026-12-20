"""Inspect an immutable original and fork revisions with persistent dimension locks."""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import shutil
import subprocess
import sys

import numpy as np

from recognise import read_mesh, recognise, residual, validate_profile
from solidcraft_export import write_document

CAD = Path(__file__).with_name("geometry_cad.py").resolve()
FORMATS = {".step", ".stp", ".stl", ".ply"}


def save(path, data):
    path.write_text(json.dumps(data, indent=2, allow_nan=False) + "\n", encoding="utf-8")


def load(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def cad(*args):
    python = os.environ.get("DX_FREECAD_PYTHON", "C:/Program Files/FreeCAD 1.0/bin/python.exe")
    result = subprocess.run([python, str(CAD), *map(str, args)], stdin=subprocess.DEVNULL,
                            stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=160)
    if result.returncode:
        reason = result.stderr.decode(errors="replace").strip().splitlines()
        raise ValueError(reason[-1][:250] if reason else "FreeCAD could not process this geometry")


def rebuild(out, report):
    model = report["model"]
    model["expected_mm3"] = validate_profile(model)
    save(out / "model.json", model)
    cad("rebuild", out)
    report["verification"] = load(out / "verification.json")


def inspect(path, out, tolerance):
    ext = path.suffix.lower()
    if ext not in FORMATS or not 0 < path.stat().st_size <= 128 * 1024**2:
        raise ValueError("Choose a supported file of up to 128 MiB")
    if not .005 <= tolerance <= .5:
        raise ValueError("Tolerance must be between 0.005 and 0.5 mm")
    out.mkdir(parents=True)
    source = out / ("source" + ext)
    shutil.copyfile(path, source)
    with source.open("rb") as stream:
        digest = hashlib.sha256()
        for block in iter(lambda: stream.read(1024**2), b""):
            digest.update(block)
    cad("inspect", source, out)
    info = load(out / "metadata.json")
    report = recognise(read_mesh(out / "preview.stl"), info, tolerance)
    report.update(version=2, id=out.name, root=out.name, parent=None, revision=0,
                  format=ext[1:], source_sha256=digest.hexdigest(), source=info, locked=[])
    if report["status"] == "ready":
        report["measured"] = report["model"]["dimensions"].copy()
        try:
            rebuild(out, report)
        except ValueError as exc:
            report.update(status="inspect", model=None, reason="CAD verification failed. " + str(exc))
    save(out / "report.json", report)
    return report


def revise(parent, out, changes, mode):
    report = load(parent / "report.json")
    if report["status"] != "ready":
        raise ValueError("This source is for inspection only")
    if mode not in ("manual", "propose") or not isinstance(changes, dict) or not changes:
        raise ValueError("Specify a non-empty set of manual or proposed dimension changes")
    dims = report["model"]["dimensions"]
    for key, value in changes.items():
        if key not in dims or type(value) not in (int, float) or not math.isfinite(value):
            raise ValueError("Use finite numbers for known dimensions")
    changed = {k: v for k, v in changes.items() if v != dims[k]}
    if not changed:
        raise ValueError("No dimensions changed")
    if mode == "propose":
        conflicts = [{"dimension": k, "locked_mm": dims[k], "proposed_mm": v}
                     for k, v in changed.items() if k in report["locked"]]
        if conflicts:
            return dict(status="conflict", parent=report["id"], conflicts=conflicts, proposed=changed)
    else:
        report["locked"] = sorted(set(report["locked"]) | set(changed))
    dims.update(changed)
    validate_profile(report["model"])
    report.update(id=out.name, parent=report["id"], revision=report["revision"]+1,
                  changes=changed, mode=mode)
    out.mkdir(parents=True)
    rebuild(out, report)
    save(out / "report.json", report)
    return report


def field(parent, out, pitch):
    """Voxelise the saved rebuild or a closed source that has no fitted profile."""
    data = load(parent / "report.json")
    if data["status"] == "ready":
        model = data["model"]
        source = parent / "recovered.stl"
        reference = data["verification"]["step_volume_mm3"]
    elif (data["status"] == "inspect" and data["source"]["closed"]
          and data["source"]["components"] == 1 and data["source"]["volume_mm3"] > 0):
        model = None
        source = parent / "preview.stl"
        reference = data["source"]["volume_mm3"]
    else:
        raise ValueError("Voxelisation needs one closed solid with positive volume.")
    if type(pitch) not in (float, int) or not .01 <= pitch <= 10:
        raise ValueError("Pitch must be between 0.01 and 10 mm")
    mesh = read_mesh(source)
    low, high = mesh.min((0,1)).astype(float), mesh.max((0,1)).astype(float)
    if np.prod((high-low)/pitch+8) > 12_000_000:
        raise ValueError("Choose a coarser pitch for the 12 million cell preview budget")
    if max(abs(low).max(),abs(high).max())/pitch > 1e6:
        raise ValueError("Move the part closer to the origin before voxelising")
    smallest = min(model["dimensions"].values()) if model else min(high-low)
    if smallest < 4*pitch:
        raise ValueError("Choose a finer pitch to resolve the smallest dimension with four cells")
    default = CAD.parents[1] / "bin/Release/net10.0/DesignX3D.dll"
    dll = os.environ.get("DX_GEOMETRY_DLL", str(default))
    out.mkdir(parents=True)
    with (out / "voxelise.log").open("wb") as log:
        run = subprocess.run(["dotnet",dll,"voxelise",str(source),str(out/"field"),str(pitch)],
                             stdout=log,stderr=subprocess.STDOUT,timeout=160)
    if run.returncode or not (out/"field.vdb").is_file():
        raise ValueError("PicoGK conversion failed. Check the Release build and pitch.")
    triangles = read_mesh(out / "field.stl")
    origin = model["base_mm"] if model else data["center_mm"]
    signed_volume, peak = 0., 0. if model else None
    for i in range(0,len(triangles),65536):
        points = triangles[i:i+65536] - origin
        signed_volume += np.einsum("ij,ij->",points[:,0],np.cross(points[:,1],points[:,2]))/6
        if model:
            peak = max(peak,residual(points@np.array(model["axes"]).T,model))
    report = dict(id=out.name, parent=data["id"], status="field", source_sha256=data["source_sha256"],
                  locked=data["locked"], dimensions=model["dimensions"] if model else {}, pitch_mm=pitch,
                  reference="rebuild" if model else "source", reference_volume_mm3=reference,
                  triangles=len(triangles), peak_error_mm=peak, volume_mm3=abs(signed_volume),
                  volume_delta_pct=100*(abs(signed_volume)/reference-1))
    save(out / "report.json", report)
    return report


def solidcraft(parent, out):
    """Export a new, checked derivative. Never update the selected CAD revision."""
    data = load(parent/"report.json")
    source, kind, parameters = write_document(parent, out, data)
    cad("check_solidcraft", source, out)
    result = dict(status="solidcraft", id=out.name, parent=data["id"], kind=kind,
                  revision=data["revision"], source_sha256=data["source_sha256"],
                  locked=data["locked"], parameters=parameters,
                  verification=load(out/"verification.json"))
    save(out/"report.json", result)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["inspect", "revise", "field", "solidcraft"])
    parser.add_argument("input", type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--tolerance", default=.08, type=float)
    parser.add_argument("--pitch", default=.4, type=float)
    parser.add_argument("--edits", type=Path, help='JSON containing "mode" and "changes"')
    args = parser.parse_args()
    out = args.out.resolve()
    if args.action == "inspect":
        result = inspect(args.input.resolve(), out, args.tolerance)
    elif args.action == "field":
        result = field(args.input.resolve(), out, args.pitch)
    elif args.action == "solidcraft":
        result = solidcraft(args.input.resolve(), out)
    else:
        if not args.edits:
            parser.error("revise requires --edits")
        edits = load(args.edits)
        if not isinstance(edits, dict):
            raise ValueError("Expected an object with a mode and dimension changes")
        if edits.get("mode") == "field":
            result = field(args.input.resolve(), out, edits.get("pitch"))
        elif edits.get("mode") == "solidcraft":
            result = solidcraft(args.input.resolve(), out)
        else:
            result = revise(args.input.resolve(), out, edits.get("changes"), edits.get("mode"))
    print(json.dumps(result, allow_nan=False))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, subprocess.TimeoutExpired, OverflowError) as exc:
        print(str(exc)[:400], file=sys.stderr)
        raise SystemExit(1)

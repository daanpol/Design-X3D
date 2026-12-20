"""Inspect an immutable original and fork revisions with persistent dimension locks."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

import numpy as np

from recognise import read_mesh, recognise, residual, validate_profile
from solidcraft_export import write_document
from relationships import apply_edits, describe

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
    if model["kind"] == "loft":
        check = report["verification"]
        model["expected_mm3"] = check["step_volume_mm3"]
        if report["revision"] == 0:
            model["volume_error_pct"] = abs(1-model["expected_mm3"]/report["source"]["volume_mm3"])*100
            model["peak_error_mm"] = check["loft_delta_mm"]
            if report["format"] in ("stl","ply"):
                points = read_mesh(out/"preview.stl") - model["base_mm"]
                measured = residual(points@np.array(model["axes"]).T,model,check["rings"])
                model["peak_error_mm"] = max(model["peak_error_mm"], measured)
            if model["peak_error_mm"] > report["tolerance_mm"] or model["volume_error_pct"] > 1:
                raise ValueError("The reconstructed loft exceeds the source fit tolerance.")
        save(out / "model.json", model)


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
    report.update(version=3, id=out.name, root=out.name, parent=None, revision=0,
                  format=ext[1:], source_sha256=digest.hexdigest(), source=info, locked=[])
    if report["status"] == "ready":
        report["measured"] = report["model"]["dimensions"].copy()
        describe(report)
        try:
            rebuild(out, report)
        except ValueError as exc:
            report.pop("verification", None)
            (out/"verification.json").unlink(missing_ok=True)
            report.update(status="inspect", model=None, reason="CAD verification failed. " + str(exc))
    save(out / "report.json", report)
    return report


def revise(parent, out, changes, mode, protected=None):
    report = describe(load(parent / "report.json"))
    if report["status"] != "ready":
        raise ValueError("This source is for inspection only")
    conflict = apply_edits(report, changes, mode, protected)
    if conflict:
        return conflict
    validate_profile(report["model"])
    report.update(id=out.name, parent=report["id"], revision=report["revision"]+1, mode=mode)
    out.mkdir(parents=True)
    rebuild(out, report)
    save(out / "report.json", report)
    return report


def field(parent, out, pitch):
    """Voxelise the saved rebuild or a closed source that has no fitted profile."""
    data = describe(load(parent / "report.json"))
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
    smallest = min(v for k,v in model["dimensions"].items() if not k.endswith(("_x","_y"))) if model else min(high-low)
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
    has_profile = model and (model["kind"] != "loft" or data["verification"].get("rings"))
    signed_volume, peak = 0., 0. if has_profile else None
    for i in range(0,len(triangles),65536):
        points = triangles[i:i+65536] - origin
        signed_volume += np.einsum("ij,ij->",points[:,0],np.cross(points[:,1],points[:,2]))/6
        if peak is not None:
            peak = max(peak,residual(points@np.array(model["axes"]).T,model,data["verification"].get("rings")))
    report = dict(id=out.name, parent=data["id"], status="field", source_sha256=data["source_sha256"],
                  locked=data["locked"], dimensions=model["dimensions"] if model else {}, pitch_mm=pitch,
                  protected=data.get("protected",[]), feature_ids=model["feature_ids"] if model else {},
                  reference="rebuild" if model else "source", reference_volume_mm3=reference,
                  triangles=len(triangles), peak_error_mm=peak, volume_mm3=abs(signed_volume),
                  volume_delta_pct=100*(abs(signed_volume)/reference-1))
    save(out / "report.json", report)
    return report


def solidcraft(parent, out):
    """Export a new, checked derivative. Never update the selected CAD revision."""
    data = describe(load(parent/"report.json"))
    source, kind, parameters = write_document(parent, out, data)
    cad("check_solidcraft", source, out)
    result = dict(status="solidcraft", id=out.name, parent=data["id"], kind=kind,
                  revision=data["revision"], source_sha256=data["source_sha256"],
                  locked=data["locked"], parameters=parameters,
                  protected=data.get("protected",[]),feature_ids=(data.get("model") or {}).get("feature_ids",{}),
                  verification=load(out/"verification.json"))
    save(out/"report.json", result)
    return result


def panel(path, out, parent=None, study_link=None, evolution=None):
    """Make a new solid from a bounded numerical cage. Retain the source samples."""
    from panel_fit import step_volume, validate
    data = path if isinstance(path,dict) else load(path)
    previous = load(parent/"panel.json") if parent else None
    check = validate(data, previous)
    out.mkdir(parents=True)
    save(out/"panel.json", data)
    cad("panel", out)
    check.update(load(out/"panel-check.json"))
    check["volume_mm3"] = step_volume(load(out/"panel-faces.json"))
    if not abs(check["volume_mm3"]/check["expected_volume_mm3"]-1) <= 1e-7:
        raise ValueError("CAD and integrated panel volumes disagree.")
    source = out/"source.step"
    cad("inspect", source, out)
    mesh = read_mesh(out/"preview.stl")
    bounds = mesh.reshape(-1,3)
    low, high = bounds.min(0).astype(float), bounds.max(0).astype(float)
    info = load(out/"metadata.json")
    if not info["closed"] or info["components"] != 1:
        raise ValueError("Panel did not reopen as a closed STEP solid.")
    info["volume_mm3"] = check["volume_mm3"]
    revision = load(parent/"report.json")["panel"]["revision"]+1 if parent else 0
    report = dict(id=out.name, root=out.name, version=4, status="inspect",
                  source_sha256=hashlib.sha256(source.read_bytes()).hexdigest(),
                  format="step", source=info, model=None, revision=revision, parent=None,
                  size_mm=(high-low).tolist(), center_mm=((high+low)/2).tolist(),
                  tolerance_mm=.08, triangles=len(mesh), locked=[],
                  reason="This panel has an editable control cage in Freeform.",
                  panel=dict(parent=parent.name if parent else None,
                             revision=revision, **check))
    if study_link:
        report["aero"] = study_link
    if evolution:
        report["evolution"] = evolution
    save(out/"report.json", report)
    return report


def flight(parent, out, edits):
    from aero import apply_case, study
    base = load(parent/"report.json")
    if not base.get("panel"):
        raise ValueError("Save the wing in Freeform first")
    doc = load(parent/"panel.json")
    digest = hashlib.sha256((parent/"panel.json").read_bytes()).hexdigest()
    if edits["mode"] == "aero":
        result = study(doc, edits)
        result.update(status="aero", version=5, id=out.name, parent=parent.name,
                      revision=base["panel"]["revision"], panel_sha256=digest)
        out.mkdir(parents=True)
        save(out/"report.json",result)
        return result
    key, index = edits.get("study"), edits.get("index")
    if not isinstance(key,str) or len(key)!=32 or any(c not in "0123456789abcdef" for c in key):
        raise ValueError("Invalid study ID")
    path = parent.parent/key/"report.json"
    if not path.is_file():
        raise ValueError("Study unavailable")
    result = load(path)
    if (result.get("status")!="aero" or result.get("id")!=key or result.get("parent")!=parent.name
            or result["panel_sha256"]!=digest):
        raise ValueError("This study belongs to another revision. Start from the saved base.")
    proposal = apply_case(doc,result,index)
    return panel(proposal,out,parent,dict(study=key,index=index))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["inspect", "revise", "field", "solidcraft", "panel"])
    parser.add_argument("--parent", type=Path)
    parser.add_argument("input", type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--tolerance", default=.08, type=float)
    parser.add_argument("--pitch", default=.4, type=float)
    parser.add_argument("--edits", type=Path, help='JSON containing "mode" and "changes"')
    args = parser.parse_args()
    out = args.out.resolve()
    if args.action == "panel":
        result = panel(args.input.resolve(),out,args.parent.resolve() if args.parent else None)
    elif args.action == "inspect":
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
        if edits.get("mode") == "pareto":
            from pareto import branch
            result = branch(args.input.resolve(), out, edits, panel)
        elif edits.get("mode") == "engineering":
            from engineering import screen
            result = screen(args.input.resolve(), out, edits)
        elif edits.get("mode") == "evolve":
            from evolution import evolve
            result = evolve(args.input.resolve(), out, edits, panel)
        elif edits.get("mode") in ("aero", "adopt"):
            result = flight(args.input.resolve(), out, edits)
        elif edits.get("mode") == "describe":
            result = describe(load(args.input.resolve()/"report.json"))
        elif edits.get("mode") == "refit":
            prior = load(args.input/"report.json")
            if prior["status"] != "inspect" or "."+prior["format"] not in FORMATS:
                raise ValueError("Select an inspection-only import")
            result = inspect(args.input.resolve()/("source."+prior["format"]),out,prior["tolerance_mm"])
        elif edits.get("mode") == "field":
            result = field(args.input.resolve(), out, edits.get("pitch"))
        elif edits.get("mode") == "solidcraft":
            result = solidcraft(args.input.resolve(), out)
        else:
            result = revise(args.input.resolve(), out, edits.get("changes"), edits.get("mode"), edits.get("protected"))
    print(json.dumps(result, allow_nan=False))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, subprocess.TimeoutExpired, OverflowError) as exc:
        print(str(exc)[:400], file=sys.stderr)
        raise SystemExit(1)

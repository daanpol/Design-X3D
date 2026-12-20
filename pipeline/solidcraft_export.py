"""Create a SolidCraft document from a saved Design X3D revision."""
import json
import os
from pathlib import Path
import shutil
import subprocess


def executable():
    default = Path(os.environ.get("ProgramFiles", "C:/Program Files"))/"SolidCraft"/"solidcraft-cli.exe"
    configured = os.environ.get("DX_SOLIDCRAFT")
    path = shutil.which(configured) if configured else shutil.which(str(default)) or shutil.which("solidcraft-cli")
    if not path:
        raise ValueError("SolidCraft CLI was not found. Set DX_SOLIDCRAFT to solidcraft-cli.exe and restart the server.")
    return str(Path(path).resolve())


def script(model):
    """Build on local XY, then place the entire history in the fitted world frame."""
    steps = []
    parameters = {}
    dims = model["dimensions"]

    def add(command, **params):
        steps.append(dict(command=command, params=params))

    def parameter(name, value):
        add("parameters.add", name=name, expression=f"{value:.10f} mm")
        return name

    def dimension(key, name):
        parameters[key] = name
        return parameter(name, dims[key])

    height = dimension("height", "Thickness")
    body = "Recovered"
    if model["kind"] == "disc":
        add("solid.cylinder", name="Circular blank", body_name=body,
            diameter=dimension("diameter", "OuterDiameter"), height=height)
    elif model["kind"] == "plate":
        add("solid.box", name="Plate blank", body_name=body,
            length=dimension("width", "PlateWidth"), width=dimension("depth", "PlateDepth"),
            center=[0, 0, "Thickness/2"], height=height)
    else:
        raise ValueError("Unsupported profile for SolidCraft")
    positions = {}
    for group in model.get("patterns", []):
        pitch = dimension(group["id"], "PitchDiameter"+group["id"][-2:])
        for key in group["members"]:
            positions[key] = [f"{pitch} * ({c/group['source_pcd_mm']:.14f})"
                              for c in group["source_xy_mm"][key]]
    for n, hole in enumerate(model["holes"], 1):
        key = hole["id"]
        prefix = f"Bore{n:02}"
        x, y = hole["xy_mm"]
        coords = positions.get(key) or [parameter(prefix+"X", x), parameter(prefix+"Y", y)]
        add("solid.hole", name=f"Through hole {n:02}",
            position=[*coords, height],
            diameter=dimension(key, prefix))
    # Stored axes are world-space rows. SolidCraft uses column vectors.
    matrix = [[*column, offset] for column, offset in zip(zip(*model["axes"]), model["base_mm"])]
    matrix.append([0, 0, 0, 1])
    if any(abs(x - float(i == j)) > 1e-12 for i, row in enumerate(matrix) for j, x in enumerate(row)):
        add("solid.move", bodies=[body], name="Source placement", matrix=matrix)
    return dict(commands=steps), parameters


def write_document(parent, out, data):
    cli = executable()
    if data["status"] == "ready" and data["model"]["kind"] == "loft":
        source = parent/"recovered.step"
        kind, parameters = "imported", {}
    elif data["status"] == "ready":
        commands, parameters = script(data["model"])
        source = parent/"recovered.step"
        kind = "parametric"
    elif (data["status"] == "inspect" and data["format"] in ("step", "stp")
          and data["source"]["closed"] and data["source"]["components"] == 1):
        source = parent/("source." + data["format"])
        kind, parameters = "imported", {}
    else:
        raise ValueError("SolidCraft needs a recovered model or one closed STEP solid.")
    out.mkdir(parents=True)
    if kind == "parametric":
        (out/"commands.json").write_text(json.dumps(commands, indent=2, allow_nan=False), encoding="utf-8")
        args = ["commands.json", "--param-check", "strict"]
    else:
        args = ["--in", str(source.resolve())]
    with (out/"solidcraft.log").open("wb") as log:
        for action, options in [
            ("create", [*args, "--save", "model.sc"]),
            ("reopen", ["--in", "model.sc", "--out", "roundtrip.step"]),
        ]:
            proc = subprocess.run([cli, "run", *options, "--quiet"], cwd=out, stdin=subprocess.DEVNULL,
                                  stdout=log, stderr=subprocess.STDOUT, timeout=100)
            if proc.returncode:
                raise ValueError(f"SolidCraft could not {action} this {kind} solid. No export was published.")
    return source, kind, parameters

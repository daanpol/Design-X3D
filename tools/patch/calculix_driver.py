"""Constant uniaxial stress in one C3D8 brick with zero Poisson ratio."""
import json
import os
from pathlib import Path
import shutil
import subprocess

from patch_test import DEPTH, LENGTH, YOUNG, inputs, publish


def executable():
    path = os.environ.get("CCX_EXE") or shutil.which("ccx") or shutil.which("ccx_dynamic")
    if path:
        return path
    matches = list((Path.home() / "PrePoMax").glob("*/Solver/ccx_dynamic.exe"))
    if len(matches) == 1:
        return matches[0]
    raise FileNotFoundError("Set CCX_EXE to the CalculiX executable")


def solve(width, load):
    deck = f"""*HEADING
Uniform traction patch
*NODE
1,0.,0.,0.
2,{LENGTH},0.,0.
3,{LENGTH},{width:.12g},0.
4,0.,{width:.12g},0.
5,0.,0.,{DEPTH}
6,{LENGTH},0.,{DEPTH}
7,{LENGTH},{width:.12g},{DEPTH}
8,0.,{width:.12g},{DEPTH}
*ELEMENT,TYPE=C3D8,ELSET=BODY
1,1,2,3,4,5,6,7,8
*MATERIAL,NAME=ISO
*ELASTIC
{YOUNG},0.
*SOLID SECTION,ELSET=BODY,MATERIAL=ISO
*NSET,NSET=LEFT
1,4,5,8
*NSET,NSET=RIGHT
2,3,6,7
*BOUNDARY
LEFT,1,3
*STEP
*STATIC
*CLOAD
RIGHT,1,{load / 4}
*NODE PRINT,NSET=RIGHT
U
*END STEP
"""
    Path("patch.inp").write_text(deck, encoding="ascii")
    run = subprocess.run([executable(), "-i", "patch"], text=True, stdout=subprocess.PIPE,
                         stderr=subprocess.STDOUT, env={**os.environ, "OMP_NUM_THREADS": "1"}, timeout=60)
    print(run.stdout, flush=True)
    if run.returncode or "Job finished" not in run.stdout or "*ERROR" in run.stdout:
        raise RuntimeError("CalculiX solve failed")
    lines = Path("patch.dat").read_text(encoding="ascii").splitlines()
    nodes = {}
    for line in lines:
        fields = line.split()
        if len(fields) == 4 and fields[0].isdigit():
            nodes[int(fields[0])] = float(fields[1])
    if set(nodes) != {2, 3, 6, 7}:
        raise ValueError("Missing end-face displacements")
    # All four support nodes are fixed. X varies fastest in this regular grid.
    # Displacement exercises the transfer. It is not a structural sizing rule.
    grid = {
        "quantity": "absolute_x_displacement", "unit": "mm",
        "origin_mm": [0, 0, 0], "step_mm": [LENGTH, width, DEPTH], "shape": [2, 2, 2],
        "values": [v for node in (2, 3, 6, 7) for v in (0, abs(nodes[node]))],
    }
    Path("field.json").write_text(json.dumps(grid, allow_nan=False), encoding="utf-8")
    return sum(nodes.values()) / 4


if __name__ == "__main__":
    width, load = inputs()
    publish(width, load, solve(width, load))

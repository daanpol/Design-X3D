"""Run, validate and record the OpenRheo NVIDIA thermal cases in Design X3D."""
import argparse
import csv
import json
import math
import os
from pathlib import Path
import re
import subprocess

from build_openrheo import PIN

ROOT = Path(__file__).resolve().parents[1]
WORK = ROOT/".work/rheo24"
CASES = [
    ("conduction","rheo-gpu",24,1,20000,.01),
    ("full","rheo-cuda",48,10000,80001,.05),
    ("strong","rheo-cuda",64,100000,120001,.05)
]


def run():
    env = os.environ.copy()
    env["NVCOMPILER_ACC_POOL_ALLOC"] = "0"
    device = subprocess.check_output(["./orheo-version"],cwd=WORK,env=env,text=True)
    if "device 0:" not in device or "100000000 elements = 100000000" not in device:
        raise RuntimeError("NVIDIA offload check failed")
    print(device)
    for name,binary,n,ra,steps,u in CASES:
        with (WORK/(name+".log")).open("w") as log:
            subprocess.run(["./"+binary,str(n),str(ra),str(steps),"0.71",name,str(u)],
                           stdout=log,cwd=WORK,env=env,check=True)


def collect():
    results = []
    for name,binary,n,ra,steps,u in CASES:
        log = (WORK/(name+".log")).read_text()
        line = next(s for s in log.splitlines() if s.startswith("RESULT "))
        row = dict(tok.split("=") for tok in line.split()[1:])
        hot,cold = float(row["Nu_hot"]),float(row["Nu_cold"])
        reports = re.findall(r"step (\d+): Nu_hot=([0-9.e+-]+)",log)
        if ("converged" not in log or int(row["N"])!=n or int(row["Ra"])!=ra or row["span"]!="adiabatic"
                or not math.isfinite(hot+cold) or min(hot,cold)<=0 or abs(hot/cold-1)>.001
                or (ra==1 and abs(hot-1)>.001)):
            raise ValueError(f"{name} failed its convergence or wall balance check")
        values = []
        with (WORK/(name+"_slice.csv")).open() as f:
            for j,pt in enumerate(csv.DictReader(f)):
                if (int(pt["x"]),int(pt["z"]))!=(j%n,j//n):
                    raise ValueError("Unexpected CSV point order")
                values.extend(float(pt[k]) for k in ("T","u","w"))
        if len(values)!=n*n*3 or not all(map(math.isfinite,values)):
            raise ValueError("Invalid thermal field")
        results.append(dict(name=name,binary=binary,n=n,ra=ra,pr=.71,hot=hot,cold=cold,
                            history=[[int(k),float(v)] for k,v in reports],values=values))
        print(line)
    return dict(revision=PIN,cases=results)


if __name__=="__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--collect-only",action="store_true")
    cli.add_argument("--publish",action="store_true")
    opts = cli.parse_args()
    if not opts.collect_only:
        run()
    path = (ROOT/"wwwroot/examples" if opts.publish else WORK)/"thermal.json"
    path.write_text(json.dumps(collect(),allow_nan=False,separators=(",",":"))+"\n")

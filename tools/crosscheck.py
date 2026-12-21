"""Regenerate the bearing solver comparison from saved, machined STLs."""
from pathlib import Path
import argparse
import hashlib
import json
import subprocess
import sys
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
MESHES = {"a": (2.8, .095), "b": (1.85, .055)}


def stats(values):
    if not np.isfinite(values).all() or np.min(values)<0:
        raise ValueError("Invalid stress field")
    return dict(p95=float(np.quantile(values,.95,method="inverted_cdf")),seatPeak=float(values.max()))


def common_samples(fields):
    valid = np.isfinite(fields).all(axis=(0,1,2))
    if valid.mean() < .99:
        raise ValueError("Less than 99% of reference probes survived")
    return valid


def read_case(folder, stem, expected, xyz):
    with np.load(folder/(stem+".npz")) as d, np.load(folder/(stem+"solve.npz")) as r:
        m = json.loads(str(r["meta"]))
        if (m["hash"]!=expected or str(d["key"])!=expected or (m["h"],m["tol"])!=MESHES[stem[0]]
                or not np.array_equal(xyz,r["points"]) or len(d["t"])!=m["cells"]
                or m["checks"][0]["force"]!=500 or m["checks"][1]["force"]!=280
                or any(c["relative"]>1e-6 for c in m["checks"])):
            raise ValueError("Unmatched mesh, reference points or solve for "+stem)
        return m,r["samples"]


def save_volume(path,p,t,s):
    import pyvista as pv
    vol = pv.UnstructuredGrid({pv.CellType.TETRA:t},p)
    for k,name in enumerate(["radial","axial"]):
        vol.cell_data[name+"_von_mises_MPa"] = s["fields"][k]
        vol.point_data[name+"_displacement_mm"] = s["moves"][k]
    vol.save(path)


def write_part(folder,out,i,samples,gpu,xyz,valid):
    stem = "local" if i=="local" else "b"+str(i)
    solved = "local" if i=="local" else stem+"solve"
    with np.load(folder/(stem+".npz")) as d, np.load(folder/(solved+".npz")) as s:
        p,t,fields,faces = d["p"],d["t"],s["fields"],s["faces"]
        # Display only. The reported percentiles use direct evaluations at shared probes.
        ids,indices = np.unique(faces.ravel(),return_inverse=True)
        counts = np.bincount(t.ravel())
        display = [np.bincount(t.ravel(),weights=field.repeat(4))[ids]/counts[ids] for field in fields]
        chunks = [*gpu[:,len(xyz):],p[ids],*display,xyz[valid],*gpu[:, :len(xyz)][:,valid],*samples[:,valid]]
        buf = b"".join(np.ascontiguousarray(c,dtype="<f4").tobytes() for c in chunks)
        buf += indices.astype("<u4").tobytes()
        (out/f"compare-{i}.bin").write_bytes(buf)
        # Keep the actual volume meshes for independent inspection in ParaView.
        save_volume(folder/f"arm-{i}.vtu",p,t,s)
        return dict(vertices=len(ids),faces=len(faces),sha256=hashlib.sha256(buf).hexdigest())


def compile_report(folder, out):
    ref = json.loads((folder/"gpu.json").read_text())
    reference = json.loads((ROOT/"wwwroot/examples/balance-verification.json").read_text())
    if ref["parts"]!=reference["parts"] or ref["plan"]!=reference["plan"]:
        raise ValueError("Different source geometry or machining plan")
    xyz = np.fromfile(folder/"points.bin",dtype="<f8").reshape(-1,3)
    gpu = ref["grids"][1]
    if len(xyz)!=gpu[0]["points"] or any(g["frame"]!=reference["grids"][1][0]["frame"] for g in gpu):
        raise ValueError("Unexpected GPU sampling grid")
    cases = [[read_case(folder,prefix+str(i),part["hash"],xyz) for i,part in enumerate(ref["parts"])]
             for prefix in MESHES]
    fields = np.array([[samples for _,samples in level] for level in cases])
    valid = common_samples(fields)
    with np.load(folder/"local.npz") as s:
        local = json.loads(str(s["meta"]))
        if (local["hash"]!=ref["parts"][2]["hash"] or not local["refined"] or
                any(c["relative"]>1e-6 for c in local["checks"]) or
                not np.array_equal(xyz,s["points"]) or local["cells"]<=cases[1][2][0]["cells"]):
            raise ValueError("Wrong refined mesh")
        extra = s["samples"]
        valid &= np.isfinite(extra).all(axis=0)
        if valid.mean()<.99:
            raise ValueError("Refinement lost more than 1% of the reference probes")
    out.mkdir(parents=True,exist_ok=True)
    report = dict(total=len(xyz),common=int(valid.sum()),parts=[],material=dict(E=69000,nu=.33,density=2.7))
    print("Matched",report["common"],"of",len(xyz))
    for i,part in enumerate(ref["parts"]):
        source = np.stack([np.fromfile(folder/f"gpu{2*i+k}.bin",dtype="<f4") for k in range(2)])
        if source.shape[1]!=len(xyz)+part["shell"]["vertices"]:
            raise ValueError("GPU vertex count mismatch")
        rec = dict(label=part["label"],hash=part["hash"],gpu=gpu[i],coarse=cases[0][i][0],fine=cases[1][i][0])
        if i==2:
            rec["local"] = local
            rec["localDisplay"] = write_part(folder,out,"local",extra,source,xyz,valid)
        rec["mass"] = rec["fine"]["sourceVolume"]*.0027
        rec["display"] = write_part(folder,out,i,fields[1,i],source,xyz,valid)
        for k,c in enumerate(gpu[i]["checks"]):
            raw = source[k,:len(xyz)]
            if stats(raw)!={key:c[key] for key in ["p95","seatPeak"]} or c["relative"]>1e-5:
                raise ValueError("GPU point values or residual failed")
            pair = raw[valid].astype(float)
            sets = {"gpu":pair,"coarse":fields[0,i,k,valid],"fine":fields[1,i,k,valid]}
            if i==2:
                sets["local"] = extra[k,valid]
            for name,vals in sets.items():
                row = rec[name]["checks"][k]
                row["matched"] = stats(vals)
                if name!="gpu":
                    delta = vals-pair
                    row["rmsMPa"] = np.sqrt(np.mean(delta**2))
                    row["correlation"] = np.corrcoef(pair,vals)[0,1]
                    row["gapPercent"] = {key:float(100*(a/b-1)) for key,a,b in [
                        ("p95",row["matched"]["p95"],c["matched"]["p95"]),
                        ("seatPeak",row["matched"]["seatPeak"],c["matched"]["seatPeak"]),
                        ("move",row["move"],c["move"]),("work",row["work"],c["work"])]}
            for name in (["fine","local"] if i==2 else ["fine"]):
                row = rec[name]["checks"][k]
                for key,j in [("largestDifference",np.argmax(abs(sets[name]-pair))),
                              ("highestStress",np.argmax(sets[name]))]:
                    row[key] = dict(xyz=xyz[valid][j].tolist(),**{key:vals[j] for key,vals in sets.items()})
            print(part["label"],k,[(round(rec[l]["checks"][k]["matched"]["p95"],3),
                                    round(rec[l]["checks"][k]["matched"]["seatPeak"],3),
                                    round(rec[l]["checks"][k]["move"],6)) for l in ["gpu","coarse","fine"]])
        report["parts"].append(rec)
    (out/"compare.json").write_text(json.dumps(report,indent=2,allow_nan=False)+"\n",encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder",type=Path,help="Local work directory for meshes and solves")
    parser.add_argument("stl",type=Path,nargs="*",help="Original, reinforced and redistributed STL paths")
    parser.add_argument("--port",default=5230,type=int)
    parser.add_argument("--report-only",action="store_true",help="Rebuild the viewer from an existing solve directory")
    parser.add_argument("--publish",action="store_true",help="Update the recorded comparison in wwwroot/examples")
    args = parser.parse_args()
    folder = args.folder.resolve()
    folder.mkdir(parents=True,exist_ok=True)
    if not args.report_only:
        if len(args.stl)!=3:
            parser.error("Provide the three machined arm STLs in order")
        paths = [p.resolve() for p in args.stl]
        subprocess.run(["node","tools/verify_finished.cjs",str(args.port),*paths,folder/"gpu.json",folder],
                       check=True,cwd=ROOT)
        for prefix,(h,tol) in MESHES.items():
            for i,path in enumerate(paths):
                mesh = folder/f"{prefix}{i}.npz"
                subprocess.run([sys.executable,ROOT/"tools/tet_mesh.py",path,mesh,str(h),str(tol)],check=True,cwd=folder)
                subprocess.run([sys.executable,ROOT/"tools/tet_solve.py",mesh,folder/"points.bin",
                                folder/f"{prefix}{i}solve.npz"],check=True)
        subprocess.run([sys.executable,ROOT/"tools/tet_solve.py",folder/"b2.npz",folder/"points.bin",
                        folder/"local.npz","--refine-seat"],check=True)
    compile_report(folder,ROOT/"wwwroot/examples" if args.publish else folder/"results")


if __name__=="__main__":
    main()

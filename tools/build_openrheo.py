"""Build the OpenRheo 0.1.0 NVIDIA thermal example on Linux or WSL2."""
from pathlib import Path
import argparse
import hashlib
import re
import subprocess

PIN = "99aedb4590324379fa350aebf19d00d29fffbf02"
FILES = {
    "benchmarks/thermal_cavity3d.cpp":"0d2fa511e00da2daba2422562a983738c221c99dd8970f6256a405c96daf2898",
    "include/openrheo_amr/thermal.hpp":"10cea16abb4ea06687174ce21ade012349b1a44ecc28ee74ba8f0d27410662a3",
    "src/version.cpp":"a0a566f5cd3c7b49d249a53cac75d54f9454071646917c5654937c8a2dc09042"
}


def managed_tables(src):
    # Raw pointers to constexpr static storage caused a device access error
    # with stdpar on WSL. Leave every coefficient and numerical loop intact.
    def table(match):
        typ, ptr, array = match.groups()
        return (f"// Design X3D change for NVIDIA stdpar managed memory\n"
                f"  const std::vector<{typ}> copy_{ptr}({array}.begin(),{array}.end());\n"
                f"  const {typ}* {ptr} = copy_{ptr}.data();")
    result, count = re.subn(r"const (int|double)\* (\w+) = (k\w+)\.data\(\);",table,src)
    if count!=10:
        raise ValueError("Unexpected OpenRheo lookup table definitions")
    return result


def cuda_variant(work,arch):
    """Keep the per-cell formulas. Replace five parallel dispatches and host pointer storage."""
    def kernels(src,expected):
        body,n = re.subn(r"std::for_each\(std::execution::par, idx.begin\(\), idx.end\(\),\s*\[=\]\(std::size_t c\)",
                         "dx::launch(n,[=] __device__ (std::size_t c)",src)
        if n!=expected:
            raise ValueError("Unexpected kernel count")
        return "// Modified for explicit CUDA buffers and launches by Design X3D\n"+body

    def buffers(match):
        typ,ptr,host = match.groups()
        return f"dx::Buffer<{typ}> buf_{ptr}({host});\n  auto* {ptr} = buf_{ptr}.dev;"
    sub = work/"cuda"
    sub.mkdir(exist_ok=True)
    header = kernels((work/"thermal.hpp").read_text(encoding="utf-8"),3)
    (sub/"thermal.cuh").write_text(header,encoding="utf-8")
    (sub/"dx.cuh").write_bytes(Path(__file__).with_name("rheo_device.cuh").read_bytes())
    src = kernels((work/"thermal_cavity3d.cpp").read_text(encoding="utf-8"),2)
    src = src.replace('#include "openrheo_amr/thermal.hpp"','#include "dx.cuh"\n#include "thermal.cuh"')
    src,n = re.subn(r"(?:const )?(int|double)\* (\w+) = (\w+)\.data\(\);",buffers,src)
    if n!=18:
        raise ValueError("Unexpected GPU buffer count")
    src = src.replace("refresh_T();","buf_gp.read(g.data()); refresh_T();")
    src = src.replace("// Final macroscopic fields.",
                      "buf_fp.read(f.data()); buf_gp.read(g.data());\n"
                      "  cx=kCx.data(); cy=kCy.data(); cz=kCz.data();")
    # The remaining host-only output loop reads the original constant arrays.
    for name in ["cx","cy","cz"]:
        src = src.replace("auto* "+name+" =","const auto* "+name+" =")
    (sub/"run.cu").write_text(src,encoding="utf-8")
    subprocess.run(["nvcc","-O3","-std=c++20","--extended-lambda",f"-arch=sm_{arch}",
                    "run.cu","-o","../rheo-cuda"],cwd=sub,check=True)


def build(src,work,arch,only_cuda=False):
    src,work = src.resolve(),work.resolve()
    work.mkdir(parents=True,exist_ok=True)
    for name,key in FILES.items():
        text = (src/"native"/name).read_text(encoding="utf-8")
        if hashlib.sha256(text.encode()).hexdigest()!=key:
            raise ValueError(f"{name} does not match OpenRheo v0.1.0 at {PIN}")
        (work/Path(name).name).write_text(text,encoding="utf-8")
    (work/"openrheo_amr").mkdir(exist_ok=True)
    (work/"openrheo_amr/thermal.hpp").write_bytes((work/"thermal.hpp").read_bytes())
    if only_cuda:
        cuda_variant(work,arch)
        return
    original = (work/"thermal_cavity3d.cpp").read_text(encoding="utf-8")
    (work/"managed.cpp").write_text(managed_tables(original),encoding="utf-8")
    flags = ["nvc++","-O3","-std=c++20","-I."]
    target = ["-stdpar=gpu",f"-gpu=cc{arch},mem:managed"]
    for args in [
        [*target,"-DORHEO_STDPAR_GPU","version.cpp","-o","orheo-version"],
        [*target,"managed.cpp","-o","rheo-gpu"],
        ["-stdpar=multicore","thermal_cavity3d.cpp","-o","rheo-cpu"]
    ]:
        print(" ".join(flags+args),flush=True)
        subprocess.run(flags+args,check=True,cwd=work)
    cuda_variant(work,arch)


if __name__=="__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("source",type=Path)
    cli.add_argument("work",type=Path)
    cli.add_argument("--arch",type=int,default=120)
    cli.add_argument("--only-cuda",action="store_true")
    opts = cli.parse_args()
    build(opts.source,opts.work,opts.arch,opts.only_cuda)

"""Build the optional Windows OpenCL worker in an ignored, private build tree."""
import argparse
import os
from pathlib import Path
import re
import shutil
import subprocess

ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT/".work"/"tunnel"


def msvc():
    if shutil.which("cl.exe"):
        return os.environ.copy()
    finder = Path(os.environ["ProgramFiles(x86)"])/"Microsoft Visual Studio/Installer/vswhere.exe"
    vs = subprocess.check_output([finder,"-latest","-products","*","-requires",
                                  "Microsoft.VisualStudio.Component.VC.Tools.x86.x64",
                                  "-property","installationPath"],text=True).strip()
    if not vs:
        raise SystemExit("Install Visual Studio Build Tools with the C++ workload.")
    setup = Path(vs)/"VC/Auxiliary/Build/vcvars64.bat"
    lines = subprocess.check_output(f'call "{setup}" >nul && set',shell=True,text=True,errors="replace")
    return dict(line.split("=",1) for line in lines.splitlines() if "=" in line and not line.startswith("="))


def configure(text):
    enabled = {"D3Q19","SRT","FORCE_FIELD","EQUILIBRIUM_BOUNDARIES","SUBGRID","MOVING_BOUNDARIES"}
    disabled = {"BENCHMARK","D2Q9","D3Q15","D3Q27","TRT","FP16C","FP16S","VOLUME_FORCE",
                "SURFACE","TEMPERATURE","PARTICLES","INTERACTIVE_GRAPHICS",
                "INTERACTIVE_GRAPHICS_ASCII","GRAPHICS"}
    for key in sorted(enabled | disabled):
        pattern = rf"(?m)^(?://)?#define {key}\b"
        text,count = re.subn(pattern,("" if key in enabled else "//")+"#define "+key,text,count=1)
        if not count:
            raise ValueError(f"Unrecognised FluidX3D defines.hpp, missing {key}")
    return "// Local Design X3D configuration, altered for the tunnel worker.\n"+text


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source",type=Path,default=os.environ.get("DX_FLUIDX3D"))
    args = parser.parse_args()
    if not args.source:
        parser.error("Pass --source pointing to a trusted FluidX3D directory or Super-CFD checkout.")
    origin = args.source.resolve()
    if (origin/"FluidX3D/src").is_dir():
        origin = origin/"FluidX3D"
    if not (origin/"src/OpenCL/lib/OpenCL.lib").is_file() or not (origin/"LICENSE.md").is_file():
        parser.error("Expected FluidX3D with LICENSE.md and the bundled Windows OpenCL library.")
    if origin.is_relative_to(BUILD.resolve()):
        parser.error("Choose a source separate from the generated build.")
    env = msvc()
    BUILD.mkdir(parents=True,exist_ok=True)
    src = BUILD/"src"
    shutil.copytree(origin/"src",src,dirs_exist_ok=True)
    shutil.copy2(origin/"LICENSE.md",BUILD/"LICENSE.md")
    header = src/"defines.hpp"
    header.write_text(configure(header.read_text(encoding="utf-8-sig")),encoding="utf-8")
    shutil.copyfile(ROOT/"tunnel"/"setup.cpp",src/"setup.cpp")
    sources = [f"src/{name}.cpp" for name in ("main","graphics","info","kernel","lbm","lodepng","setup","shapes")]
    compiler = shutil.which("cl.exe", path=env.get("Path") or env.get("PATH"))
    if not compiler:
        raise SystemExit("Cannot find cl.exe in the Visual Studio build environment.")
    subprocess.run([compiler,"/nologo","/std:c++17","/O2","/EHsc","/MP","/w","/utf-8",
                    "/Isrc/OpenCL/include",*sources,"/Fe:dx-tunnel.exe","/link",
                    "/LIBPATH:src/OpenCL/lib","OpenCL.lib","user32.lib","gdi32.lib",
                    "kernel32.lib","advapi32.lib","shell32.lib"],cwd=BUILD,env=env,check=True)
    print("Built",BUILD/"dx-tunnel.exe")


if __name__=="__main__":
    main()

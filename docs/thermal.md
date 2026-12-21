# OpenRheo on NVIDIA

[Open the thermal viewer](http://127.0.0.1:5230/thermal.html). The three saved runs demonstrate the NVIDIA path on an RTX 5090 using Ubuntu under WSL2. Use **Temperature** or **Speed** to change the field. Switch arrows off to see the scalar field. Hover or tap to inspect a cell, or download a CSV of the middle slice.

![Thermal field and in-plane flow for the highest Rayleigh number](thermal.png)

The experiment uses the [OpenRheo 0.1.0 thermal cavity source](https://gitlab.com/masaz/openrheo/-/blob/v0.1.0/native/benchmarks/thermal_cavity3d.cpp). It solves natural convection in a cube with a hot left wall, cold right wall, four insulated walls and no-slip boundaries. Gravity acts along −Z. Momentum uses D3Q19 and temperature uses D3Q7 with Boussinesq buoyancy. The project’s [living room example](https://openrheo.gitlab.io/index.html#thermal-environment-of-an-apartment-living-room) prompted the test. This experiment uses a simpler enclosure with controlled boundary conditions.

| Rayleigh number | Grid | Backend | Last zero-based step | Hot wall Nu | Cold wall Nu |
| ---: | ---: | --- | ---: | ---: | ---: |
| 1 | 24³ | NVIDIA stdpar | 1,000 | 1.000000 | 1.000000 |
| 10,000 | 48³ | CUDA | 25,000 | 2.051989 | 2.051989 |
| 100,000 | 64³ | CUDA | 69,000 | 4.327217 | 4.327217 |

Nu is heat flow relative to the conductive reference. The Prandtl number is 0.71. The two opposite wall integrals agree at the printed precision. The low-Rayleigh run agrees with the conductive limit. The solver checks relative hot-wall Nu change every 1,000 steps, with a stopping threshold of 5 × 10⁻⁷. The grid changes across cases, so the results do not constitute a grid convergence study.

The browser uses the actual CSV values at zero-based span index N/2. It interpolates colour for display. Hover values are cell samples. Velocity components use the scale α/H. Arrow length is proportional to the square root of the local speed divided by the maximum in-plane speed of that case. The in-plane speed palette uses the case maximum. Temperature is dimensionless, with 0.5 and −0.5 at the walls.

## NVIDIA implementation

The original thermal source accessed static lookup tables through host pointers. Compiling it directly with NVIDIA stdpar produced an illegal address on this WSL system. The build tool checks SHA-256 hashes of the pinned upstream sources and generates two variants under the local work directory.

- **rheo-gpu** copies the ten constant tables into managed storage, preserving the original parallel loops. The separate device check runs the upstream GPU reduction.
- **rheo-cuda** uses the same per-cell expressions, explicit device buffers and five CUDA kernel launches per step. Only diagnostic and final fields return to the host. NVIDIA CUDA 13.4 compiled the adapter for sm_120.
- **rheo-cpu** compiles the original source with the NVIDIA multicore backend. On the 32³, Ra 10,000, Pr 0.71, U 0.05, 1,000-step check, the two GPU variants and the original CPU build produced byte-identical exported slice and centreline CSVs. This checks the recorded outputs at CSV precision.

These are separate thermal and structural tools. The thermal model has no gyroid, flowing coolant circuit, aluminium wall conduction or stress coupling. Supporting those would require additional physics, geometry inputs, boundary conditions and validation.

## Reproduce

Run from the repository root in Ubuntu with Python 3 and the NVIDIA HPC SDK installed. The default targets the tested RTX 5090. Select the appropriate compute capability with the build tool’s arch option on other machines.

~~~bash
export NVHOME=/opt/nvidia/hpc_sdk/Linux_x86_64/26.11
export PATH="$NVHOME/compilers/bin:$NVHOME/cuda/bin:/usr/lib/wsl/lib:$PATH"
export LD_LIBRARY_PATH="$NVHOME/compilers/lib:/usr/lib/wsl/lib:$LD_LIBRARY_PATH"
export NVCOMPILER_ACC_POOL_ALLOC=0
git clone --branch v0.1.0 --depth 1 https://gitlab.com/masaz/openrheo.git .work/openrheo-0.1.0
python3 tools/build_openrheo.py .work/openrheo-0.1.0 .work/rheo24
python3 tools/openrheo_cases.py --publish
~~~

The [NVIDIA compiler guide](https://docs.nvidia.com/hpc-sdk/compilers/hpc-compilers-user-guide/index.html) documents the memory pool setting. It applies only to these processes. The release corresponds to [OpenRheo commit 99aedb4](https://gitlab.com/masaz/openrheo/-/commit/99aedb4590324379fa350aebf19d00d29fffbf02), Apache-2.0. Keep upstream licences and notices with any redistributed upstream source or binaries. This repository stores the adapter and the fields generated locally. The command above updates the local recorded example. Without the publish flag, the report stays in the work directory.

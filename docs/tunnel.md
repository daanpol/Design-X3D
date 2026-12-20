# Wind tunnel

The standard browser submission uses free air. The optional [moving-road replay](car.md#moving-road) reuses the saved hatchback masks and applies a translating ground wall in the worker.

Use this tool to compare closed shapes in external air flow. The [Aero study](aero.md) estimates induced drag at fixed lift for thin wings. The tunnel measures force on a voxelised surface at a given airspeed. The two quantities have different physical meanings.

## Install the optional worker

The local solver is [FluidX3D by Dr. Moritz Lehmann](https://github.com/ProjectPhysX/FluidX3D). Review the [upstream licence](https://github.com/ProjectPhysX/FluidX3D/blob/master/LICENSE.md) and the copy in your checkout. The licence permits personal use, education and public research subject to its conditions. It restricts commercial and military use, training AI on the code and publication of altered builds or results. In particular, publishing binaries or results from an altered version requires publishing the altered source as well.

Use a trusted checkout of FluidX3D or a Super-CFD directory containing `FluidX3D/src`. Install the [Recover CAD dependencies](recovery.md), a Windows x64 OpenCL GPU driver and Visual Studio C++ Build Tools including the Windows SDK. Run from the Design X3D root with Python 3.10+ and .NET 10.

```powershell
python tools/build_tunnel.py --source "C:\path\to\FluidX3D"
dotnet run -c Release
```

You can set `DX_FLUIDX3D` instead of passing `--source`. The build script copies the solver sources and licence to the ignored `.work/tunnel/` directory, configures the copied header, replaces the example setup there with [our setup](../tunnel/setup.cpp) and builds a local altered executable. The original checkout stays intact. The repository excludes the solver, executable and run data. If a newer checkout changes the expected header switches or C++ API, the worker may need updating. Release the worker before rebuilding it.

## Run a study

1. Open [Wind tunnel](http://127.0.0.1:5230/tunnel.html?demo=1). Rotate the 3D body to check the input. The comparison previews the centred body. Run all three, or select a single shape. Each fairing is 300 mm long and 90 mm in diameter. Moving the widest station to 33%, 50% or 67% preserves the analytical volume.
2. For your own design, open [Recover CAD](http://127.0.0.1:5230/import.html), select Source, Rebuilt or an edited revision and follow **Wind tunnel**. A saved Freeform solid works through its STEP preview. Return to the mesh view from Profile or Voxels first. The CFD grid has its own pitch. Existing fields, design locks and STEP files stay unchanged.
3. Pick the positive model axis along which air travels, airspeed in m/s, grid and duration. For the fairings, +X runs nose to tail. **Repeat on the next finer grid** reruns each identical mesh for the same simulated time. Changing the form sets up the next run. The badges and rows identify the displayed result.
4. Select a row to compare speed, axial velocity and gauge pressure on two central slices. Move over the field to read the cell values. Turn off **Close-up** for the full domain. Streamlines integrate the projected final velocity in that slice. They omit out-of-plane motion. The body outline in the field shows the actual solid cells. **3D body** shows the input triangulation.
5. The chart starts at the halfway point so the initial force spike does not obscure later motion. Enable **Include start-up** to see it. Use **Inspect model** to return to the simulated revision. Bookmark the local URL to reopen the saved results. You can also download the report, input mesh and two binary planes.

## Compute and interpretation

For the [vehicle benchmark](car.md), rebuild the local worker with this revision. The 256 grid starts fluid near the model at rest and averages pairs of neighbouring odd and even steps to reduce sampling bias in narrow gaps. It rejects a final-quarter parity difference above 10% and writes a local `sampling.json` diagnostic. The 128 and 192 settings retain the existing startup and force cadence. Older fine-grid results remain on disk. Rerun 256 cases involving tight gaps before relying on them.

One local worker keeps a single lattice allocated across consecutive runs at identical grid size and lattice viscosity. It resets the populations, flags, density, velocity and forces before each shape. Reusing the worker saves setup cost. It does not carry the wake into the next case. A different physical pitch or speed can change lattice viscosity and start a fresh process. Only one run can use the tunnel at a time. Stop aborts the current request. Completed rows remain available. Release GPU, five minutes of inactivity or server shutdown ends the worker. Each case has a six-minute timeout.

| Width n | Cells | Estimated solver buffers | Short / standard / extended steps |
| --- | ---: | ---: | ---: |
| 128 | 4,194,304 | 420 MiB | 4096 / 8192 / 16384 |
| 192 | 14,155,776 | 1418 MiB | 6144 / 12288 / 24576 |
| 256 | 33,554,432 | 3360 MiB | 8192 / 16384 / 32768 |

Memory estimates count 105 bytes per cell. The status shows the worker's own buffer count. Total GPU usage also includes context, driver and runtime allocations. The solver uses host memory too.

- The source mesh must contain one closed solid. A CAD rebuild must have passed the STEP check. PicoGK samples a half-pitch field at CFD cell centres. The volume check rejects masks with fewer than 64 solid cells, over 8% absolute volume change or a smallest bounding dimension below three cells. This cannot guarantee that thin walls, gaps and local curvature survived. Check those separately.
- The grid is 2n × n × n. The bounding-box centre sits at (0.625n, 0.5n, 0.5n). The pitch limits body length to 0.5n, each transverse extent to 0.375n and bounding-box blockage to 8%. A +Y case uses model axes (+Y, −X, +Z) in the tunnel. A +Z case uses (+Z, +Y, −X).
- The worker uses single-precision D3Q19, SRT and the subgrid model, a stationary bounce-back mask and equilibrium boundaries at uniform inlet velocity on all six outer faces. Air density is 1.225 kg/m³ and kinematic viscosity is 1.5 × 10⁻⁵ m²/s. The lattice inlet speed is 0.06. The physical time step equals 0.06 times cell size in metres divided by airspeed. Reynolds number uses the streamwise bounding length.
- Each force sample is separated by n/8 steps. Mean drag averages the final quarter. Drag coefficient divides that force by dynamic pressure times the actual occupied frontal area of the mask. Drift is the absolute difference between the two final eighth means relative to the final-quarter mean. It is a warning metric, not a statistical uncertainty bound. The UI flags drift above 5%, small gaps within drift, grid sensitivity and changes in the lowest-drag shape.
- Treat results as screening estimates. Grid stair steps, short averaging windows, domain confinement and unresolved boundary layers can dominate the measured differences. Compare meshes, longer averages and other boundary conditions against independent CFD or physical tests before trusting absolute loads. This setup has no free surface, moving geometry, thermal coupling or water model.

## Reproducibility

Each run lives in `out/tunnel/<id>/`. The JSON report records its parent geometry, settings, mask checks, worker session, physical scales, timings and force history in newtons. An incomplete job has no published report. The mask is a list of occupied linear cell indices as little-endian uint32, with X fastest. The final field file `planes.bin` contains little-endian float32 in shape `[2, n, 2*n, 4]`, bottom row first. Plane 0 is XZ at Y index n/2. Plane 1 is XY at Z index n/2. Channels are speed/U, axial velocity/U, in-plane transverse velocity/U and pressure coefficient. Negative speed marks solid cells. Multiply pressure coefficient by 0.5 × density × U² to get gauge pressure in pascals.

To run the integration test, start a separate server with `dotnet run -c Release -- --port 5231`, install Playwright with Chrome available, then run `node tools/test_tunnel.cjs 5231`. The test uses a real GPU, generates fresh geometry, checks repeatability across different bodies, changes grids, tests a rebuilt loft and cancels an active solve.

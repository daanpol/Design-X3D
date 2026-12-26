# Surface Lab · Design X3D v0.48

[Paint regions and fit individual sheets](segmentation.md) · [Try the vented bonnet](http://127.0.0.1:5230/surface/?case=hood)

[Recover joined CAD faces and inspect seams](multi-surface.md) · [Try the bridge cover](http://127.0.0.1:5230/surface/?case=cover)

[Repair a scan before reconstruction](scan-repair.md) · [Try the synthetic panel](http://127.0.0.1:5230/surface/?case=panel)

Surface Lab keeps an original STL, a working triangle mesh, a fitted quad cage and a reconstructed STEP in separate revisions. The central question is whether a change that helps in the browser still helps after export.

[Inspect the pod](http://127.0.0.1:5230/surface/) · [Play the CFD search](http://127.0.0.1:5230/surface/?run=flow) · [Play the FEA search](http://127.0.0.1:5230/surface/?run=fea) · [Inspect the housing](http://127.0.0.1:5230/surface/?case=bearing) · [Inspect an open skin](http://127.0.0.1:5230/surface/?case=skin)

![Surface Lab with a reopened bearing housing and the seven measured cylinders](surface/bearing.png)

## First session

1. Start Design X3D from the repository root with `dotnet run --project DesignX3D.csproj -c Release -- --port 5230`. Use the 127.0.0.1 links above. The bundled studies and two recorded searches need only the app and a WebGL browser. Live solves also need WebGPU.
2. Select **Bearing housing** and switch between **Source**, **Quad cage**, **Subdivision**, **STEP** and **Deviation**. Keys 1–5 switch layers. Press F to fit. Inspect the cylindrical faces in the reopened file. Change to **Curved skin** and choose **Locate on source**. Orange marks open boundaries, pink marks inconsistent face winding and yellow marks edges shared by more than two faces. [Inspect the open boundary directly](http://127.0.0.1:5230/surface/?case=skin&view=source).
3. On **Survey pod**, open **Edit cage**. Choose **Lock** to paint protected material. **Erase** removes brush locks. Review the detected interfaces individually. Select **Patch**, click a quad and adjust the radius and offset. **Apply and pin** freezes changed mesh vertices for subsequent searches. **Undo** restores the previous edit. Applied edits and undo history survive switching studies in this tab. Export before reloading or closing the tab.
4. In **Optimise**, select CFD or FEA. **Run local search** starts with the current edited baseline. The saved generations apply to the unedited pod with its original collar mask. Choose a generation with the timeline or arrow keys and compare the field, cage and working STL. Editing resumes at G00.
5. For a fresh CAD revision, install the optional converter below and choose **Reconstruct and verify**. Inspect the verdict, drift and both grid results. Try **Preserve facets** on small closed parts if a smooth fit moves an interface. The STEP download identifies which revision is available. Until reconstruction, the input STEP and its deviation map still describe the input. The working STL and quad OBJ follow the selection. **Original STL** returns the unchanged input.
6. Download the JSON report for geometry checks, pins, operations, trials and solver metrics. Review any rejected revisions before using an export.

![Pressure field and search timeline on the pod](surface/flow.png)

## What changes during the search

Meshsmith fits a cage. The browser evaluates two Catmull–Clark levels for a smooth preview. Each local edit replaces a selected quad with a central quad and four transition quads. Neighbouring coarse edges stay intact. A connected falloff transfers the offset to the dense mesh, leaving pinned coordinates unchanged. The solver uses that working mesh. The cage and subdivision preview approximate it.

The optimiser ranks patches using pressure drag or local von Mises stress. It samples 2 × 2 and then 4 × 4 subregions in successive rounds. Each round tests both signs of an offset at up to three separated locations. Fold checks and a 99–101% starting-volume window limit candidates. A shorter CFD screen selects a candidate for the full check. A candidate needs an improvement on both grids to displace G00 as the recommended result.

### Two separate pod searches

Each study started from the same 13,440 triangles with 640 protected collar vertices. Each evaluated 12 proposed changes. The rows below compare like grids. The two G02 shapes differ.

| Objective | Grid | G00 | G01 | G02 | Change |
| --- | --- | ---: | ---: | ---: | ---: |
| Drag, N | Standard | 193.83 | 192.77 | 192.67 | −0.60% |
| Drag, N | Fine | 167.80 | 166.90 | 166.80 | −0.59% |
| Compliance, N·mm | Standard | 0.08678 | 0.08580 | 0.08513 | −1.90% |
| Compliance, N·mm | Fine | 0.07260 | 0.07190 | 0.07158 | −1.41% |

The drag result retained 99.43% volume. Standard-grid lift rose by about 2.59 N. This run minimised drag alone. The optional downforce constraint requires an initial downward load and keeps 100–101% of its magnitude on each grid. The stiffness result retained 100.51% volume. Peak stress on Standard rose slightly from about 0.01956 to 0.01958 MPa. Improving compliance alone does not ensure a lower peak stress.

The smooth CFD G02 solid missed the default 0.1 mm lock tolerance by a wide margin. The largest sampled locked-point distance was **5.40 mm**. Both G02 meshes were also exported as faceted STEP solids, reopened and solved on both grids. Each matched its corresponding working-mesh scores to the precision shown, with less than 0.000001 mm sampled drift. This option produces one planar face per triangle and is limited to 20,000 triangles.

![Elastic field on the separate compliance study](surface/fea.png)

## Reconstruction checks

| Test | Source triangles | Quads | STEP faces | P95 to CAD / back, mm | Outcome |
| --- | ---: | ---: | ---: | ---: | --- |
| Survey pod | 13,440 | 675 | 125 | 1.724 / 1.767 | One solid. Inspect local drift. |
| Bearing housing | 2,664 | 2,361 | 15 | 0.006 / 0.007 | One solid. Four Ø8 holes and stepped Ø24 / Ø34 seat recovered. |
| Synthetic curved skin | 7,048 | 848 | 39 | 0.116 / 0.084 | Intentionally open. Inspection only. |
| Two-element wing, additional local test | 38,032 | 2,264 | 705 | 57.58 / 9.07 | Open reconstruction. Poor fit. |
| Organic bracket, additional local test | 206,780 | 4,682 | 1,004 | 0.172 / 0.282 | Open reconstruction. Final solid verification blocked. |

FreeCAD reopens the actual STEP. The report records validity, closed bodies, loose faces, cylindrical radii, area and solid volume. The tessellation uses a linear deflection of 0.012% of span with a 0.001 mm minimum. The worker checks directed edge incidence and calculates unsigned nearest-triangle distances in both directions. Each direction includes all vertices and up to 100,000 triangle centroids. The colour map displays source vertex distances. The lock gate samples the protected vertices against the reopened tessellation.

These are sampled checks. Thin gaps, self-intersections and errors between samples can escape detection. A small global volume change can coexist with substantial local error. Smooth reconstruction does not guarantee design intent or editable feature history. Review interface dimensions and the complete distribution.

![Sampled source-to-STEP distances in millimetres](surface/deviation.png)

## Simulation assumptions

- CFD uses the WebGPU D3Q19 solver in free air with flow along +X and +Z up in the input. The baseline bounding box sets a common scale to fit the tunnel. A 32 m/s run uses 25 and 20 mm grid spacing in the tunnel. The pod runs at scale 1. Screens run for 3,840 steps and full checks use 9,600 and 12,000. The model uses numerical viscosity and omits the road and turbulence modelling. The variation in absolute forces between grids is larger than the improvement.
- FEA uses solid linear-elastic voxel elements with 36 and 48 cells along the longest side, E = 69 GPa and ν = 0.33. A generic cantilever fixes exposed −X faces near the left end and distributes a downward −Z load of 100 N by default on exposed +X faces near the right end. Face selection uses the outer 5% of the span and the optimiser protects the outer 10% at both ends. Changed support or load footprints invalidate comparison.
- Two resolutions of the same solver check the direction of change. Physical performance, convergence, fatigue life and manufacturing suitability require separate validation under the intended conditions.

## Optional local conversion on Windows x64

Use the .NET 10 SDK for Design X3D, the .NET 8 runtime for the converter, Git, Python with NumPy, SciPy and VTK, and FreeCAD with its own Python interpreter. From the repository root, an example setup in PowerShell is

```powershell
python -m venv .work/fea
.work/fea/Scripts/python.exe -m pip install numpy scipy vtk
python tools/surface/install.py
dotnet run --project DesignX3D.csproj -c Release -- --port 5230
```

An existing project FEA environment with NumPy, SciPy and VTK is sufficient. The default FreeCAD interpreter is `C:\Program Files\FreeCAD 1.0\bin\python.exe`. Override absolute executable paths with `DESIGNX3D_FEA_PYTHON`, `DESIGNX3D_FREECAD_PYTHON` or `DESIGNX3D_MESHSMITH`. Check [converter availability](http://127.0.0.1:5230/surface-api/status) after restarting. The status checks file presence. Use a test conversion to check native dependencies.

The installer builds [Meshsmith at a pinned revision](https://github.com/TankTopGorilla/Meshsmith/tree/942e5a31c2d78a3895e5adb047d18e590a1161e2) in `.work/Meshsmith`. It checks the bundled remesher digest and adds an opt-in cage export before surface packing. Prismatic conversions can use a separate freeform pass to obtain handles while keeping the analytic STEP. Review the [upstream MIT + Commons Clause licence](https://github.com/TankTopGorilla/Meshsmith/blob/942e5a31c2d78a3895e5adb047d18e590a1161e2/LICENSE) and component notices before distributing a product. The converter and its native binaries are separate from this repository.

Use trusted binary STL files in mm with at most 500,000 triangles. Choose **Prismatic** for machined parts, **Freeform** for a fitted cage or [**Multi-surface**](multi-surface.md) to recover joined planes, cylinders and supported freeform bands. Quad targets are approximate. Hole filling and denoising are disabled. The loopback server runs one conversion at a time with a six-minute timeout. Files, including failed jobs and logs, remain under the ignored `.work/surface/<id>` directory until removed locally. Keep local job URLs private. The server serves only the allowlisted study artifacts. Do not expose this service over the network.

## Reproduce the checks

Use Node.js with Playwright and installed Chrome. The first command checks the supplied replays, topology, pin coordinates, revision hashes, edits, downloads and browser layout. The second also converts an STL, runs the live FEA search, reopens both selected faceted STEP files and runs the two-grid checks. The third recomputes both searches on the GPU and writes fresh replay candidates under `.work/replays` for review. It leaves the bundled studies unchanged.

```powershell
node tools/test_surface.cjs 5230
node tools/test_surface.cjs 5230 --convert --live
node tools/bake_surface.cjs 5230
```

Pass `--shots` to the browser test to update the five public example screenshots. To regenerate the original bearing and skin STL fixtures, run `tools/surface/fixtures.py` in FreeCAD Python with a fresh output directory as its argument.

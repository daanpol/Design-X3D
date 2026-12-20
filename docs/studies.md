# Generative design and solver studies

Use the [design studio](http://127.0.0.1:5230/design.html) to generate shapes. Use the [study lab](http://127.0.0.1:5230/lab.html) to compare numerical results from a solver or attach measurements to a saved prediction. The studio and the lab are separate tools. The included lab data comes from a controlled elasticity test.

## Generate a structure

Start the local server with `dotnet run -c Release`. If another server occupies port 5230, run `dotnet run -c Release -- --port 5231` and open [port 5231](http://127.0.0.1:5231/design.html).

1. Switch to **Density**. The design region spans 96 × 48 mm. The orange arrow is a unit downward load. With a fixed left edge, the position runs up the right edge. With a pin and roller on the lower corners, the position runs along the top from left to right. The load snaps to a node.
2. Set the area budget, optional central exclusion diameter and sensitivity filter radius. The exclusion holds element centres inside that circle at zero density. The filter averages sensitivities across nearby cells. Larger radii usually give broader features.
3. Pick one of three independently optimised alternatives. Compare compliance only under the same load, supports and normalisation. A lower value means a stiffer calculated layout. Replay the density updates or scrub to an intermediate step.
4. Switch to **3D model**. Set the depth of the solid extrusion. Rotate the model, then export the displayed mesh as STL in millimetres. Run mesh checks before slicing.

### What changes the shape

[The worker](../wwwroot/optimise.js) implements a plane-stress finite-element solver and density-based topology optimisation. It uses 48 × 24 four-node squares, 2 × 2 Gauss integration, Poisson ratio 0.3 and unit thickness, load and elastic modulus. A banded Cholesky solve gives displacements. Each iteration checks that external work equals the sum of element quadratic forms.

The SIMP interpolation is `E = 10⁻⁶ + (1 − 10⁻⁶)ρ³`. Compliance is `Fᵀu`. A cone filter smooths its sensitivities, then an optimality-criteria update redistributes material under the volume constraint. The loaded nodes and pin and roller have local solid pads. Optimisation stops at 40 updates or a maximum change below 0.008. The budget counts the sum of densities, including pads. Convergence to a global optimum is not guaranteed. See [Andreassen et al. on density-based topology optimisation](https://www.topopt.mek.dtu.dk/-/media/subsites/topopt/apps/dokumenter-og-filer-til-apps/topopt88.pdf).

[The PicoGK generator](../Topology.cs) interpolates the density grid, takes the 0.5 contour and extrudes it. It samples at 0.25 mm, fills sealed internal cavities by retaining the outer mesh surface and rejects separate positive-volume bodies. Reported 3D volume comes from the exported triangles. At early steps, the layout may not yet span the design region. An isolated load pad can be a closed mesh.

**Interpret the result as a concept.** The solver sees the 2D density distribution. The threshold, depth and cavity filling change the structure. Changing a 3D control does not update 2D compliance. The 2D budget does not specify the final mass, and the analysis supplies no stress allowable, buckling check, layer anisotropy or printed strength. Check that supports and loads remain connected, refine the mesh and reanalyse the actual exported design before testing it.

## Send a scalar field to PicoGK

[Fixed shape infill](http://127.0.0.1:5230/infill.html) is a separate FFF experiment. Supply a closed, consistently wound binary STL in mm, under 500,000 triangles, without self-intersections. PicoGK offsets the mesh inward, intersects it with the spaces between gyroid walls and appends the internal triangles with reversed winding. The source triangle records are copied unchanged. Use a shell of at least four pitches. Verify slicer interpretation, shell continuity and trapped volumes. No FEA result transfers to this model.

[GradedGyroid.cs](../GradedGyroid.cs) also works independently of the browser. A solver can emit a regular 3D grid of finite nonnegative samples. Use `shape` in X, Y, Z order, millimetres for coordinates and X varying fastest in the flat array. The grid spans `origin_mm` to `origin_mm + (shape − 1) × step_mm`. Use at least two samples per axis.

```json
{
  "quantity": "density",
  "unit": "1",
  "origin_mm": [0, 0, 0],
  "step_mm": [40, 20, 10],
  "shape": [2, 2, 2],
  "values": [0, 1, 0, 1, 0, 1, 0, 1]
}
```

```sh
dotnet run -c Release -- grade field.json graded.stl 6 0.6 1.4 0.2 98 1
python tools/check.py graded.stl
```

The four required numbers are cell size, minimum wall, maximum wall and voxel pitch in mm. The last two set the reference percentile and exponent, defaulting to 98 and 1. The tool uses trilinear interpolation and maps `clamp(value / reference, 0, 1) ^ gamma` between the wall limits. It adds a perimeter rim and leaves the Z faces open. A sidecar records the input SHA-256, field settings and voxel volume. Use a new output filename. The reference must be positive. The CLI allows at most 100 million padded bounding voxels and requires at least two voxels per minimum wall. Check connectivity and actual thickness for each field.

The CLI insets the rectangular clipping faces by 0.05 voxel to reduce collapsed triangles on grid-aligned boundaries. It records that inset in the sidecar. Mapping a scalar field onto an imported CAD solid requires an additional region mask and coordinate registration. Preserve the units, origin and orientation of the solver mesh.

### Design references

[IMPLICIT](https://implicit.build/app) has two useful operations. [Topology optimisation](https://implicit.build/topology-optimisation/) distributes material to maximise stiffness. [Field grading](https://implicit.build/graded-lattices/) varies the detail inside a shape. IMPLICIT's [FEA notes](https://implicit.build/fea-for-3d-printing/) describe voxel errors around small curved features and the separate Verify calculation on a generated lattice. A field that guided a design is insufficient evidence of the final shape's performance.

## Run a reproducible study

Use Python 3.10+ and a trusted driver. The runner itself uses only the standard library. The included [study](../tools/patch/study.json) checks a uniform tensile patch with no Poisson contraction, two loads and an analytical extension of `FL/(EA)`. CalculiX uses one eight-node brick. Set `CCX_EXE` to the absolute path of your executable if it is not on PATH and cannot be found in a single PrePoMax installation under your home folder.

```sh
python tools/study.py run tools/patch/study.json --driver tools/patch/calculix_driver.py --out out/elasticity
dotnet run -c Release -- grade out/elasticity/D000/case-1/field.json out/elasticity/check.stl 6 0.6 1.4 0.2
```

Open `out/elasticity/report.json` in the study lab. The [bundled report](../wwwroot/patch-report.json) was produced with CalculiX 2.22, 24 candidates and seed 71. The displacement field in this test exercises the coordinate transfer. Sizing a structure by absolute displacement alone has no general physical justification.

[AgentFEM](https://github.com/haoming-luo/agentfem) offers a Python workflow over FEniCSx and an optional [MCP interface](https://github.com/haoming-luo/agentfem/blob/main/docs/agents/mcp.md). On Windows, use an Ubuntu WSL2 environment following the [installation guide](https://github.com/haoming-luo/agentfem/blob/main/INSTALL.md). Run from the repository root in that environment.

```sh
agentfem doctor
python tools/study.py run tools/patch/study.json --driver tools/patch/agentfem_driver.py --out out/agentfem
```

The optional driver uses a 2D plane-strain patch in SI units. Zero Poisson ratio and uniform traction make the axial solution comparable here. This driver has not been run against the AgentFEM runtime. Check the baseline against 0.025 and 0.05 mm under 3,500 and 7,000 N respectively. Compare later cases by parameter values because numerical differences can change the search path.

### Write a solver driver

- Define continuous variables with ranges and starting values, case inputs, metric units and hard limits in a study JSON. Choose one metric to minimise or maximise. The objective uses equal case weights. Every case must pass every limit.
- Invoke `run` with a Python driver and a fresh output directory. Set `--budget`, `--seed` and `--timeout` in seconds per case. The baseline runs first, followed by bounded random samples, local perturbations and refinement between feasible and more attractive infeasible points. There is no global optimality claim.
- The driver runs with the same Python interpreter in a fresh directory for each candidate and case. It reads `request.json` with `candidate`, `parameters`, `case` and `inputs`. Build geometry, mesh and run the external solver there. Write `result.json` in the form below with a value and unit for every metric. Optionally add `field.json`. The runner records its hash. Drivers execute as local code with the user's permissions. Only run drivers you trust.
- Check completion, convergence and physical consistency in the driver before setting `ok`. Missing, nonfinite or unit-mismatched results are excluded. A failed baseline stops the study. A completed baseline that violates limits is retained. The process exits nonzero when no feasible candidate was found. Solver logs and intermediate files stay in the individual case folders.

```json
{"ok": true, "metrics": {"drag": {"value": 2.4, "unit": "N"}}}
```

[forces.py](../tools/forces.py) reduces a completed CFD force log to signed means and absolute changes from the preceding window. Each row begins with `step,Fx,Fy,Fz,Mx,My,Mz` in SI units, without a header. Extra columns are ignored. Steps must increase. Interrupted, diverged or incomplete logs are rejected. Use `python tools/forces.py forces.csv --window 100` for two blocks of 100 samples. Inspect drift, sampling interval and grid sensitivity separately. This utility does not launch a CFD solver.

## Compare a physical test to a frozen prediction

```sh
python tools/study.py template out/elasticity/report.json out/trials.csv
python tools/study.py compare out/elasticity/report.json out/trials.csv --out out/comparison.json
```

Between commands, fill in observations and optional absolute uncertainties in the indicated units. Use `bench` or `field`, and a distinct trial ID for each repeat. Leave an unmeasured row blank. The template defaults to the best feasible candidate. Use `--candidate D000` to test another. The report digest, candidate, case, metric and unit must match. Open the comparison JSON in the lab. Error is prediction minus observation. The JSON also includes percentage error relative to the absolute observation when nonzero.

Keep build orientation, material lot, slicer settings, actual mass and dimensions with the trial record. Reserve separate physical trials for validation after calibration. No part is sliced, sent to a printer or tested automatically.

## Checks

```sh
node tools/test_topology.cjs
python -m unittest discover -s tools
python tools/check.py path/to/export.stl
```

The mesh checker needs NumPy and SciPy. It checks finite data, triangle area, orientation, paired edges and connectivity. Manufacturing checks such as overhangs, minimum as-built walls and powder removal require separate review.

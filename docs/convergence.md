# Local mesh refinement · v0.30

[Open the recorded study](http://127.0.0.1:5230/convergence.html). The viewer uses eight saved NGSolve meshes and two WebGPU reference solves. It needs WebGL 2 and a browser with gzip decompression. No new solve is required to inspect it.

![Starting and refined NGSolve stresses on the three-bore arm](convergence.png)

## In Studio

Select a current, finished solid and choose **Refine P2 mesh** under the viewport. The local [NGSolve setup](trade-study.md) is required. The server takes the same STL, patch geometry, loads and material properties as before. The H8 results can guide refinement. Only the P2 solution supplies the independent measurements.

- A standard independent check automatically refines when peak stress or maximum displacement differs from H8 by over 2%, a result crosses an absolute motion or peak limit, or the two peak positions differ by more than two source cells. Older H8 results may have magnitudes only. Explicit refinement and the two shape evolution endpoints always request a sequence. Existing projects reopen without a new solve. To upgrade an older evolution study, select its last retained step and request refinement. If a starting check failed, select the starting wrap and retry that check first.
- Choose a load and select **P2** for the initial solve or **R1–R3** for local passes. **Mesh lines** shows the boundary triangles. **Zoom to peak** centres the projected maximum and looks for a clear view of a nearby triangle. The maximum can be inside or behind the visible surface. The ring marks its projection even if the surface occludes it.
- The panel uses a fixed colour range across levels for each load. Each face displays the von Mises sample at the centre of its adjacent tetrahedron. The main workspace viewport still displays the H8 projection. The chart plots the P2 peak per level, with the H8 reference dashed. P95 is the volume-weighted 95th percentile of the element samples. Δ values are absolute percentage differences from the previous mesh.
- The report includes the STL digest, levels, peak locations, fixture measurements, reactions, residuals and numerical decision. The 3D layers are saved separately in local browser storage. Stop cancels the active check and leaves completed revisions intact. A recheck retains the previous measurements in the report. An existing accepted reference remains in the project history even if a new result needs review.

## How refinement works

This follows the [NGSolve adaptive solve and refine loop](https://docu.ngsolve.org/latest/i-tutorials/unit-1.6-adaptivity/adaptivity.html) with a peak-based marking rule specific to this application. The initial TetWild approximation and boundary assignment follow the [independent checker](trade-study.md). A single Netgen mesh is successively bisected. This isolates changes in discretisation while keeping the piecewise planar boundary and tagged fixture patches fixed. Refinement cannot repair inaccurate source geometry, the initial approximation or the assumed support conditions.

For each load, the engine marks around the global maximum, up to two other separated high samples, the initial P2 peak and the H8 peak when supplied. Competing sites must reach 80% of the current peak and lie more than two source pitches apart. Each site targets up to 42 nearby elements within 1.5 source pitches. The current peak element is always marked. Conformity can add further refinements. A spatially constant field within a relative spread of 1e-9 uses the element centre nearest the volume centroid as a representative position. The magnitude remains the true sampled maximum.

Every solved level checks volume, positive tetrahedron volumes, fixture areas and the same force, moment and equilibrium tests as the original checker. The marker count describes the input to bisection. The displayed cell count includes conformity changes. Each pass locates the previous peak inside the refined mesh and checks that the cube root of the containing element volume decreased by at least 1%.

**Stable** requires two consecutive passes meeting all of these conditions for every load.

| Measurement | Maximum change per pass |
|---|---:|
| Peak von Mises | 2% |
| Volume-weighted P95 | 2% |
| Maximum displacement | 0.5% |
| Peak location | One source pitch |

A sequence stops at three refinements, a non-growing mesh or the 260,000-element solve limit. Exhausting a limit without the two stable passes blocks acceptance. Persistent H8 disagreement also blocks acceptance even if the P2 measurements stabilise. Evolved steps must clear checks on both endpoints as well as the existing brief, displacement and peak-rise conditions. These thresholds are screening choices. They provide no bound on physical error or safety factor.

## Recorded arm results

Each pair of H8 and P2 checks used identical STL bytes. The two geometries came from the [v0.29 evolution study](evolution.md). LC1 is 500 N downward and LC2 is 280 N lateral. Values below are maxima across the two cases.

| Part | Tetrahedra | Peak MPa | Motion mm |
|---|---:|---:|---:|
| Starting wrap | 48,543 → 75,205 | 25.21 → 43.16 | 0.08852 → 0.08854 |
| Evolved arm | 47,006 → 75,074 | 23.40 → 44.67 | 0.08244 → 0.08246 |

The maximum displacement of the evolved arm remained about 6.9% lower than the starting wrap on the last meshes. The largest P2 stress continued to increase with refinement in both parts. A [stress singularity at a sharp transition or idealised constraint](https://www.comsol.com/blogs/how-identify-resolve-singularities-model-meshing) is one possible explanation. These data alone cannot prove the cause or establish a finite physical maximum. Inspect the local shape and support model before using the peak to drive another design change.

The [recorded inputs and results](../wwwroot/convergence-arm/results.json) include STL hashes, H8 measurements and the full P2 sequence. The compressed boundary layers accompany the JSON. A fresh TetWild mesh can produce different counts and peak samples.

## Tests

Run with the local FEA environment, Playwright and a running server. The first two tests run without a server.

~~~powershell
& .work/fea/Scripts/python.exe tools/test_studio_tet.py
node tools/test_convergence.mjs
node tools/test_convergence.cjs 5230
node tools/test_evolve.cjs 5230
node tools/test_trade.cjs 5230
~~~

The analytic traction test checks a uniform 20 MPa solution and a reversed 10 MPa load on shared faces. It exercises stable early stopping, per-level fields, a cell budget stop and invalid fixture transfers. The JavaScript tests verify the recorded surfaces, altered reports, the acceptance gate and the browser controls.

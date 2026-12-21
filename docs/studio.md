# Engineering workspace

See [Sculpt and subdivision wrap](surface-tools.md) to guide material placement, lock a patch, fit a quad cage and recheck a finished solid.

After keeping a wrap, use [FEA shape optimisation](cage-optimisation.md) to move its control points under the same loads.

Launch Design X3D as described in the [README](../README.md). Open [Workspace](http://127.0.0.1:5230/studio.html) in WebGPU-capable Chrome. The [example](http://127.0.0.1:5230/studio.html?demo=1) runs once per browser profile and origin. It reopens its saved project on subsequent visits. Use **+ Example** for a fresh project. The first run can take longer while shaders compile.

## Starting with your part

1. **Import & set loads** opens Topology. Load a closed binary STL in mm, or open STEP or triangulated PLY via Recover CAD and follow **3D topology** from the desired geometry revision. Point clouds need surface reconstruction first.
2. Check the dimensions, resolution, detected bores, fixed and loaded patches, and force directions. Recognition is heuristic. The sample uses the extreme X faces for fixtures and loading, not the cylindrical bores. Set **Brush only** and mark specific regions if the end-face convention is inappropriate.
3. **Open in workspace** starts a project from this design volume, including feature selections, brush marks, grid settings and load cases. This copies the model setup. A pre-existing solve stays in Topology. When an input STL is available, **Input STL** returns those exact bytes. **STL** on the design volume exports the voxel surface.
4. Choose **Design volume** in the tree. Drag to orbit and scroll to zoom. **Lock patch** protects cells within a sphere about the picked cell centre. **Add pad** deposits one voxel layer on an exposed plane inside the existing envelope. Its base and added cells stay locked. Select a broad, recessed web face for the pad. A pick touching a protected interface, creating an ambiguous contact or extending the envelope is refused.
5. Set the weight saving, maximum motion, machine, material and initial percentage to retain. Under **Edit study loads**, change each force and direction, adjust extra case weights or add a case on the primary patch. Up to four cases share supports. Only additional cases created in this editor can be removed. Changing contacts requires starting a new project from Topology.
6. Run a study. Click a candidate row to inspect it. Use **Compare** for linked views on the same scale. Choose **Stress** or **Displacement** for the envelope across load cases. **Section Y** clips the view and leaves the exported part intact. Review the numerical checks under the table.

## Who decides

**Study goal** selects the search. For **Explore design families**, see [the gallery, branching and similarity checks](families.md). For **Smoothest surface**, see the [radius sweep, guard conditions and inspection methods](refinement.md). The search below describes **Lightest solid**. To refine an existing result, select the finished solid and choose **Refine & verify**.

- **Manual** solves one chosen volume fraction. Select a topology and choose a finish to evaluate it.
- **Guided** pauses after each step and names the next proposal. You can finish a different candidate, change the brief or switch to Auto.
- **Auto** runs a bounded search. Starting from the chosen fraction, it tries up to three coarse budgets. It removes ten percentage points when the initial movement is acceptable, adds material after excess movement, and refines the interval when bracketed. It builds and rechecks every successful budget as a solid. Where finished results bracket the motion limit, it tests up to two additional budgets by bisecting the gap. It recommends the lightest passing finish measured in the study. This is a deterministic search with no global optimality guarantee.
- **Accept selected** records your decision. It requires a rechecked finish under the current brief and locks. No autonomy level accepts a part, changes your edits, sends a print job or starts CFD. Stops preserve completed revisions. A stopped PicoGK request may finish computing on the local server.
- Accepted revisions remain historical references when the brief changes. A different material, target, load, machine profile or source edit starts a new study. Switching autonomy alone can continue an existing study. Click **Design volume** before running to start afresh.

## What is screened

The source mass is the occupied design-grid volume times the selected density. Each trial uses that same edited source and material. Coarse FEA uses H8 linear elasticity, a weighted compliance objective and a separate binary re-solve. PicoGK receives the solid mask, stress field, confirmed bores and locks. Finished mass uses PicoGK volume. A second WebGPU solve voxelises the exported triangles on a fresh grid, remaps fixture patches and computes the worst movement over independent load cases. Confirmed bores are recut analytically in the field. Missing marked voxel centres reject a finish. This check is discrete and does not guarantee surface tolerances. Review bore fits and all protected features on the final part.

The recheck uses a maximum of 240 samples on the longest axis, reduced if estimated volume or node count is excessive. It can fail on thin, complex or large solids. Read the contact area ratios and discarded isolated-cell count. Surface overlays sample the nearest occupied cell in a 3 × 3 × 3 neighbourhood. Grey vertices have no local sample. Screening uses the full solve before projection. A peak stress is reported, but there is no strength acceptance criterion. See [solver assumptions and limits](structure.md).

The profile travel defaults for H2D, CreatBot and three-axis milling match the examples in [machines.json](../pipeline/machines.json). The powder bed limits are illustrative. Adjust travel to useful space after fixtures and clearances. The initial check uses the complete design box in its current orientation. Rechecks use the actual mesh bounds. The FFF presets allow idealised PLA, the powder bed allows aluminium and steel. Generative geometry uses fully dense members throughout. The material budget changes their shape. The mill flags separated solid intervals in +Z columns and stock height beyond the example 20 mm reach. These screens cannot establish printability, tool clearance, support strategy, anisotropic performance, fatigue life or safety. A physical design still needs engineering review, convergence studies and validation.

## Data and handoff

The project tree, original inputs, edit history, study snapshots, solver fields and mesh payloads live in IndexedDB for the local browser origin. Completed steps commit atomically. A stale tab must reload before saving over a newer revision. Keep the same host, port and browser profile. Clearing site data removes these projects. Large studies can exhaust browser storage. Export models and reports before clearing storage. The JSON report records inputs, edits, decisions, checks and run history. It is not a restorable project archive.

**Prepare CAD & CFD** submits the selected STL to the local geometry inspector. It creates a new geometry revision with links to Recover CAD and the wind tunnel. Recovery depends on supported feature types. A freeform model can remain a mesh. Select the corresponding source revision for CFD and review its orientation, scale and domain separately.

For a finished design, **Blender · PLY** exports millimetre geometry, vertex colours and, for an overlay, a float attribute named motion_mm or stress_MPa. The export uses the selected part’s scale and always contains the entire part. Import directly or generate a standalone Blender scene in a separate process with a fresh output filename.

~~~sh
blender --background --factory-startup --python-exit-code 1 --python pipeline/blender_field.py -- smooth-motion.ply smooth-motion.blend
~~~

## Verification

Run the following from the repository root with the local server running, Chrome, Playwright and WebGPU available. Use a disposable browser profile. The test creates a temporary browser context and saves downloads under .work.

~~~sh
node tools/test_structure.mjs
node tools/test_structural_design.mjs
node tools/test_studio.mjs
node tools/test_fairness.mjs
node tools/test_refine.cjs 5230 fair
node tools/test_studio.cjs 5230 studio
node tools/test_infill.cjs 5230 separate
~~~

On the 48 × 12 × 26 example the aluminium source weighed 360.1 g. With 500 N along −Z and a separate 280 N along +Y, the five finished solid designs had starting budgets of 40%, 42%, 43%, 45% and 50%. The 43% solid weighed 171.8 g and reached 0.0933 mm peak motion. The 42% solid came within 0.000023 mm of the 0.1 mm limit on the high side. Strict screening excludes it, although this difference is small relative to expected discretisation uncertainty. Check convergence before relying on either result.

# Engineering limits

Use this review to answer two questions. Which of the simulated shapes meets a set of design limits? Can another guided search round improve on that result without moving a pin or consuming protected space?

## Try the canopy

After review, use **Explore trade-offs** to [compare four objectives and branch with extra locks](pareto.md). This also works when Shape search has completed all four rounds.

1. Run the [Shape search demo](http://127.0.0.1:5230/search.html?demo=1) for two or three rounds. You can also reopen a finished study from v0.7 or later if its original panel, revisions and tunnel reports are still available locally. [Search setup](search.md) covers FreeCAD, Python and the optional GPU solver.
2. Choose **Check engineering limits**. The first review applies editable example inputs. It reads the saved fine-grid runs and solves two static finite element meshes per distinct fine case on the CPU. Review requires NumPy and SciPy. It never schedules a CFD run.
3. Pick a design below the viewer or in the table. Use **Stress**, **Displacement** and **Mesh** to inspect the structural model. Compare **Protected area** with the fixed perimeter and pinned controls in **Cage**. STEP, voxel and SolidCraft links follow the design you are inspecting, including rejected designs.
4. Edit a limit, then choose **Apply limits**. Each report gets its own local URL and downloadable JSON. The previous report stays intact. A conflict names the failed checks. If no design fits, there is no selection.
5. For a study with fewer than four rounds, choose **Prepare next round** on the report. Review the proposed CAD before resuming the search. Choose the autonomy setting to run a case, a round or the remaining work. Two new coarse simulations and a finer repeat add one new fine case. **Open engineering results** returns to the updated ranking. To try a different branch, reopen the previous report.

## What the limits mean

| Input | Check |
| --- | --- |
| Protected area | U runs along the control columns and V along the rows. Both run from 0 to 100% in spline coordinates. These percentages need not correspond to physical length. The example uses U 25–55% and V 35–65%. |
| Inward movement | Compare the underside with the original at 65 × 65 corresponding points in the chosen area. Positive values measure motion opposite the saved extrusion direction. The example allows 8 mm. Red indicates an exceedance. The same displacement applies to both faces because the depth and direction stay fixed. |
| Force | The example spreads 500 N over the entire top face opposite the extrusion direction. Four side faces are fixed in all directions. This is a separate static load case. CFD pressure does not drive the structural solve. |
| Material | Example homogeneous isotropic material with Young's modulus 2,200 MPa, Poisson's ratio 0.35 and density 1.24 g/cm³. Replace these values and the limits with your own inputs. The example has no material grade or print qualification. |
| Displacement and stress | Maximum nodal displacement magnitude and maximum integration-point von Mises stress across both structural meshes. Example limits are 0.1 mm and 5 MPa. |
| Lift | The absolute value of the mean tunnel vertical force must be within the limit. The table shows its sign, along +Z for +X and +Y flow and −X for +Z flow. The example limit is 0.15 N. |
| Mass | Solid CAD volume times density. The search preserves volume so this is a shared feasibility check for a given material. Example limit of 300 g. |
| Projected wall | Minimum of extrusion depth times the dot product of the local top normal and extrusion direction on a 65 × 65 grid. The example requires 4 mm. This local estimate can miss steep changes and thin features. |
| Travel | Axis-aligned extent of both control hulls compared with the [machine profile](../pipeline/machines.json). The example inherits the study machine. The original search envelope still applies. |

The geometry limits are sampled screens. They can miss extrema between samples. A UV region is a clearance allowance relative to the original panel, independent of the structural displacement. Validate assembled clearances with actual parts, fabrication tolerances and loading. Travel and wall checks alone cannot guarantee successful printing or machining.

## Structural model and sensitivities

The CPU solver samples the clamped B-spline top and extrudes those nodes through the saved depth. It uses eight-node trilinear solid elements, 2 × 2 × 2 Gauss integration, a sparse direct solve and a consistent distributed load integrated over the top faces. It checks Jacobians, the free-equation residual and support reaction balance. Mesh sizes are 21 × 12 × 3 and 28 × 16 × 4 elements along U, V and depth. The stress and motion limits each use the larger of the two peaks.

The viewer shows the undeformed refined mesh. Displacement colours represent top nodes. Stress colours show column peaks through the thickness averaged onto adjacent top nodes. The table retains the unsmoothed peak. All designs share a scale for a given field. Grey faces have no mapped values.

Two meshes give a sensitivity check. They cannot establish convergence. Peaks near fixed edges, thin regions, distorted elements, very slender panels and nearly incompressible materials merit particular scrutiny. This small-strain model omits print anisotropy, contact, plasticity, thermal effects, buckling and fatigue. Check the support and material assumptions and validate independently before fabrication or use.

## Ranking and provenance

The server reads a completed study by ID, checks the original panel digest, verifies the shifts against the pinned and boundary controls, and matches each fine case to its tunnel run, flow settings and saved drag. It averages the same two force windows used for drag. Eligible designs are ordered by the original drag score including any shape penalty. The displayed drag change always compares actual simulated drag against the fine-grid original. The drift warning compares the score gap between the first two passing designs to their observed force drift. This is a heuristic, not a confidence interval.

Extensions bind to the exact report and checkpoint. The surrogate orders untested shapes. Geometry checks run before the more expensive structural solves. The planner stops after 24 unsuccessful structural proposals per search step and never relaxes limits. Rejection counts are per proposal attempt, so a shape may be skipped again in a later step. The first passing proposal still goes through normal STEP verification. If just one of the two coarse runs meets the lift limit it gets the finer repeat. Otherwise the existing predicted score chooses the repeat, since coarse lift can change on refinement. The final review uses measured fine-grid lift only.

The local geometry directory stores each review separately. A completed constrained search keeps the original aerodynamic verdict and a separate engineering summary with the selected design and report ID. Opening the engineering report does not modify the source STEP, panel, earlier results or locks.

## Verification

Run `python -m unittest discover -s pipeline` for the affine strain patch, rigid rotation, uniaxial stress, reaction balance, load and stiffness scaling, symmetry, filtering and checkpoint validation tests. With Playwright, Chrome, a local development server and a finished canopy study, run `node tools/test_engineering.cjs 5231 <checkpoint-id>`. The browser test checks saved-case replay, mesh and field controls, changes to limits, a deliberately infeasible case and preparing a new CAD proposal when a round remains.

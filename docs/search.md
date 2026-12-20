# Shape search

This first automated loop minimises mean streamwise drag on a single extruded B-spline panel at a fixed speed and direction. It tests a small family of smooth changes using a bounded pattern search. The lowest observed value is a screening result. It cannot establish a global optimum.

## Run locally

1. Set up [Freeform and STEP verification](freeform.md) and the [optional FluidX3D worker](tunnel.md). The same upstream licence restrictions and external-air model apply. The solver and study results stay on the local machine.
2. Open the [canopy demo](http://127.0.0.1:5230/search.html?demo=1) or choose **Optimise drag** on a saved Freeform revision. The demo has a 12 mm extrusion and one centre control pinned. For manual edits, open its cage in Freeform, move or pin points and save a verified STEP first.
3. Choose positive X, Y or Z flow, airspeed, maximum control displacement in mm, optional machine travel, duration and one to four rounds. One round creates two alternatives. Each additional round adds two more. All searches end with three finer-grid runs.
4. Choose **One case** to inspect each result, **One round** to pause after each pair, or **Automatic** to finish the study. Click **Pause after case** for a clean pause or **Stop** to interrupt. Keep the tab open during a run. The browser requests one case at a time and saves a new local URL at each completed step. Copy that URL to reopen a checkpoint. Continuing an old checkpoint creates another branch.
5. Select a row, orbit the cage or switch to **Change**, **Speed** or **Pressure**. The square controls are fixed. The circular controls are available for the search. **Show original** switches to the original on the selected grid. The change map shows signed movement along the extrusion direction, sampled on the original parameter grid. The scale is shared across the completed cases. The tunnel link opens the full force history and the original solver output.
6. Each alternative has its own new panel revision, including the editable cage and checked STEP. Open it in Freeform for continuation, download STEP or use Recover CAD for voxel fields and [SolidCraft export](recovery.md). SolidCraft receives the Freeform STEP as an imported solid. The editable cage and constraints live in Design X3D. No candidate replaces the original. **New search** starts from the original with the previous settings available for editing.

## What stays fixed

The planner reads the panel on the server. It fixes all four boundary rows and columns around the perimeter and every explicitly pinned control. A pin fixes the control coordinate. Neighbouring controls can still influence the surface near it. The entire clamped perimeter stays unchanged. All movements are parallel to the saved unit extrusion vector and limited relative to the original control positions, even after several rounds.

The projection perpendicular to the extrusion direction stays fixed. A straight extrusion with that projection and the original depth has the same material volume. Each proposal goes through the independent integral, FreeCAD build, STEP reopen, volume and closure checks. Depth is the extrusion length. The local thickness measured normal to the surface depends on slope.

The [machine profiles](../pipeline/machines.json) check the axis-aligned control envelope including extrusion and allowed moves against the specified travel. This conservative test can reject a shape that could fit with a different orientation. It does not evaluate slicer settings, print supports, tool reach or fixturing. Verify actual machine limits before fabrication.

## How candidates are selected

- The original is the first measurement. Odd rounds raise and lower a smooth crown using a product of sine weights over the control grid. Even rounds bias the movement toward one end according to the controls' flow coordinates. Where there is no usable axial spread, the crown direction is reused.
- Both trials in a pair start at the best completed coarse case before that round. Steps start at 65% of the maximum control move and halve after two rounds. Limits clip accumulated displacement. Duplicate trials trigger smaller probes. When only a single direction is free, the search can become effectively one-dimensional.
- One shared bounding box encloses the control hull of every permitted shape and both faces of the extrusion. Within one grid, every case uses the same physical cell pitch, centre, speed and simulation time. This also permits GPU buffer reuse. A panel must span at least two coarse cells in extrusion depth to enter the search. This preliminary check and the mask volume check can still miss local under-resolution.
- The [tunnel](tunnel.md) measures the force history. The search compares mean drag in newtons on 256 × 128 × 128 cells, then repeats the original and the two lowest-drag alternatives on 384 × 192 × 192 cells for the same simulated time. Reductions are relative to the original on each grid. Only those three designs are rerun.
- A change in the leading design, a gap within force drift, fine-grid drift above 5%, or a change above 5% in any finalist's drag across grids raises a warning. A low drift does not prove grid convergence. Check longer averaging windows, finer grids, domain size and independent measurements before making an engineering decision.

## Local records and tests

Each checkpoint is a new `out/geometry/<id>/report.json`. It includes the source panel hash, original revision ID, previous checkpoint, settings, shared domain, control offsets, the pending job or final assessment and links to the measured runs. The backend reads the referenced local result and checks the candidate ID, initial study ID, domain and settings. The browser cannot supply scores to the optimiser. The downloaded JSON is a manifest. The underlying geometry and planes remain in the local output folders.

Run the numerical tests with `python -m unittest discover -s pipeline -p test_evolution.py`. With a separate test server on port 5231, the GPU worker and Playwright with Chrome, run `node tools/test_search.cjs 5231` for the live integration checks. These create new revisions and real CFD cases.

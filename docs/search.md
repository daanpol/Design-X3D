# Shape search

Search for lower mean streamwise drag on an extruded B-spline panel at fixed speed and direction. Choose how much to penalise changes to the original surface. Every design in the gallery has a checked STEP solid and a CFD run. A surrogate model can help decide which designs to simulate. Only solver measurements count toward the final ranking. These are screening results and cannot establish a global optimum.

## Run locally

1. Set up [Freeform and STEP verification](freeform.md) and the [optional FluidX3D worker](tunnel.md). The same upstream licence restrictions and external-air model apply. The solver and study results stay on the local machine.
2. Open the [canopy demo](http://127.0.0.1:5230/search.html?demo=1) or choose **Optimise drag** on a saved Freeform revision. The demo has a 12 mm extrusion and one centre control pinned. For manual edits, open its cage in Freeform, move or pin points and save a verified STEP first.
3. Choose a method, shape penalty, positive X, Y or Z flow, airspeed, maximum control displacement in mm, optional machine travel, duration and one to four rounds. The first round creates the same pair of starting shapes for both methods. Choose at least two rounds to let the model propose a new design. Each additional round adds two more designs. A fresh study ends with three finer-grid runs.
4. Choose **One case** to inspect each result, **One round** to pause after each pair, or **Automatic** to finish the study. Click **Pause after case** for a clean pause or **Stop** to interrupt. Keep the tab open during a run. The browser requests one case at a time and saves a new local URL at each completed step. Copy that URL to reopen a checkpoint. Continuing an old checkpoint creates another branch.
5. Select a row, orbit the cage or switch to **Change**, **Speed** or **Pressure**. The square controls are fixed. The circular controls are available for the search. **Show original** switches to the original on the selected grid. The change map shows signed movement along the extrusion direction, sampled on the original parameter grid. The scale is shared across the completed cases. The tunnel link opens the full force history and the original solver output.
6. Each alternative has its own new panel revision, including the editable cage and checked STEP. Open it in Freeform for continuation, download STEP or use Recover CAD for voxel fields and [SolidCraft export](recovery.md). SolidCraft receives the Freeform STEP as an imported solid. The editable cage and constraints live in Design X3D. No candidate replaces the original. **New search** starts from the original with the previous settings available for editing.
7. **Prepare another round** forks a completed study with fewer than four rounds. The server verifies one new candidate without launching the GPU. Review the next cage and its prediction before you press Run. The extension adds two coarse cases and one fine case. It retains all previous runs and the physical domain. **Previous study** reopens the unaltered earlier results. This also works for compatible v0.7 checkpoints.

## What stays fixed

From a completed study, choose **Check engineering limits** to [screen fine-grid results and steer another round](engineering.md). Use **Prepare next round** from the engineering report to carry those limits forward. The search chart and its shape penalty slider still compare the raw CFD cases before engineering checks.

The planner reads the panel on the server. It fixes all four boundary rows and columns around the perimeter and every explicitly pinned control. A pin fixes the control coordinate. Neighbouring controls can still influence the surface near it. The entire clamped perimeter stays unchanged. All movements are parallel to the saved unit extrusion vector and limited relative to the original control positions, even after several rounds.

The projection perpendicular to the extrusion direction stays fixed. A straight extrusion with that projection and the original depth has the same material volume. Each proposal goes through the independent integral, FreeCAD build, STEP reopen, volume and closure checks. Depth is the extrusion length. The local thickness measured normal to the surface depends on slope.

The [machine profiles](../pipeline/machines.json) check the axis-aligned control envelope including extrusion and allowed moves against the specified travel. This conservative test can reject a shape that could fit with a different orientation. It does not evaluate slicer settings, print supports, tool reach or fixturing. Verify actual machine limits before fabrication.

## Trade-offs

The gallery and plot compare one grid at a time. Click a model or point to load its actual panel, pressure or velocity, or use the keyboard to select a plotted design. The dashed line joins the nondominated cases. For each of these, no other tested case on the same grid is as good in both metrics and strictly better in at least one.

The horizontal axis is the RMS movement of the spline surface over its unit parameter square. It is measured in millimetres. This gives equal weight to equal parameter intervals, which can represent different physical areas. A tensor product of cubic spline Gram matrices integrates squared movement using four Gauss points on each knot span. The maximum movement allowed for an individual control is a separate hard bound.

The search minimises the following score in newtons, with the original drag measured on the same grid.

```text
score = simulated drag + original drag × (penalty percent / 100) × RMS movement / move limit
```

For example, with 1 N original drag, a 25% penalty and 4 mm RMS movement against a 16 mm limit, the extra charge is 0.0625 N. The drag readout and reduction always show physical solver values. The penalty in **Search settings** affects proposal selection and which shapes earn fine-grid runs. The slider under the plot temporarily re-ranks existing designs for inspection. It leaves the search and saved selection unchanged.

## How candidates are selected

### Surrogate guided

1. Measure the original and the raised and lowered crown. Form a pool of up to 1,445 displacement fields using 17 crown strengths, 17 streamwise biases and five shoulder curvature strengths. Apply motion limits and locks, then remove duplicate and already evaluated changes.
2. Fit a small Gaussian process on the current study's coarse CFD runs. Its Matérn 5/2 covariance uses RMS spline displacement distance and a length scale of 24% of the move limit. The signal amplitude is at least 5% of the original drag. Observed drift, clipped to 0.5–10%, provides a heuristic diagonal noise term. The model spread is not a calibrated confidence interval.
3. Rank the untested shapes by predicted drag plus the movement charge minus a multiple of the predicted spread. **Refine** uses 0.55 and **Explore** uses 1.4. Refit after each measurement. Each forecast, sample count and pool size is recorded before launching that case. **Prediction check** compares the saved estimate with the subsequent coarse CFD result. Error is predicted minus simulated drag. Large errors or a small number of cases warrant caution.
4. An extension learns a second Gaussian process on fine minus coarse forces for identical designs with both measurements. It adds that predicted correction to the coarse estimate and combines the two spreads in quadrature. After measuring both new candidates on the coarse grid it substitutes those observations for the coarse predictions, adds the estimated correction and movement charge, and promotes the better of the two to a fine solve. The other candidate remains unverified at fine resolution. None of the previous fine measurements are discarded.

### Pattern search

- The original is the first measurement. Odd rounds raise and lower a smooth crown using a product of sine weights over the control grid. Even rounds bias the movement toward one end according to the controls' flow coordinates. Where there is no usable axial spread, the crown direction is reused.
- Both trials in a pair start at the best completed coarse case before that round. Steps start at 65% of the maximum control move and halve after two rounds. Limits clip accumulated displacement. Duplicate trials trigger smaller probes. When only a single direction is free, the search can become effectively one-dimensional.

### CFD checks for both methods

- One shared bounding box encloses the control hull of every permitted shape and both faces of the extrusion. Within one grid, every case uses the same physical cell pitch, centre, speed and simulation time. This also permits GPU buffer reuse. A panel must span at least two coarse cells in extrusion depth to enter the search. This preliminary check and the mask volume check can still miss local under-resolution.
- The [tunnel](tunnel.md) measures the force history. A fresh search compares scores on 256 × 128 × 128 cells, then repeats the original and the two lowest-scoring alternatives on 384 × 192 × 192 cells for the same simulated time. Reductions are relative to the original on each grid. Resolution changes apply to the entire domain.
- A change in the leading design, a gap within force drift, fine-grid drift above 5%, or a change above 5% in any finalist's drag across grids raises a warning. A low drift does not prove grid convergence. Check longer averaging windows, finer grids, domain size and independent measurements before making an engineering decision.

## Local records and tests

Each checkpoint is a new `out/geometry/<id>/report.json`. It includes the source panel hash, original revision ID, previous checkpoint, settings, shared domain, control offsets, the pending job or final assessment and links to the measured runs. The backend reads the referenced local result and checks the candidate ID, initial study ID, domain and settings. The browser cannot supply scores to the optimiser. The downloaded JSON is a manifest. The underlying geometry and planes remain in the local output folders.

Run `python -m unittest discover -s pipeline -p test_surrogate.py` and `python -m unittest discover -s pipeline -p test_evolution.py` for the numerical checks. With a separate test server on port 5231, the GPU worker and Playwright with Chrome, run `node tools/test_search.cjs 5231` for the live integration checks. These create new revisions and real CFD cases.

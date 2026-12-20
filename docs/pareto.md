# Multi-objective panel search

Open a saved [engineering review](engineering.md), apply any changes, then choose **Explore trade-offs**. The first checkpoint imports fine-grid cases by matching each measurement, study and panel on disk. Reopening its URL reuses the data. A verified geometry and a matching CFD measurement are required for every point in the chart.

## Selecting a design

Choose a dot, row or preset. Set relative weights for drag force, mass, stiffness and projected wall. Stiffness is compared by minimising peak displacement under the same load. Maximising minimum projected wall is a manufacturing preference. It cannot certify printability. The existing engineering limits remain hard constraints. The separate shape penalty from Shape search is omitted here.

The four-dimensional Pareto frontier contains passing, lock-compatible designs for which no other eligible design is at least as good in all four metrics and better in one. The line in the plot is the frontier for just the two displayed axes. Tied or overlapping points can also be selected from the table.

The recommender converts each goal into a loss and scales its distance from the best measured value to the range on the frontier. Constant goals have zero cost. For each design it takes the largest weighted loss plus 5% of the sum of weighted losses. It selects the smallest score, using study order for exact ties. Equal weights are one possible compromise. A single goal that is constant across the frontier gives no preference. The weight sliders do not interpolate or invent simulations.

## Extending the family

1. Select the starting solid. In **Lock controls** click an interior circular point to freeze that control's current coordinates. Click a newly staged pin again to remove it. New pins are committed when you prepare the next proposal. Existing pins, the entire upper perimeter and the original movement limit stay fixed. A control pin constrains a spline coefficient, so nearby parts of the surface can still move.
2. Depth initially stays at the original extrusion length. To explore mass, lower the permitted minimum. Each step may use the original depth, the selected lower bound, or their midpoint. Thinning moves the underside towards the upper face. The projected footprint stays fixed. The planner scales material volume by the depth ratio, checks underside clearance relative to the original and verifies the actual integrated volume after STEP export. A saved branch remembers its minimum.
3. Choose **Preview only** for a checked STEP without running the GPU. Inspect the proposal and select a GPU budget to measure it. With a larger budget, the browser repeats the loop using the measured recommendation as the next seed. **Pause after this step** preserves a completed proposal or result. Work stops when the tab closes. Reopen the last saved URL to resume. A pending design has no measured drag or lift and stays off the frontier.
4. Each proposal samples the seed, smooth crown and bias perturbations, existing shapes and midpoints. After geometric gates the planner evaluates at most 24 candidates on both structural meshes. It uses a Gaussian process over surface movement and relative depth to schedule one fine-grid CFD run. For scheduling only, drag uses the predicted mean minus half a model standard deviation. The same Pareto and weighted-loss rules operate on this shortlist. The model learns from all fine-grid drag measurements, including excluded designs. Only verified passing cases can win.
5. Every completed run creates a checkpoint, with up to 12 new measurements per branch. **Previous** returns to the preceding checkpoint. Lock conflicts and failed checks remain visible. A search with no passing cases has no automatic fallback and no relaxed limits.

## Robustness tests

Run `python -m unittest discover -s pipeline` and `node tools/test_pareto.mjs` for the CPU and selection tests. The randomized checks cover rigid frame changes, cage geometry and dominance. With a dedicated local server, FreeCAD and the optional GPU solver, run `node tools/test_pareto_studies.mjs 5231`. It builds a flared corrugated cover in Y flow, an offset vertical blade in Z flow and a narrow rolled lip in X flow with just one originally movable control. Each tests an additional lock, a thinner body, failure cases and saved-run isolation. A final argument of `ribs`, `fin` or `lip` selects a single case.

For a Playwright check with Chrome use `node tools/test_pareto_browser.cjs 5231 <corrugated-review-id>`. It prepares a CAD design, reloads the pending checkpoint and runs two fine cases. Short runs check integration and repeatability of the workflow. They do not establish convergence or validate physical performance.

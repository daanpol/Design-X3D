# Local stress relief · v0.31

[Open the recorded study](http://127.0.0.1:5230/relief.html) or [start shape evolution in Studio](http://127.0.0.1:5230/studio.html?evolve=1).

![The 4 mm trial and the changing peak at the fixed end](relief.png)

## Reproduce the workflow

1. In Studio, select a finished solid under its current brief. Use **Refine P2 mesh** if there is no adaptive result yet. The local relief panel appears for an unresolved sequence with at least two levels and a saved H8 reference grid.
2. Select **Diagnose peak**. Review the bend, contact distance and bore distance for each load. In manual and assisted modes, request one radius at a time. At maximum autonomy, **Diagnose & test blends** starts the full search. Stop cancels the running trial and keeps completed results.
3. Switch between the original and the trials in the mesh preview. Change loads, inspect the refinement table and zoom to a peak. The main viewport, selection and exports stay on the original. A trial that passes becomes a separate revision, ready for user review. Rejected trials retain solver evidence and have no selectable STL.
4. A new P2 run starts a new comparison. Earlier diagnoses remain in the project report with the original mesh key.

## Recorded arm

The source is the [evolved solid](../wwwroot/convergence-arm/results.json) from v0.30. Both alternatives were rebuilt from its voxel mask and twice-subdivided cage at 0.36 mm pitch. LC1 applies 500 N along −Z and LC2 applies 280 N along +Y. Values below are peak von Mises stresses in MPa on each solver's final pass.

| Shape | Mass (g) | H8 LC1 | H8 LC2 | P2 LC1 | P2 LC2 | Outcome |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Original | 212.65 | 26.23 | 21.47 | 43.97 | 44.67 | Hold |
| 2 mm | 213.01 | 29.86 | 19.86 | 73.04 | 62.13 | Rejected |
| 4 mm | 214.96 | 28.75 | 19.09 | 81.32 | 58.22 | Rejected |

The second H8 load improved for both radii. The first H8 load worsened and neither P2 sequence settled. The original also remains unresolved. The mesh checks provide no reliable peak strength or safe load rating. The two 11 mm bores and one 18 mm bore retained their measured radial extrema at 240 samples each. No H8 fixture faces were added or removed on the reference grid.

## Search and retention rules

- Check the source STL hash, loads and saved refinement history. Inspect the two most recent changes, or one if only two levels are available. Look for a peak changing by more than 2% while motion and volume-weighted P95 stay within 0.5% and 2%. Treat proximity to a fixture, bore wall or manual lock as a review cue.
- Measure the largest inward bend between neighbouring STL triangles near each final peak. The search radius is the larger of four finish pitches and 0.9 design cells. A bend of 15° or more qualifies a load for testing. These are geometric heuristics. Neither the bend nor the distance to the idealised support identifies a physical cause.
- Collect competing peak locations across P2 levels and H8 for each eligible load. Merge sites within 1.6 design cells and cap the plan at 24 sites. Here the two loads produced six sites.
- Apply PicoGK outward and inward offsets to make an additive candidate. Fade back to the original field within three rolling-ball radii of a site. Test 0.8 and 1.6 design cells, bounded by two to sixteen finish pitches. These are tool radii. The resulting transitions have no guaranteed constant fillet radius.
- Protect marked cells, contacts, frozen material, painted voids, cut volumes and analytic bores. Check the original pin vertices, fixture comparison, protected centres and bore measurements before requesting the independent solve. These checks cover sampled interfaces. They cannot establish manufacturing fit.
- Recheck each finished STL with H8 on the original frame and NGSolve adaptive P2 on a new tetrahedral mesh. Apply the existing brief, interface and [convergence checks](convergence.md). Require a stable candidate, no increase in H8 load work and at most 0.5% motion increase per load. Require at least 2% peak reduction in both solvers for each targeted load and no increase for the others. Compare P2 with the smallest observed original value for each metric across levels. This conservative screen still depends on the mesh and fixture assumptions.

[Trial results](../wwwroot/relief-arm/results.json) link the two STL hashes to the recorded tetrahedral surface layers. The replay uses the original study's layers directly. Fresh remeshing can yield different values. Run `node tools/test_relief.mjs` to validate the evidence, local geometry tests and decision rules. With Playwright and Chrome available, run `node tools/test_relief.cjs 5230` against the local app to exercise replay and mobile layout.

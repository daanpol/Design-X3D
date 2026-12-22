# Stress-driven shape evolution · v0.29

[Open the three-bore arm](http://127.0.0.1:5230/studio.html?evolve=1) in a WebGPU browser after [setting up the local solvers](trade-study.md). The first visit runs a study for several minutes. Return to the link in the same browser profile to inspect the saved revisions.

![Six trials on the three-bore arm and the independent review warning](evolution-arm.png)

## Using it on your own part

1. [Import a solid and define your loads](trade-study.md). For an automatic study, set **Pareto design search**, **Auto** and **Automatic refinement → Evolve shape**. This explores five families and applies up to six trials to a wrap of the recommended candidate. The arm example skips family exploration on its first run to isolate the effect of shape changes.
2. On any current fitted subdivision wrap, select the last saved step. Set **Peak rise per case**, the trial budget and the thickness, bending and junction controls. **Evolve shape** starts the search. Manual and Guided try one move at a time. **Optimise cage** retains the [earlier algorithm](cage-optimisation.md).
3. **Replay** animates the uncut control mesh. Orbit, zoom, toggle quad lines or select a trial. Colour shows signed motion from that trial's parent, on one scale in mm. Rejected positions roll back to the last retained shape. A fold rejected before a valid cage exists shows the parent and reason. Values describe the evaluated endpoint. Interpolation has no simulation results.
4. **Inspect finished STL** selects a retained revision in the main view. Use Stress, Displacement, Compare or Section Y. The STL includes restored interfaces and machined bores. The OBJ is the editable cage. The report holds settings, numerical checks and rejection reasons. Replay coordinates and geometry stay in this browser's project storage.
5. The comparison under the replay always covers the starting wrap and last retained step. **Check selected STL** independently solves the revision selected in the main view. **Show GPU choice** selects the Pareto recommendation, which may be an earlier solid. The engine never accepts a design for you.

## Search and checks

The previous finished STL supplies a maximum-over-load-cases H8 stress field. The engine samples it around cage vertices, smooths it along edges and subtracts an area-weighted average in movable regions. It preserves the original control topology. Two additional neighbour rings taper motion near locks, fixtures, painted regions and cuts.

- Nearby mutually facing control points across a rib share a thickness signal. A difference in demand across the pair drives bending. Only mutually preferred matches with compatible inward directions within six cage pitches qualify. Remaining points use one-sided normal changes. These are geometric estimates. The local thinning limiter on pairs cannot certify minimum wall thickness.
- A signed curvature estimate increases material at stressed concave junctions. Neighbour averaging spreads the blend. It does not impose a dimensioned circular fillet. The controls scale separate contributions before smoothing and the motion limits.
- Each retained step feeds its new stress field into the next proposal. Displacements are limited to 0.4 cage pitch per step and 0.85 from the initial cage. The search tries load paths, rib balance, junction blending and a fine trim. Four failed directions at the same parent and settings stop the search. A change to a shape control or peak allowance starts a new set of attempts.
- The [cage acceptance checks](cage-optimisation.md) still apply. A candidate must lose mass, improve the fixed score by at least 0.001, meet the brief and stay within the 1% surface turning allowance. Each load must meet its peak cap and have no increase in compliance or maximum motion relative to the starting wrap on primary, coarser and shifted grids. The solver checks the rebuilt solid. Saved fixture indices now use the child's own lattice origin. Older snapshots are reconstructed from the stored STL when needed.
- NGSolve uses the original fixture definitions and a separate tetrahedral mesh of each endpoint STL. Its input hash must match. A retained GPU step stays available for inspection when a P2 check fails. Acceptance of an evolved step requires a checked starting wrap, the existing independent limits, no P2 increase in motion and compliance with the per-case P2 peak rise allowance. A failed or missing check needs review. The peak comparison is sensitive to remeshing. See [solver assumptions and limits](trade-study.md).

## Recorded arm example

The 120 mm aluminium example uses a clamped end with separate 500 N downward and 280 N lateral loads. The initial density target is 48%. The score compares against the first wrapped solid, not the unwrapped topology.

| Revision | Mass, g | H8 maximum motion, mm | H8 maximum stress, MPa |
|---|---:|---:|---:|
| Starting wrap | 214.23 | 0.09025 | 25.97 |
| Step 1 | 213.38 | 0.08644 | 26.12 |
| Step 2 | 212.65 | 0.08414 | 26.23 |

Trials 3–6 increased surface turning beyond the limit. The final step kept 3,239 points stationary. Both solvers predicted about 6.8% less maximum motion. In the illustrated run, P2 predicted a 6.47% rise in the first case's peak against the 2% limit. The screenshot records the resulting review flag. Parallel tetrahedralisation can change local peak samples between runs. This is a linear elastic screening exercise. Fatigue, contact, convergence, process quality and physical validation remain open.

Rebuilding both tetrahedral meshes from the same two STL hashes reproduced the motion change to within 0.1 percentage point. The largest P2 peak increase moved to the second load case at 27.3%. Neither run cleared the 2% gate. A mesh convergence study is needed before drawing a conclusion about peak stress.

## Regression checks

Run these commands from the repository root with the local server, Chrome, Playwright and the NGSolve environment configured. Browser tests write exports and screenshots under the ignored `.work` directory.

~~~powershell
node tools/test_organic.mjs
node tools/test_cage_search.mjs
node tools/test_trade.mjs
node tools/test_evolve.cjs 5230
~~~

# Five shapes from one cage · v0.33

[Open the recorded search](http://127.0.0.1:5230/solutions.html). **Compare all** shows the five variants on the same scale. **Replay search** animates each control proposal, then switches to the finished model and shows the two finalists through H8 and the P2 refinement sequence.

![Original and five shapes with projected cage changes](solutions.png)

## Run a search on your own model

1. In [Studio](http://127.0.0.1:5230/studio.html), select a finished, checked subdivision wrap or one of its evolved steps. For a populated example, use the [three-bore arm](http://127.0.0.1:5230/studio.html?evolve=1).
2. Choose **Evolve generations**. The first action runs a reference P2 check if an adaptive check for that source is missing. The live workflow needs the same local PicoGK, WebGPU and NGSolve setup as [shape evolution](evolution.md). After the first five shapes you can [generate children and compare parents](generations.md).
3. Use the individual action to run one step, or **Run search** for all remaining steps. Stop cancels the active job. Each completed step and its associated geometry or mesh layers are saved together. Reopen the same cage to resume. Keep this browser profile and origin for local projects. A stale project version cannot overwrite a more recent edit.
4. Inspect the finished solid, the stress envelope over all H8 loads, or the proposed cage. Blue regions move inward and orange regions move outward. The growth map interpolates signed normal movements from nearby cage points. It is a visual guide to the edits. The solid includes the bores, while the cage is shown before the cutting operation. Moving the slider has no effect on solver results.
5. For each finalist, switch loads and mesh levels in **P2 stress**. **Review checks** compares every load on both H8 grids and the last P2 mesh. **Compare regions** opens the linked [stress probe](probe.md). A passing result can be saved as a separate Studio revision. The source remains selected and its acceptance status stays unchanged.

## How proposals differ

Each family starts from the same cage and the existing H8 surface stress field. The generator samples local demand and tapers movement near fixture, bore, lock and exclusion cells. It freezes a further two rings to buffer subdivision. Cumulative movement is bounded relative to the starting cage. Inversions, folds, missing protected cells, changed pin vertices, changed fixture faces and changes to measured bore extrema can block a proposal.

| Family | Shape operation |
| --- | --- |
| Load-path ribs | Compute short paths across cage edges from loaded to fixed regions, favouring high sampled stress. Spread each path laterally into a ridge. These are heuristic paths, without a principal stress calculation. |
| Graded thickness | Smooth demand over seven neighbourhood passes and thicken opposing walls together. |
| Variable fillets | Estimate concave angles from pairs of neighbouring cage edges. Set the target radius from local stress and bound it by the available tangent length. Mesh blending cannot guarantee an exact circular radius. |
| Local cage bend | Translate mutually paired walls toward the side with higher demand. |
| Redistribution | Add material in high-demand areas and trim below the area-weighted average. Limit thinning across narrow members. |

The generator uses two Catmull-Clark passes and PicoGK solid reconstruction for every candidate. A SHA-256 digest ties the H8 screen to the saved finished STL. Shortlisting excludes duplicate solids and candidates that fail geometry or brief checks.

## Screen and verification

For each load, divide peak stress, maximum displacement and load work by the corresponding original value. Use the largest ratio for each metric. The screening score is **40% peak + 25% displacement + 15% load work + 20% mass ratio**. Lower scores rank first. The original scores 1. This is a fixed search preference in v0.33. A good score can still include a regression.

The two best eligible alternatives go through a fresh WebGPU H8 assessment with the grid shifted by one quarter cell on all axes. The original is checked on this grid too. Each finalist also gets an independent NGSolve solve on its own tetrahedral mesh with local adaptive refinement. Both solvers receive the same finished STL for that finalist. Hash mismatches block verification. An increase in per-load H8 peak, motion or work on either grid, an increase in P2 peak or motion, a changed contact or unresolved convergence blocks retention. The reference itself must also pass the mesh comparison. The app preserves earlier results when a later step stops.

## Recorded study

The aluminium source was the [evolved arm](convergence.md) with a 500 N load along −Z and a separate 280 N load along +Y. All five candidates preserved the three measured bores and the fixture faces on the comparison grid. The starting cage had 7,358 controls, with 3,239 frozen for this search.

| Shape | Mass (g) | H8 peak (MPa) | H8 maximum motion (mm) | Score |
| --- | ---: | ---: | ---: | ---: |
| Source | 212.65 | 26.231 | 0.08414 | 1.0000 |
| Graded thickness | 220.93 | 26.285 | 0.07397 | 0.9760 |
| Redistribution | 211.46 | 26.442 | 0.08006 | 0.9909 |
| Load-path ribs | 214.66 | 26.340 | 0.08077 | 0.9937 |
| Local cage bend | 212.72 | 26.197 | 0.08355 | 0.9980 |
| Variable fillets | 213.10 | 26.235 | 0.08391 | 0.9994 |

| Finished STL | Shifted H8 LC1 / LC2 (MPa) | Last P2 LC1 / LC2 (MPa) | P2 tetrahedra |
| --- | ---: | ---: | ---: |
| Source | 27.09 / 21.09 | 43.97 / 44.67 | See [source history](../wwwroot/convergence-arm/results.json) |
| Graded thickness | 27.14 / 21.02 | 51.96 / 39.20 | 77,748 |
| Redistribution | 27.24 / 21.27 | 47.47 / 43.83 | 68,922 |

Both finalists reduced motion. Neither passed all peak checks. The source and both finalists exhausted the P2 refinement budget without a stable peak. The numerical maxima are mesh-dependent samples and cannot establish a safe load. Rerunning the workflow reproduced the five STL hashes. Fresh tetrahedral meshes can give different samples and rejection details.

The [search results](../wwwroot/solutions-arm/results.json) contain the screening data, shifted-grid results, trial hashes, decisions and P2 histories. The recording uses reduced meshes of about 32,000 triangles for interactive previews and nearest original vertex stress for colouring. The live study uses each stored full STL. The P2 view uses the original solver boundary layers in both modes.

Run `node tools/test_solutions.mjs` to check paths, locks, ranking, input identity, five cage previews, the two shifted checks and eight P2 layers. With Playwright and Chrome installed, run `node tools/test_solutions.cjs 5230` against the local app to test the replay, interactive controls, responsive layout and linked stress probes.

# Independent solver feedback · v0.35

[Open generation four](http://127.0.0.1:5230/solutions.html?generation=4). The fourth generation tests whether local reinforcement near a persistent stress peak helps the finished arm. The fast WebGPU H8 solve screens four proposals. The two lowest eligible scores advance to a second H8 grid and a fresh NGSolve P2 tetrahedral solve.

![Parent hotspot, editable cage control, new peak and same-location measurements](feedback.png)

## Inspect the result

- Choose **Local support 1** or **Spread support 1**. The growth map starts from their shared parent, **G3 Selective ribs**. In **Cage**, slide between parent and child. **Source** restores the shared original reference scale.
- The pink ring locates the parent’s peak. The green square marks the cage control where the correction starts. A blue diamond shows the child's peak after independent verification. Markers project the final pass through the part. Rotate the model to separate overlapping markers or choose **Face edit** to aim at the selected change.
- **Independent solver feedback** compares the child to its immediate parent. **Inspect LC1** opens both P2 meshes at the same physical point, load and radius. **Review checks** compares all load cases against the locked source. The two comparisons answer different questions.

## Recorded experiment

The previous [three generations](generations.md) supplied the parents. Under the 500 N load, the last two peak positions on G3 Selective ribs were 0.09 mm apart, even as the magnitude kept changing. The peak was near a protected mounting region. The closest sufficiently movable control was 20.98 mm away. This makes the trial an indirect change to the load path. The generator left the protected interface alone.

| Design | Moved controls vs parent | Mass (g) | H8 peak (MPa) | Shifted H8 (MPa) | P2 peak (MPa) | Fixed region mean (MPa) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| G3 Selective ribs | — | 219.228 | 26.285 | 27.136 | 48.478 | 11.292 |
| G4 Local support 1 | 49 | 219.239 | 26.301 | 27.132 | 45.309 | 11.549 |
| G4 Spread support 1 | 141 | 219.294 | 26.360 | 27.106 | 47.524 | 11.478 |

The table shows load case 1. The second parent, G3 Balanced blend, had repeatable increases on both loads. Its two children passed the geometry checks but ranked below these finalists. All four proposals preserved the measured bores and H8 contact faces.

Both children lowered the last observed global P2 peak relative to the parent. The narrow trial moved that peak 53.83 mm away, while the wider trial kept it near the original site. At the original site the mean stress rose by 2.28% and 1.65% respectively. Both also exceeded the source peak on both H8 grids and the final P2 mesh.

The original source and both finalists reached the refinement limit. The peak values are mesh-sensitive. No revision was accepted. These linear static results cannot establish a safe working load.

## Run a feedback cycle

1. Open a checked subdivision cage in [Studio](http://127.0.0.1:5230/studio.html) and select **Evolve generations**. Complete the active generation, including the independent checks. See [solver setup](evolution.md).
2. Choose **P2 feedback** when a finalist has a repeatable regression. Use **Plan only** to inspect the proposed family tree, or choose one to three generations and select **Apply feedback**. Each new generation uses its predecessor's verified evidence. The automatic cycle stops when no eligible regression remains or the requested budget runs out. **Blend parents** keeps the two-parent search available.
3. **Stop** cancels the current step. Resume from the saved project in the same browser profile. A verified pass can be kept as a separate revision. Editing the brief or changing the locks requires a current study.

## Method and limits

A parent must pass the hard screening checks and have a matching STL hash, matching loads and a verification hold. A target requires a P2 peak above the original source for that load and a shift of at most one design cell on the last two meshes. This tests persistence of a location. Magnitude convergence remains a separate requirement.

For each target, use the nearest cage control with at least 25% freedom after applying the protection mask and two-ring buffer. Reject the proposal if this requires a reach beyond 12 cage pitches. Spread an outward change along connected movable edges over four or seven pitches. The relative peak increase and local H8 demand set the strength. Overlapping targets use the larger change at each point. The original travel cap, subdivision, solid reconstruction, bore cuts and interface checks still apply.

For each finalist, integrate the P2 boundary stress over triangles clipped by a sphere around the parent peak. Its radius is one design cell, 2.5 mm here. Compare area-weighted means at identical world coordinates on the two most recent meshes of both parts. These are averages of boundary values taken from adjacent volume elements. The global maximum can move elsewhere. Missing coverage or failure to lower each target's mean on both passes blocks retention, in addition to the [existing per-load verification gates](solutions.md).

## Checks

Run `node tools/test_feedback.mjs`, `node tools/test_generations.mjs` and `node tools/test_breeding.mjs` in the repository. With the local server, Chrome and Playwright, run `node tools/test_feedback.cjs 5230` and `node tools/test_generations.cjs 5230`. The [recorded results](../wwwroot/generations-arm/results.json) include parent identities, target coordinates, chosen anchors, full STL hashes and both mesh histories. The viewer uses reduced geometry for playback. The solvers used full finished solids.

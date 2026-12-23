# Flow Studio v0.38 · wing generations

[Open Evolve](http://127.0.0.1:5230/flow/?demo=evolve) · [Wind tunnel method](flow.md) · [Recorded candidates](../wwwroot/flow/study/study.json) · [Fine checks](../wwwroot/flow/study/fine.json)

The shallower flap in the earlier two-angle example cut both drag and downforce. This search asks a stricter question. Can the wing shed drag while preserving its downward load?

![Generation 8 with the two displacement cages](flow/evolution.png)

## Inspect the search

Run `dotnet run -c Release` at the repository root and open Evolve. The saved study uses WebGL 2 and local data. Generating new solutions requires WebGPU on localhost.

- **Play** starts from the original if you are at the end. Use the timeline, chart, or arrow keys to visit each generation. **Best** returns to the qualifying leader with the lowest Standard drag. Amber means a constraint failed. The chart shows drag in newtons with a relative vertical scale.
- **Cage** shows the two control nets. Cyan nodes can move. Orange nodes are pinned. Hover for true displacement in mm. **Original** overlays the initial profiles and displacement lines. Move the section slider from centre to tip to compare the original flap (dashed) against the current profile (cyan).
- **4× motion** exaggerates displacement in the solid view. The camera button labels this view. The profile, numbers, hover readout and STL remain at actual scale. The full-screen and turntable buttons work with generation playback.
- The solid view interpolates corresponding vertices using the linearity of the bicubic displacement fields. Values refer to the selected endpoint. Flow layers switch directly between computed fields. No intermediate flow field is invented. Keys 1–7 select a layer.
- **STL** exports the selected assembly in mm, +X downstream and +Z up. Its four closed shells represent the main wing, flap and two plates. Hardware, logos and cage graphics stay out of the mesh. The shells have not been fused or qualified for manufacturing. **Data** exports the trials, checks, control nets and settings to JSON.
- **Run new search on GPU** starts from the reference wing with a fresh seed. The first generation uses fixed starting variations. Later mutations use the measured loads. Stop keeps completed generations. Until the Fine check finishes, selection uses Standard only. New searches are local to the current tab. Switching tabs restores the previous working design. Evolve is scoped to the supplied two-element wing.

[4× inspection](flow/cage.png) · [Computed streamlines](flow/cage-flow.png) · [Phone layout](flow/evolution-phone.png)

## Result

I defined equal downforce as **100% to 101%** of the original on each grid. A candidate must decrease drag and meet this band independently on both grids. Each row below compares the original with Generation 8 at 32 m/s using the same grid and airspeed.

| Grid | Steps | Drag (N) | Drag change | Downforce (N) | Load change |
| --- | ---: | ---: | ---: | ---: | ---: |
| Standard, 25 mm | 9,600 | 497.124 → 483.372 | −2.77% | 709.566 → 715.189 | +0.79% |
| Fine, 20 mm | 12,000 | 435.183 → 426.426 | −2.01% | 603.053 → 608.196 | +0.85% |

**Generation 3 illustrates why the second check matters.** It reduced Standard drag by 3.78% while retaining the load. Fine drag went from 435.18 to 438.29 N and downforce exceeded the band. The search returned to Generation 1, the qualifying Standard candidate with the smallest Fine miss. G07 got within 0.15 N of the Fine upper bound but still failed. G08 passed.

![Generation 3 failed the Fine check](flow/fine-check.png)

The leading edge of the final main wing moves down by 7 mm at the centre, with a 2 mm camber adjustment and an unchanged trailing edge. The flap trailing-edge control row moves down by as much as 24 mm. The centre of the smoothed surface moves less than the most displaced control point. The tips, plate geometry, span and chordwise coordinates stay fixed.

## How the geometry and selection work

Two 4 × 7 clamped bicubic displacement patches use the existing Design X3D surface evaluator. Its cubic basis evaluates the limit surface of the corresponding spline subdivision. Nine symmetric parameters move the vertical coordinates. The two skins of each section receive the same displacement at corresponding chord fractions. The displayed control net is located just above the nominal upper skin. The renderer lofts 49 sections. The solver instead evaluates the same patch at spanwise cell centres and fills a binary mask. The display triangles are never converted back to the solver grid.

The first six generations screen 16 candidates each. The search ranks potential parents by drag, vertical load and distance to target, favours the better-ranked parents, perturbs the cage and adjusts flap trim in response to load error. Screening uses 4,000 steps. The solver runs one to three finalists per generation for 9,600 steps before updating the incumbent. Each generation shows its leading new trial, so a failed generation can be inspected even if its parent is retained.

The second stage re-solves the reference and six displayed candidates for 12,000 steps on Fine. If no candidate qualifies on both grids, the search refines the closest Standard finalist using paired perturbations of 0.2, 0.4, 1 and 2 mm. Short Standard and Fine trials (3,840 and 4,400 steps) filter the proposals. Only full-length results can win. The search can centre once more on a fully checked near miss. It stops after three joint passes or when the neighbourhood is exhausted.

For seed 38 the eight populations contained 174 trials, including three repeat settings. Candidate 162 won among the three joint passes. Each record links to its parent. The initial six generations' acceptance flags describe the first-stage decision. The viewer recomputes final eligibility from both sets of loads. The Standard field supplies all visual overlays. Fine supplies an independent force history reduction on a different grid with the same solver.

## Limits

These are free-air D3Q19 simulations with fixed numerical viscosity. There is no road, turbulence model, aeroelastic coupling or physical test. The numerical chord Reynolds number changes from 292.5 to 365.6 between grids. The two original loads differ substantially. Sub-cell changes can move a voxel boundary, making response to millimetre-scale edits discontinuous. Passing both grids is evidence about this preview model only. Grid convergence and real-world performance remain unverified. A new search may keep the original.

## Reproduction

Use a running localhost server, Node with Playwright available and a WebGPU-capable Chrome. Run from the repository root.

```sh
node tools/test_flow_evolve.cjs 5230 --live
node tools/test_flow.cjs 5230
node tools/flow-sample.cjs 5230 check
node tools/flow-evolve.cjs 5230 38
```

The last command rebuilds the study in `.work/flow-rebuild`. It can take several minutes. Numerical differences between devices can affect close selection thresholds. The browser test checks all displayed frames against the saved records, the load rule, locked ends, span symmetry, animation controls, original edit preservation, layer selection and mobile fit. It checks edge incidence and winding in the exported STL and verifies that the 4× and actual-size downloads are identical. Add `--shots` to refresh the pictures and save the selected export under `.work/flow-export`.

# Material redistribution under a mass cap

[Open the arm](http://127.0.0.1:5230/bearing.html?balance=1) and press **Replay**. Blue shows cage points moving inward and orange shows them moving outward, measured along each starting normal. The scale stays fixed. The original, three passes and their machined outputs are available in the step bar. The smooth transitions interpolate control points. Only the four stationary states have simulation results.

![Material moves out of the lightly loaded end and into the seat and arms](material-redistribution.gif)

## What changed

The study starts from the same 210.8387 g cut arm as [v0.22](seat-study.md). Its fixed Ø24 × 7 mm bearing seat, Ø18 pilot, Ø11 mounting pilots, counterbore and countersink remain separate Boolean operations after subdivision. Three passes remove 10.65 g and put 6.75 g back into the load paths. The net saving is 3.90 g. The finished 206.94 g part is 7.63 g lighter than v0.22.

| Pass | Mass, g | Seat P95, MPa | Seat peak, MPa | Lower wall, mm | 1.2 mm collars |
| --- | ---: | ---: | ---: | ---: | --- |
| Original | 210.84 | 15.95 | 27.44 | 1.77 | Thin near entry |
| 1 | 209.61 | 13.47 | 20.61 | 2.55 | Pass |
| 2 | 208.46 | 12.13 | 18.79 | 3.05 | Pass |
| 3 | 206.94 | 11.58 | 17.91 | 3.47 | Pass |

These values use the 1 mm search grid. The lower wall is a ray measurement at half seat depth, along −Z. At 2.5 mm inside the entry, a different angular position on the original STL has only about 0.56 mm of material. A separate solid annulus check catches this thin edge. The starting part remains available as a reference even though it fails the new mass and collar requirements.

## Inspect the final STL

[Open the independent FEA comparison](http://127.0.0.1:5230/bearing.html?balance=1&verify=1). The recorded comparison reads three exported STL files from disk, checks their hashes and topology and solves their geometry again. The two check grids use new origins and pitches excluded from the optimisation. Every comparison uses identical support and load faces and tracks the original material points on its own grid.

![Verification results for the three saved STLs on the two check grids](finished-verification.png)

On the 0.5 mm grid the final part has 613,574 elements and 22,810 reference points around the seat. The local P95 falls from 15.64 MPa to 11.06 MPa and seat peak falls from 36.16 to 20.54 MPa. Under the axial case the whole-arm peak rises from 21.44 MPa to 21.68 MPa, about 1.1% above the original and 1.3% above v0.22. The largest displacement across the two cases is 0.04881 mm, within the 0.1 mm study limit. Both final normalised equilibrium residuals are below 0.000001.

Choose any solved pass and **Recheck selected STL** to rebuild both check grids directly from its STL bytes and the original. This runs WebGPU again without using the search fields. **Results** downloads the grid metadata, surface hashes, material point counts and separate load measurements. The two-part live report replaces the three-part reference comparison for that pass in the current tab. The main viewport continues to display the 1 mm search results.

## Try a different brief

- In **Material**, inspect both sides of the arm. **FEA → Cage** shows the previous stress field and the next control net. **Stress** compares the original and selected machined surfaces on one scale. **Section** compares the metal around the seat.
- Choose **Lock patches** to paint 5 mm radius regions on the original surface. Shift-drag to rotate. Locks persist locally for that machining plan. **Undo lock** removes one mark. Run again to include changed locks. Exports stay disabled while draft locks differ from those of the displayed run.
- Choose a mass cap in grams and the required collar thickness. The reference run uses 210 g and 1.2 mm. Each accepted pass must weigh less than the preceding part and meet the cap. A tight cap, locked area or incompatible machined feature can stop the run. The app leaves the last completed state intact.
- **Run on GPU** uses a separate 280 N axial case alongside the 500 N radial case. Choose ±Z to design against upward and downward forces in the same search. These are three independent load cases. The example uses the fixed mounting and loading assumptions of the [bearing study](seat-study.md).
- To try a different seat or entry side on this arm, start in [Machining](http://127.0.0.1:5230/bores.html?features=mounts), apply the cuts, then choose **Redistribute material**. The supporting pilots must remain unthreaded and outside the fixtures. This example does not infer a fixture or apply a bearing load to arbitrary imported models.
- Export STL for the machined part, PLY for the stress projection, the quad OBJ for editable Blender reconstruction, and JSON for the run history. The Blender **Starting wrap** key ranges from 0 for pass 3 to 1 for the original. Its intermediate positions have no assigned FEA results.

## How a pass works

1. Subdivide twice, machine the bores, check the exported mesh and solve on the registered primary grid. The material model uses linear isotropic aluminium with E = 69 GPa, Poisson ratio 0.33 and density 2.7 g/cm³. The fixed pilot faces and distributed loads use the same boundaries as v0.22.
2. Divide each element's elastic work by that load case's total work and normalise by element count. Average across cases, project onto the cut surface and pool nearby samples onto the cage. Four rounds of neighbour averaging spread the signal. Low-energy regions are eligible for removal. Highly loaded strips of the existing webs grow into smooth ribs. Seat growth uses the angular von Mises envelope. This is free-form shape optimisation on fixed quad connectivity. It cannot create new branches or holes.
3. At the loaded band entrance, sample 96 radial directions to locate thin sectors. Blend extra growth into their neighbours. A separate Boolean test checks for continuous stock surrounding each bore across its entire selected band. The seat band runs from 2.5 mm inside the nominal entry to the shoulder. The centred mounting bands are 14 mm long. The annular gauges use a 0.002 mm radial clearance and circumscribed outer polygons. Build bounds must fit the example aluminium powder bed of 250 × 250 × 300 mm.
4. Freeze a neighbourhood around each manual lock and check that all original STL vertex coordinates within the painted patches remain identical after recutting. Reject folds and inverted control triangles. Cap incremental movement at 0.4 cage pitch and cumulative travel at 0.85 pitch. All 7,368 ordered quads survive.
5. Estimate the trimming scale from local surface area. For accounting, evaluate a temporary growth-only solid and measure its Boolean volume. Compare it with the preceding and the final cut volumes. The sum of the step differences yields the removed and reallocated totals. The mass cap applies to completed candidates. Only the finished, recut mesh is considered for acceptance.
6. Reanalyse the actual machined part on the 1 mm grid, the shifted 1 mm grid and the 0.8 mm grid. Require a seat P95 improvement of at least 0.2% over the previous pass on each grid, with no increase in local peak. Require compliance at or below baseline, maximum displacement at or below 0.1 mm and whole-part peak within 2% of baseline **for every load**. Keep the 216.06 g ceiling from the original brief in addition to the user cap. Retry numerical rejections once with reduced growth.

The observed rankings are screening results for the assumed contacts. The absolute peaks depend on discretisation. Both independent checks use the same H8 solver and material law. They do not establish convergence, nonlinear bearing contact, fatigue life or manufacturing safety. The collar and bed checks do not certify overhangs, global minimum thickness or printability.

## Reproduce the checks

Use Node for the numerical test. The browser scripts use Playwright, Chrome with hardware WebGPU and the local app. The final script reads the three actual STLs in the specified order. It verifies the files against the reference runs before solving.

~~~sh
node tools/test_balance.mjs .work/balance
node tools/test_seat.mjs .work/seat
node tools/test_balance.cjs 5230 balance-test live
node tools/build_seat.cjs 5230 .work/new-study down balance
node tools/build_seat.cjs 5230 .work/reversible both balance
node tools/verify_finished.cjs 5230 .work/balance/step-0.stl .work/seat/step-3.stl .work/balance/step-3.stl .work/verification.json
blender --background --factory-startup --python-exit-code 1 --python pipeline/blender_wrap.py -- .work/balance/step-3.obj .work/balance/arm.blend .work/balance/step-0.obj
blender --background --factory-startup .work/balance/arm.blend --python-exit-code 1 --python tools/check_blender_features.py
~~~

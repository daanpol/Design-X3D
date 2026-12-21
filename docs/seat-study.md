# Bearing seat reinforcement

The [material redistribution study](redistribution.md) keeps this example as a comparison and rechecks both final STLs on finer grids.

[Open the study](http://127.0.0.1:5230/bearing.html) and choose **Replay**. The left pane shows the stress field that drove the change. The right pane colours the actual quad cage by cumulative travel from the original cage. Red on the right means more movement. The stress and movement scales have different units.

![Cage changes driven by three successive stress fields](bearing-growth.gif)

The study starts from the double-bow arm with a counterbore, a countersink and a Ø24 × 7 mm bearing seat over an Ø18 through-hole. The 7,368 quads keep their original ordering. The solver uses the STL after two Catmull–Clark levels and all three Boolean cuts. Its starting results differ from the earlier workspace study, which used different geometry and load patches.

## Inspect or rerun

- Select a pass or press **Replay**. Animation between passes interpolates control points. Measurements change only at solved passes. **Cage growth** shows the full control mesh before cutting.
- [Stress](http://127.0.0.1:5230/bearing.html?view=stress) shows the original and selected machined surfaces on one scale. [Section](http://127.0.0.1:5230/bearing.html?view=section) cuts both through the seat axis. At half seat depth a ray along the radial load measures the first solid interval in each STL. This is one local thickness measurement, not a minimum over the whole part.
- **Full arm** widens the view. Drag to orbit, scroll to zoom, and double-click to reset. **Seat** returns to the bearing. The plots and headline numbers use the 1 mm search grid.
- Choose **500 N ↑ +Z** and **Run on GPU** to reverse the radial load. The study starts again from the original cage. Choose one to five passes or stop early. Results are local to the tab. **Restore example** returns to the recorded study.
- Change the seat in [Machining](http://127.0.0.1:5230/bores.html?features=mounts), choose **Apply & check**, then **Run bearing seat FEA**. This passes the applied dimensions to a new study tab. The machining plan and source cage remain unchanged. The example uses its own fixed fixture definition. It supports a seat on bore 3, Ø22–26 mm, depth 4–12 mm, with plain mounting pilot surfaces through the fixture band. Geometry, stock and mesh checks still apply. The solver does not infer a fixture or bearing load on arbitrary imported models.
- Export the selected cut STL, editable quad OBJ with cutter metadata or stress PLY. The PLY contains RGB and a numeric `stress_MPa` property at each vertex. **Report** exports the load definitions, full run history, grid summaries, cutter checks, hashes and selected pass. Standard OBJ readers show the uncut cage. See [the Blender script](machining.md) for live post-subdivision cuts.

## Reference measurements

The initial STL weighs 210.84 g. The three accepted passes add 3.73 g, or 1.77%. The lower wall grows by 1.48 mm and the opposite wall grows from 1.77 to 1.95 mm. The final cage moves 939 of 7,358 points by up to 1.706 mm. The 6,419 remaining points are unchanged. The finished seat and both pilot fixtures retain the original cutter definitions.

| Pass | Lower wall, mm | Seat P95, MPa | Seat peak, MPa | Radial case max, mm | Axial case max, mm | Mass, g |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Original | 1.77 | 15.95 | 27.44 | 0.05137 | 0.05078 | 210.84 |
| 1 | 2.23 | 14.45 | 22.18 | 0.04622 | 0.05077 | 211.90 |
| 2 | 2.77 | 12.60 | 19.44 | 0.04253 | 0.05064 | 213.27 |
| 3 | 3.25 | 11.80 | 18.17 | 0.03999 | 0.05051 | 214.57 |

![Before and after machining, with a thicker wall below the bearing](bearing-section.png)

## How the solver drives the cage

1. Rebuild the closed surface and subtract each analytical tool. Check one oriented shell, clear pilots, backing and radial profile samples. Compute mass from the Boolean volume. Voxelise the resulting STL on a registered grid. Every solve uses fully integrated eight-node brick elements, linear isotropic aluminium with E = 69 GPa, Poisson ratio 0.33 and density 2.7 g/cm³. WebGPU solves the system. A separate double-precision residual check must pass 0.001.
2. Fix exposed pilot wall faces of the two left holes between Y = 8 and 22 mm. Apply 500 N toward −Z on the lower seat arc, uniformly divided over the projected Z faces within 85% of the radius in X. The radial patch starts 2.5 mm inside the nominal entry and stops before the shoulder. Separately apply 280 N axially into the shoulder. The reverse option loads the upper arc toward +Z. Each grid preserves its original world-space face keys, including orientation. Newly exposed faces carry no extra load. Lost faces invalidate the comparison.
3. At each solid element centre take the larger von Mises stress of the two cases. Freeze the original set of material points from the pilot radius to 4 mm beyond the seat radius, from 1.8 mm into the seat to 3 mm beyond the shoulder. The search grid has 2,758 such points. Added cells cannot lower the percentile by changing the population. The solver uses these element values directly. A nearest-cell projection colours the surface for display.
4. Calculate RMS stress in 48 angular sectors and smooth with a seven-sector triangular filter. Scale outward motion by the square of the normalised demand and taper it off near the cut, the back and the distant web. Cap each step at 0.4 cage pitch and cumulative travel at 0.85 pitch. Check inverted faces and folds. Repeat subdivision, all Boolean cuts and both load cases on each of three grids.
5. On every grid, require at least 0.2% less seat P95 than the prior pass and no increase in seat peak. Each load case must remain within 0.1 mm, with compliance no higher than its starting value and whole-part peak no more than 2% above its starting value. The original 40% mass saving against 360.1 g gives a 216.06 g ceiling. If these numerical gates reject a proposal, retry once at half travel. Geometry or solver errors stop the run and leave completed results available.

## Sensitivity to discretisation

| Registered grid | Original P95 → pass 3, MPa | Original peak → pass 3, MPa |
| --- | ---: | ---: |
| Search, 1 mm | 15.95 → 11.80 | 27.44 → 18.17 |
| Shifted, 1 mm | 16.38 → 11.79 | 30.82 → 18.92 |
| Finer, 0.8 mm | 16.86 → 11.96 | 31.66 → 20.27 |
| Independent check, 0.65 mm | 16.17 → 11.68 | 35.49 → 22.23 |

The last comparison uses a different origin and 10,466 original material points. It was run after the search and has no vote in acceptance. All four grids show the same trend. Peak magnitudes vary, particularly near the stepped interface. The thin starting wall spans only a few elements. These screening results do not establish mesh convergence, bearing contact pressure, interference fit, fatigue life, manufacturing clearance or service safety. The method is a local reinforcement heuristic with an added mass allowance.

## Reproduction

Start the local app. Use a recent Node runtime for the numerical test. The browser scripts require Playwright and Chrome with hardware WebGPU. The default recorded replay only requires WebGL 2 and local WebAssembly support. Regenerating the example writes a new set of files to the specified directory.

~~~sh
node tools/test_seat.mjs .work/seat
node tools/test_seat.cjs 5230 seat-check live
node tools/check_seat_grid.cjs 5230
node tools/build_seat.cjs 5230 .work/seat-reference
node tools/build_seat.cjs 5230 .work/seat-reversed up
blender --background --factory-startup --python-exit-code 1 --python pipeline/blender_wrap.py -- .work/seat/step-3.obj .work/seat/arm.blend .work/seat/step-0.obj
blender --background --factory-startup .work/seat/arm.blend --python-exit-code 1 --python tools/check_blender_features.py
~~~

The Blender shape key **Starting wrap** is 0 for pass 3 and 1 for the original machined arm. The mesh checks at 0, 0.5 and 1 cover the modifier output. The intermediate key position is an interpolation without its own simulation.

# Correcting a bearing shoulder with two FEA solvers

[Replay the correction](http://127.0.0.1:5230/repair.html?replay=1) in Design X3D v0.25. The 206.94 g [redistributed arm](redistribution.md) has a narrow stress concentration near the bearing shoulder. Adding 2.99 g of external support reduced the highest sampled radial seat stress by **20.4% in NGSolve** and **13.2% in WebGPU**. The finished arm weighs 209.93 g against a 210 g model limit.

![The original peak, cage movement, recut section and finished arm stresses](seat-correction.gif)

## Inspect the evidence

1. Open [Probes](http://127.0.0.1:5230/repair.html?view=slice) and choose **Old peak**. The refined tetrahedral result at (107.86, 6.87, 23.42) mm fell from 25.89 to 18.51 MPa. Choose **New peak** to find 20.61 MPa at (95.36, 6.87, 21.42) mm. Both panes sample the same point. Drag the depth slider or hover over another location.
2. In **Cage growth**, orange shows how far control points moved. The left pane shows the starting stress field. The trial buttons below the viewer preview each proposed cage. The verification table and downloads stay with the selected design. Intermediate cage positions are visual interpolations.
3. In the [section](http://127.0.0.1:5230/repair.html?view=section), compare the wall on the lower side through the original radial peak at 6.87 mm depth. The radial thickness measured on finished triangles grew from 3.19 to 5.11 mm. This is a local measurement. Both designs retain the Ø24 × 7 mm seat, Ø18 through bore and two Ø11 mounting bores with their original counterbore and countersink.
4. Switch between [NGSolve](http://127.0.0.1:5230/repair.html?view=stress) and [WebGPU](http://127.0.0.1:5230/repair.html?view=stress&solver=gpu), then change load. The two 3D surfaces share a colour range for each view. Surface colours use projected fields and a plus sign indicates clipping. Use the paired CSV under **Verification records** for direct numerical comparisons.

![Machined sections through the original peak before and after the correction](correction-section.png)

## How the automatic search works

The runner targets this arm, its fixed machining plan and the [v0.24 solver comparison](solver-comparison.md). The browser replays the saved study. It rebuilds and checks both finished STLs and the field files by SHA-256. Running the optimisation and NGSolve locally requires the tools below.

* Compare H8 and refined P2 results at 22,755 matched seat probes across both loads. A P2 maximum within 0.65 mm of the step and more than 10% above H8 at that location triggers a search. Here the governing radial peak lay 0.13 mm from the step and exceeded H8 by 26%. This rule flags a location worth investigating. It is not a failure criterion.
* Keep the square bearing envelope intact. An internal fillet would occupy some of that envelope and the bearing corner clearance is unknown. Use the largest P2 stress near the shoulder in each of 72 angular sectors, cube the normalised values and smooth around the circumference. Vary axial width, depth and weighting on the sides to make four proposals. Move free controls along their normals, taper around locked patches and fit travel to the remaining mass budget. This example had no painted pins.
* Subdivide and repeat the three Boolean cuts for each trial. Check the original cutters, a 1.2 mm stock requirement on the loaded bands, closed geometry, protected vertices and mass. Rank eligible designs by the worse seat peak from two 0.8 mm H8 grids with different origins. The winner moved 1,371 controls by up to 2.01 mm. It has one closed shell with 206,810 triangles and zero boundary edges.
* Check the best eligible design and starting part again on 0.65 and 0.50 mm H8 grids. Independently solve the machined parts with fine and locally refined P2 tetrahedra. Check loads, equilibrium, displacement, work, stress percentiles, the original point, the new maximum and five additional shoulder rings. If a candidate fails, check the next eligible one. If all fail, keep the original. Only the winning proposal and the starting arm received both solvers in this run.

| Support | Finished mass, g | Worse screening peak, MPa |
| --- | ---: | ---: |
| Before | 206.94 | 18.723 |
| Shoulder | 209.87 | 17.185 |
| Front rim | 209.93 | 17.190 |
| **Flanks** | **209.93** | **16.827** |
| Deep collar | 209.91 | 17.388 |

## Independent checks on the finished STLs

Both models use linear elastic aluminium with E = 69 GPa, ν = 0.33 and density 2.70 g/cm³. Both mounting pilots are fixed over Y = 8–22 mm. The independent static cases apply 500 N downward on the lower seat arc and 280 N in +Y on the shoulder. See the [fixture details](solver-comparison.md#how-the-check-works). The WebGPU solver voxelises each finished STL. The CPU solver uses NGSolve with quadratic displacement on a separate fTetWild volume mesh. The original fine tetrahedral mesh was reused by STL hash and solved again. The corrected mesh was built from its own recut STL. Both fine meshes target 1.85 mm edge length with a 0.055 mm surface envelope. Both were solved again after local seat refinement.

| Solver | Elements before → after | Radial seat peak, MPa | Radial seat P95, MPa | Max radial movement, mm | Max axial movement, mm |
| --- | ---: | ---: | ---: | ---: | ---: |
| WebGPU H8 at 0.50 mm | 613,574 → 622,414 | 20.54 → 17.84 | 11.06 → 9.64 | 0.03658 → 0.03312 | 0.04881 → 0.04889 |
| NGSolve P2 fine | 149,994 → 153,402 | 21.27 → 16.91 | 11.08 → 9.57 | 0.03608 → 0.03260 | 0.04774 → 0.04790 |
| NGSolve P2 refined | 202,233 → 207,879 | 25.89 → 20.61 | 11.06 → 9.56 | 0.03613 → 0.03261 | 0.04775 → 0.04790 |

The table compares von Mises stress at 22,754 common interior samples. One original probe fell outside a mesh and was removed from every column. P95 uses nearest rank. The separate 0.65 mm H8 check used its own paired points and went from 19.95 to 16.32 MPa. On 1,800 additional points distributed over five rings, the refined P2 radial maximum fell from 24.32 to 19.57 MPa. The graph in the viewer shows the first ring at 12.12 mm radius and 6.85 mm depth.

Under the **axial** load, the refined P2 sampled seat peak fell from 3.97 to 3.82 MPa. Maximum axial displacement increased by 0.33% in P2 and 0.15% in H8. Under **radial** loading the fine P2 maximum at whole-arm element centres rose from 17.79 to 19.38 MPa, while its locally refined counterpart fell from 21.16 to 19.38 MPa. Element-centre maxima sample different positions on different meshes. The agreement on a reduction at the seat does not imply a reduction everywhere.

The sharp shoulder remains mesh sensitive. Stress percentiles and displacement are more stable than the peak. The simulated mass has only 0.07 g of headroom. There is no allowance for manufacturing variation. Bearing contact, actual corner relief, press fit, fatigue and experimental validation remain open.

## Reproduce locally

Start Design X3D on port 5230. Use Python 3.10, Node with Playwright available and Chrome with hardware WebGPU. Start from the repository root with a new study directory. The supplied comparison data and saved cages are the inputs.

~~~powershell
python -m venv .work/fea
$py = '.work/fea/Scripts/python.exe'
& $py -m pip install -r tools/requirements-tet.txt
& $py tools/repair_seat.py .work/seat25 --port 5230
~~~

The study directory holds search decisions, meshes, solver fields, paired samples, ring CSVs and VTU volumes. The results directory contains the browser assets. A fresh tetrahedral mesh can vary slightly with element placement. To update the local example from a trusted run, preserve the raw intermediates and run the following checks.

~~~powershell
& $py tools/repair_seat.py .work/seat25 --resume --publish
& $py tools/test_tet.py
& $py tools/test_repair.py
node tools/test_correct.mjs
node tools/test_repair.cjs 5230 seat25
node tools/test_compare.cjs 5230 regression
~~~

For this recorded run, candidate 3 won. The OBJ is an uncut subdivision cage. Use the Blender importer to keep all three cuts live and add the starting cage as a shape key. The optimised shape is at 0 and the original is at 1.

~~~powershell
blender --background --factory-startup --python-exit-code 1 --python pipeline/blender_wrap.py -- .work/seat25/3.obj .work/seat25/arm.blend .work/seat25/0.obj
blender --background .work/seat25/arm.blend --python-exit-code 1 --python tools/check_blender_features.py
~~~

The Blender check samples 1,440 rays at each of three shape-key positions. The largest measured radius error was 0.000905 mm. These measurements describe the digital model. The checked STL and a Blender re-export can have different triangulations. Use the supplied finished STL for comparisons with the recorded FEA.

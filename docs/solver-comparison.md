# Comparing voxel and tetrahedral FEA

Open the [solver comparison](http://127.0.0.1:5230/compare.html). Choose one of three machined arms and either the radial load or the independent axial load. The installed viewer uses recorded solutions and reconstructs the original STL bytes using the saved subdivision cage and machining plan. It checks SHA-256 digests of the STL and the paired field file before display.

![Voxel and tetrahedral stress on the finished arm](compare-arm.png)

Both panes orbit together. **Tet mesh** overlays the exterior faces of the actual tetrahedral mesh. The 3D views use different surface projections, with the closest occupied voxel on the STL and the mean of incident element-centre stresses on the tetrahedral boundary. The colour scale is shared within a view. A plus sign marks saturation. Use **Probe slice** to read directly sampled stress on a common plane. **Find P2 peak** selects the highest sampled tetrahedral stress. **Largest gap** selects the greatest absolute difference. **Fine mesh** and **Refined seat** switch between the final part's two detailed fields. The CSV export includes both loads at all common points for the selected mesh.

## Results

The following rows use the same nominal 1.85 mm target edge and 0.055 mm surface envelope for all three tetrahedral meshes. The comparison uses the 500 N radial case for stresses and the maximum displacement magnitude in each load case.

| Finished geometry | Mass, g | Tetrahedra | Seat P95, MPa | Sampled peak, MPa | Radial mm | Axial mm |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Original | 210.84 | 153,194 | 15.893 | 36.848 | 0.04844 | 0.04974 |
| Reinforced | 214.57 | 155,390 | 11.387 | 25.391 | 0.03858 | 0.04974 |
| Redistributed | 206.94 | 149,994 | 11.077 | 21.268 | 0.03608 | 0.04774 |

On comparable meshes the redistributed arm weighs 3.90 g less than the original. Its radial seat P95 drops by 30.3% and its maximum radial displacement by 25.5%. The axial seat P95 rises slightly relative to the reinforced design. Local maxima are less stable than these displacement and percentile measures.

### The bearing shoulder needs attention

[Inspect the radial peak](http://127.0.0.1:5230/compare.html?peak=1) in the final 206.94 g arm.

![The same point on the bearing seat at 6.87 mm depth](compare-peak.png)

| Final arm | Elements | Radial seat P95, MPa | Sampled seat peak, MPa | Radial mm | Axial mm |
| --- | ---: | ---: | ---: | ---: | ---: |
| WebGPU H8 at 0.5 mm | 613,574 | 11.058 | 20.544 | 0.03658 | 0.04881 |
| P2 coarse | 53,498 | 11.096 | 19.155 | 0.03590 | 0.04779 |
| P2 fine | 149,994 | 11.077 | 21.268 | 0.03608 | 0.04774 |
| P2 fine with seat bisection | 202,233 | 11.064 | 25.887 | 0.03613 | 0.04775 |

At X 107.86, Y 6.87, Z 23.42 mm, the most refined solve reads 26% higher than H8. Both agree on the location of their maximum over the sampled radial points. The 0.06% P95 difference conceals sizeable local discrepancies. Near the pilot at X 91.36, Y 7.87, Z 29.92 mm the voxel solver gives 10.15 MPa and the refined tetrahedra give 17.73 MPa. A probe comparison measures the same point in space. It does not bound the continuous peak.

The axial whole-arm maximum at tetrahedron centres rises from 14.51 to 19.70 MPa on the final part between the coarse and fine meshes. The web solver's 21.68 MPa axial maximum is also sampled at element centres. The local seat refinement leaves the remote axial maximum essentially unchanged. The small axial peak penalty reported in v0.23 is therefore inconclusive. Use a resolved shoulder radius, realistic bearing contact and further refinement before relying on a local peak. These checks cover static linear elasticity only. They do not predict fatigue, yield margins or real-world fit.

## How the check works

1. Read each saved STL independently. The [GPU recheck](redistribution.md) uses trilinear H8 elements, revisits both held-out grids and exports the 0.5 mm point fields. A separate Python path uses fTetWild to construct conforming, straight-sided tetrahedral meshes directly from the triangles. Neither the GPU density nor its displacement field enters the second solve. The coarse mesh targets 2.8 mm and a 0.095 mm surface envelope. Actual element sizes vary. A 1% volume mismatch or a nonpositive tetrahedral volume stops the initial mesh transfer.
2. NGSolve uses quadratic vector H1 elements, symmetric linear elasticity and sparse Cholesky on the CPU. Each model uses E = 69,000 MPa and ν = 0.33. Both Ø11 pilot walls are fixed over Y = 8–22 mm. The downward load is distributed over the projected lower seat arc, within ±10.2 mm of centre, from 2.5 mm depth to the 7 mm shoulder. A separate 280 N load acts in +Y on the shoulder. Integrals are normalised to the required forces. The support and load discretisations differ by method. The report retains areas, reactions, moment errors and relative free residuals.
3. For the final arm only, mark tetrahedra whose centroids lie within radii 8–14.5 mm and Y below 10 mm. Bisect locally on the fine mesh with conformity closure, retaining its boundary regions. Repeat both solves. This extra refinement tests a sensitivity and is excluded from the like-for-like design ranking.
4. Sample the resulting von Mises fields at the same original H8 cell centres within the seat band. Exclude 55 of 22,810 points lying outside at least one mesh from **all** comparisons. Use the nearest-rank 95th percentile of the 22,755 retained samples separately for each load. The displacement maximum uses H8 corners or P2 vertices and edge midpoints. Work in the interface is the compliance Fᵀu in N mm. Signed percentages use H8 as the denominator.
5. The volume downloads are linear VTK tetrahedra with displacements at corner nodes and stresses at cell centres. The P2 solve also has edge degrees of freedom. Use the direct probe CSV for local numerical comparisons. The full report preserves the original GPU statistics as well as the matched ones.

## Reproduce locally

The test used Python 3.10, Node, Playwright, Chrome with hardware WebGPU and the local app on port 5230. Use the same machining plan. The runner verifies the three reference hashes and is deliberately specific to the arm's fixtures. It rejects unrelated STLs. Start in the repository root with a fresh work folder.

~~~powershell
python -m venv .work/fea
$py = '.work/fea/Scripts/python.exe'
& $py -m pip install -r tools/requirements-tet.txt
node tools/test_balance.mjs .work/redistributed
node tools/test_seat.mjs .work/reinforced
& $py tools/crosscheck.py .work/verification .work/redistributed/step-0.stl .work/reinforced/step-3.stl .work/redistributed/step-3.stl
& $py tools/crosscheck.py .work/verification --report-only --publish
& $py tools/test_tet.py
node tools/test_compare.cjs 5230 compare
~~~

By default the runner keeps volume meshes, raw fields and reports in the requested work directory. The explicit publish flag updates only the local comparison assets. A fresh run can differ slightly because parallel tetrahedral remeshing can change element placement. The analytical test checks a 23 MPa uniaxial tension solution including transverse contraction, stress and displacement.

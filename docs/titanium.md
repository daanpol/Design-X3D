# Design X3D v0.27 · A titanium lower wishbone

[Open the material comparison](http://127.0.0.1:5230/titanium.html) · [Review the original load cases](wishbone.md)

The design question was whether a new Ti-6Al-4V geometry could weigh less than 3 kg and stay within 1.05 mm of movement under the seven existing static loads. The braced truss met those two study targets at **2.934 kg**. It exceeded the earlier aluminium study's **22 MPa P95** target. If all three limits are required, the search found **no qualifying design**.

![Braced titanium truss with a double-shear clevis and five machined interfaces](mx5-titanium.png)

## What changes with the material?

The original and material-only versions use the identical post-cut STL. The reference aluminium properties are 69 GPa, ν = 0.33 and 2,700 kg/m³. The [wrought Grade 5 reference data](https://www.efunda.com/Materials/alloys/titanium/show_titanium.cfm?ID=T18_AB&Page_Title=Ti-6Al-4V&show_prop=all) give 113.8 GPa, ν = 0.34 and 4,430 kg/m³. Mass is the signed STL volume times density. Loads are prescribed and held fixed, with no self-weight or inertial update for the arm. The material swap increased mass by 2.469 kg and reduced maximum movement by about 39%. With identical geometry, the simulated stresses changed very little.

| Shape and material | kg | Max movement H8 / P2 (mm) | P95 H8 / P2 (MPa) | Peak H8 / P2 (MPa) |
| --- | ---: | ---: | ---: | ---: |
| Original aluminium | 3.853 | 1.016 / 0.991 | 20.4 / 20.2 | 60.6 / 100.1 |
| Same shape in titanium | 6.322 | 0.616 / 0.601 | 20.4 / 20.2 | 60.4 / 100.0 |
| First titanium truss | 2.802 | 0.678 / 0.656 | 56.3 / 55.9 | 190.0 / 291.4 |
| Braced titanium truss | 2.934 | 0.581 / 0.567 | 49.9 / 50.2 | 154.8 / 156.9 |

Each column reports its own maximum across the seven events. P95 is the volume-weighted 95th percentile of von Mises stress. The largest displacement and highest P95 on the braced truss both occurred in hard braking. Its peak stress occurred in the outside turn. The difference between the two trusses shows the value of 132 g of material added at the rear chord and clevis. The best braced shape is 23.9% lighter than the aluminium concept and 53.6% lighter than the direct titanium swap.

## How the search works

1. Reuse the [1990 MX-5 NA front-left study](wishbone.md), including the nominal joint coordinates, axis directions, Boolean cutters, load transfer, tyre forces, upright reactions, damper and anti-roll forces. Both idealised pivot bands are fixed in the elastic model. The same seven quasi-static load cases run on every machined trial.
2. Generate twelve initial solids using tapered beams, webs, flanges and open trusses on a 1.2 mm implicit grid. Both chords, the web diagonals and the fork are solid. Five 144-sided Boolean cutters finish the interfaces. A digital gauge checks the finished bore radii. The process uses no gyroid fill.
3. Screen the STLs with WebGPU H8 at 2.45 mm. Reject open, inconsistently oriented or intersecting surfaces. The Blender check found non-adjacent intersections in Twin truss and Spread despite closed edges. They remain visible as excluded previews. The displacement limit is inclusive and the mass bound is strict.
4. Choose the stiffest qualifying initial truss by maximum displacement. The first GPU peak in the symmetric bump occurred near (−33, 276, 23) mm. Its location sets the station for six local brace variations. If the peak moves outside the expected junction, the script stops for inspection. This is a parameter search with a feedback step, specific to this family of shapes.
5. Rank qualifying shapes by their highest GPU element stress, then mass. Six of 18 qualified. The selected trial, Gusset, uses a rear chord radius parameter of 6.5 mm and paired 8 mm braces starting at Y = 264 mm. The lightest qualifying trial, Sprint, was 2.697 kg with a higher GPU peak of 194.1 MPa. Only the two truss finalists and two reference states have full solver comparisons.
6. Generate independent linear tetrahedral geometry with TetWild, using a target edge of 4.8 mm and a surface tolerance of 0.22 mm. Solve with NGSolve using quadratic displacement, matching resultant forces and moments at each loaded interface. Validate geometry hashes, volume, load ordering, equilibrium, solver residuals and sampled radii. The browser validates the STL hashes against both solver reports before displaying them. Colour maps are smoothed projections. The numerical summaries use element results.

## Grid sensitivity and limits

| Mesh | First truss peak (MPa) | Braced peak (MPa) | Braced movement (mm) | Braced P95 (MPa) |
| --- | ---: | ---: | ---: | ---: |
| WebGPU H8 · 2.45 mm | 190.0 | 154.8 | 0.581 | 49.9 |
| WebGPU H8 · 2.00 mm | 212.1 | 149.6 | 0.577 | 49.9 |
| NGSolve P2 | 291.4 | 156.9 | 0.567 | 50.2 |

On the first truss, changing grid pitch moved the predicted hotspot toward the NGSolve location. On the braced truss, all three discretisations placed the peak within a few millimetres of (11, 184, 28) mm by the front chord. This is a sensitivity check. Absolute peak convergence remains unproven.

The selected STL has 151,722 triangles and 662,206 mm³ volume. The maximum measured radial error across 1,152 digital rays was 0.0034 mm. The two H8 meshes contained 44,630 and 82,896 solid cells. The P2 mesh had 138,280 elements and 694,986 displacement degrees of freedom. Its volume was 0.45% below the STL. The digital checks describe these files only.

**Engineering scope.** These are idealised, linear elastic simulations of a concept with estimated hardpoints. The material inputs describe wrought stock. No printed-material allowable, load rating or fatigue life has been established. A physical design needs measured vehicle geometry, full movement and steering clearance, bushing compliance, pin and bearing contact, buckling, impact and fatigue studies, mesh convergence, process-specific data, manufacturing review and instrumented testing. In particular, investigate compression of the slender chords and the new hotspot at the front truss. Do not use the concept as a replacement suspension part.

## Reproduce

Run from the repository root with the app on port 5230, Chrome with hardware WebGPU, Node with Playwright, Python 3.10 and Blender on PATH. Use a fresh study directory after changing inputs or generator code. The interactive page filters recorded runs. The following commands run the actual search and solvers.

~~~powershell
python -m venv .work/fea
$py = (Resolve-Path .work/fea/Scripts/python.exe).Path
& $py -m pip install -r tools/requirements-tet.txt
$ref = '.work/reference-ti'
$w = '.work/truss-ti'
& $py tools/mx5_ti_publish.py --baseline $ref
node tools/mx5_screen.cjs $ref 5230 10
& $py tools/mx5_titanium.py $w 5230
$search = Get-Content -Raw "$w/selection.json" | ConvertFrom-Json
$ids = @($search.parent, $search.selected)
New-Item -ItemType Directory -Force "$w/fine" | Out-Null
Copy-Item "$w/parts.json","$w/loads.json" -Destination "$w/fine"
foreach ($id in $ids) {
    Copy-Item "$w/$id.stl" -Destination "$w/fine"
}
node tools/mx5_screen.cjs "$w/fine" 5230 --pitch=2 @ids
foreach ($dir in @($ref, $w)) {
    $jobs = if ($dir -eq $ref) { 10 } else { $ids }
    Push-Location $dir
    try {
        foreach ($id in $jobs) {
            & $py ../../tools/tet_mesh.py "$id.stl" "tet$id.npz" 4.8 .22
            & $py ../../tools/mx5_tet.py . $id
        }
    } finally { Pop-Location }
}
& $py tools/mx5_ti_publish.py $w $ref --publish
& $py tools/test_titanium.py
& $py tools/test_mx5.py
& $py tools/test_tet.py
node tools/test_titanium.cjs 5230 titanium
blender --background --factory-startup --python-exit-code 1 --python pipeline/blender_wishbone.py -- $w $search.selected
~~~

The reference run uses the final aluminium STL from v0.26. The recorded material swap reused its existing tetrahedral mesh. New parallel meshing can shift peaks. The Blender file contains an imported blank and five editable Boolean tools. The downloaded post-cut STL is the reference for the two solvers. Any edits require a fresh solve.

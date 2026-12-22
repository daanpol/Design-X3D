# Pareto design search · v0.28

[Run the bridge](http://127.0.0.1:5230/studio.html?frontier=1) or [start with an import](http://127.0.0.1:5230/structure.html). The bridge runs once per browser profile and origin. Later visits reopen that local project. No solver or file transfer to a cloud service is required.

![Source voxels compared with the subdivision result](trade-bridge.png)

## Your part

1. Open a closed binary STL in mm in Topology. For STEP or triangulated PLY, use [Recover CAD](http://127.0.0.1:5230/import.html) and follow **3D topology** from the desired revision. Raw point clouds need surface reconstruction first. Confirm the scale, feature detector output and through-bores. Recognition is heuristic.
2. Check support and load faces. Use **Brush only** to avoid default end faces when defining your own patches. Transfer with **Open in workspace**. Choose **Design volume** to lock a patch or add a pad. Use **Edit study loads** to change forces. Up to four independent cases share fixed supports. A mesh missing a protected mark or an expected fixture cannot qualify.
3. Choose **Pareto design search** under Study goal. Set minimum mass saving, maximum movement, optional peak stress ceiling, starting material retention, material and machine travel. Initial priorities can be set on the design volume. The brief and every existing edit remain fixed through the search. Changing an input creates a new study. Manual and Guided modes advance one step per click. Auto runs the full sequence. Stop preserves completed revisions. No mode accepts the design automatically.
4. Click a numbered thumbnail or scatter point to inspect it. The plot always shows mass horizontally. The selector changes the vertical axis. The Pareto set uses all positively weighted objectives. A point may look dominated in two dimensions and still be efficient in the full set.
5. Change priorities to re-rank immediately. **Show GPU choice** selects the new recommendation. **Run NGSolve** checks the selected STL, including alternatives. A different part needs its own check. The report stores the solver results, trial history and current ranking assumptions. The finished STL is the reference file. The editable quad OBJ is a control cage and requires finishing and rechecking after edits.

## What Auto does

The engine has no hardcoded part coordinates. The example creates a two-foot bridge, cuts two Ø8 mm bores and passes the binary STL through detection, voxelisation and conformity checks. The fixed regions are the bottom faces of both feet. Two independent loads on the raised centre pad act downward at 1,400 N and sideways at 400 N. These are illustrative inputs.

- Search one layout each from the arch, fork, truss, window and rib families. The bias aligns with the support and load centroids. Retained volume targets relative to the starting percentage are 0, +7, −7, +12 and −12 percentage points, clipped to the locked minimum and 10–95%. Each layout runs a density optimisation and a solid H8 re-solve. Very similar masks are skipped. A family name denotes a geometric preference. The resulting shape follows the computed load paths.
- Finish distinct layouts with solid PicoGK geometry and recut confirmed through-bores. Revoxelise each exported STL on a common comparison grid. Verify contact footprints, bore samples, mesh connectivity, lock centres, movement, machine constraints, mass and any peak ceiling. See [workspace assumptions](studio.md).
- Discard infeasible candidates before ranking. A solid dominates another when it is at least as good on every active objective and strictly better on one or more. Normalise each objective to its range across the non-dominated set. Choose the smallest worst weighted difference from the ideal, plus 5% of the sum of those differences, with mass breaking ties. This is a finite search. A single weight of 100 and others at zero chooses the minimum of that objective.
- Fit a subdivision cage to the current recommendation, then verify the finished geometry. Try up to two [stress-guided adjustments](cage-optimisation.md) with a 2% peak rise allowance relative to the starting wrap. The adjustment must pass the existing contact, smoothness, load and stiffness checks. A provisional gain is checked again on coarser and shifted grids. Rejected moves stay in the trial log. An unsuccessful wrap or adjustment leaves prior solids available.
- Re-rank with the new results. Send the selected final STL and original fixture geometry to NGSolve. The GPU choice remains labelled separately from the independent findings. Accept selected requires an up-to-date finished solid, a successful P2 check, agreement on the specified limits and per-case movement differences no greater than 20% of H8. This threshold flags cases for investigation. It provides no safety factor. Old projects retain their original acceptance rules.

## Cost and cyclic loading

The illustrative cost is mass in kg times material rate plus total surface area in cm² times finishing rate. Defaults are €50/kg and €0.05/cm² for comparison only. Enter rates for the actual process. There is no model here for setup, machine time, support material, waste or batch size. Machine checks cover the existing travel, material and simple mill access rules. [Grade 5 properties](https://www.efunda.com/Materials/alloys/titanium/show_titanium.cfm?ID=T18_AB&Page_Title=Ti-6Al-4V&show_prop=all) use 113.8 GPa, ν = 0.34 and 4.43 g/cm³ as a wrought reference.

Reversed LC1 is an optional additional objective. Assume an exactly reversed, proportional first load (+F to −F) with zero mean in linear elasticity. The H8 peak von Mises stress for LC1 supplies a scalar amplitude proxy. Users can enter two points for a compatible material, finish, environment and process. The displayed estimate interpolates log cycles against log stress between those points. [Stress-life background](https://doc.comsol.com/5.5/doc/com.comsol.help.fatigue/FatigueModuleUsersGuide.pdf#page=60). There is no extrapolation, fabricated material curve, sequence damage, mean-stress correction or non-proportional multiaxial fatigue analysis. Other static cases do not form a load history. The calculation does not establish service life.

## Independent check

The local .NET endpoint accepts a bounded binary job only from the same loopback origin. It uses a fixed script, one job at a time, in a temporary directory, with a 12-minute timeout. A cancelled request stops its child process. The package carries the STL hash, modulus, Poisson ratio, original grid pitch, supports, individual load patches and forces. It carries no voxel displacements or stresses.

The checker simplifies dense exports to about 24,000 triangles for tetrahedralisation. It requires a closed approximation with less than 0.6% volume difference and a sampled two-way surface deviation below 0.24 design cells. TetWild uses a target edge of span/29 with a surface tolerance of min(0.09 design cells, span/850). Mesh transfer rejects excessive volume drift (1.8% overall) and over 260,000 tetrahedra. The browser and solver match the original STL SHA-256. The tetrahedral analysis is an approximation of that surface.

Boundary triangles must face the original contact direction and fall within the original voxel face footprint and half-pitch plane band. Required areas are within 20% of the marked area and centroids within 0.6 design cells. Each load integrates a uniform traction. Fixed patches constrain every displacement component. The solver checks resultant forces, moments, reactions and free-DOF residuals. P2 displacements are sampled at vertices and edge midpoints. P2 von Mises stress is sampled at element centroids. Surface colours in Studio remain H8 projections. Peak agreement and movement agreement do not prove mesh convergence or physical safety.

## Install and test

The existing local server must be rebuilt for the new endpoint. With .NET 10, Python 3.10, Chrome with hardware WebGPU and Node with Playwright, run from the repository root.

~~~powershell
py -3.10 -m venv .work/fea
$py = '.work/fea/Scripts/python.exe'
& $py -m pip install -r tools/requirements-tet.txt
dotnet run -c Release -- --port 5230
~~~

An existing compatible environment can instead be selected by setting DESIGNX3D_FEA_PYTHON to the full interpreter path before starting the server. In a separate shell run the following tests.

~~~powershell
node tools/test_trade.mjs
& .work/fea/Scripts/python.exe tools/test_studio_tet.py
node tools/test_trade.cjs 5230 bridge
node tools/test_trade_import.cjs 5230
node tools/test_studio.cjs 5230 regression
~~~

In the reference run the initial design grid weighed 188.352 g. The selected wrap weighed 92.99 g and both proposed cage moves were rejected. H8 predicted 0.02079 mm maximum movement. A P2 check gave about 0.0203 mm. The independent mesher is parallel and results can vary between runs. Do not treat this example as a manufacturing release.

# Multi-surface reconstruction · Design X3D v0.47

[Bridge cover](http://127.0.0.1:5230/surface/?case=cover) · [Curvature blend](http://127.0.0.1:5230/surface/?case=blend) · [Housing](http://127.0.0.1:5230/surface/?case=machined) · [Installation](surface.md#optional-local-conversion-on-windows-x64)

Start the app with `dotnet run --project DesignX3D.csproj -c Release -- --port 5230`. The bundled examples work in a WebGL browser. You only need the local converter to reconstruct another mesh.

## Follow one face from STL to STEP

1. Open **Bridge cover** and select **Surfaces**. Choose **STL regions** and click the purple roof. The colour identifies the triangles assigned to that face.
2. Switch to **STEP faces**. The selection follows the corresponding face in the file reopened by FreeCAD. **Isolate** hides other faces. **Separate faces** moves them apart for inspection only. The exported STEP stays assembled.
3. Choose **Show all** and pick a seam or step through the list with the arrow keys. The inspector highlights the two neighbours and reports the measured grade and the required grade.
4. Switch to **Curvature blend**. Inspect seams **S02** and **S05**. At the shoulders the roof matches the bends in position, tangent and curvature. The other six joins are tangent. A plane and a round bend have different curvature even where their normals agree perfectly.
5. Switch to **Housing · seams**. A sharp bore edge needs the faces to meet at the same position. Smoothing this edge would change the part.

![Regions inferred on the STL](surface/segmentation.png)

![Recovered faces after reopening the STEP](surface/cover.png)

![The assembled STEP can be separated visually to inspect its trims](surface/exploded.png)

## Measurements from the bundled examples

The covers are synthetic open sheets with four 14 mm diameter holes and an outer rim. The housing reuses the original bearing study's STL. Its four mounting bores and stepped seat are recovered from that triangulation.

| Input | Reopened STEP | Shared edge segments | Max STL → STEP | Max STEP → STL |
| --- | --- | --- | ---: | ---: |
| [Bridge cover](../wwwroot/surface/examples/cover/model.step) | 4 planes, 4 round bends, 1 B-spline | 8 G1 | 0.03778 mm | 0.03209 mm |
| [Curvature blend](../wwwroot/surface/examples/blend/model.step) | 4 planes, 4 round bends, 1 B-spline | 6 G1, 2 G2 | 0.03801 mm | 0.03790 mm |
| [Housing](../wwwroot/surface/examples/machined/model.step) | 8 planes, 7 cylinders, 1 solid | 40 G0 | 0.01230 mm | 0.01396 mm |

These are maximum **sampled** distances between the input mesh and the tessellation of the reopened STEP. Tessellation contributes to the result. Shared edges are counted as STEP segments, so a circle can contribute multiple segments. The largest sampled seam gap on each cover is below 0.000001 mm. This measures how well neighbouring CAD surfaces meet each other. It says nothing about the measurement accuracy of the input.

![Shoulder S02 passes the curvature test on the reopened file](surface/continuity.png)

![A closed housing with deliberately sharp machined edges](surface/machined.png)

## Using a local mesh

Choose **Import STL** and **Multi-surface**. Use a binary STL in millimetres, up to 500,000 triangles, comprising one consistently wound, edge-connected part. For explicit control over allowable drift, use [Repair](scan-repair.md), select **Multi-surface**, set a tolerance and choose **Reconstruct and check**. Review the surface distances in both directions, protected points, rim groups and seam results before opening the checked revision. The examples pass a 0.1 mm fit tolerance. Choose a tolerance appropriate to your part.

This mode targets precision tessellations. It supports 2–128 regions, planar faces with straight or circular trims, cylinders and bends with a constant radius, and smooth rectangular bands spanning parallel straight seams. Each band must be a single-valued height field in its local frame. Noisy scans, small detached fragments, complex trimmed freeform faces and branching junctions can fail. The converter leaves the source intact. Use **Trimmed panel** for a single sheet with irregular openings or **Freeform** for an editable quad cage. Multi-surface recovers CAD faces without a design history or an editable cage. Open sheets remain open and cannot enter the solid solver.

## How the check works

- [Segmentation](../tools/surface/regions.py) groups connected coplanar triangles. Adjacent strips with a shared ruling direction vote for a circular section. The fitter grows consistent strips, refits the cylinder, then fits the remaining supported bands. The worker receives triangles without feature labels.
- Each band uses a 13 × 13 quintic B-spline net. The fit starts with fixed edge positions, tries tangent constraints and then curvature constraints. Each additional constraint must keep the increase in maximum sampled height error within the larger of 0.003 mm and ten times the mesh recognition tolerance. The resulting height error must stay below 0.08 mm. This local fit budget is separate from the final two-way surface check.
- [Sewing](../tools/surface/stitch.py) trims the faces, joins them into a single shell and verifies closure against the input. A closed input needs a valid solid. [Readback](../tools/surface/seams.py) matches the reopened faces by area and centre, checks their surface types, trim counts and adjacency, and maps the original triangle labels to the STEP face order.
- At 11 interior parameter values per shared edge, the reader compares the CAD edge to both underlying surfaces and compares the two surfaces to each other. **G0** requires a maximum gap of 0.001 mm or less. **G1** also requires a normal angle of 0.1° or less. **G2** additionally limits the change in normal curvature to 0.0001 mm⁻¹, using the operator norm of the difference of the two curvature forms in frames aligned to the seam. Each edge must reach its own target. These samples cannot certify behaviour between samples or at the endpoints.

## Reproduce the checks

After [installing the local converter](surface.md#optional-local-conversion-on-windows-x64), run the following from the repository root. The browser test needs Playwright, Chrome and the running app.

```powershell
.work/fea/Scripts/python.exe tools/surface/test_multi.py -v
node tools/test_multi_surface.cjs 5230 --convert
node tools/test_surface_repair.cjs 5230 --convert
node tools/test_surface.cjs 5230 --convert --live
```

The Python cases include a flat roof, different sampling, rotation, translation, reordered triangles, a closed plate and malformed inputs. The browser test checks STEP hashes, measured radii, face selection, seam inspection, mobile layout, live reconstruction, persisted rim pins and the open-shell solver guard. To replace the three synthetic study folders from their fixtures, run `.work/fea/Scripts/python.exe tools/surface/bake_multi.py`. Add `--shots` to the multi-surface browser test to refresh these screenshots.

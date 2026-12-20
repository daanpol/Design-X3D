# Recover editable CAD

Use [Recover CAD](http://127.0.0.1:5230/import.html) to try a small, measurable handoff from a STEP solid or mesh into a new parametric model and an optional PicoGK field.

## Run locally

Use the Windows x64 setup in the [README](../README.md). Install NumPy and SciPy in the Python environment used by the local server. FreeCAD 1.0.2 supplies a separate Python environment with Part, Mesh and MeshPart. Set `DX_PYTHON` and `DX_FREECAD_PYTHON` if needed. The default FreeCAD interpreter is `C:/Program Files/FreeCAD 1.0/bin/python.exe`. Run from the repository root.

```powershell
python -m pip install numpy scipy
dotnet restore --locked-mode
dotnet build -c Release
dotnet run -c Release --no-build
```

1. Open the example or drop one trusted file on the page. Mesh coordinates are millimetres. STEP units are handled by FreeCAD. The tolerance applies when importing.
2. Switch between **Source** and **Rebuilt R0** with the same camera. The display is centred in a fitted local frame. STEP, STL and FreeCAD exports retain the original world placement.
3. Choose **Profile**, select the central bore and enter 28 mm. **Apply & lock** creates a child revision. The **Fit** column always shows the original measurement. The change summary lists differences from R0. Compare **Source**, **Rebuilt R0** and the **Edited** revision. Downloads use the saved revision shown in the inspector. Use **Open unedited R0** to export the baseline.
4. Type 25 mm in the same field and choose **Try proposal**. The app reports the collision with the 28 mm lock. The entire proposal is withheld. Restore 28 mm and propose a different thickness instead. Successful proposals create revisions without adding locks.
5. Download the native FreeCAD document for editable blank, cylinders and cuts. The cutters follow changes to the blank height. The STEP export contains the final solid. Changing or reimporting a downloaded file creates a separate design without the original revision history.
6. Select **Create field** below the viewer to voxelise the saved revision. Check the change in volume and the sampled surface error, then compare the **Voxels** view with **Rebuilt**. The VDB, extracted STL and field report are downloadable. Bookmark the full URL to reopen the comparison.

These actions are local. Only load trusted files because the CAD readers run on the workstation. The app stores the original, its SHA-256 digest and generated artifacts under `out/geometry`. Revisions refer to their source and parent by folder ID. Keep those directories together. A local URL requires the same server and output files. No background cleanup runs.

## SolidCraft export

Select **Export SolidCraft .sc** on a saved revision. It uses the local SolidCraft CLI. Set `DX_SOLIDCRAFT` to the absolute path of `solidcraft-cli.exe` if it is outside Program Files and PATH. Other recovery features work without SolidCraft.

| Input | What opens in SolidCraft |
| --- | --- |
| Recovered disc or plate, from a mesh or STEP | A new feature tree with an editable blank, through-holes and the source placement. Change `Thickness`, `OuterDiameter` or `PlateWidth` and `PlateDepth`. Each bore has its own diameter and local coordinates, for example `Bore01`, `Bore01X` and `Bore01Y`. |
| One closed STEP solid outside the fitted families | An imported body with the original geometry. Try the [curved loft](http://127.0.0.1:5230/import.html?example=curved) to transfer a B-spline surface between two planar ends. This preserves the shape without inferring the original sketches, loft sections or constraints. |
| Unrecovered STL or PLY, open surfaces or multiple solids | Inspection only. No SolidCraft solid is offered. |

The app exports the saved revision into a separate directory. It reopens the .sc with SolidCraft, writes a fresh STEP and checks it against the reference in FreeCAD. Both shapes must be single valid closed solids. Relative volume and area discrepancies and the relative volume outside their intersection must each be at most 0.001%. The centres of mass must agree within 0.0001 mm. A failed transfer or inconclusive check blocks the download. The export report records these checks, parameter names and the source revision. These checks cover geometric agreement, not the original modelling history or manufacturing tolerances.

Design X3D retains the locks and reports them in the export. Parameters remain editable inside SolidCraft. Changes made to that independent document do not sync back automatically.

## Command line

Use a fresh destination for each operation. The same driver powers the browser and scripted workflows.

```powershell
python pipeline/geometry.py inspect wwwroot/flange.step --out out/flange --tolerance 0.08
'{"mode":"manual","changes":{"hole_01":28}}' | Set-Content -Encoding utf8 out/edit.json
python pipeline/geometry.py revise out/flange --edits out/edit.json --out out/wider
'{"mode":"propose","changes":{"hole_01":25,"height":11}}' | Set-Content -Encoding utf8 out/proposal.json
python pipeline/geometry.py revise out/wider --edits out/proposal.json --out out/candidate
python pipeline/geometry.py field out/wider --pitch 0.4 --out out/field
python pipeline/geometry.py solidcraft out/wider --out out/flange-sc
python pipeline/geometry.py inspect wwwroot/loft.step --out out/loft
python pipeline/geometry.py solidcraft out/loft --out out/loft-sc
```

Read the JSON `status` on stdout. A conflict returns the locked dimensions and the proposed changes without creating the candidate directory. An inspection-only report retains a preview and rejection reason. A successful SolidCraft export returns `status=solidcraft`, a `kind` of `parametric` or `imported`, and writes `model.sc` and `report.json`. Use the document only after a successful check. Invalid input or a failed operation exits nonzero. Locks apply to edits of the same revision lineage. External scripts should submit proposals. Manual mode represents an explicit designer decision. This policy is a workflow convention on a single-user workstation.

## What is measured

- The reader accepts STEP/STP, STL or triangulated PLY up to 128 MiB and 2.5 million preview triangles. Only a single closed solid is eligible. Point clouds, disconnected scans and assemblies cannot be rebuilt.
- Area-weighted face normals and principal directions suggest likely extrusion axes. Five transverse sections must have a consistent outer rectangle or circle and up to 64 circular through-holes. Bore correspondence is matched across slices. Resolved STEP geometry also needs matching parallel plane pairs and individual cylinder faces. Split faces, fillets, chamfers, slots and stepped bores can cause rejection.
- The model records a base point, a right-handed local frame, blank dimensions, hole IDs and centres. Editable fields cover the blank size and diameters. Hole centres stay fixed. Resizing cannot make holes overlap or break through an edge. A reconstruction is a new feature tree. Imported sketches, construction history, tolerances and design intent cannot be inferred reliably.
- The initial solid needs at most 1% relative volume disagreement and must meet the selected fit tolerance at source triangle vertices and centroids. Error is the absolute maximum of the signed blank boundary and hole constraints at each sample. It is a one-way approximation that can understate corner distances or miss unsampled details. This is not a certified maximum distance. The original measurements remain fixed on edited revisions. Every exported STEP is reopened to check validity, one solid, volume and centre of mass against the rebuild.
- The optional field is derived from the verified STEP tessellation. The preview budget is 12 million bounding grid cells with padding, at least four cells per editable dimension and a pitch of 0.01–10 mm. The report compares integrated triangle volume and sampled surface discrepancy with the selected CAD revision. Check narrow ligaments and gaps visually. Small features can merge or vanish. The field never replaces the source CAD or authorises a design change.

The fitter runs on CPU. The gauge search, FEA and topology pages are independent benchmarks. Imported geometry does not automatically acquire materials, boundary conditions, loads or manufacturing approval.

## Verification

Run `python -m unittest discover -s pipeline -v`. Native cases skip when their CAD tools are unavailable. SolidCraft tests reopen the saved model, change thickness and bore diameter, check a tilted plate recovered from STL and transfer both a fillet and a B-spline surface. To regenerate the synthetic flange, use the FreeCAD interpreter to run `pipeline/geometry_cad.py demo out/example.step` with an existing output directory.

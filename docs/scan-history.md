# Scan to CAD · v0.49

[Open Scan to CAD](http://127.0.0.1:5230/scan/) · [Surface Lab](http://127.0.0.1:5230/surface/)

Drop one binary STL in millimetres, up to 500,000 triangles, into either page. The **Reconstruct sample mount** button uses a synthetic part with four bolt holes and a large centre bore. Each conversion runs locally, copies its input into a new directory in `.work/surface` and leaves prior revisions intact. Keep this server on the loopback interface. Private local files persist on disk and anyone with access to the local workspace can read them.

![Recovered mount edge treatments](surface/scan-edges.png)

## Inspect and edit

- **Scan**, **Cleaned**, **CAD** and **Overlay** share the same camera. CAD displays a tessellation of the STEP after reimport. **Deviation** colours original vertices by distance to that surface.
- **Edges** shows fitted fillets in orange and equal-leg chamfers in teal. On an existing library model this view identifies small rounded and tapered faces that might be treatments. Their original modelling intent is unknown.
- **Inspect saddle** centres the view on curved fillets between intersecting cylinders. The radius is measured on the reopened STEP using circular cross sections. On library models these are geometric candidates. Check the original scan from multiple angles.
- The sidebar lists the detected edge groups first. Open a row, change a dimension and choose **Build revision**. The parent stays available through **Parent**. Unchanged dimensions come from the parent, including earlier manual edits. A failed operation leaves the previous result accessible.
- The two P95 figures are the 95th percentiles of point-to-triangle distances in opposite directions, measured at vertices and sampled face centroids. Original debris, occluded interiors and added surfaces can affect these distances. The metrics do not establish manufacturing tolerances.
- **FreeCAD** writes a native FCStd file with a Dimensions spreadsheet and dependent operations. **SolidCraft** writes a native parameter timeline for supported plates, cylindrical sections, holes and edge operations. When the native translation fails or does not apply, the worker tries importing STEP into a new SC file and labels the result *Imported solids*. Open cylindrical references have no SC export. STEP contains geometry only.

## Coverage and checks

The cleaner removes degenerate or duplicate triangles and small islands with at most 40 faces and less than 0.015% of the largest island's area. It preserves sharp creases and open boundaries. Smoothing displacement is limited to 0.1 mm or 0.06% of the largest coordinate span, whichever is smaller. It never fills missing surfaces.

For connected scans the fitter searches possible extrusion directions, looks for parallel material transitions and compares multiple sections per layer. It combines matching profiles and rebuilds additive stock and subtractive features. Corner and rim samples are tested against a tangent quarter-circle and a 45-degree bevel. Weak or ambiguous evidence can leave an edge sharp. Rim recognition currently checks the two exposed ends of the stack. Variable-radius blends, internal shoulder blends, arbitrary-angle chamfers, threads, undercuts and complex assemblies need manual review.

A barrel with a single narrower perpendicular boss can produce a six-parameter solid when all three circular end caps are visible. The fitter offsets both cylinders by a trial radius and checks the distance to the resulting path of the rolling ball across the measured joint. It requires samples around the joint and rejects weak evidence. FreeCAD and SolidCraft use a union followed by a saddle fillet. Edit **StemRootRadius** to change the blend. The detector assumes intersecting centre lines, full caps and a constant radius. Stepped castings, open pipes and multi-part valves still need individual reconstruction.

A capped, smooth single-contour body may instead produce an editable nine-section loft. Circular sections retain diameters. Noncircular star-shaped sections use periodic spline sketches. If no complete profile is found, the fitter looks for open cylindrical reference surfaces. These can overlap or bridge missing observations. If it finds no usable surfaces the cleaned mesh can still be taken into Surface Lab.

Each newly generated native document is saved and reopened. A small spreadsheet change must alter the resulting surface area and undo successfully. The worker reopens STEP separately. **Solid checked** requires one valid closed solid, consistent mesh topology on both sides, a volume difference below 1% and both P95 distances within 0.15% of the scan span, clamped to 0.04–0.45 mm. Both sampled maxima must be within twice that distance. **Review fit** flags cases that miss these thresholds. Edited revisions retain the distance report even when changes intentionally depart from the scan.

The SolidCraft CLI saves and reopens the SC file, exports another STEP and checks closed-body count, validity, centres of mass, areas and volumes in FreeCAD. These checks catch many conversion errors but cannot prove surface equivalence. If both routes fail, the SC download is withheld.

## Windows setup and tests

Use the [local setup](surface.md#optional-local-conversion-on-windows-x64) for the Python environment with NumPy, SciPy and VTK, and FreeCAD with its bundled Python. Meshsmith is optional for Scan to CAD. The app uses `DESIGNX3D_FEA_PYTHON`, `DESIGNX3D_FREECAD_PYTHON` and optional `DX_SOLIDCRAFT` for executable overrides. Run the server from the repository root with `dotnet run -c Release -- --port 5230`.

```powershell
.work/fea/Scripts/python.exe tools/surface/test_history.py -v
node tools/test_scan.cjs 5230
```

The Python suite generates independent rotated and noisy test meshes with FreeCAD. The browser test requires Playwright and Chrome. It drops a synthetic scan, checks edge groups and downloaded hashes, changes two dimensions, reloads and returns to the parent.

## Optional local library

For a previously reviewed assembly, register the original scan, its trusted FCStd and a STEP in scanner coordinates. Use your own files in this example.

```powershell
.work/fea/Scripts/python.exe tools/surface/scan_history.py source.stl model.FCStd aligned.step "Review notes and limitations"
```

Registration stores a local copy in `.work/scan-library` keyed by the exact source SHA-256. It never executes a supplied CAD file. Check that the supplied pair matches before registration. A library hit verifies file hashes and runs STEP readback, then offers the original history in FreeCAD. Disable **Reuse saved CAD** or click **Fit from scratch** to bypass the library. Files with different bytes are new scans. Optional `alignment.json` in the entry folder defines a 3×3 rotation and translation mapping view coordinates to scanner coordinates. This affects the browser display only.

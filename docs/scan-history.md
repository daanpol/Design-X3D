# Scan to CAD · v0.56

[Open Scan to CAD](http://127.0.0.1:5230/scan/) · [Surface Lab](http://127.0.0.1:5230/surface/)

Drop one binary STL in millimetres, up to 500,000 triangles, into either page. The **Reconstruct sample mount** button uses a synthetic part with four bolt holes and a large centre bore. Each conversion runs locally, copies its input into a new directory in `.work/surface` and leaves prior revisions intact. Keep this server on the loopback interface. Private local files persist on disk and anyone with access to the local workspace can read them.

![Recovered mount edge treatments](surface/scan-edges.png)

## Review a partial scan

Disable **Reuse saved CAD for identical scans** for a fresh recognition pass. When the solid and loft fitters cannot recover a complete part, **Features** shows supported patches on the cleaned mesh. No CAD is created until you choose **Build references**.

1. Click a coloured triangle or a row name. **Focus** moves the camera to the patch. **Isolate** hides other triangles. **Show all** restores the overview. The local URL remembers the selected patch.
2. Check the yellow guide against the measured triangles. Adjust a cylinder's diameter, length or arc, a plane's width, height or normal offset, or a saddle's radius. The live median gap compares the original fit with the proposed dimensions on the same triangle centres. **Original P95** describes the detected fit. **Reset fit** restores the automatic dimensions for the selected patch, including on a later revision.
3. Tick the references to include. Excluding either supporting cylinder also excludes its saddle. After enabling both, reselect the saddle if wanted. Click a grade to filter the list without changing the selection.
4. Choose **Build references**, then inspect **CAD** or **Overlay**. Each build creates a new local revision. The **Parent** link reopens the prior fit. Edits remain in the browser until built. FreeCAD keeps expressions and construction history. The STEP contains the selected open surfaces. Neither file includes inferred bores or a watertight assembly in this mode.

Coverage counts the area of all labelled triangles, including unchecked patches, once each. Slate grey marks unassigned scan area. Teal **High**, amber **Check** and red **Weak** indicate geometric support based on distance, coverage of the proposed surface and angular extent. These are heuristics. A good fit on a small patch cannot determine a part's purpose or the designer's nominal dimensions. Weak candidates start unchecked. A saddle always requires review.

The search reports up to 14 cylindrical patches, 10 planes, four saddle blends and six elbow surfaces per scan. A saddle needs two near-perpendicular, intersecting cylinder axes and evidence of a constant-radius transition. It uses a locally orthogonal frame and an observed angular sector. Gaps within that sector, fitted cylinders and planar rectangles can span unobserved areas. Compare the preview against the scan. Use Surface Lab for manual region selection if a patch is missing or has the wrong shape.

## Recognise and correct an elbow

For complex scans, **Features** looks for a continuous rounded outside surface between two straight cylinder ends. A reducing elbow can have different diameters at its two ends.

1. Click **Elbow 01** to focus the camera. The two linked cylinders turn cyan. The gold triangles carry the measured evidence. The wire guide shows the fitted curve and its cross sections.
2. Use **Show prior fits** and **Show bend** to compare the interpretations from the same camera. The comparison only changes the display. Untick the elbow to make its competing cylinder fits available again. Removing a support also excludes its bend.
3. Edit **Outside R** to change the radius along the outermost curve in the plane of the bend. **Mid offset** changes the middle cross-section radius relative to the smooth taper between the two ends. An offset of zero preserves the basic taper. The other two inputs change the diameters of the linked cylinder references. The median gap updates against the same sample of scanned triangle centres. Each original fit is reported separately.
4. **Reset fit** on an elbow restores its outside radius and offset. Diameter corrections belong to the cylinders. To revert one of them, select that cylinder and reset it. Orange text marks edited dimensions. Choose **Build references** or **Build new revision** to save. FreeCAD uses nine dimension-driven arc sections per elbow. STEP holds the reopened surface geometry.
5. For a missed or excluded bend, choose **Fit elbow** and pick the straight cylinders at either end on the scan or from their rows. If a cylinder is already selected, it counts as the first pick. Cyan highlights a likely mate when available. Choose **Try Cylinder …** or click a different leg. The local URL can reopen this selection. Selecting a known pair brings its existing elbow back, keeping manual dimensions. A new pair runs the fit on the cleaned scan and opens a review revision on success. Use **Parent** to return. A pair without supporting evidence leaves the draft unchanged.

The angular test accepts axes within 5° of perpendicular. The viewer reports the measured angle and the 90° used for modelling. The solver checks axis separation, diameter ratio, nearby ends, local surface normals, distance residuals and coverage across the bend. It can recognise up to six elbows automatically. Selecting a pair manually allows weaker cylinder hypotheses to be tested. The geometry checks still apply.

The fitted model covers a 136° strip across the convex side of the bend. It leaves the inside turn, wall thickness and internal passage unresolved. Straight and curved surfaces are independent references and can overlap near their ends. This mode does not produce a sealed flow domain. Coverage counts the union of the original labels and bend evidence once, regardless of the current selection.

## Separate a lever valve into solids

This experimental route recognises a family of lever valves with two opposed reducing elbows. It fits an exterior assembly to a connected scan. It cannot determine the physical part count or recover a hidden flow path from exterior measurements alone.

1. Choose **Recognise from scan** on an exact library hit, or clear **Reuse saved CAD** before dropping the STL.
2. In **Features**, check the barrel and stem cylinders, one saddle, two elbow fits, their supporting cylinders and the two long lever faces. Correct the measured fits as needed. Choose **Separate into solids**. This command appears for twin elbows with a saddle. The worker checks the diameters, leg directions, visible outlet lands, upper hardware, opposed faces and raised lever profile. If the evidence is insufficient, continue working on the parent revision.
3. Choose **Play steps**. **Segments** colours cleaned scan triangles by their nearest reconstructed surface. Drag **Exploded view** to pull the open patches apart. **Solids** replaces them with independently checked CAD bodies. Select a row or click a part, choose **Isolate**, then switch between **Segments**, **Solids** and **Support** at the same camera angle.
4. In **Support**, orange marks CAD triangle centres farther from the cleaned scan than the displayed threshold. This includes inferred end caps, areas missing from the scan and poor fits. Use **Section** with **Scan trace** for a cross section, **Overlay** for alignment and **Deviation** for distances from the original scan. **Edit fits** returns to the saved parent. Save a reference revision before separating if you need to revisit edited dimensions in the browser.

The worker uses the saddle frame and measured changes of section to propose a housing, two hex fittings, two elbow lofts, optional end adapters, a stem collar, a lever, a washer and a retaining head. It estimates flats from surface normals, finds casting stops and mounting lands where supported, and measures the lever from opposed planes and an inclined web. The FreeCAD history includes a rolling fillet where the stem intersects the barrel. Each elbow uses thirteen circular sections with a constrained outer ridge and an inferred inner turn.

The part layout is a hypothesis. The nominal interfaces have small modelling gaps to avoid coincident faces. Flow passages are filled. Internal joints, threads, markings and small radii remain unresolved. Use the results for exterior review. They do not establish functional clearance, pressure containment or manufacturing dimensions.

### Checks and exports

- A cleaned triangle is assigned by its centre to the nearest solid within 8.5% of the barrel radius, clamped to 0.15–3 mm. Grey triangles beyond the threshold appear only in the assembled scan. Coverage is area weighted. It measures proximity and cannot verify joint ownership. The worker requires at least 80% coverage and twelve matched scan triangles per component.
- The worker reopens the native history and assembly STEP, matches centroids and volumes, checks for solid interference, then reopens every individual STEP. It requires one valid closed solid per part. Each STL must be connected and oriented with two opposite uses per edge, no degenerate triangles and signed volume within 0.5% of the STEP solid.
- **FreeCAD** retains grouped construction features, **STEP** contains the assembly, and **SolidCraft**, when available, imports the solids. **Parts ZIP** contains one STEP and one STL per component and a JSON manifest with checksums and fit statistics. **Part STL** downloads just the selected solid. All exports stay in the original scanner coordinates. The local revision directory also contains `parts/`, `parts.zip` and the fitted `assembly.json` profile.
- Use `view=segments`, `view=parts` or `view=support` with the case URL. The viewer remembers `spread` (0–100), `part` (one-based) and `solo=1`. Append `&play=1` to replay the split on opening.

## Fit separate closed shells

A scan containing 2–32 separate closed shells can enter **Solids** directly. Each must support an independent section fit. This path handles prismatic parts, stepped round bodies and holes. The worker sorts by descending measured volume, fits each shell in scanner coordinates, builds one FreeCAD tree with a dimension sheet per component and verifies the native, STEP and mesh outputs. It checks distances in both directions separately for every shell and requires agreement in volume within 1%. A failed shell returns the scan to the existing reference or cleanup workflow. This method cannot separate touching, fused or partly missing shells by itself.

Pick a component. The review describes possible shaft and bore pairs using the fitted diameters, overlap and apparent radial clearance. These are geometric suggestions. The exploded view withdraws matched stepped bodies toward their shoulders. Verify the true interfaces before assigning loads. See [the two noisy examples](scan-redesign.md#frozen-tests-and-current-evidence).

## Edit individual solids

Try it on the **Reconstruct sample mount** example. Choose **Open in component workshop**, then **Edit solids**. For an existing assembly open **Solids** and select a component first. The workshop accepts checked single bodies and reconstructed assemblies. Open references and raw triangle patches still need a solid reconstruction.

| Tool | What to do | What the build checks |
| --- | --- | --- |
| Split | Choose X, Y or Z and slide the plane, or enter its offset in mm. **Two picks** defines a line across the part in the current view. The plane extends along the view direction. | Each side must remain a single closed solid larger than 0.5% of the original. The gap must remove less than 2% of its volume. |
| Join | Choose the second component by clicking the model or using **Join with**. | The closest opposed flat faces must overlap. The bridge fills the shared area on one plane, including disconnected patches around holes. The added volume must match area × gap. |
| Bore | Choose an axis, both centre coordinates and a diameter in mm. Or choose **Two picks**, click the entry, orbit and click the exit. | A single interval of material along the axis, sampled supporting rings, a cylindrical wall and an unobstructed probe through the reopened part STEP. |

The shaded preview marks the proposed edit. **Build and verify** creates a child revision, reopens the CAD and repeats the part, interference and scan coverage checks. Compare the parent and result using **Edit history**, **Section** and **Support**. The first workshop revision of a single part uses an imported STEP base. Follow **Parent revision** back to change its original parametric features. Assembly edits preserve the existing FreeCAD construction. SolidCraft receives the edited geometry as imported solids.

The sample mount has a central hole. Split along X at 0 mm, then join the halves. This tests that both sides of the hole reconnect. The split uses a small modelling clearance of 0.0016 × the reference radius. The reference is the barrel radius for the fitted valve or one eighth of the largest original scan span for a single body. The joining distance is capped at 1.05 times that clearance or 0.25 mm, whichever is smaller. A join can change the profile inside this gap. Return to the parent for the exact prior geometry.

Use `&view=parts&part=1&edit=split` on a component case URL to open the editor directly. Other values are `merge` and `bore`. Coordinates use the fitted frame and exports stay in scanner coordinates. Each branch allows up to 32 operations and 32 parts. The fit report records the commands, parent revisions and volume changes under `history.operations`.

A bore only modifies the selected part. The wall check samples nine rings at 24 points each. A small side opening between samples can be missed. The tool cannot infer unseen flow paths, guarantee wall thickness or establish a connected passage through the whole assembly.

## Redesign a reconstructed part

1. On a checked single solid choose **Redesign this solid**. Save pending dimension changes first. In an assembly pick a component and choose **Redesign this component**. Explode, rotation, isolation and colour settings have no effect on the input bytes.
2. Check the revision link, scanner XYZ dimensions and STEP volume in Structural studio. The second set of dimensions is the discretised voxel grid. Restrict each job to one solid. An assembly URL requires a one-based component number. The form is `/structure.html?scan=REVISION&part=2`. Omit `part` for a single-body reconstruction outside the component workshop.
3. Review the interface list. A manual bore protects a cylindrical region. A split face protects its coplanar grid layer. Internal faces of rejoined halves are removed from the list. An inherited bore across a join cannot automatically cut through the newly joined body. Review the joined area manually. Inferred candidates can be toggled. Arbitrary CAD details such as an edited fillet do not yet map to exact structural locks.
4. Fixed and loaded faces both start on **Brush only**. Paint patches with **Fix** and **Load**, or select appropriate end faces. Enter the actual material, direction and load. Confirm the settings. Missing or overlapping supports and loads disable generation and workspace transfer. A changed input requires a new review.
5. **Open in workspace** saves the checked input, source metadata, marks and features to the local browser project. Choose **Open scan** to inspect the exact parent and **Input STL** to retrieve the geometry. The project report includes local identifiers and design data. Keep it private.

For a plain rectangular solid use **Lock both ends** to reserve two full pads along its longest fitted axis. The depth is a user input. The grid conservatively protects intersecting cells. The workspace also checks the physical pad volume against the requested mass target before solving. For separate fitted shells, inspect the bore list and proposed mates. Actual contact, preload and load direction still need a design brief.

The handoff keeps the original scanner coordinates. It does not certify the physical load case, interface accuracy after smoothing, or final assembly fit. See the [v0.60 goals](scan-redesign.md).

## Inspect a hollow tee

[Open the synthetic tee](http://127.0.0.1:5230/scan/?sample=tee) and choose **Reconstruct hollow tee**. The input is a rotated STL with a 52 mm barrel, 31 mm branch and R3.6 saddle. The app reads the same STL as a dropped file. Its dimensions come from the triangles.

![Section through the tee with bore diameters and nominal wall dimensions](surface/tee-section.png)

1. Choose **Section** on any closed CAD result. Pick X, Y or Z and drag the slider. **Flip** reverses the cut and turns the camera. **Centre** returns to the origin on aligned models when the axis crosses zero, or to the middle of the model on that axis. Position is in display coordinates. Exported geometry stays intact.
2. Choose **Scan trace** to intersect the original triangles with the same plane. Cyan lines show what the scanner saw, including gaps. Orange hatching shows cut material on the tessellated STEP. The GPU clips and hatches the model, while the browser computes the scan contour on the CPU. The local URL saves the section settings.
3. In **Passages**, change the barrel bore from 38 to 36 mm and the branch bore from 21.6 to 24 mm. Choose **Build revision**. The revised walls at the openings are 8 and 3.5 mm. These radial thicknesses describe the ports only. Compare the section with the original trace and click **Parent** to return to the first result.

## Inspect and edit

- **Scan**, **Cleaned**, **CAD** and **Overlay** share the same camera. CAD displays a tessellation of the STEP after reimport. **Deviation** colours original vertices by distance to that surface.
- **Edges** shows fitted fillets in orange and equal-leg chamfers in teal. On an existing library model this view identifies small rounded and tapered faces that might be treatments. Their original modelling intent is unknown.
- **Inspect saddle** centres the view on curved fillets between intersecting cylinders. The radius is measured on the reopened STEP using circular cross sections. On library models these are geometric candidates. Check the original scan from multiple angles.
- The sidebar lists the detected edge groups first. Open a row, change a dimension and choose **Build revision**. The parent stays available through **Parent**. Unchanged dimensions come from the parent, including earlier manual edits. A failed operation leaves the previous result accessible.
- The two P95 figures are the 95th percentiles of point-to-triangle distances in opposite directions, measured at vertices and sampled face centroids. Original debris, occluded interiors and added surfaces can affect these distances. The metrics do not establish manufacturing tolerances.
- **FreeCAD** writes a native FCStd file with a Dimensions spreadsheet and dependent operations. **SolidCraft** writes a native parameter timeline for supported plates, cylindrical sections, holes and edge operations. When the native translation fails or does not apply, the worker tries importing STEP into a new SC file and labels the result *Imported solids*. Open surface references have no SC export. STEP contains geometry only.

## Coverage and checks

The cleaner removes degenerate or duplicate triangles and small islands with at most 40 faces and less than 0.015% of the largest island's area. It preserves sharp creases and open boundaries. Smoothing displacement is limited to 0.1 mm or 0.06% of the largest coordinate span, whichever is smaller. It never fills missing surfaces.

For connected scans the fitter searches possible extrusion directions, looks for parallel material transitions and compares multiple sections per layer. It combines matching profiles and rebuilds additive stock and subtractive features. Corner and rim samples are tested against a tangent quarter-circle and a 45-degree bevel. Weak or ambiguous evidence can leave an edge sharp. Rim recognition currently checks the two exposed ends of the stack. Variable-radius blends, internal shoulder blends, arbitrary-angle chamfers, threads, undercuts and complex assemblies need manual review.

A barrel with one narrower perpendicular boss can yield six exterior parameters plus the diameters of up to two passages. The fitter offsets both cylinders by a trial radius and checks the distance to the resulting path of the rolling ball across the measured joint. It requires samples around the joint and rejects weak evidence. FreeCAD and SolidCraft use a union followed by a saddle fillet. Edit **StemRootRadius** to change the blend. The detector assumes intersecting centre lines, complete circular end faces (solid disks or annuli) and a constant radius. Stepped castings, missing rims, poorly observed interiors and multi-part valves still need individual reconstruction.

For hollow parts, both barrel rims must agree. Independent cuts through the port walls must match the measured inner and outer circles. The detector checks the scan for centre-line obstructions and requires samples around the inside junction before treating a branch as connected. A blind branch, an internal baffle or an incomplete scan can lead to a partial result. The branch bore must be smaller than the barrel bore. The fitter supports a solid boss on a hollow barrel too.

The two CAD back ends cut the passages after filleting the outside. On each STEP readback, the worker intersects the solid with cylindrical probes inset by up to 0.001 mm and checks for material on either side of the nominal bore wall at each opening. This checks model geometry only. It cannot certify physical wall thickness, pressure capacity or flow performance.

A capped, smooth single-contour body may instead produce an editable nine-section loft. Circular sections retain diameters. Noncircular star-shaped sections use periodic spline sketches. If no complete profile is found, the fitter looks for cylindrical, planar and saddle reference surfaces. These can overlap or bridge missing observations. If it finds no usable surfaces the cleaned mesh can still be taken into Surface Lab.

Each newly generated native document is saved and reopened. A small spreadsheet change must alter the resulting surface area and undo successfully. The worker reopens STEP separately. **Solid checked** requires one valid closed solid, consistent mesh topology on both sides, a volume difference below 1% and both P95 distances within 0.15% of the scan span, clamped to 0.04–0.45 mm. Both sampled maxima must be within twice that distance. **Review fit** flags cases that miss these thresholds. Edited revisions retain the distance report even when changes intentionally depart from the scan.

The SolidCraft CLI saves and reopens the SC file, exports another STEP and checks closed-body count, validity, centres of mass, areas and volumes in FreeCAD. These checks catch many conversion errors but cannot prove surface equivalence. If both routes fail, the SC download is withheld.

## Windows setup and tests

Use the [local setup](surface.md#optional-local-conversion-on-windows-x64) for the Python environment with NumPy, SciPy and VTK, and FreeCAD with its bundled Python. Meshsmith is optional for Scan to CAD. The app uses `DESIGNX3D_FEA_PYTHON`, `DESIGNX3D_FREECAD_PYTHON` and optional `DX_SOLIDCRAFT` for executable overrides. Run the server from the repository root with `dotnet run -c Release -- --port 5230`.

```powershell
.work/fea/Scripts/python.exe tools/surface/test_history.py -v
.work/fea/Scripts/python.exe tools/surface/test_components.py -v
.work/fea/Scripts/python.exe tools/surface/test_component_edit.py -v
node tools/test_component_edit.cjs 5230
node --test tools/test_scan_source.mjs
node tools/test_scan_handoff.cjs 5230
node tools/test_scan.cjs 5230
node tools/test_sections.cjs 5230
node tools/test_review.cjs 5230
```

Run the suites in sequence because the local server accepts one conversion at a time. The Python suite generates independent rotated and noisy test meshes with FreeCAD. The section tests exercise all three axes, the scan trace, mobile layout, resizing the bores and reopening the original revision. The browser tests require Playwright and Chrome. The feature review test creates a rotated open scan and a reducing elbow. It checks pairing, editing, export, reload and reset. The Python suite also checks a constant-diameter bend and two cylinders separated by an empty gap. The mount test drops a synthetic scan, checks edge groups and downloaded hashes, changes two dimensions, reloads and returns to the parent.

The component editing suites test split, join and bore on rotated CAD, rejected edits, multiple contact patches and navigating the history in Chrome. The component suite builds a rotated synthetic assembly, checks the archive and rejects a deliberately opened mesh. To check a completed local assembly in Chrome, run `node tools/test_components.cjs 5230 REVISION` with the case ID from its URL. The test checks replay, isolation, reload, downloads, section and return to the parent.

## Optional local library

For a previously reviewed assembly, register the original scan, its trusted FCStd and a STEP in scanner coordinates. Use your own files in this example.

```powershell
.work/fea/Scripts/python.exe tools/surface/scan_history.py source.stl model.FCStd aligned.step "Review notes and limitations"
```

Registration stores a local copy in `.work/scan-library` keyed by the exact source SHA-256. It never executes a supplied CAD file. Check that the supplied pair matches before registration. A library hit verifies file hashes and runs STEP readback, then offers the original history in FreeCAD. Disable **Reuse saved CAD** or click **Recognise from scan** to bypass the library. Files with different bytes are new scans. Optional `alignment.json` in the entry folder defines a 3×3 rotation and translation mapping view coordinates to scanner coordinates. This affects the browser display only.

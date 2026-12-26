# Surface Lab · Scan repair in v0.46

[Open the synthetic panel](http://127.0.0.1:5230/surface/?case=panel) · [Surface Lab setup and solver limits](surface.md)

This example has four round ports and two missing regions in a curved sheet. The viewer separates likely scan gaps, uncertain openings, protected rims and complex regions. A suggestion describes the measured geometry. It cannot determine the designer's intent.

![One approved patch in green and one selected proposal in orange](surface/repair.png)

## Review a mesh

1. Choose **Import STL**, select a binary file in millimetres and click **Review STL in this browser**. This path reads and patches the file in the tab without sending it to the converter. You can also choose **Repair** on a previously reconstructed mesh with edge faults. Any applied cage edits become the starting draft. Original STL always downloads the original input.
2. Select a row or click near a highlighted edge. **Focus** moves the camera to the selected opening. Press **F** to see the whole part. If there are multiple likely gaps, **Check all likely gaps** tests their individual geometry without approving them. Rejected proposals move to manual review.
3. Switch between the starting surface, **Preview patch** and **Approved**. Green material is approved. Orange material previews the current proposal. Use **Approve patch**, **Keep open** or **Undo decision**. Rims with pins, likely round openings, panel edges and complex groups cannot be patched automatically.
4. **Export STL** appends only approved patches. It verifies the edge count and vertex order after reading the bytes back. **Save report** records the source hash, decisions, group vertex indices, checks and output hashes. Decisions are held in this tab and revisited when switching studies. A new draft or changes to its pin mask require review again. Download the files before closing the tab.
5. To fit CAD, install the optional [local converter](surface.md#optional-local-conversion-on-windows-x64). Choose a method and tolerance, then **Reconstruct and check**. This creates a separate local job. **Open checked revision** is available only after the fit passes. Protected vertices and all reviewed rim vertices, including the edges of approved patches, remain pinned when that job is reopened.

![Close inspection of a curved patch before approval](surface/patch.png)

## How the geometry is handled

The boundary graph uses exact shared STL coordinates and directed triangle edges. Branching boundaries stay together for manual review. Local orientation, projected shape, circle fit, repeated diameters, scale, depth, corner count and existing locks guide the classification. An intentional opening can resemble a missing patch. Check the original scan and drawings before approving changes.

A proposed patch follows the opposite winding of the existing boundary. The algorithm triangulates the projected loop, improves the internal diagonals, refines the interior and estimates new heights from a local quadratic fit with a correction from the measured rim. Boundary coordinates remain unchanged. Degenerate triangles, steep folds, crossing surfaces and unexpected incidence can block export. Other unresolved regions remain open. No automatic thickness is added.

### Reconstruction methods

To extract only part of a scan, open [Segment](segmentation.md). Open the checked repair first if you want to include approved patches.

| Method | Intended use | Limits |
| --- | --- | --- |
| Trimmed panel | Single curved sheet with one perimeter and simple openings | Needs a single height field without folds. At most 4,096 total rim edges. Returns a trimmed CAD surface without a separate editable quad cage. |
| [Multi-surface](multi-surface.md) | Connected precision meshes combining planes, round bends, bores and smooth bands | Freeform bands need two parallel straight seams. Inspect each join on the reopened STEP. |
| Freeform | General smooth shapes with a fitted control cage | The fit may bridge an opening. The checks can reject the result. |
| Prismatic | Parts with machined planes and cylinders | Review the inferred mechanical features and their dimensions. |
| Preserve facets | One connected closed solid or open shell with at most 20,000 triangles | Preserves planar facets and can create a large file. |

The panel method finds a local frame from the oriented area and principal in-plane axes. It fits a 13 × 13 cubic B-spline control net using up to 20,000 regular samples plus all rim vertices with additional weight. Each measured loop becomes a trim in the surface's parameter space. Ports retain their measured outlines. A round classification does not establish a nominal dimension or turn that outline into an analytic bore.

FreeCAD exports and reopens the STEP. The browser checks source identity, protected vertex drift, maximum sampled surface distances in both directions, boundary group and branch counts, and sampled edge-to-edge distances in both directions. Boundary tests use endpoints and midpoints. If the boundary comparison would exceed 25 million segment pairs, the result is withheld. Closed repairs require one valid solid with no edge faults. Open sheets stay in inspection mode. These samples do not certify manufacturing accuracy, watertightness in every case, or structural performance.

![Independent STEP inspection of the trimmed panel](surface/panel-step.png)

## Reproduction results

The synthetic source contains 9,466 triangles and 506 open edges across seven groups. Two approvals added 346 triangles and left 424 open edges belonging to the four ports and outside rim. The maximum vertical error at patch vertices against the analytic test surface was 0.0662 mm or less. All original triangle records matched byte for byte.

| Trial | Independent readback | Decision at 0.1 mm |
| --- | --- | --- |
| Unconstrained freeform, target 1,200 quads | Three boundary groups remained. A sampled edge was over 45 mm from the nearest reopened boundary. | Withheld |
| Trimmed panel | One valid smooth face, five groups, 0.029 mm protected-point drift and less than 0.073 mm maximum sampled surface error | Accepted as an open sheet |
| Faceted panel | 9,812 faces and five boundary groups | Accepted as an open sheet |
| Manufacturing test with an artificial gap in a bearing housing | One solid, seven cylinders and less than 0.015 mm maximum sampled error | Accepted as a solid |

The browser test also checks rejection at 0.001 mm, pin restoration after reload, undo, STL and STEP downloads, the open-sheet solver block and a narrow viewport. The browser test requires Chrome and Playwright. The live path uses the local CAD converter. Run from the repository root with the app on port 5230.

```powershell
node tools/repair_fixture.mjs
node tools/test_surface_repair.cjs 5230 --unit
node tools/test_surface_repair.cjs 5230 --convert --shots
node tools/test_surface.cjs 5230 --convert --live
```

The fixture generator uses only the analytic example in the repository. Local conversion jobs, including unsuccessful attempts, remain under the ignored `.work/surface` directory. Keep their local URLs private.

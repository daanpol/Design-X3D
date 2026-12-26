# Paint a region and fit a CAD sheet · Design X3D v0.48

[Open the vented bonnet](http://127.0.0.1:5230/surface/?case=hood) · [Try a different mesh](http://127.0.0.1:5230/surface/?case=cover&view=segment) · [Converter setup](surface.md#optional-local-conversion-on-windows-x64)

Start the app from the repository root with `dotnet run --project DesignX3D.csproj -c Release -- --port 5230`. Painting, growth, undo, plan files and selected STL export run in the browser. STEP fitting needs the local converter. No simulation is needed to inspect a selected sheet.

## Try it in three minutes

1. Open **Vented bonnet**. Click **Back to seeds** to see the four original brush marks and the orange centre cut. The synthetic input includes a curved skin, two vents with return lips, a folded perimeter and separate vanes.
2. Choose **Grow regions**. Select **A**, then **Isolate** to see the exact triangles around the vent. **Show all** restores the rest of the mesh.
3. Set the tolerance to **0.1 mm** and click **Fit and verify STEP**. The bright green patch is the tessellation of the STEP file reopened in FreeCAD. **Show input** returns to the labelled triangles. **Deviation** colours original vertices by distance to the reopened surface.
4. Choose **B** and fit again. Both passed sheets are visible together. Review **Rim separation** along the centre cut. Each sheet downloads separately. **Inspect ↗** opens the selected sheet as a local revision with its protected points. Choose the parent study in the selector to return to the marks in this tab.
5. For a failure case, change the tolerance to **0.01 mm** and refit **A**. Its measured error exceeds the new target. You can still inspect the deviation map. The Segment panel withholds the STEP download and promotion controls.

![A few marks and an edge path on the bonnet](surface/paint-seeds.png)

![Grown labels on the synthetic mesh](surface/paint-regions.png)

## Work on a scan

Use **Import STL → Review STL in this browser → Segment**. Choose a binary STL in mm with at most 500,000 triangles. You can also switch to Segment on a working draft. Segmentation uses the draft including applied cage edits. For repaired geometry, open the checked repair revision or export and reopen the approved repair STL first.

- **Paint** places a seed in the chosen colour. Brush radius is in mesh millimetres. A zero radius marks the hit triangle. Paint cannot overwrite an existing seed of another colour. **Erase** removes marks. In the grown view, nearby seeds may reclaim the erased area.
- **Cut** takes two clicks. It snaps each endpoint to a vertex, preferring nearby open rims, and traces a shortest path along interior mesh edges. Multiple cuts can meet. End a dividing cut at an existing barrier or a rim. Press **Escape** to cancel an unfinished cut and orbit.
- **Grow regions** expands all four colours from their marks. Reduce **Stop at bends over** to avoid spilling over a crease. Increase it to cross more local changes in surface normal. For a local patch on a rounded part, you can fit the painted triangles directly.
- **Undo** and **Redo** treat a brush stroke as one action. **Clear all** resets the marks and cuts and is undoable. **Example marks** restores the demonstration on the bonnet.
- **Region STL** exports just the active selection. **Save plan** records labelled triangle runs, cuts, active colour, angle and growth state. **Load plan** checks the hash of the exact working STL, including triangle order. Plans need the matching mesh and contain no CAD data. Save before closing the tab. Keep plans and local revision URLs private.

## What the numbers mean

| Synthetic bonnet | Triangles | Pinned vertices | Max STL → STEP | Max STEP → STL | Max rim drift |
| --- | ---: | ---: | ---: | ---: | ---: |
| Region A | 16,824 | 552 | 0.0682 mm | 0.0571 mm | 0.0303 mm |
| Region B | 16,824 | 552 | 0.0713 mm | 0.0640 mm | 0.0301 mm |

Both results contain one open B-spline face with the original outer rim and a vent opening. On the 120 shared input edges, maximum sampled separation was **0.0134 mm**. This compares the two closest points on the fitted rims at each original endpoint and midpoint. The comparison is diagnostic. Each sheet has its own acceptance test. These are separate surfaces without sewing, tangent constraints or a watertight solid. For connected precision meshes with supported features, see [automatic multi-surface reconstruction](multi-surface.md).

![Two fitted sheets shown together with rim separation](surface/paint-checked.png)

Surface distances include vertices and sampled triangle centres in both directions. The colour map displays source vertices only. Rim distances also use endpoints and midpoints. These checks use the tessellation of the reopened STEP and cannot certify a global maximum or manufacturing accuracy. Changing the selection, its constraints or tolerance invalidates the displayed checks.

![Deviation of the selected source vertices from the reopened surface](surface/paint-deviation.png)

## Implementation and limits

[Segmentation](../wwwroot/surface/segment.mjs) builds an edge adjacency table. A triangle can reach another only through an oppositely wound pair of faces. Open edges, crowded edges, user cuts and excessive local bend angles stop propagation. Each stroke starts at the frontmost triangle hit by the ray. Multi-source Dijkstra growth uses centroid distances weighted by the change in surface normal. Painted seeds remain fixed. A cut has to lie on the selected boundary or outside the selected patch. A colour wrapping around both sides of a marked edge fails preflight.

The browser extracts selected triangle records in source order. It remaps existing locks and every trim vertex to the local vertex order. Only the patch and its pin mask go to the local converter. [Fitting](../tools/surface/panel.py) uses a 13 × 13 cubic B-spline height field in a local frame. The weighted fit penalises slope changes and mixed derivatives, which stabilises the surface near openings. Pins receive extra weight during fitting. They must pass the requested drift tolerance on readback. The input stays intact.

Fit one connected, consistently wound sheet at a time. Each needs a simple outer boundary and optional simple inner loops, no overhang in the fitted frame, up to 4,096 total rim edges and up to 40,000 protected points. Try a smaller region if it turns through a large angle. Triangle masks can preserve jagged trims. This tool cannot infer unmeasured geometry or turn an open sheet into a solid for FEA.

## Repeat the checks

From the repository root, use the converter environment for the Python tests and Playwright with Chrome for the browser test. The browser test requires the running app. Omit `--convert` for the browser-only path. Add `--shots` to refresh the synthetic screenshots.

```powershell
node --test tools/test_segment_geometry.mjs
.work/fea/Scripts/python.exe tools/surface/test_guided.py -v
node tools/test_segment.cjs 5230 --convert
```

[The fixture generator](../tools/surface/hood_fixture.py) recreates the unlabelled STL with deterministic perturbations. The example uses four synthetic marks and two cut endpoints. The same brush, path and growth algorithms run on a manually marked mesh.

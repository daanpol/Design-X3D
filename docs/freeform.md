# Freeform studio

Start the [local app](../README.md#start-the-workspace) and open the [canopy](http://127.0.0.1:5230/cage.html), [swept panel](http://127.0.0.1:5230/cage.html?example=wing) or [twisted panel](http://127.0.0.1:5230/cage.html?example=saddle). The examples are synthetic grids for testing reconstruction. They have no aerodynamic or structural validation.

## Try a fit

1. **Source** shows the original mesh. **Cage** starts with up to 7 × 5 controls. Orbit by dragging the background, scroll to zoom and double-click to fit the view.
2. Drag a control or type its position in millimetres. Choose the view plane or an axis for dragging. An edit automatically pins that control. A square marks a pin. You can move it by hand or clear its pin. Neighbouring controls still affect the surrounding surface.
3. **Subdivide** inserts knots at every span midpoint. The geometry stays the same to floating-point precision. Each new control influenced by a pin inherits that pin. The limit is 19 controls along either direction.
4. **Refit to source** solves for unpinned controls only. Increasing smoothing penalises second differences of the cage along both axes. It can trade a larger error for less variation. Use undo and redo to compare.
5. **Deviation** shows the Euclidean distance in millimetres between corresponding points at equal grid parameters. The legend rescales to the current peak. These measurements depend on source sampling and describe the sampled grid only. **Zebra** uses reflected stripes to reveal changes in slope. Orbit to check the reflection from several angles.

| Canopy fit at default smoothing | Controls | RMS (mm) | Peak (mm) |
| --- | ---: | ---: | ---: |
| Initial | 35 | 0.38615 | 1.08908 |
| Subdivide once, before refit | 77 | 0.38615 | 1.08908 |
| First refit | 77 | 0.01299 | 0.03686 |
| Second subdivision and refit | 209 | 0.00242 | 0.00828 |

| Original fit deviation | Reflected stripes |
| --- | --- |
| ![Sampled deviation](deviation.png) | ![Zebra inspection](zebra.png) |

## Input and output

- Import one open rectangular grid of OBJ quads in mm, 4–161 vertices per direction, up to 4 MiB. The importer infers rows from edge connectivity and uses the first corner face to orient the grid. Face winding sets the initial extrusion direction. Triangles, holes, seams, extraordinary interior vertices, closed shells and multiple patches require preprocessing.
- The fitted surface uses clamped uniform bicubic B-splines with unit weights. This is structured spline subdivision. Arbitrary Catmull–Clark cages and automatic scan segmentation are outside this version.
- **Editable JSON** contains both the original samples and the control net, pins, smoothing, unit direction and extrusion depth. Importing JSON starts a separate family. **Cage OBJ**, **Surface OBJ** and **Source OBJ** contain the control net, an 81 × 49 sampled skin and the input grid respectively. Reimporting an OBJ starts a new fit. Use JSON for lossless editing.
- **Save & verify STEP** requires Python, NumPy, SciPy and FreeCAD. It extrudes the fitted skin in a fixed direction, opposite the initial corner normal. Depth is measured along that axis. Normal wall thickness varies with slope. A folded surface can be viewed but may fail solid export.
- Save produces a new local URL. Keep that URL to reopen a revision or use its previous-cage link. Later edits hide the old downloads until saved or undone. The inspector's **Source** is now that revision's generated STEP solid. Use **Edit Freeform** to return to the original mesh and cage.
- **Voxels & SolidCraft** opens the inspector for the saved solid. Select **Voxels** to generate or reopen a PicoGK field. The initial pitch starts at 0.6 mm and increases in 0.05 mm steps for the 12 million padded cell budget. Verify feature resolution before further use. SolidCraft receives a checked imported body. Keep the cage JSON to preserve editability.
- **Study in Aero** opens a [fixed-lift study](aero.md) for a compatible wing. Use the tapered wing example to try it. Freeform keeps your saved base when you create a new variation.

## Implementation and checks

The WebGL 2 viewport draws a tessellation. The in-browser fit uses CPU least squares with the pinned columns eliminated. The local server receives a numeric document on save. It independently evaluates the cage at source samples in SciPy, checks the projected Jacobian on a 129 × 129 grid and integrates the projected area on each knot cell. Sampling can miss narrow folds.

FreeCAD writes a six-face solid and checks validity, closure, placement and volume on reopening. The checker separately integrates outward flux over the six reopened spline faces using five Gauss points per parameter per knot cell. The result must agree with projected area times extrusion depth within a relative tolerance of 1e-7. The report retains the CAD kernel's own approximate volume as a separate diagnostic. SolidCraft also checks its own STEP round trip against the selected solid before offering a download.

The CLI accepts the same exported JSON. Use a fresh output directory for each job and add `--parent out/panel` on a later save of the same source. Only the local editor stores pins and applies the refit policy. The save endpoint accepts explicit manual changes.

```sh
python pipeline/geometry.py panel panel.json --out out/panel
python pipeline/geometry.py solidcraft out/panel --out out/panel-sc
python pipeline/geometry.py field out/panel --pitch 0.6 --out out/panel-vox
node tools/test_surface.mjs
python -m unittest discover -s pipeline -p test_panel.py
```

With a Release server running on port 5231, Playwright and Chrome installed, and SolidCraft CLI available, run `node tools/test_freeform.cjs 5231`. The browser test creates fresh revisions and derivatives.

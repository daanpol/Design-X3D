# Sculpt and subdivision wrap

After **Keep wrap**, try [FEA shape optimisation](cage-optimisation.md) to improve the cage under the same load cases.

Start Design X3D and open the [arm study](http://127.0.0.1:5230/studio.html?wrap=1) in a WebGPU browser. The first visit generates the arm, fits a cage and runs two load cases. The original is on the left. Both views rotate together.

![The generated arm and the wrapped arm with the mounting surfaces restored](wrap.png)

## Fit a slightly fuller surface

1. Select a checked solid in the current study and choose **Subdivision**. If the study starts from voxels, first choose **Build & verify solid**. For local changes, sculpt before wrapping.
2. Switch between **Quad cage** and **Subdivision surface**. Check thin ribs and the openings between them. The OBJ download contains the control points and quads in millimetres.
3. Adjust **Resolution** along the longest axis, **Relax passes** and **Outset mm**, then choose **Fit cage**. Try 60, 22 and 0.50 mm on the arm. More relaxation can simplify small features. A positive outset moves the relaxed vertices along their normals. It can offset some shrinkage and add material, but local thickness can still decrease. Narrow slots may close.
4. Choose **Verify solid**. PicoGK blends back the original protected regions, bore geometry and hand locks, reapplies cuts and extracts a fresh solid. The workspace rechecks the exported shape on an aligned FEA grid. Inspect **Verified comparison** before keeping anything.
5. **Keep wrap** adds a separate result and retains the parent. **Cancel** discards the draft. Select the kept result to download its STL, review the stress or motion field, or export the design report. Keeping an experiment and accepting it for handoff are separate decisions. To change the cage settings later, return to its unwrapped parent.

![Shared quad control mesh before the engineering interfaces are restored](quad-cage.png)

The fitter samples the selected triangle mesh on a separate grid, filters the occupancy, extracts a connected quad boundary, relaxes shared vertices and applies two Catmull–Clark steps. The initial fit checks for crossings between non-neighbouring faces on both meshes. If it detects a fold it retries with half the outset and 14, 8 or 4 passes. The controls show the values actually used. Manual fits respect the entered settings. Reduce the outset or relaxation if a fit fails. The current limits are 17,000 control quads and an outset of 60% of the cage pitch. These checks cannot guarantee detection of every self-contact or preservation of every opening.

## Guide material by hand

Open [Sculpt](http://127.0.0.1:5230/studio.html?sculpt=1) or choose **Sculpt** on a checked, unwrapped solid. The two demo links share a project in this browser. Drag on the surface to paint. Shift-drag or right-drag to turn the model. Scroll to zoom. Strokes act in a sphere in millimetres and can reach the opposite face of a thin wall.

![Five coloured strokes on the selected arm](brushes.png)

| Brush | Effect |
| --- | --- |
| Green · Grow | Encourage the solver to move material here within the available design volume. |
| Red · Remove | Reserve empty cells and carve a round cut. A cut near a protected region or a blue lock is rejected. |
| Blue · Lock | Freeze occupied and empty cells and retain the parent surface in the marked region on subsequent solves. |
| Yellow · Smooth | Soften a local transition during the PicoGK rebuild. |
| Purple · Preserve | Favour the local shape while allowing the optimiser to move material. |

**Live FEA** updates after a short pause. **Voxel comparison** shows redistribution at the same coarse cell budget. A lock or smoothing stroke alone keeps the existing topology. The finished mass can change during reconstruction. Use **Verify solid** for the fine comparison, then **Keep edit** to save the strokes and new results together. Undo and redo apply to pending strokes. Each draft holds 96 samples. A project can retain eight frozen surface layers, 256 cut samples and 256 smooth samples.

The workspace compares vertex coordinates in both directions inside each locked region. A changed fixture, failed bore check or mismatched lock blocks keeping a draft. A mass or motion miss remains visible for review and blocks acceptance. Project data and geometry stay in this browser's local storage. The JSON report records results and settings. Save the meshes separately.

## Measured example

The double-bow arm starts from a 360.1 g aluminium design volume. The negative X end is fixed. Two separate loads act at the other end, 500 N toward −Z and 280 N toward +Y. The targets are at least 40% mass reduction from the full volume and at most 0.10 mm displacement.

| Measure | Generated solid | Wrapped solid |
| --- | ---: | ---: |
| Mass | 197.1 g | 214.2 g |
| Maximum displacement | 0.08754 mm | 0.09025 mm |
| Peak simulated stress | 27.88 MPa | 25.97 MPa |
| Edge turning per area | 0.35485 rad/mm | 0.31822 rad/mm |
| Edges turning at least 30° | 1,450 mm | 1,215 mm |
| Analysis elements | 578,717 | 626,759 |

The 7,368-quad cage gives 117,888 quads after two levels. The finished proposal saves 40.5% of the starting mass. Support and load faces match on the analysis lattice. All three bore sections returned 240 samples each, with a largest sampled radial error of 0.0073 mm. The edge metric sums edge length times the absolute angle between adjacent faces and divides by surface area. Lower values indicate less total turning, including deliberate shape changes.

A separate five-brush test moved 265 cells and preserved 1,314 vertices inside a blue lock through both rebuilding and wrapping. The painted solid reached 0.0871 mm and 24.4 MPa. Wrapping that version raised both to 0.0993 mm and 32.3 MPa. Always recheck the finished shape. These are linear-elastic screening estimates sensitive to mesh resolution and boundary conditions. They do not establish strength, fatigue life or printability.

## Edit in Blender

For round holes, use the [Boolean bore workflow](bore-cuts.md). The Blender script reads the cutter definitions from new Design X3D quad OBJ exports. Standard OBJ import shows the uncut cage.

Import **Quad OBJ** at millimetre scale and add a Catmull–Clark modifier with two levels and Limit Surface off. To include both engineering solids in the same scene, run the supplied script with Blender 5.2 and a fresh output filename.

~~~sh
blender --background --factory-startup --python-exit-code 1 --python pipeline/blender_wrap.py -- cage.obj parent.stl wrapped.stl study.blend
~~~

Select object 01 and press Tab to edit the cage. Reveal objects 02 and 03 individually in the Outliner to inspect the generated and rechecked STLs. The cage describes the design surface before the final engineering features are restored. The reported simulation applies only to the corresponding rebuilt STL. Changes made in Blender need a new analysis.

## Regression checks

Run the numerical tests with Node. The browser test needs Playwright, Chrome with WebGPU, a running local server and a writable .work directory.

~~~sh
node tools/test_sculpt.mjs
node tools/test_fairness.mjs
node tools/test_surface_tools.cjs 5230 surface
~~~

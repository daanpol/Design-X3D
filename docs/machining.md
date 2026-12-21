# Machined features after subdivision

On the example arm, select **Run bearing seat FEA** to pass the applied cuts into the [reinforcement study](seat-study.md). This requires a bearing seat on bore 3 and unthreaded fixture pilots.

[Inspect the arm](http://127.0.0.1:5230/bores.html?features=mounts) or [look inside the helical thread](http://127.0.0.1:5230/bores.html?features=thread&view=cutaway). Both examples start with the same 7,368-quad cage at step 3 of the double-bow optimisation. To use your own part, choose **Bore cuts** on a saved, checked subdivision wrap with confirmed through-bores.

![Counterbore at lower left, countersink at upper left and bearing seat at right](machined-arm.png)

## Edit and inspect

1. Choose a hole in the right panel. The selected cut appears in orange. Other machined faces are silver. Choose **Compare** for the subdivision before and after the cuts.
2. Select an operation and enter millimetres. Each confirmed hole supports one profile, including its pilot. The pilot diameter, centre, axis and axial span stay fixed. Choose **Through** to return to a plain hole.
3. For a recess, choose the entry plane. Low and high refer to the ends along the original bore axis. Measure inward from that nominal plane. A curved wrap can meet the tool some distance from the plane. For a countersink, **Mouth inset** sets the start of the taper. The included angle determines where it meets the pilot.
4. Choose **Apply & check**. Use **Cutaway** to look along a section through the selected axis. Orange shows sectioned material. Switch holes to compare sections. Drag to orbit and scroll to zoom. **Reset** returns to the axial view. The graph below the model slices one wall of the cut STL, regardless of which 3D view is active. Its radial scale is enlarged independently.
5. Use **Revert** for draft fields and **Undo** or **Redo** for applied operations. **Save features** stores the complete plan in this browser for this revision or example. A concurrent change in another tab blocks overwriting the saved plan. Unsaved history lasts for this page session. The source cage and its simulation record stay unchanged.

## Example dimensions

These are illustrative cuts in millimetres. All recesses enter at the low end. The nominal bore length is 30 mm.

| Position | Pilot | Mounting example | Thread example |
| --- | ---: | --- | --- |
| Lower left | Ø11 | Ø18 counterbore, depth 5 | Ø19 spotface, depth 2.5 |
| Upper left | Ø11 | Ø18 countersink, 90° included, inset 1.8, taper ends at 5.3 | Ø12.4 major diameter, pitch 1.5 |
| Right | Ø18 | Ø24 bearing seat, depth 7 | Same bearing seat |

A spotface cuts a flat annular mating surface on the curved body. A seat and a counterbore also use flat shoulders. The diameter and depth define their geometry. The editor makes no allowance for bearing fit, surface finish, tool radius or fabrication process.

![Axial cut through an actual modelled thread with the sectioned material in orange](thread-section.png)

The internal thread uses a custom right-hand, single-start 60° profile. The tool follows a helix with flat crests and roots, sampled at 256 angular steps per turn. Major diameter and pitch are editable. This example has no standard designation, fit class, entry chamfer or runout. Verify the mating part and manufacturing allowance separately.

## Checks and exports

The browser evaluates two Catmull–Clark levels and subtracts each tool in a local Manifold worker. The editor reads back the exported triangles and checks connectivity, edge orientation and vertex fans. It requires a single closed shell. A slightly undersized gauge tests pilot clearance beyond both ends. An annular material check behind each shoulder extends up to 0.4 mm past the recess radius. The thread check examines backing around the central 60% of the bore. These checks cover local geometry. They do not establish strength or process capability.

Each sampled axial station uses 48 radial rays. The target follows the local cylinder, taper or thread phase. The tolerance is the larger of 0.001 mm and 0.01% of the outer radius. A failed geometry check or an unapplied draft disables both exports. An unsupported Ø26 counterbore on the lower left of the example triggers this guard.

| Browser STL | Triangles | Radial samples | Largest sampled radial error | Open edges |
| --- | ---: | ---: | ---: | ---: |
| Mounting details | 204,540 | 1,248 / 1,248 | 0.00087 mm | 0 |
| Thread and spotface | 245,072 | 1,392 / 1,392 | 0.00087 mm | 0 |

**Cut STL** exports the complete triangular surface in millimetres. **Quad OBJ** exports the original editable cage and a JSON comment beginning with `# design-x3d-bores-v2` for profiled cuts. Plain holes still use v1. Generic importers ignore the comment. Use the Blender script to recreate editable tool meshes and live Difference modifiers after subdivision.

```sh
blender --background --factory-startup --python-exit-code 1 --python pipeline/blender_wrap.py -- cage.obj study.blend
```

Choose an unused output path. In Blender, reveal **Bore tools** to edit the cutter meshes. Their custom properties record the input dimensions. Change numerical parameters in the browser and export again to regenerate the tools. The supplied reference scenes include a **Starting wrap** shape key. It ranges from 0 for the optimised cage to 1 for the initial wrap. Both scenes passed manifold, clearance and radial checks at 0, 0.5 and 1.

**The original FEA describes the separate workspace solid.** Run a new analysis on the cut geometry with appropriate contact, load and support definitions before making strength decisions.

## Reproduce the checks

Run the browser checks against the local app with Chrome and Playwright installed. The Blender check expects one of the two supplied example scenes with its shape key.

```sh
node tools/test_machining.mjs
node tools/test_machining.cjs 5230
node tools/test_bores.cjs 5230 plain project
blender --background --factory-startup Design-X3D-Thread.blend --python-exit-code 1 --python tools/check_blender_features.py
```

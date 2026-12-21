# Boolean cuts after subdivision

For profiled cuts and threads, see [Machined features](machining.md). The plain through-bore workflow is still available.

[Inspect the example](http://127.0.0.1:5230/bores.html) or select a saved wrap in the engineering workspace and choose **Bore cuts**. The example uses the third saved optimisation step of the aluminium double-bow arm. It opens without running the search again.

![The subdivision surface before and after three cylinder differences](bore-cuts.png)

The cage can move freely between its protected regions. Two levels of Catmull–Clark subdivision shape the surface, then independent cylinders cut the confirmed through-bores. Each tool uses its original centre, axis, radius and axial span. It extends past each end by the smaller of two cage pitches or a quarter of the hole length. Disabled features, suspected threads and blind holes stay out of this operation.

Select **Look through** or a bore in the feature list to align the camera. Drag to turn, scroll to zoom, or use **Section Y** to inspect the walls. Reset restores the oblique view. At zero section depth the entire model is visible.

## Files and measurements

- **Cut STL** contains the closed, triangulated design surface with the holes cut. Its coordinates use millimetres. It has no modifier history.
- **Quad OBJ** keeps the original control vertices, ordered quads and a JSON comment beginning with `# design-x3d-bores-v1`. Standard OBJ import ignores the comment. The included Blender script reads it to build live Boolean modifiers. Re-export older saved cages in the workspace to add this metadata.
- **Workspace STL** is the separate PicoGK solid. It includes restored contacts and protected features. The existing FEA applies to that geometry. Analyse any edited or directly cut design surface separately.

The arm uses two 11 mm holes and one 18 mm hole. Each cutter has 256 sides. Browser geometry is evaluated locally by [Manifold](../wwwroot/vendor/manifold/README.md) in a worker. The binary STL is read back and checked for one connected, consistently oriented shell with no open edges or pinched vertices. Each hole is checked at five depths with 48 rays per depth. A slightly undersized gauge extends past the cylinder ends to detect caps. A failed cut, blocked gauge or radial deviation above the larger of 0.001 mm and 0.01% of the radius disables the STL download. If a cage opening is already too large, a difference operation cannot replace the missing material.

The example returned 720 of 720 radial samples. Its largest measured radial error was 0.00065 mm. These measurements describe the digital mesh. Printing and machining tolerances are separate.

## Editable Blender model

In Blender 5.2, run the script from the repository with a fresh output filename.

~~~sh
blender --background --factory-startup --python-exit-code 1 --python pipeline/blender_wrap.py -- design-x3d-cage.obj arm.blend
~~~

To include hidden reference solids and a starting-cage shape key, use the longer form. Both cages must have identical ordered faces and cutter definitions.

~~~sh
blender --background --factory-startup --python-exit-code 1 --python pipeline/blender_wrap.py -- cage.obj start.stl verified.stl arm.blend start.obj
~~~

Select **01 Editable cage** and open Modifiers. Keep the three **Difference** modifiers after the Subdivision Surface modifier. Each uses Blender's Exact solver. In the Outliner, reveal a cylinder under **Bore tools** to edit it. Local Z follows the hole axis. Scale local X and Y together to change diameter. Hiding a cutter keeps it out of the viewport while its modifier stays active. The original arms and mounting bores are unchanged in the hidden reference STLs.

## Checks

The Node test covers the example, inclined and reversed tools, disabled features, missed cuts and blocked paths. The browser test needs Playwright, Chrome and a local instance. Adding `project` exercises the saved-project link after building a fresh wrap with WebGPU. The Blender check expects the supplied double-bow comparison scene with its starting shape key.

~~~sh
node tools/test_bores.mjs
node tools/test_bores.cjs 5230 bores project
blender --background DX3D-Bore-Cuts.blend --python-exit-code 1 --python tools/check_blender_bores.py
~~~

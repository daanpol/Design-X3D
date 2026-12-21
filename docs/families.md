# Exploring design families

[Open the example gallery](http://127.0.0.1:5230/studio.html?gallery=1) in WebGPU-capable Chrome with the local server running. The example runs once per profile and origin. Allow several minutes and roughly 1 GB of local browser storage for the arm. Actual storage and solve time depend on the input. Results live in the project's IndexedDB database. Export the STL and report before clearing browser data.

## Use your own design volume

1. Follow [the workspace import steps](studio.md). Check the material, machine envelope, supports, protected regions and each load case. Mark any material you want to keep. Select **Explore design families** in Study goal.
2. Choose the percentage of the design cells to retain. This sets an equal budget for the binary topologies. The reconstructed solids can have different masses. The weight saving and maximum motion apply to the finished geometry.
3. **Manual** and **Guided** advance one solve at a time. You can build a highlighted topology directly. **Auto** tries 20 layouts and then reconstructs and checks each distinct one. Stop to pause. Completed steps persist and the run can resume with the same brief and locks.
4. Open **Gallery**. The first cards show voxel FEA. As each finished mesh is rechecked, its image and measurements replace the voxel preview. Filter by family or choose **Meets brief** to hide incomplete and failing designs. Sort by mass or maximum displacement. The star identifies the lightest eligible solid found in this study. Additional manual blends compete with their own topology's first finish for the gallery slot. The tree and report keep the whole history.
5. Click a card to orbit, section, view stress and motion or export. Use **Develop** to start four new searches based on the selected topology. The parent stays available through **Parent study**. When both revisions are finished solids the comparison can show the parent with a shared camera and field scale.
6. To add material later, choose **Design volume**, add a pad or lock a patch, then reopen the earlier study and select the parent. With the same brief, **Develop** starts a fresh generation including every new lock. Earlier designs keep their original constraints. Changing loads, material or targets requires a new exploration. No level of autonomy accepts a part or changes a lock for you.

## How alternatives are generated

The search uses deterministic geometric preferences in the [density update](../wwwroot/elastic.mjs). Each candidate has its own sequence of FEA solves. The [guide functions](../wwwroot/families.mjs) use a local frame along the grid axis of greatest separation between the support and load centroids. The broader remaining axis defines the web. These guides are soft preferences. A name describes the intended pattern, and complex or skewed inputs may yield a different silhouette.

| Family | Search directions |
| --- | --- |
| Arch | Crown, inverted, double bow, S-curve |
| Fork | Early split, late split, wishbone, Y-junction |
| Truss | Cross, diamond, Warren, double X |
| Window | Oval, twin ports, three ports, offset ports |
| Rib | Spine, twin rails, flanges, twisted web |

A positive spatial multiplier weights the filtered sensitivity on free elements. Locked elements stay fully dense. The volume update, elastic stiffness, force vectors, residual tests and independent binary solve use the same physical inputs across the study. A child combines the parent's binary mask with a shifted or rescaled guide and solves the problem again. The parent's finish radius stays in its own revision. New pads can renumber compact element IDs, so the parent is remapped through the unchanged spatial grid before the search.

The gallery compares occupied unlocked cells. Distance equals the number of cells occupied in only one mask divided by the number occupied in either. The first generation drops a layout at distance below 15% from any earlier retained layout. Nearby variations must differ at least 4% from the parent and 5% from their retained siblings. The report records these distances and filtered attempts. These heuristics measure changes to the material layout. Symmetry and equal numbers of openings can occur, and arbitrary inputs may yield fewer than 20 distinct solutions.

## Structural checks and limits

Each retained layout gets a fully dense [PicoGK surface](refinement.md) with a one-cell blend and a separate [WebGPU solve](structure.md) on its exported geometry. The first checked solid fixes the sampling grid and fixture footprint for the study. Generations with unchanged edits inherit that reference. A new locked pad or patch starts a fresh comparison. A changed support or load face, even with the same total area, excludes a candidate. The original projection from coarse to fine still has discretisation error. Confirmed through-bores are checked with 240 samples each. Unresolved interfaces, missing manual marks and numerical failures must be reviewed.

The example uses a 360.1 g aluminium arm, 48% retained cells, 16 iterations, a 500 N downward case and a separate 280 N lateral case. The left end is fixed and loads act on the right end. Three bore axes are protected. Targets are at least 40% weight saving and at most 0.1 mm displacement. The application reports peak stress separately. The example has no allowable stress target. Results are linear-elastic screening estimates. Check material data, tolerances, local stress convergence, minimum sections, fatigue and actual manufacturing constraints before relying on a part. This is a bounded search with no claim of a global optimum.

## Reference run

The two-load arm produced 20 distinct layouts and 12 passing solids. The lightest passing design was Twin rails at 192.5 g and 0.0950 mm. The stiffest measured design was Spine at 197.0 g and 0.0751 mm. The closest two free-material masks differed by 36.2% of their union. All 20 finished parts had the same sampled fixture and load faces. Values can change with grid resolution and numerical precision.

![Gallery of 20 reconstructed aluminium arms with FEA results](design-families.png)

## Reproduce the checks

Use Node for the numerical tests and Playwright with Chrome for the local browser tests. The last test uses an isolated browser profile and exports the study, previews and 24 STL files to the ignored .work directory. Omit --stls to save only the recommended STL.

~~~sh
node tools/test_families.mjs
node tools/test_gallery_locks.cjs 5230 gallery
node tools/test_gallery.cjs 5230 gallery --stls
~~~

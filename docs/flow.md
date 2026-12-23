# Flow Studio · wind tunnel and two-angle example

[Explore the v0.38 subdivision search](flow-evolve.md) for automatic shape changes under a downforce constraint.

[Open Flow Studio](http://127.0.0.1:5230/flow/) · [Open the saved A/B study](http://127.0.0.1:5230/flow/?demo=flap)

Can a smaller flap angle reduce drag without losing downforce? This example shows how to compare two shapes, what the model predicts, and where that prediction becomes uncertain.

![The 1.8 metre two-element wing in Flow Studio](flow/overview.png)

## Try the viewer

Run `dotnet run -c Release` at the repository root, then open the studio in Chrome or Edge. It uses WebGL 2 for drawing and the browser's WebGPU implementation for new solves. The two bundled replays require WebGL 2 and gzip stream decoding. No external data or simulation service is needed. A static server rooted at `wwwroot` also works for the examples and local STL files.

1. Open the **saved A/B study**. Select **Pressure**, then switch between **A** and **B**. The orange flap in the solid view is the element that moves. Each row restores its own flow field and geometry while keeping your camera and layer.
2. Select **Section** and drag the section along the span. Hover over the section or a surface to read nearby airspeed and pressure coefficient. Select **Smoke** and adjust the seed height to see what passes through the slot.
3. Switch to **Wind tunnel**, change the flap angle or span, and click **Solve on GPU**. A geometry edit clears stale readings. Use **+** to add the new result to Compare. The three slots live in this tab until reload. Stop discards partial results.
4. Use **Model** for surface finish, mesh edges and binary STL download. The camera button saves a PNG. Drag to rotate, right-drag to pan and scroll to zoom. F restores the three-quarter view. Space pauses or resumes animated traces when the viewport has focus.

The first visit to the standard page shows the 29° example. **Compare → Try 29° vs 18° flap** loads the pair into empty slots. The state indicator distinguishes saved fields, new GPU solves, rescaled previews and unsolved designs.

![Pressure map and comparison of the two flap angles](flow/compare.png)

[Pressure](flow/pressure.png) · [Speed section](flow/slice.png) · [Wake](flow/wake.png) · [Phone layout](flow/mobile.png)

## What changed in the example

The main chord is 585 mm at 9° incidence. Its span is 1,800 mm, plus two 25 mm endplates. The flap chord is 245 mm. Only the flap angle changes within each pair. The displayed conversion uses 32 m/s and 1.225 kg/m³. The table gives positive downforce magnitudes. The comparison table in the app uses signed vertical lift.

| Grid | Cells | Steps | Chord Re | Drag 29° → 18° (N) | Downforce 29° → 18° (N) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Draft | 524,880 | 7,200 | 219.4 | 550.9 → 529.4 | 473.6 → 455.7 |
| Standard | 1,244,160 | 9,600 | 292.5 | 497.1 → 458.4 | 709.6 → 633.8 |
| Fine | 2,430,000 | 12,000 | 365.6 | 435.2 → 387.3 | 603.1 → 507.2 |

At Standard the shallower flap gave **7.8% less drag and 10.7% less downforce**. All three grids gave the same direction of change for both quantities. The magnitudes varied substantially. These are outputs of the low-Reynolds-number model. They do not predict the loads on a full-size wing in air. The two stored results use Standard. Draft and Fine are independent sensitivity checks.

## How to interpret a solve

- The solver uses D3Q19 lattice Boltzmann with a single BGK relaxation time, bounce-back at solid links, freestream on the outside cells and damping near the outlet and side boundaries. The domain spans 3.6 × 1.8 × 3.0 m along downstream X, vertical Y and spanwise Z. The floor, fan and bolts are visual details. There is **no ground boundary**, wheel rotation, turbulence model or resolved real-air boundary layer. Use a separate [native tunnel](http://127.0.0.1:5230/tunnel.html) case for a moving road.
- The lattice inlet speed is 0.075 cells per step and the kinematic viscosity is 0.006 cells² per step. The numerical chord Reynolds number is their ratio times the chord in cells. A grid change therefore changes the physical similarity as well as stair-stepping, gap resolution and apparent wall thickness. Treat this as a sensitivity check. Grid convergence remains untested.
- Airspeed rescales displayed velocity linearly and force quadratically while retaining the same dimensionless field. A speed change alone does not model a Reynolds-number sweep. Compare deltas require the same grid, speed and model family.
- Each solve records 120 samples. Momentum exchange across fluid-solid links gives the force. The last 30 samples are averaged for the final field and loads. Drag drift compares the last two groups of 15 samples. A small drift only shows a stable tail in this run.
- The saved field has four bytes per cell, gzip-compressed in each `.bin` and paired with its `.json` configuration and force history. It stores three normalized velocity components and pressure coefficient. Solids use four zero bytes. The approximate representable ranges are −1 to 2 downstream, ±1 transversely and ±3 for pressure coefficient. Forces come from the full solver state before quantization.
- Streamlines and smoke use midpoint integration in the averaged velocity field. The animation rate is illustrative. Surface pressure samples nearby fluid and clips the displayed colour range to ±2. Section shows speed divided by inlet speed. Wake highlights a downstream axial velocity deficit above 19%. Swirl shows the magnitude of the discrete curl in grid units. It is sensitive to wall and grid artefacts.

## Geometry handoff

A model can come from the workspace, a source mesh, recovered CAD, a saved wing cage or a compatible native tunnel study. The studio opens `/geometry/<id>/preview.stl` for source geometry or `recovered.stl` for a rebuilt shape. It starts a fresh browser study. Native solver results and boundary conditions stay separate.

For file import, use a closed binary STL in mm with +X downstream and +Z up, at most 500,000 triangles. The viewer centres and uniformly fits the mesh within 1.65 × 2.15 × 1.2 m in STL axes. Forces are for the scaled test article. The original bytes remain available to download. Local file imports stay in the tab.

The voxelizer pairs intersections along spanwise rays. It rejects odd crossing counts, excessive overlap work, tiny occupied volumes and occupancy above 10%. These checks cannot prove watertightness. Repair open or intersecting shells first. Cells measure 33.3, 25 or 20 mm. Thin walls and small gaps may vanish. The built-in endplates occupy at least one layer on each side.

## Reproduce the checks

With the application running and Playwright available to Node, run the following from the repository root. Change 5230 if you use another local port. The live checks need a WebGPU-capable Chrome installation.

```sh
node tools/flow-sample.cjs 5230 check
node tools/test_flow.cjs 5230 --fine
node tools/flow-sample.cjs 5230 sensitivity
```

The first checks uniform inflow with zero force, finite force samples and lateral symmetry on the wing. The browser test checks layers, rescaling, edit invalidation, comparison, cancellation, PNG and STL downloads, an STL re-solve, small viewports, the two geometry paths using a test fixture, and replay with WebGPU disabled. The last command solves both flap angles on Draft and Fine. Use `bake` instead of `sensitivity` to replace the two Standard replays, and pass `--shots` to the browser test to refresh the screenshots.

The [Travis Senter wind viewer](https://www.travissenter.com/wind/) inspired the interaction design. This implementation uses an original wing, tunnel environment, field renderer and WebGPU solver. Local [Three.js](https://threejs.org/) 0.180.0 modules and OrbitControls are distributed under their [MIT licence](../wwwroot/vendor/three/LICENSE). OrbitControls imports the local module.

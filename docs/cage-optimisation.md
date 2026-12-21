# FEA shape optimisation

Start Design X3D and open the [interactive arm](http://127.0.0.1:5230/studio.html?optimise=1) in WebGPU-capable Chrome. The first run generates the topology, builds the starting wrap and tries six cage changes. Allow a few minutes. The project reopens locally. On another design, select an up-to-date solid, choose **Subdivision**, verify the fit and **Keep wrap**.

![Control points moving inward and outward relative to the starting cage](cage-movement.png)

## Inspect the search

- **Cage movement** shows displacement along each starting normal. Blue moves inward, orange moves outward and pale areas change little. **Quad lines** reveals the control mesh. All steps of one search use the same scale in millimetres. This view precedes restoration of the mounting features.
- **Solid**, **Stress**, **Displacement** and **Zebra** show the rebuilt engineering geometry. Choose **Compare** and **Starting wrap** to see two aligned views. Click a step below the model. Reopen the last saved step to continue the search.
- **Peak rise per case** defaults to 2% compared with the starting wrap on each grid. Set it to zero to require no increase. A change to this input affects future trials. It is a relative search constraint, independent of material strength.
- **Optimise cage** runs the selected maximum trial count in Auto. Guided and Manual try one step per click. Stop cancels work in progress. Completed steps and rejection summaries remain available. **Accept selected** stays a manual decision.
- Open the trial log to see failed checks. The main table uses the primary grid. A failure on another grid names the grid and the load case. Expand **Inspect load cases and numerical checks** for each saved step's secondary measurements.

![Saved and rejected trials with their measured values](cage-log.png)

## How points move

1. Use the stress envelope from the previous verified solid. Bin the projected vertex samples at cage pitch, compute local RMS stress and diffuse over four rounds of edge neighbours. Unmapped regions have no driving signal.
2. Bias motion along the local normal toward highly stressed regions. Subtract an area-weighted mean and a removal bias, then add a normal component of Laplacian smoothing. Taper around fixtures, protected cells, cut regions and paint locks. The limit per step is 0.4 cage pitches and the cumulative limit is 0.85 pitch from the starting control point. The same ordered quads survive every step.
3. Reject inverted control triangles and detected non-adjacent crossings. Subdivide twice, restore interfaces and frozen patches with PicoGK, re-extract the solid and analyse the actual STL. Contact faces, through-bore samples, protected centres and blue patch vertices must pass their respective checks.
4. Require the engineering brief, lower mass than the preceding step and no more than 1% additional surface turning relative to the starting wrap. The ranking score uses 35% mass, 30% load-weighted compliance, 15% maximum displacement, 10% peak stress and 10% surface normal turning. All terms are ratios to the starting wrap. A step must improve this score by at least 0.001.
5. For each load case require compliance and maximum displacement at or below their starting values. Apply the peak-rise limit separately per load. Repeat those checks on a 25% coarser pitch and on the original pitch with a quarter-cell shift on each axis. Each comparison uses matching contact faces within its pair. The two extra starting solves are cached during a search. A failed trial halves the next proposed movement. Three consecutive rejections from one step at one setting end the search.

This is a local, stress-guided heuristic. Only fresh solves decide which steps qualify. Peak values depend on sampling and the support model. The extra grids test sensitivity and do not establish mesh convergence, material safety, fatigue life or printability.

## Arm example

The generated aluminium arm uses separate loads of 500 N toward −Z and 280 N toward +Y. The starting reference here is the 0.5 mm wrap. The full design volume weighs 360.1 g. The brief requires 40% mass savings and at most 0.1 mm displacement.

| Saved geometry | Mass | Maximum displacement | Peak stress | Turning |
| --- | ---: | ---: | ---: | ---: |
| Starting wrap | 214.23 g | 0.09025 mm | 25.97 MPa | 0.3182 rad/mm |
| Step 1 | 212.66 g | 0.08512 mm | 26.16 MPa | 0.3177 rad/mm |
| Step 2 | 211.99 g | 0.08413 mm | 26.23 MPa | 0.3183 rad/mm |
| Step 3 | 211.52 g | 0.08349 mm | 26.27 MPa | 0.3187 rad/mm |

The remaining three trials exceeded the second load case's peak limit on the coarser grid. In a separate check at 94% of the original pitch, the starting and final maximum displacements were 0.08964 and 0.08281 mm.

## Closed surfaces and exports

Use [Bore cuts](bore-cuts.md) to subtract confirmed through-bores from the subdivided cage. This leaves the stored results unchanged.

![Rebuilt STL with the section control fully off](closed-solid.png)

At **Section Y = 0%**, fragments outside the original design box are visible. Earlier versions accidentally clipped these at the front plane. A positive section depth intentionally cuts the model and draws an orange cross section. The section control leaves exports unchanged.

The solid check uses exact shared coordinates in the stored STL. It requires two oppositely oriented face edges at each edge, one incident face fan at each vertex and one connected shell. The same topology check runs on the quad cage before OBJ export. This checks boundary closure and manifold connectivity. It cannot certify arbitrary geometric self-intersections or hydraulic leak tightness. The three mounting bores remain open by design.

Use the final STL for the simulated part. The quad OBJ is an editable design surface before restoration. To compare control cages in Blender 5.2, pass an optional starting OBJ with the same ordered quads. Set the **Starting wrap** shape key to 0 for the optimised cage or 1 for the starting cage. Intermediate interpolations have no simulation result.

~~~sh
blender --background --factory-startup --python-exit-code 1 --python pipeline/blender_wrap.py -- step-3.obj start.stl step-3.stl study.blend start.obj
~~~

## Reproduce the checks

The numerical test needs Node. The browser scripts require Playwright, Chrome with WebGPU and a local instance on the specified port. The last two scripts take the exported files from the browser test. The finer grid is held out of the optimisation loop.

~~~sh
node tools/test_cage_search.mjs
node tools/test_cage_search.cjs 5230 arm
node tools/test_section.cjs 5230 arm
node tools/check_cage_grid.cjs 5230 arm
~~~

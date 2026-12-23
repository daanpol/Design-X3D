# NA / 01 • Individual component simulations

[Six-page findings](NA01-parts.pdf) · [Search all 2,464 screenshots](NA01-screens.pdf) · [Parts CSV](inventory.csv) · [Case CSV](cases.csv) · [Work log](time.csv)

![Screenshots of the upper arm, upright, wheel, bearing patch, brake and spring](screens/overview.png)

Open [index.html](index.html) from a local checkout in Chrome or Edge. It works offline with all six field files in this directory. Choose a family, search by name or ID, then select a case. Drag to rotate and scroll to zoom. **Locate on car** shows a top view and lets you pick a member, junction or wheel. The **Peak** button selects the largest result for the current model.

Full-size captures include the [location map](screens/locator.png), [upper arm](screens/VFL-Upper.png), [upright](screens/VFR-Upright.png), [tube](screens/M085.png), [wheel](screens/GFL-Wheel.png), [bearing patch](screens/J123.png), [caliper load](screens/GFL-Caliper.png), [spring](screens/GFL-Coil.png) and [caliper fixture](screens/B0156.png).

## What was modelled

At frame 423 of the [Blender assembly](../NA01.blend), 2,407 of 3,012 objects are visible vehicle geometry. We excluded 294 iteration objects, 276 stress overlays, eight studio objects and 27 other helpers. Every included object has a unique B identifier in the inventory. This is a scene inventory. A single physical assembly can contain dozens of visual objects, including grooves and trim. Supplier internals absent from the model have no individual results.

| Inspector family | Models | Cases per model | Rows | Screenshot pages |
|---|---:|---:|---:|---:|
| Eight arms and four uprights, continuous solids | 12 | 12 | 144 | 1 |
| Individual hollow members | 275 | 12 | 3,300 | 2-19 |
| Individual idealized junctions | 154 | 12 | 1,848 | 20-29 |
| Running gear with assumed sections | 45 | 11 | 495 | 30-32 |
| Blender objects on inertial fixtures | 1,978 | 3 | 5,934 | 33-156 |
| **Total** | **2,464** | | **11,721** | |

The 275 members, 154 junctions and 1,978 fixtures cover all 2,407 visible objects. The other 57 records are overlapping models of complete parts or functional sections. Never sum their masses, energies or forces. All counts include zero-response load combinations. Factorizations and linear unit responses are reused where geometry and supports permit. The count of rows describes individual case evaluations, not independent matrix factorizations.

## Decisions for the next design iteration

- **Hold the four bearing interfaces.** In [the contact study](wheel-sensitivity.csv) the right front peak changes from 364.0 to 165.4 MPa when the assumed outboard patch half-angle increases from 0.70 to 1.05 radians on the same 43,362-element grid. Every corner crosses the 225 MPa study level. The default 17,872-element inspector case applies the external patch opposite the branches. Seat geometry, preload, press fit and race contact remain unknown.
- **Refine the front upper arms.** Left and right peaks are 89.9 and 91.9 MPa at 2.2 mm. Their critical-case P99 values are both about 43.2 MPa. Peak changes across the two finest load envelopes are 11.0% and 17.2%. P99 is a volume statistic, never a substitute for checking a stressed detail.
- **Check the spoke roots.** With nominal 12 mm deep split spokes, the front wheel reaches 277.6 MPa and 6.16 mm at 3 mm pitch in cornering. Its peak was 240.9 MPa at 3.8 mm. Displacement is more stable than stress. [Wheel regions](wheel-regions.csv) lists every branch, hub and barrel. Left and right share one outboard-positive model. The restrained rear hub face and two bead patches are assumptions.
- **Replace the coilover assumptions.** The full 11.61 kN front demand applied to the spring gives 164 mm estimated motion. At this scale small-displacement linear theory is unreliable. The spring and damper rod each receive the full demand in separate tests. Resolve preload, stroke, spring rate, velocity curves, bump stops and coil contact before drawing conclusions.
- **Resolve the 40 mm rack height discrepancy.** Link forces use the parent model pickup. The rendered front rack is 40 mm higher. The 18 mm anti-roll link is a cantilever transferring a vertical force and offset moment. Its 259 MPa front peak depends on that restraint. A pin-ended link needs a revised load path.

## Methods and assumptions

[Parent study](../study.json) and [load generator](../../../tools/chassis/model.py) supply static, 3x vertical, braking, left and right cornering, combined braking and cornering, four single-wheel bumps and frame twist. Running gear omits twist. The parts inherit one-way equilibrium loads, so local stiffness changes cannot redistribute the parent forces. The parent frame uses assumed hardpoints and distributed reactions. No supplier data was available. All component FE runs here are CPU sparse linear elasticity on the local workstation. The existing whole-frame cross-check does not independently verify every local solver.

- **Members.** The original Timoshenko system recovers [6,600 local end actions](actions.csv) with N and N·mm units, and checks joint balance. Flared hollow solids follow the visual shoulder profile with the original radial wall thickness. One end is fixed and one rigid plane receives six resultants. Eight-node bricks use 2×2×2 integration, 16 then 24 circumferential sectors and two then three radial layers. Colour shows through-wall Gauss-point maxima. A separate middle-80% measure exposes end effects.
- **Junctions.** Netgen and [NGSolve elasticity](https://docu.ngsolve.org/latest/i-tutorials/wta/elasticity3D.html) supply first-order tetrahedra on normalized spheres with radius scaled to 0.58 times maximum local member OD. Smooth patches transmit full forces and moments. Six rigid modes are removed. Meshes have 2,032, 9,622 and 17,872 cells. The four remaining mesh flags are J000, J024, J033 and J059. These solid cores lack bearing holes and threads.
- **Bodies and running gear.** Voxel H8 elements use full integration, centroid stress and an NGSolve sparse inverse. Arm and upright branches are hollow with continuous spherical cores. Balanced loads act at the pickup surfaces. A separate grid shift accompanies refinement. Running gear idealizations cover four wheels, four rotors, four calipers, four springs, four rods, four steering or toe links, four anti-roll links, sixteen pins and one rack tube. Each has two grids or more. The inspector explains the specific restraint for each.
- **Purchased hardware.** [Corner demands](hardware.csv) and [rack demands](rack.csv) report 11 events. Wheel torque uses 265 mm road radius. Disc tangential load uses 110 mm effective radius and total pad normal demand assumes friction coefficient 0.40. The separate spring estimate uses 13.2 mm wire, 84 mm mean diameter and 245/32 active turns with a Wahl curvature correction. It reports shear rather than von Mises stress. Compare the [mechanical engineering reference](https://faculty.eng.fau.edu/suh/files/2015/08/FE_REFERENCE_9_3_WEB.pdf#page=234).
- **Fixture geometry.** Each evaluated mesh is held on the negative 9% of its longest world span, at least three vertices, and subjected to three independent 1 g self-loads. Closed star-shaped surfaces use a single fan of linear tetrahedra (1,251). Other surfaces use triangular Mindlin skins (727) with weak drilling stabilization. Assumed thickness is 6% of minimum bounding span clipped to 0.15-1.5 mm. Elastic properties follow appearance or component type and are listed in the inspector. Fixture results in mm describe this arbitrary test only. Eighteen exceed 1% of span and are flagged. Large motion, thin-shell locking, end restraint and poor aspect ratios can dominate this diagnostic.

The 105 MPa aluminium and 225 MPa steel levels are inherited internal screening assumptions. **Screened** means the model is within its level and lacks a priority flag. **Review mesh** marks a peak above 1 MPa with an absolute shift over 10% of the finer maximum. **Review load** and **Outside range** take precedence. The displayed mesh change uses the selected case, whereas the status uses case envelopes. The scale resets per plot. The viewer quantizes display positions and colours, while CSV values retain numerical precision. Surface samples can hide internal maxima. Half section clips visible data and does not reconstruct missing interior elements.

No roadworthiness, durability or print qualification is implied. Fatigue, crash, rollover, joint slip, nonlinear contact, tyre inflation, brake thermal response, fluid damping, print defects and real supplier ratings remain unverified.

## Reproducing the study

Run from the repository root with a fresh `.work/chassis/parts` cache for a new geometry. Use Python 3.10, NumPy 2.2, SciPy 1.15, NGSolve 6.2.2608 with its Netgen build and Pillow. Use Blender 5.1 for extraction. PDF publication uses ReportLab, pypdf, Pillow, NumPy and Windows Segoe UI and Consolas. Browser tests use Node, Playwright and Chrome.

```powershell
New-Item -ItemType Directory -Force .work/chassis/parts
blender -b --factory-startup --disable-autoexec docs/chassis/NA01.blend --python-exit-code 1 --python tools/chassis/parts/inventory.py
python tools/chassis/parts/members.py
python tools/chassis/parts/fixtures.py
python tools/chassis/parts/junctions.py
python tools/chassis/parts/sockets.py
python tools/chassis/parts/bodies.py
python tools/chassis/parts/bodies.py --upper
python tools/chassis/parts/hardware.py
python tools/chassis/parts/gear.py
python tools/chassis/parts/modules.py
python tools/chassis/parts/export.py
python tools/chassis/parts/poster.py
python tools/chassis/parts/test.py
node tools/chassis/parts/test.cjs
node tools/chassis/parts/plates.cjs
node tools/chassis/parts/screens.cjs
node tools/chassis/parts/atlas.cjs
python tools/chassis/parts/report_parts.py
python tools/chassis/parts/cards.py
```

The numerical tests verify source loads, recovered actions, IDs, table coverage, finite values, wheel regional maxima, residuals and every field archive. On a reference annulus the axial stress, torsional stress and axial motion differ from elementary theory by +4.37%, -0.10% and -1.87%. The browser tests exercise rotation, case selection, clipping, search, map selection, deep links, rendered pixels and both desktop and mobile layouts.

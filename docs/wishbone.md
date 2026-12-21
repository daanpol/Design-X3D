# Designing an MX-5 front lower wishbone from road loads

[Open the interactive study](http://127.0.0.1:5230/wishbone.html). Select a road event to inspect the force vectors, rotate the arm or compare both FEA solvers. Click a candidate name to see its shape. The starting arm is a purpose-built reference with generous sections. No production arm was weighed, scanned or simulated in this comparison.

![Aluminium wishbone concept with a double-shear clevis, a link eye and three joint housings](mx5-arm.png)

## 1. Vehicle and dimensions

The chosen architecture is the left front of a 1990 NA Mazda MX-5 Miata. The [Miata front suspension service description](https://www.mellens.net/mazda/Mazda-Miata-1997/front_suspension.pdf#page=1) illustrates the NA double wishbones, spring over damper acting on the lower arm, ball joints and stabiliser link. The [1990 Mazda specification sheet](https://www.miata.net/faq/First%2025%20Years/Pricing%20%26%20Specs%20-%20Model%20Year/Specifications/1990%20MX-5%20Miata%20Specifications.pdf#page=1) gives a 2,266 mm wheelbase, 1,410 / 1,428 mm tracks and 185/60 R14 tyres. [Car and Driver's measured car](https://s3.amazonaws.com/amv-prod-cad-assets/files/1990-mazda-mx-5-miata-archived-test-review-car-and-driver1990-mazda-mx-5-miata-full-specs.pdf#page=1) weighed 2,210 lb with 51% on the front and returned 0.82 g on the skidpad. I used 1,080 kg including a driver and retained that front fraction. The 1 g scenarios deliberately explore a higher-grip setup.

The arm centres come from [Swenson's donor measurements](https://swenson-seven.com/suspension-1-miata-suspension/), specifically the [lower](https://swenson-seven.com/wp-content/uploads/2024/01/front-lower-a-arm-871x1024.png) and [upper](https://swenson-seven.com/wp-content/uploads/2024/01/front-upper-a-arm-1024x721.png) sketches, translated to the front lower bushing and converted to forward, left, up axes. I used the lower-arm sketch for the ball centre, rounded the lower pivot and ball heights to one plane, and used a 265 mm loaded radius from the [wheel sketch](https://swenson-seven.com/wp-content/uploads/2024/01/measured-wheel-and-hub-dimensions-NEW-v2-803x1024.jpg). The sketches disagree on the exact ball height and lateral position. A [second educational drawing](https://enderw88.wordpress.com/wp-content/uploads/2007/07/frontcontrolarms.pdf) shows 340 mm bushing spacing, 350 mm reach and 25 mm forward offset versus the adopted 325, 343 and 35 mm. Verify all centres and travel on an actual car before detail design.

| Point, left front | X forward, mm | Y outboard, mm | Z up, mm | Basis |
| --- | ---: | ---: | ---: | --- |
| Front sleeve | 0 | 0 | 0 | Local datum |
| Rear sleeve | −325 | 0 | 0 | Lower arm sketch |
| Lower ball centre | 35 | 343 | 0 | Lower arm sketch |
| Upper ball centre | 15 | 290 | 210 | Upper arm sketch |
| Front and rear upper pivots | 125 / −85 | 45 | 187 / 177 | Upper arm sketch |
| Contact patch | 37 | 375 | −179 | Track, wheel sketch and assumed flat road |
| Outer tie / rack | 155 / 150 | 350 / 45 | 20 / 20 | Assumed |
| Lower eye / tower | 4 / 0 | 246 / 135 | 22 / 440 | Assumed |
| Stabiliser link | 55 | 144 | 0 | Assumed |

## 2. Establish the loads before generating geometry

The seven cases are quasi-static design hypotheses. They are separate events. The vertical multipliers are static wheel-load factors. They do not specify vehicle body acceleration. No measured road history or Mazda durability spectrum was available.

* W = 1,080 × 9.80665 N. Static left-front force = 0.51 W / 2. Assume CG height h = 460 mm, 71% front brake share, 55% front share of lateral transfer and 28% bar share of its wheel moment.
* For deceleration b and rightward turn a in g, front axle normal force N = W (0.51 + b h / 2266). The outside transfer Δ = W a h × 0.55 / 1410 adds to N/2 at the left wheel. A left turn changes the sign. Distribute front longitudinal and lateral demand, −0.71 W b and −0.51 W a, proportionally to normal load. Check both axles for wheel lift and reject friction demand above the assumed 1.10. Bump events add vertical force separately.
* Take moments about the lower ball on the combined wheel, brake and upright. Solve three unknown link magnitudes along the two upper-arm lines and tie rod. Recover the lower ball force from translation equilibrium and reverse it for the arm. Keeping the brake in this free body avoids counting the brake torque twice. Omit aligning moment, pneumatic trail, unsprung acceleration, aero and compliance.
* Set vertical link force to −0.28 Δ × 375 / 144 with an additional assumed 700 N downward for the one-wheel event. Solve coilover force along the inclined damper from zero moment about the inboard hinge. Solve the remaining hinge forces and split X thrust equally for the free-body display. The clamped FE supports find their own reactions.
* Check force and moment closure separately for the upright and arm. Sweep 32 combinations per event using h = 420 or 500 mm, front transfer share 50 or 60%, bar share 15 or 40%, lower eye lateral offset ±12 mm and rack height offset ±15 mm. These are sensitivity ranges on the calculated forces. FEA uses the nominal case geometry and forces.

| Road event | Tyre Z, kN | Lower ball X / Y / Z, kN | Spring resultant, kN | Link Z, kN |
| --- | ---: | ---: | ---: | ---: |
| Static | 2.70 | +0.02 / +0.45 / +2.75 | 3.87 | 0 |
| Symmetric bump, 3× static | 8.10 | +0.07 / +1.35 / +8.24 | 11.61 | 0 |
| Braking, 1.0 g | 3.78 | −6.91 / +1.04 / +3.69 | 5.20 | 0 |
| Outside turn, 1.0 g | 4.60 | +0.07 / −8.16 / +4.25 | 5.17 | −1.39 |
| Trail braking, 0.60 g stop and 0.65 g turn | 4.58 | −5.65 / −3.57 / +4.31 | 5.54 | −0.90 |
| Inside turn, 0.90 g | 0.99 | +0.002 / +1.90 / +1.09 | 2.28 | +1.25 |
| Single-wheel bump, 2.5× static | 6.75 | +0.06 / +1.13 / +6.87 | 9.26 | −0.70 |

![Force vectors acting on the arm in a symmetric bump](mx5-loads.png)

## 3. Shape search and recheck

The parametric implicit generator blends tapered legs, optional branches, a cross brace, bosses and a double-shear clevis. The ten discrete alternatives vary leg widths, depths and connectivity. A 1.2 mm scalar grid is surfaced, simplified and checked for closed edges. H8 screens bump, braking, outside turn, combined braking and single-wheel bump at 4.2 mm pitch. Among these ten designs the objective is minimum arm-only mass with maximum displacement ≤1.05 mm and volume P95 stress ≤22 MPa. These are study budgets chosen to compare stiffness and mass. They are neither Mazda requirements nor material allowables.

After screening, the generator rebuilds the reference and the selected arm as blanks. Manifold cuts nominal Ø28 bushing bores, a Ø34 cartridge opening, Ø14 clevis pin passage and Ø12 link hole using 144-sided cutters. These are **custom concept interfaces**. The design has no production joint retention, tolerances, bolt stack, tooling access or validated part numbers. A radial ray test checks the actual STL at 48 angles at each of five sections on four bores and four sections across the two clevis ears. Both independent solvers read each finished STL by hash.

Both use isotropic linear aluminium, E = 69 GPa, ν = 0.33, density 2,700 kg/m³. The central 36 mm bands inside both inboard sleeves are clamped. All other forces are distributed on the relevant bore bands using linear traction weights to match both the resultant and its moment. The model omits bushing flexibility, bearing pressure distribution, bolt preload, clearance and contact. A clamped band can substantially change stiffness and local stress.

* WebGPU uses fully integrated trilinear H8 elements at 2.45 mm pitch. Residuals are independently recomputed in double precision. The display samples the nearest occupied cell.
* fTetWild remeshes each finished STL using a nominal 4.8 mm edge and 0.22 mm surface envelope. NGSolve uses quadratic displacement, direct sparse Cholesky and separate checks on force and moment reactions. Volume-weighted element-centre averages are not used to compute maxima. P95 uses volume weights. Surface colours use projected nodal averages. For ParaView the VTU retains corner displacements and cell-centre stresses. Maximum P2 movement also samples edge midpoints.
* The displacement and stress budgets are checked again with both solvers for all seven events. Peak stresses are reported separately because the fixture and mesh strongly affect them. There is no mesh convergence, fatigue life, durability or strength certification.

## 4. Correct the clevis

The lightest eligible design used a deep, narrow section. Its peak on the first bump solve was 109.2 MPa in NGSolve versus 74.3 MPa on the 2.45 mm voxel grid. Both locations were on the forward side of the clevis pocket. This prompted a second pass. The trigger checks for peaks within 6 mm of each other and within 36 mm of the eye, with the P2 peak more than 20% higher than H8. These are heuristic screening rules.

The search sampled three transitions using the finished Boolean cuts. It required less than 4 kg, the first-pass displacement and P95 limits, and at least a 5% reduction in the worst reported peak on each solver. Adding ribs lowered the GPU peak further but increased mass to 4.14 and 4.18 kg. Increasing the pocket blend and lengthening the relief reduced the local concentration without adding that mass. The runner checks the new load envelope, so moving a higher peak into another case would also count against the proposal.

![Independent tetrahedral analysis before and after the pocket change](mx5-clevis.png)

| Finished concept | Mass, kg | Max movement H8 / P2, mm | Highest P95 H8 / P2, MPa | Highest peak H8 / P2, MPa |
| --- | ---: | ---: | ---: | ---: |
| Full web reference | 4.815 | 0.878 / 0.858 | 16.77 / 16.76 | 43.78 / 75.76 |
| Light arm | 3.866 | 1.017 / 0.990 | 20.35 / 20.13 | 74.31 / 109.16 |
| Final pocket | 3.853 | 1.016 / 0.991 | 20.37 / 20.19 | 60.63 / 100.15 |

Each maximum is taken separately across seven load cases. The final H8 peak occurred in the outside turn and the P2 peak in the symmetric bump. Peak stress decreased by 18.4% on H8 and 8.3% on P2 relative to the light arm. The two solvers still disagree on absolute peak stress. The final design saves 0.961 kg relative to the full web at the cost of roughly 15% more bump travel and higher local stress. The 4 kg constraint, displacement and bulk stress limits are study choices. A larger local peak than the reference remains a trade-off even after the correction.

The final model contains 74,944 surface triangles. WebGPU used 96,526 voxels. NGSolve used 167,176 tetrahedra and 765,222 degrees of freedom. The maximum measured radial error across 1,152 digital rays was 0.0034 mm. This measures the tessellated cutters, independently of the uncertainty in hardpoint locations.

## Reproduce

Use the repository root, the local app on port 5230, Chrome with hardware WebGPU, Node with Playwright, and Python 3.10. Use a fresh work directory after changing inputs. The command-line search computes loads before generating candidates. The browser uses a recorded study.

~~~powershell
python -m venv .work/fea
$py = '.work/fea/Scripts/python.exe'
& $py -m pip install -r tools/requirements-tet.txt
& $py tools/mx5_loads.py .work/wishbone/loads.json
& $py tools/mx5_search.py .work/wishbone 5230
& $py tools/mx5_relief.py .work/wishbone 5230
& $py tools/mx5_publish.py .work/wishbone --publish
& $py tools/test_mx5.py
& $py tools/test_tet.py
node tools/test_wishbone.cjs 5230 mx5
blender --background --factory-startup --python-exit-code 1 --python pipeline/blender_wishbone.py -- .work/wishbone/finished 10
~~~

The search caches intermediate solves in the nominated work directory. The explicit publish step writes geometry, projections and the report to the local viewer. The finished subfolder holds STLs, separate volume meshes and VTUs. Fresh parallel remeshing can shift local peaks. The Blender command above refers to trial 10, the accepted pocket in the recorded run. It imports the blank and creates five editable Boolean tools. The verified STL remains the reference for numerical results.

Before any road use obtain measured hardpoints and joint drawings, check full travel and steering clearances, establish a validated road-load spectrum, include material and manufacturing effects, perform convergence, buckling, contact and fatigue studies, then independently review and physically test representative parts. This study supports none of those approvals.

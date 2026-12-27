# Design X3D v0.60 scan-to-redesign study

**Drop in a scan. Select a part. Give the workbench a design brief. Inspect a lighter replacement in place, trace every change and test the predictions on a bench.**

The fresh support trial saved 30.53% against the fitted baseline. The largest displacement increase was 4.30%. The original boom remains rejected. [Run the whole workflow](#reproduce-the-v060-demonstration) and review the [laboratory plan](bench-protocol.md). No physical tests have run.

## What counts as a successful demonstration

1. Reconstruct two noisy, previously unused fixtures from different mechanical families. One must be an assembly. Keep exact source CAD and feature dimensions separate from the reconstruction process. Record fixture generation, noise, seed, units and orientation. Freeze each scan before running reconstruction and use the exact geometry independently for scoring.
2. Select a component and show measured surfaces, inferred closures and design edits separately. Carry scanner placement, revision, interface locks and the assembly context into the design brief. Record each user correction. Keep locked edits in Manual, Guided and Auto. If a target conflicts with one, show the conflict and preserve the original.
3. For each feasible case, generate at least three different load paths. Varying a thickness on one design counts as one family. Use fully solid members. Show generations and compare them at one scale, including failed builds and rejected results.
4. Restore precise functional geometry after surface finishing. Reopen exported files, check closed bodies, verify interface dimensions, test for interference with neighbouring parts and show the replacement in the assembly. Compare STEP, STL and the editable representation. Label SolidCraft imports honestly.
5. For the baseline and finalists, solve the actual finished solids with WebGPU voxel FEA and NGSolve tetrahedral FEA. Map identical supports and distributed loads in physical coordinates. Record the solver, mesh, geometry hash, residuals, support reactions, displacement, stress and refinement history for every case. A missing check or unresolved discrepancy prevents acceptance.
6. Demonstrate a deliberately conflicting brief. Preserve the relevant locks, show the violated constraint and withhold the recommendation.
7. Save a reproducible local report, an editable design, checked STEP and STL, a SolidCraft handoff, a printable specimen and a bench protocol. Separate predicted results from physical measurements. A passing numerical example establishes no service rating.

## Predeclared mass benchmark

Fixture A is a synthetic instrument boom. Use a solid 160 × 40 × 32 mm rectangular blank, long axis X, centred in Y and Z. The first and last 6 mm are protected connection pads. Hold the full X=0 end face fixed. Apply uniform distributed traction on the opposite end with one resultant per independent case, 200 N along −Z and 120 N along +Y. These are synthetic inputs. Both cases load the same patch. Use a single homogeneous isotropic material model, E = 69,000 MPa, ν = 0.33 and density = 2.7 g/cm³.

- Reduce mass by **at least 30%** relative to the checked recovered baseline. Compute mass from solid volume using the same density. Also disclose the difference from the exact reference blank.
- Keep the original envelope and each functional pad within 0.10 mm of the reference in the registered frame. No rescaling, shifted supports, material substitution or reduced loads.
- For each solver and load case independently, the finished part's maximum displacement may exceed its own baseline by at most 5%. The absolute ceiling is 0.15 mm. Require the volume-weighted 99th percentile von Mises stress below 50 MPa and disclose the unconstrained maximum and its location. These are benchmark limits.
- Require reaction imbalance below 1% of the applied resultant. Compare the last two refinements for each solver. Require displacement change ≤ 3% and stress percentile change ≤ 10%. Require cross-solver agreement within 10% for peak displacement and 20% for the stress percentile, relative to the tetrahedral result. Report local concentrations even when the percentile passes.
- Use the existing powder process envelope of 250 × 250 × 300 mm. For this benchmark require 2 mm minimum members, a connected watertight solid, no trapped internal void and externally accessible openings for powder removal. Flag overhangs and support access for review. These checks do not qualify a production process.
- The infeasible variant demands 95% mass reduction while retaining both full pads. The two pads alone occupy 7.5% of the blank. Reject that brief before simulation and report the bound.

Fixture B exercises a different mechanical family, a bolted support in a multi-part assembly with a removable part and protected bore interfaces. Freeze its measured geometry, mating conditions, process, loads and numerical criteria separately before searching. Demonstrate the same workflow without fixture-specific UI code. The paused vehicle study and private scans are excluded from both benchmarks.

## Frozen tests and current evidence

Fixture A is the boom above. Its scan has 12,800 triangles, Gaussian coordinate noise with σ = 0.014 mm, seed 54673 and translation (17.25, −8.5, 31.125) mm. Fixture B is a bolted support with 26,496 triangles, σ = 0.006 mm, seed 41921, extrinsic XYZ rotation (13, −27, 34) degrees and translation (−52, 29, 44) mm. Noise is applied once per shared vertex and triangle order is shuffled. Both are complete, synthetic surfaces. They do not model occlusion, missing edges or systematic scanner bias.

![Recovered support and both fasteners, exploded along their measured axes](scan-assembly.png)

**Fixture B brief, fixed before search.** The 108 × 46 × 14 mm support has two Ø10.5 mm mounting holes and one central Ø14 mm sleeve bore. Two Ø10 mm shanks with Ø16 mm heads are separate neighbours. Preserve full-depth annular interfaces with a minimum 3 mm radial band at all bores. Keep the original poses, plate envelope, bore and pad surfaces to 0.10 mm and no interference. Check that the radial gap at each mouth stays within 0.10 mm of 0.25 mm. Keep the original 0.30 mm head clearance within 0.10 mm. Do not model preload or threaded contact. This is a geometric assembly and an idealised structural fixture.

Clamp the two outer cylindrical bore walls. Use uniform traction on the centre sleeve wall with separate resultants of 250 N along scanner −Z and 150 N along scanner +Y. Use the same linear material, manufacturing and solver quality requirements as A. Target at least 15% lower plate mass, at most 15% increased displacement versus each solver's baseline in each case, an absolute maximum of 0.15 mm and the same 50 MPa percentile ceiling. Count the removable plate only. Keep the neighbouring parts unchanged.

### Reproduce the reconstruction

Use the [local tool setup](../CLAUDE.md#tool-setup). From the repository root with the host running, point the generator at a new directory. It will refuse to overwrite a previous test.

```powershell
$py = (Resolve-Path .work/fea/Scripts/python.exe).Path
$port = 5230
$caseRoot = ".work/challenge-$(Get-Date -Format yyyyMMddHHmmss)"
& $py tools/scan_challenge.py $caseRoot
node tools/test_scan_challenge.cjs $port "$caseRoot/inputs"
# Use the two local revision IDs printed by the browser test.
& $py tools/score_scan_challenge.py "$caseRoot/held-out/boom.json" ".work/surface/$boomId"
& $py tools/score_scan_challenge.py "$caseRoot/held-out/bolted.json" ".work/surface/$assemblyId"
```

The independent generator uses explicit surface grids and circular profiles. Only the noisy binary STL crosses the API. The reference meshes, poses and labels stay outside the job. The scorer checks source and export hashes, assigns reference bodies by minimum total centre distance and samples point-to-triangle distance in both directions in the original scanner coordinates. It does not adjust registration. This is a sampled surface check, not a continuous error bound. Reference cylinders are tessellated. The separate bore check uses analytic nominal positions and radii at both ends.

| Recovered part | Larger of the two sampled maxima | Absolute volume error vs reference mesh |
| --- | ---: | ---: |
| Boom | 0.0299 mm | 0.122% |
| Support | 0.0143 mm | 0.051% |
| Fastener at local −X | 0.0318 mm | 0.036% |
| Fastener at local +X | 0.0157 mm | 0.010% |

Values are rounded up. The recovered boom is 553.634 g at the specified density versus 552.960 g nominal. The largest sum of bore-end centre error and radius error is 0.0025 mm. Both matched radial gaps display as 0.251 mm. All three assembly pairs passed interference checks. SolidCraft rebuilt the single boom parametrically and imported the assembly. The editable assembly history is in FreeCAD.

The initial assembly run returned reference surfaces only. Fitting each closed shell independently recovered all three. At 6 mm per end the boom pads require 7.50% of the reconstructed CAD volume. Both Manual and Auto rejected 95% saving before any solver worker started. No performance number for a replacement is implied by these checks.

## Search the checked solid

Choose **Compare lighter solids** on a fitted rectangular solid or selected bored plate. Review the highlighted locks, material, machine, limits and forces in scanner axes. The two example force rows are explicit assumptions. Change them or add up to two cases. Confirm, then run. Select a row to compare at one scale, use **Section** for the hidden duct and **Replay** to cycle. Blue is the CAD solid. Green and amber mark fixed and loaded interfaces. These overlays show protected volumes, with loads applied on their functional faces only.

Manual runs one family. Guided runs every family at one depth. Auto compares three depths, requesting approximately 82%, 100% and 112% of the original saving target with a small rounding allowance. Every trial is judged against the same target. Even the lightest cut must meet it. The comparison uses actual reopened STEP volumes. Browser FEA voxelises each checked CAD STL in the fitted frame, using the same grid origin and pitch per study. Scanner force vectors rotate into this basis. The bore fixture weights stair-step facets by projected area. All cases get an independent force balance check, equal-volume cell stress percentiles and a peak cell location in scanner coordinates.

A Studio project with unmodified rectangular stock, opposite ends and one common load patch can also start a search. It carries the selected machine, material, saving, motion limit, loads and end-pad depth. Locked pads stay read-only. Incompatible edits, custom tool envelopes, brushes or unsupported fixtures stop the handoff. A new search never overwrites the Studio project.

The loopback replay URL points to local browser-reported measurements and generated revisions. A JSON comparison, native FreeCAD history and individual STEP/STL files are available. The recovered STEP is the base of each history. Boxes, cylinders and loft operations remain editable. Loft section wires have editable placements and stored dimensions. Original scan fitting history stays on the source revision. Current wall checks use construction dimensions. Use the verification action below for refinement and independent FEA. Check tool and support access, fit and physical performance separately.

To rerun the two browser studies with the synthetic revision IDs above and hardware WebGPU in Chrome, use the same local server and Playwright installation.

```powershell
node tools/test_redesign.mjs
node tools/test_redesign.cjs $port $boomId $assemblyId
```

## First WebGPU screen

| Design | Mass in g | Reduction | Motion change, −Z | Motion change, +Y | Worst P99 in MPa | Outcome |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Boom baseline | 553.634 | — | — | — | 3.841 | Reference |
| Hollow spar | 387.235 | 30.056% | 13.48% | 14.85% | 3.931 | Rejected |
| Twin cell | 387.165 | 30.068% | 9.12% | 16.44% | 3.904 | Rejected |
| Open I-section | 387.378 | 30.030% | 13.89% | 54.00% | 3.962 | Rejected |
| Support baseline | 175.525 | — | — | — | 1.386 | Reference |
| Twin rails | 149.144 | 15.030% | 130.50% | 158.47% | 2.250 | Rejected |
| Scalloped waist | 149.144 | 15.030% | 17.32% | 22.47% | 1.633 | Rejected |
| Side channels | 149.144 | 15.030% | 239.50% | 185.76% | 2.515 | Rejected |
| Clipped corners | 149.144 | 15.030% | 1.50% | 1.30% | 1.449 | Needs verification |

The boom used 80 cells along its length (2.0004 mm pitch). The support used 108 (1.0002 mm pitch). Both baselines and all seven edited solids ran in Chrome on NVIDIA Blackwell. The boom’s 2 mm skin is close to the grid pitch. Results are preliminary. All seven had a single closed shell on STEP readback, consistently oriented STL edges, and less than 0.001 mm³ of missing material in each protected volume. No structural result here constitutes physical validation.

## Additional support challenge

Before running a stronger support trial, freeze **B30** on the same scan, revision, assembly, three 3 mm ring locks, two full-bore traction cases, displacement ceiling, stress, equilibrium, refinement, solver agreement and manufacturing checks as B. Require **at least 30%** plate mass reduction and **at most 5%** displacement increase in each load case for both solvers. Compute both changes against the unmodified recovered plate. Preserve A and B as scored above, including the boom shortfall. No result from another fixture can turn A into a pass.

## Two-solver verification

Choose a candidate and **Verify with both solvers**. The first table keeps the initial, inexpensive screen. The second reports the refined comparison. Expand the details for reactions, sample counts and peak stress locations. The download includes every case and both mesh levels. Reload the local URL with `replay` and `checks` to review the same evidence. Files must remain on the loopback host.

- WebGPU solves the reopened STEP tessellations with trilinear H8 elements, centre stress and maximum nodal motion. Use 120 and 160 cells along the boom and 162 and 216 across the support. Exact cylinders from the registered bores replace STL sampling inside the protected rings. Count every correction and reject changes over 0.025 mm. The initial comparison caught differing staircases at a single support. At 216 cells the corrected baseline and design both had 4,536 fixed and 3,136 loaded faces. Correcting 84 and 56 boundary samples respectively moved the inclusion boundary by at most 0.00095 mm.
- NGSolve 6.2.2608 independently reopens each STEP in Netgen OCC. It identifies fixture faces by area and centroid. The load is uniform over the curved or planar CAD patch in the original scanner direction. The quadratic tetrahedral mesh has second-order geometry and two target maximum sizes (longest span divided by 26 and 38). Check CAD volume, patch area and equilibrium. Sample motion at the ten quadratic nodes per element, stress at the barycentre, with integrated element volume for P99.
- For each baseline and candidate and every case, compute the absolute relative change from the previous mesh using the fine value as denominator. Compare fine-grid WebGPU values relative to fine-grid NGSolve. The mass, displacement change, absolute motion, P99, reaction imbalance, refinement and solver agreement gates remain in force. A failed gate rejects the result. Solver agreement on P99 does not imply a converged local maximum.
- Motion below is in mm, P99 and maximum von Mises stress in MPa. Each pair is −Z then +Y. The peak is the highest sampled value for either load. Look in the report for the individual locations. A and B have separate baseline geometries.

| Solid | Solver | Motion | Rise | P99 | Peak |
| --- | --- | --- | --- | --- | ---: |
| A baseline | WebGPU | 0.037044 / 0.014593 | — | 3.862 / 1.879 | 5.827 |
| A baseline | NGSolve | 0.037026 / 0.014555 | — | 3.779 / 1.841 | 4.493 |
| A hollow spar | WebGPU | 0.041900 / 0.016706 | 13.11% / 14.48% | 4.009 / 1.942 | 5.981 |
| A hollow spar | NGSolve | 0.041664 / 0.016577 | 12.53% / 13.89% | 3.834 / 1.897 | 5.560 |
| B baseline | WebGPU | 0.001068 / 0.000401 | — | 1.421 / 0.579 | 4.078 |
| B baseline | NGSolve | 0.001035 / 0.000392 | — | 1.365 / 0.562 | 2.644 |
| B corners | WebGPU | 0.001085 / 0.000406 | 1.56% / 1.32% | 1.498 / 0.604 | 4.161 |
| B corners | NGSolve | 0.001050 / 0.000397 | 1.52% / 1.32% | 1.428 / 0.588 | 2.971 |
| B30 first taper | WebGPU | 0.001129 / 0.000419 | 5.65% / 4.64% | 1.637 / 0.646 | 4.369 |
| B30 first taper | NGSolve | 0.001094 / 0.000410 | 5.74% / 4.58% | 1.562 / 0.630 | 2.958 |
| B30 swept | WebGPU | 0.001113 / 0.000415 | 4.20% / 3.49% | 1.607 / 0.639 | 4.289 |
| B30 swept | NGSolve | 0.001078 / 0.000405 | 4.16% / 3.37% | 1.559 / 0.622 | 2.831 |

**A remains rejected.** The 30.06% lighter hollow spar exceeded the motion limit for both cases and solvers. B with clipped corners met the numerical limits at 15.03% saving. The first B30 taper missed the 5% motion limit on both solvers. A stepped cut was worse. After inspecting the strain energy near the supported ends, a search over tapered profiles retained a wider shoulder next to the fixed bores. Six variants at equal mass were screened with NGSolve. Their worst increases were 4.55%, 4.44%, 4.42%, 4.20%, 4.10% and 4.19%. The last browser run used a dimensionless profile scaled from the fitted stock and requested volume. Reproduce it from the support part with 30% saving, 5% rise and the original B cases and limits, Guided, generation 02, **Swept shoulders**.

**B30 numerical result.** The swept design reduced mass from 175.525 to 122.815 g (30.03%). The finest grids contained 520,492 / 363,804 WebGPU elements and 8,699 / 5,868 tetrahedra for baseline / replacement. No protected ring volume loss was measured on STEP readback. The largest displacement and P99 disagreements across both solids were 3.29% and 4.14%. The highest design stresses were 4.289 MPa on WebGPU and 2.831 MPa on NGSolve, near the same fixed bore. These point samples differ substantially and require review. The percentile check alone cannot determine local safety, fatigue or strength. This is a supplemental benchmark on a known fixture, separate from the original A target.

## Reassemble and inspect a verified replacement

From a recovered plate assembly, select a numerically successful row and choose **Check assembly**. The first implementation covers full-depth prismatic profiles and the powder process. It withholds ambiguous head geometry, blind cuts, contact, insufficient spacing and failed verification. The local URL gains an assembly ID. The Assembly toggle switches the selected part between isolated and installed views at a common scale. The neighbours are the original recovered STEP solids. They remain fixed references in the new FreeCAD document. The selected component retains the editable cut history.

The assembly worker checks the source, candidate and solver records, reopens the native document, exports the installed assembly and matches the reimported parts by mass properties and position. It checks every pair for overlap and minimum separation, compares each placed solid against its registered source and remeasures both mouth circles of every through bore. Oblique shaft sections have inscribed and circumscribed radius bounds. The measured shank centre offset and the tilt of each head are included. A separate section audit requires constant thickness, vertical walls, through openings and spacing between non-adjacent boundary edges at or above the brief. The fitted base lies on the proposed build plane. Review residual stress, underside support removal, finish allowances and machining before committing to metal powder printing.

The **Full kit** ZIP includes assembly and replacement STEP, STL and FreeCAD documents, individual STEP/STL parts, the SolidCraft imports when available and comparison and inspection JSON. Both checked SolidCraft files in the B30 run reopened as imported bodies without native feature history. Use the FreeCAD history for changes and repeat verification after editing.

After completing the replacement, compare the export to the held-out reference. Use the local ID from the assembly query parameter.

```powershell
& $py tools/score_replacement.py "$caseRoot/held-out/bolted.json" ".work/surface/$fitId"
```

B30 measured **0.00248 mm** maximum combined bore centre and radius error at the six mouths and **0.01084 mm** maximum envelope error. The two radial clearance intervals together covered 0.2228–0.2787 mm. Under-head clearance bounds were 0.2789–0.3251 mm. All three body pairs cleared. The smallest solid-to-solid distance was 0.2228 mm. The minimum section spacing was 2.352 mm. These values apply to the reconstructed geometry before printing, with no fastener preload, wear, surface finish, thermal distortion or physical deflection in the contact calculation.

## Reproduce the v0.60 demonstration

With the loopback host running and Playwright available, use the commands under **Frozen tests and current evidence** to generate the inputs in a new directory. No CAD project or saved shape is required. The end-to-end runner below disables library reuse, chooses the fitted plate from the new three-body scan, requests 30.5% saving, retains the 5% motion gate, screens six profiles and checks the swept design. It downloads the comparison and kit and verifies that the local replay opens in a clean browser context.

```powershell
$dest = Join-Path $caseRoot ('demo-' + [guid]::NewGuid().ToString('N'))
node tools/test_redesign_flow.cjs $port "$caseRoot/inputs" $dest 30.5
$trial = Get-Content -Raw (Join-Path $dest 'comparison.json') | ConvertFrom-Json
$fitId = $trial.rows[-1].fit.id
& $py tools/score_replacement.py "$caseRoot/held-out/bolted.json" ".work/surface/$fitId"
& $py tools/surface/test_redesign_check.py -v
```

Open the URL from `replay.txt` while that local server and its job files are available. For manual operation use Scan to CAD, turn off **Reuse saved CAD**, drop the STL, select the rectangular support, choose **Compare lighter solids** and review the locks and force rows. Use Guided generation 02 with the targets above, then **Verify with both solvers** followed by **Check assembly**. The report distinguishes the initial screen, solver result and geometric fit. The full kit contains the paired print files, prediction table, blank readings and [bench protocol](bench-protocol.md). No printer command is produced.

![Recovered synthetic support](redesign-before.png)

![Checked replacement in place, same camera and scale](redesign-installed.png)

### Results with extra mass margin

The first B30 geometry saved 30.03% relative to the recovered reference and 29.99% relative to the exact nominal blank. To check robustness against this distinction, a stricter 30.5% mass target was also run with the same forces, constraints and material. A second run from a fresh scan reproduced the result. The part weighs **121.938 g** versus **175.525 g recovered** and **175.425 g nominal**. Reductions are **30.53%** and **30.49%**, respectively. Fasteners are excluded from both. The swept version was the only one of six to survive. The channel failed the wall check and four others exceeded the motion limit.

| Solver | Force | Maximum motion, mm | Rise vs own baseline | P99, MPa | Peak, MPa |
| --- | --- | ---: | ---: | ---: | ---: |
| WebGPU | 250 N −Z | 0.001114 | 4.30% | 1.611 | 4.295 |
| WebGPU | 150 N +Y | 0.000415 | 3.59% | 0.640 | 1.588 |
| NGSolve | 250 N −Z | 0.001079 | 4.26% | 1.535 | 2.928 |
| NGSolve | 150 N +Y | 0.000406 | 3.56% | 0.620 | 1.123 |

The maximum fine-grid disagreements were below 3.29% on motion and 4.98% on P99. The largest mesh changes were below 1.00% and 3.31% respectively. The held-out geometry checks above were repeated on the updated shape. The bore, assembly gap, profile spacing and envelope bounds were unchanged.

For the boom, Auto also ran all nine depth and family combinations. Two light-cut exports initially missed the STEP volume gate by about 0.003 mm³ around a tapered vent. A straight landing included in the cut volume budget resolved both failures without relaxing the check. All nine geometries passed readback. None passed the performance brief. A is still rejected.

### Test pieces

Both full-size STLs are rotated and translated into a common print convention. For each file verify the hash, positive signed volume, closed edges, minimum Z and inverse registration. The observed maximum transformation error was below 0.000004 mm. In `bench/predictions.md` the solver observable is the signed displacement component averaged over the loaded sleeve, computed as applied load work divided by resultant magnitude. For 250 N the predicted increase was about 0.041 µm and for 150 N about 0.011 µm. Test resolution and fixture matching matter. No physical measurement was performed.

### Remaining limitations

This release supports synthetic rectangular beams and plates with a row of through bores. Only a constant-section powder-process plate in a supported assembly can reach the assembled kit action. Manual edits outside the representable locks block this route. Generation uses parameterised solid families, and the shoulder proportions were chosen in a separate strain-energy-guided study. The browser does not automatically infer physical loads, model contact or solve general freeform inverse design. The mesh checks are engineering screens. No production, service life or physical validation claim follows.
## Milestones

| Version | Evidence |
| --- | --- |
| 0.55 | Checked scan revision → selected structural input → saved workspace → original revision. Scanner coordinates and input bytes survive. |
| 0.56 | Independent noisy fixtures, held-out geometric scoring, review of mating interfaces and infeasible brief rejection. |
| 0.57 | Family search from the saved brief with solid candidates and a generation replay. |
| 0.58 | Final surface, restored interfaces, two-solver refinement and explicit rejection reasons. |
| 0.59 | Replacement in assembly, local interference check and export readback. |
| 0.60 | Repeatable browser demonstration, measured results, printable specimen and bench test plan. |

Retain failed attempts. If targets are missed, report the measured shortfall and keep the original criteria visible.

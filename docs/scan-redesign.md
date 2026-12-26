# Design X3D v0.60 target

**Drop in a scan. Select a part. Give the workbench a design brief. Inspect a lighter replacement in place, trace every change and test the predictions on a bench.**

v0.57 generates solid alternatives for both synthetic scans, screens them on WebGPU and rejects the impossible brief. Independent mechanical verification, reassembly and bench testing remain ahead.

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

The loopback replay URL points to local browser-reported measurements and generated revisions. A JSON comparison, native FreeCAD history and individual STEP/STL files are available. The recovered STEP is the base of each history. Boxes, cylinders and loft operations remain editable. Loft section wires have editable placements and stored dimensions. Original scan fitting history stays on the source revision. Current wall checks use construction dimensions. Finite-element refinement, tool and support access, exact assembly verification and independent checks remain necessary.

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

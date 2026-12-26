# Design X3D v0.60 target

**Drop in a scan. Select a part. Give the workbench a design brief. Inspect a lighter replacement in place, trace every change and test the predictions on a bench.**

v0.55 connects a reconstructed body to the structural workspace. All numerical targets below are prospective. The project still needs the two independent fixtures, complete end-to-end trials, final verification and bench protocol.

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

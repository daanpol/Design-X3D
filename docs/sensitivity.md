# Sensitivity-guided design · v0.36

[Open generation five](http://127.0.0.1:5230/solutions.html?generation=5). Choose **Hide lineage** for a larger working area. Rotate the turquoise parent and select a letter to highlight its two measurements. Pick one of the four prediction cards to inspect the corresponding finished child. In **Cage**, scrub the movement from the parent to the child. **Face edit** points the camera at the leading change.

![Scan, predictions, finished arm and independent checks](sensitivity.png)

## What the experiment found

The [fourth generation](feedback.md) added material near the mounting end. Its two finalists had higher mean stress in the original probe than their parent. This run chose Spread support 1 because it had the largest repeatable relative P2 increase over the source. It kept the original 2.5 mm probe centred at approximately (4.613, 22.432, 6.791) mm for the 500 N load.

Eight real finished solids tested the two directions of four local changes. Each WebGPU H8 measurement used the identical 323 solid cell centres. The parent mean was 9.85335 MPa. Negative changes indicate lower mean stress.

| Zone | Inward Δ MPa | Outward Δ MPa | Direction used in the combined design |
| --- | ---: | ---: | --- |
| A | −0.02211 | +0.02213 | Trim |
| B | +0.00291 | −0.00245 | Grow |
| C | +0.01141 | −0.00943 | Grow |
| D | −0.00356 | +0.00298 | Trim |

The largest response came from A. The second largest came from C, 57.8 mm from the target on the other branch. The trial at C changed stress more than either trial at B or D. The optimizer then built four new solids and solved the full geometry of each.

| Proposal | Predicted H8 mean (MPa) | Measured H8 mean (MPa) | vs parent | Mass (g) |
| --- | ---: | ---: | ---: | ---: |
| Half step | 9.84229 | 9.84352 | −0.100% | 219.272 |
| Full reach | 9.82194 | 9.82138 | −0.324% | 219.232 |
| Paired edit | 9.82443 | 9.82460 | −0.292% | 219.307 |
| Weighted edit | 9.81351 | 9.81401 | −0.399% | 219.301 |

## Independent checks

The two lowest eligible measured H8 means advanced to a quarter-cell shifted H8 grid and a fresh adaptive NGSolve P2 solve for both loads. The table shows the 500 N case at the last observed pass.

| Shape | H8 peak (MPa) | Shifted H8 peak (MPa) | P2 peak (MPa) | P2 probe mean (MPa) | Faces intersecting probe |
| --- | ---: | ---: | ---: | ---: | ---: |
| Parent | 26.360 | 27.106 | 47.524 | 11.478 | 517 |
| Full reach | 26.277 | 27.135 | 48.287 | 11.378 | 436 |
| Weighted edit | 26.326 | 27.132 | 44.877 | 10.245 | 73 |

**Both candidates remain on hold.** The parent and child P2 means use area-weighted boundary stresses. The H8 means use solid cells in the same sphere. Compare changes within each solver. Full reach reduced the P2 local mean by 0.9% but increased the whole-part peak. The weighted edit moved the peak about 53 mm and the independent solver refined a different area. The apparent 10.7% local reduction is confounded by coarser sampling in the child. The probe warns if triangle counts per sampled area differ by a factor of two or more. This is a review aid. It cannot establish convergence.

![Local P2 mesh density and the fixed comparison point](sensitivity-probe.png)

The original source and both finalists hit the refinement limit. Both children exceeded the original source's peak on both H8 grids and the final P2 mesh. No revision was accepted. These small screening changes do not establish strength or service life.

## Run on your own cage

1. In [Studio](http://127.0.0.1:5230/studio.html), open a verified wrap, choose **Evolve generations** and finish a generation. The [local solver setup](evolution.md) is required.
2. Select **Sensitivity scan**. The option requires a held parent whose P2 peak exceeds the original source and repeats within a design cell on the last two passes. The scan chooses the largest relative increase, preserving an earlier target centre when the new peak is still inside that probe.
3. Choose **Plan only** to stage the scan, or a generation budget to run automatically. **Measure parent** establishes the fixed cell set. Step through individual trials or choose **Run search**. Stop and reopen the same project in this browser to resume. Each complete step saves atomically.
4. Select a child and choose **Inspect LC1** in the independent feedback panel. Compare refinement levels with mesh lines on. The source, contacts, manual locks and previous generations are preserved.

## How directions are chosen

The first anchor is near the target. Additional anchors favour separated, loaded regions. The offset falls to zero over six cage pitches along connected editable edges. Inward and outward tests request ±0.26 pitch at the centre, subject to the same thinning, lock and travel limits. The finite difference is the difference of the two H8 means divided by twice the nominal step in mm. It estimates sensitivity to the commanded change, including the effects of subdivision, bore reconstruction and voxel sampling.

A pair cannot contribute if geometry checks fail, cell membership changes or the two solids coincide. The direction with the lower measured mean is used only if it beats the parent. Proposed distances are weighted by the square root of the relative measured benefit. The first-order prediction adds each nominal change multiplied by its estimated slope. The measured result determines the shortlist. The ordinary source checks and P2 regional checks remain in force. If fewer than two separated regions are available or no usable pair improves the objective, the scan stops.

## Tests and data

Run `node tools/test_sensitivity.mjs`, `node tools/test_generations.mjs` and `node tools/test_feedback.mjs`. With Playwright, Chrome and the server available, run `node tools/test_sensitivity.cjs 5230`. The [recorded study](../wwwroot/generations-arm/results.json) includes the probe cell set, trial hashes, control locations, direction tests, predicted and measured means and full solver reports. The viewer shows reduced previews. All simulations used full finished solids.

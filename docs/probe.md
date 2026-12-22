# Stress probe · v0.32

[Open the linked comparison](http://127.0.0.1:5230/probe.html) or select **Compare regions** on an independently refined design in [Studio](http://127.0.0.1:5230/studio.html).

![A 5 mm probe on the evolved arm and rejected 4 mm blend](probe.png)

## Compare one location across designs

1. Choose two results and a load. Use **A peak** or **B peak** for the last P2 pass of either design. The hotspot table ranks the recorded peak locations by the change in local maximum in MPa. It samples the reported sites only.
2. Click either surface to place a probe. The centre stays in the same XYZ coordinates through load, mesh and model changes. Drag to rotate and scroll to zoom both parts together. **Focus probe** aims toward the selected region. **Fit both** restores the whole-part view.
3. Adjust the probe radius and stress threshold. For the recorded example, the starting radius is 5 mm and the display threshold is 20 MPa. In a saved run the radius starts at two design cells and the threshold at half the first model’s final peak. Neither setting changes the brief.
4. Switch mesh passes individually or together. With only one refined solid, A starts at its first solve and B at its last. The graph shows the selected metric across all available passes. A dashed circle marks the projected sphere and a solid line marks its intersection with visible geometry.
5. Export the measurements for the active load across both mesh histories as CSV. Each row includes the STL hash, load, mesh pass, probe location, radius and threshold. The URL also keeps the pair, load, passes and probe settings. Local project URLs require the original browser profile and server origin.

## Recorded example

The [v0.31 trials](relief.md) use the same material, design coordinates and two loads. These numbers come from the stored NGSolve layers. No new solve is required. At A's final LC1 peak (4.71, 22.39, 57.97) mm, a 5 mm radius gives the following result on the final refinement of each model.

| Measurement | Evolved arm | 4 mm local blend | Change |
| --- | ---: | ---: | ---: |
| Sampled surface area | 116.84 mm² | 116.10 mm² | −0.6% |
| Area-weighted mean | 5.63 MPa | 3.51 MPa | −37.6% |
| Area-weighted P95 | 20.56 MPa | 15.17 MPa | −26.3% |
| Area above 20 MPa | 7.786 mm² | 2.408 mm² | −69.1% |
| Highest local sample | 43.97 MPa | 74.07 MPa | +68.5% |
| Whole-part peak | 43.97 MPa | 81.32 MPa | +85.0% |

A smaller area crossed the display threshold while the highest local sample rose. B's whole-part maximum also moved outside the sphere. Both maximum stresses remained sensitive to refinement. The trial stays rejected and the original remains on hold.

## What is measured

Each triangle carries the von Mises sample from the centre of its adjacent P2 tetrahedron. The sphere cuts the triangle plane in a disk. We split each edge at the disk crossings, integrate signed triangular and circular sector areas, then weight each face by its intersection area. A face with zero area contributes nothing. The P95 is the first sample where accumulated area reaches 95% of the total. The threshold tally uses strictly greater than. Missing surfaces and undefined relative changes display a dash. The area warning at 10% is a viewing cue.

The sphere counts every intersected surface, including hidden walls. Compare the sampled areas and inspect the two meshes. A fixed world location can cover different material after a geometry change. The local maximum can depend on a tiny intersected triangle. The whole-part peak uses the original volume report, including interior cells. Mesh convergence and acceptance rules are unchanged. This viewer cannot establish safe loads.

## Checks

Run `node tools/test_patch_metrics.mjs` for analytic intersections, uneven subdivision, threshold, incompatible loads, association with a saved trial, and area invariance on 16 recorded mesh layers. With Chrome and Playwright installed, run `node tools/test_probe.cjs 5230` against the local app for linked picking, camera controls, model switching, CSV, reload and mobile layout.

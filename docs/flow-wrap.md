# Flow Studio · fit a cage to an STL

[Play the saved survey pod](http://127.0.0.1:5230/flow/?demo=wrap) · [Original STL](../wwwroot/flow/pod/survey.stl) · [All trials and loads](../wwwroot/flow/pod/study.json) · [Two-element wing](flow-evolve.md)

![Flow Studio displaying the fitted cage and original collar](flow/mesh-cage.png)

## Inspect the saved run

Choose **G00** for the input or press **Play** to step through the three generation leaders. Left and right arrow keys also step between frames. **Original** overlays the starting cage. **Best** jumps to the lowest Standard drag that passed both grid checks. In Solid, the cage and body move together between results. Exports always use the selected endpoint. In the flow layers, frames switch directly so each field stays with its own geometry.

The pod is a synthetic 1,650 × 670 × 490 mm body. Its 13,440 faces share 6,722 distinct vertices. I kept all 640 vertices of the centre collar fixed, held length constant and chose a 99% minimum volume. The objective was drag alone at the displayed 32 m/s. The pod has nearly zero vertical force.

| Generation | Standard drag (N) | Fine drag (N) | Original volume |
| --- | ---: | ---: | ---: |
| G00 | 193.83 | 167.80 | 100.00% |
| G01 | 185.68 | **160.37** | 99.01% |
| G02 | 186.03 | 160.60 | 99.05% |
| G03 | **185.65** | 160.68 | 99.11% |

G03 reduced drag by 4.22% on Standard and 4.24% on Fine relative to G00. The Standard advantage over G01 is only 0.03 N. Fine favours G01 by 0.30 N. Treat these shapes as close alternatives. The apparent precision of the display exceeds the accuracy of this preview.

![Standard flow field on the selected survey pod](flow/mesh-lines.png)

## Use another solid

1. **Import STL** accepts closed binary STL in millimetres with +X downstream and +Z up, up to 500,000 triangles. Orient the part before import. In Wind tunnel choose **Fit a cage to this STL**. Importing while Cage is open starts the fitting step directly.
2. In **Edit locks**, choose **Lock** and brush over attachment points, seats or other surfaces that must retain their exact source coordinates. Each stroke starts with the hit triangle and expands over connected vertices. **Erase** releases vertices. **Orbit** or Escape returns to the camera. The radius is shown in source millimetres.
3. Pick one of nine rings in the viewport or the side panel. Change width, height or rise. A manual edit pins that ring's settings for all trials. Neighbouring rings can still influence the same surface. Use paint where the actual vertices must remain fixed. Painting a changed area returns those vertices to the source. Undo retains up to 15 edits.
4. Choose a minimum enclosed volume of 90–100% of the original STL. The reference for the forces is the edited starting mesh. Choose a force constraint below and click **Run search on GPU**. Changing locks, ring settings, volume or objective invalidates the previous search. Save results first if needed.
5. **STL** downloads the selected geometry in the original coordinates and units. **Original STL** downloads the input bytes. **Setup** saves the edit state, source fingerprint and any trial report. To resume, open the exact original file and **Load setup**. Only settings and locks are restored. Run the search to regenerate fields. **Tunnel** opens the selected shape at the same scale with its Standard field when available.

![Painted vertices on a shroud with an axial through-hole and a pinned middle ring](flow/mesh-paint.png)

### Force constraints

Every retained change must lower drag on both grids compared with the starting mesh on the corresponding grid.

| Choice | Additional test on each grid |
| --- | --- |
| Minimise drag | None |
| Retain downforce | Downforce must stay between 100% and 101% of the positive starting downforce. |
| Retain vertical load | Signed vertical force must stay within the larger of 5% of the initial magnitude and 1 N. |
| Limit vertical force | Magnitude must stay below or equal to the larger of the initial magnitude and 1 N. |

## Checks on other shapes

The translated shroud has 6,144 triangles, an axial opening and an offset origin. A hand edit widened the middle ring by 0.5%. The brush locked 25 vertices in this run. G02 reduced Standard drag from 827.29 to 820.47 N and Fine drag from 729.30 to 716.28 N. The exported STL retained its connectivity, the painted coordinates and the open bore. Repeating the stroke by hand may select a different set of vertices.

I also exported the original two-element wing from **Evolve** and reimported the STL with the **Retain downforce** objective. This test exercises the generic cage on a thin multi-part mesh. The importer centres and scales the model, so absolute forces differ from the wing-specific study.

| Generation | Standard drag (N) | Standard downforce retained | Fine drag (N) | Fine downforce retained |
| --- | ---: | ---: | ---: | ---: |
| G00 | 714.98 | 100.00% | 666.65 | 100.00% |
| G01 | 712.68 | 100.35% | 673.60 | 98.19% |
| G02 | 712.02 | 100.31% | 665.30 | 98.00% |
| G03 | 711.85 | 100.31% | 664.52 | 97.24% |

**G00 was retained.** G02 and G03 decreased drag on both grids, but the Fine downforce missed the lower bound. For the separate two-cage wing study, [play Evolve](http://127.0.0.1:5230/flow/?demo=evolve).

## How it works

The importer centres and uniformly scales the solid into the preview domain once. The same transform is used for every candidate. A cage encloses the outside of each longitudinal slab using 16 support directions, including triangle crossings of the slab boundaries. Its 144 nodes visualise nine section transforms. A clamped cubic B-spline blends three controls per ring. Painted vertices have zero displacement. A smoothed weight field softens the transition to moving vertices. All X coordinates, triangle order and connectivity are preserved. Export reverses the preview transform by adding only the changed coordinate offsets to the original file.

The search tests eight variations of the current Standard incumbent in each of three rounds. Changes taper with generation. For the downforce constraint it couples width, height and vertical shear to avoid folding long, thin faces. The other objectives also try this approach when a local change fails the geometry check. Volume correction acts on unpinned rings. Invalid geometry and volume failures are recorded before solving. Short Standard runs use 3,840 steps. Each generation's selected candidate is rerun for 9,600 steps on Standard (25 mm, 1,244,160 cells). The starting shape and each finalist also get 12,000 steps on Fine (20 mm, 2,430,000 cells). Forces average the final quarter. Only Standard fields are stored for display. The loader checks their solid cells against the geometry. If no candidate qualifies on both grids, the starting mesh wins.

### Limits

- This is a global section-based deformation. The envelope spans concavities and gaps, including through-holes. The input triangles carry the detail. Paint critical inner surfaces separately. Thin gaps, clearances or features can change or disappear from the flow grid.
- Input checks cover closed edges, winding and nonzero volume. Trial checks catch large normal changes, collapsed faces and domain overflow. Global self-intersections, minimum thickness, manufacturability and assembly clearances still need independent checks.
- Both grids use the same local D3Q19 WebGPU solver in free air with fixed numerical viscosity. There is no moving road or turbulence model. The display speed scales forces. Effective Reynolds number changes with grid spacing. Imported parts may be scaled, and forces refer to the displayed preview size. Compare designs within one run. These experiments establish neither grid convergence nor real-world performance.
- Saved studies need WebGL 2. Live searches need WebGPU on localhost and enough GPU memory for Fine. A stopped search can retain complete Standard fields marked preliminary.

## Reproduce

From the repository root with Node, a running local app and Playwright with Chrome available for the browser checks, run the following.

```sh
node tools/test_flow_wrap.cjs --unit
node tools/test_flow_wrap.cjs 5230
node tools/test_flow_wrap.cjs 5230 --full --wing
node tools/test_flow_evolve.cjs 5230
node tools/test_flow.cjs 5230
```

The unit tests also run without Chrome. The browser test checks playback, export during animation, setup matching, a translated annular shroud, brush and ring persistence, cancellation, an open mesh, the tunnel handoff and a narrow screen. With `--full`, the shroud goes through the full GPU search instead of cancellation. The optional `--wing` exports G00 from Evolve, imports it into Cage and checks the downforce rule after a live search. Add `--shots` to refresh the pictures. `node tools/flow-pod.cjs` writes the sample STL. `node tools/flow-wrap.cjs 5230` rebuilds solved data in `.work/wrap-replay`. Append `--publish` to replace the bundled fields, and rerun the tests. Close rankings can vary with hardware.

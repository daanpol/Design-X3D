# NA / 01 • Printed roadster study

[Individual part simulations](parts/README.md) · [Offline inspector](parts/index.html) · [Film](NA01.mp4) · [13-page report](NA01-report.pdf) · [Blender 5.1 scene](NA01.blend) · [Wall time](time.csv)

![The roadster, rolling structure, detail and four structural groups](Collage.png)

Open `index.html` locally for the film and full-resolution gallery. The concept combines NA Miata dimensions with a new spaceframe and assumed rear hardpoints. The two comparison structures have the same suspension package and final screen limits. The study does not estimate a factory shell mass or establish vehicle safety.

**202.18 kg steel versus 134.68 kg printed** on the idealized member model. Assuming 12% additional steel mass and 25% additional printed mass changes the advantage from 67.5 to 58.1 kg. A one-off rolling-chassis scenario comes to approximately €418,000 before VAT. Bodywork and drivetrain are illustrative.

## Evidence

- [Member schedule](members.csv), [section and load data](study.json), [steel search](steel-search.csv), [printed search](print-search.csv), [narrow arm search](upper-search.csv)
- [OpenSees cross-check](crosscheck.json), [cost and sensitivities](audit.json), [nominal clearance flags](clearance.csv)
- [Original motion sweep](motion-before.csv) and [revised sweep](motion.csv). The 204 positions sample upper arm clearance to an idealized coil cylinder. They do not prove all moving hardware fits.
- [Structural model](structure.png), [stress plot](stress.png), [running gear](chassis.png), [exploded assembly](exploded.png), [front](hero.png) and [rear](rear.png).

## Replaying the analysis

The scripts run from the Design X3D root. The study used Python 3.10, NumPy 2.1, SciPy 1.15 and Pillow. Use a separate Python 3.12 environment with NumPy and openseespywin 3.7.1.2 on Windows for the second solver. The report uses ReportLab, standard Windows Segoe UI and Consolas fonts, and Poppler. Running the following commands replaces generated study data. Work on a copy if retaining the published run.

```powershell
New-Item -ItemType Directory -Force .work/chassis
python tools/chassis/search.py
python tools/chassis/motion.py
python tools/chassis/clearance_edit.py
py -3.12 tools/chassis/verify.py
python tools/chassis/test_results.py
```

The first search writes the two finalist histories. The clearance pass reads those parent sections, preserves the first sweep, selects the lightest eligible revised upper section and recomputes the audit, figures and motion. The first six study rounds used evolving geometry and limits. The scripts represent the last frame and local correction. Earlier iteration totals in the report are historical. The final two search tables contain catalog indices in the order of the JSON catalogs. The audit uses mm, N and kg.

The scene is a visualization with idealized interfaces, overlapping visual bosses and closed tube ends. The member sections in the numerical model are hollow. Use measured pickup geometry and new joint solids for detailed engineering. The full-frame calculation uses direct stiffness and OpenSees, replacing the earlier single-arm voxel/tetrahedral workflow for this scale. Neither solver validated the Blender mesh.

## Blender and film

Run Blender in background mode from the repo root, for example `blender -b --factory-startup --python-exit-code 1 -P tools/chassis/studio.py -- save`. The available modes include `stills`, `parts`, `evidence`, `sweep` and `film`. The editable scene has 432 frames and seven markers. The movie is a separate 633-frame edit with the early frame proposal, the revised search, a dedicated droop test, a staged assembly and original stereo score. The assembly footage illustrates the pre-clearance layout. The numerical results, final stills and editable file include the narrower upper links.

Raw image sequences are local working files. The edit script expects the historical frames in `.work/chassis/frames`, the revised animation in `framesB` and the droop analysis in `motion`. The MP4 is included. Check the local gallery with Playwright and Chrome via `node tools/chassis/test.cjs`.

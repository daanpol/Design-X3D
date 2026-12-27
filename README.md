# Design X3D · v0.60

**Scan → editable CAD → lighter solid → two solvers → installed assembly → printable test pair.** [Reproduce the browser workflow](docs/scan-redesign.md#reproduce-the-v060-demonstration). A synthetic support lost 30.53% of its mass with 4.30% worst predicted motion increase. The boom failed its stiffness limit. The [bench protocol](docs/bench-protocol.md) remains unperformed.

![Reassembled swept support with original recovered fasteners](docs/redesign-installed.png)

[Inspect a replacement in the recovered assembly](docs/scan-redesign.md#reassemble-and-inspect-a-verified-replacement). Check the fit and download both the assembly and the individual replacement, with native FreeCAD history, verified STEP and STL files, SolidCraft imports and the simulation record.

[Verify finished designs with WebGPU and NGSolve](docs/scan-redesign.md#two-solver-verification). The synthetic support met the supplemental 30% mass and 5% motion targets in simulation. The original boom missed its motion target. Inspect the cases, refinements and stress differences before drawing conclusions about the part.

[Compare lighter solids](docs/scan-redesign.md#search-the-checked-solid). Select a recovered rectangular blank or bored plate in Scan to CAD, confirm the locks and loads, then replay native FreeCAD alternatives with WebGPU displacement and stress screens. [Review the measured shortfalls](docs/scan-redesign.md#first-webgpu-screen) before choosing a design for verification.

[Recover a multi-part scan](docs/scan-history.md#fit-separate-closed-shells), check proposed mating bores and review a design brief before simulation. [Reproduce the two noisy scan benchmarks](docs/scan-redesign.md#frozen-tests-and-current-evidence).

[From scan to structural design](docs/scan-history.md#redesign-a-reconstructed-part). Select one body in Scan to CAD, carry the checked geometry and revision into Topology, review interfaces and loads, then open a saved project. See the [v0.60 engineering challenge](docs/scan-redesign.md) for the next milestones and predeclared benchmark.

[Drop a scan](http://127.0.0.1:5230/scan/) · [Recovery methods and checks](docs/scan-history.md)

[Edit individual solids](docs/scan-history.md#edit-individual-solids). Split a reconstructed body with a plane, join adjoining parts or cut a straight bore. Preview the change, rebuild the CAD, inspect the checks and open any earlier revision. Try splitting and rejoining the supplied mount through its centre hole.

[Separate a scanned lever valve into solids](docs/scan-history.md#separate-a-lever-valve-into-solids). Replay the split from coloured scan patches to individual watertight solids, inspect inferred faces and download the checked STEP and STL parts together. This experimental route fits the exterior of twin-elbow valves. The internal passages are filled.

[Recognise a pipe elbow](docs/scan-history.md#recognise-and-correct-an-elbow) from two cylinder ends. Compare the earlier fits with the proposed bend, adjust both diameters and the outside radius, then save an editable FreeCAD loft.

[Review recognised features](docs/scan-history.md#review-a-partial-scan) on a complex scan. Pick a cylinder, plane or saddle fillet in the viewer, adjust its dimensions and compare the fit before building editable FreeCAD references.

[Open the pipe tee](http://127.0.0.1:5230/scan/?sample=tee) and choose **Reconstruct hollow tee**. Move the section plane through the reopened STEP, turn on **Scan trace** and compare the cyan scan contour with the orange cut faces. Open **Passages** to edit the bore diameters and build a revision. The converter checks both the STEP and the SolidCraft round trip for obstructions.

![Section through a recovered tee with three open ports and editable saddle](docs/surface/tee-section.png)

## Scan to CAD

Drop a binary STL in Scan to CAD or Surface Lab. Inspect the cleaned mesh, compare it with the reconstructed surfaces and edit dimensions in a new revision. For supported machined parts, the local converter writes native FreeCAD and SolidCraft histories. Smooth lofts retain their history in FreeCAD. Open or complex scans may yield partial surface references or just a cleaned mesh.

## Guided segmentation

[Open the vented bonnet](http://127.0.0.1:5230/surface/?case=hood) · [Paint a region and fit a CAD sheet](docs/segmentation.md) · [Local setup](docs/surface.md#optional-local-conversion-on-windows-x64)

![Two grown body panel regions and a centre cut](docs/surface/paint-regions.png)

Paint a few triangles on a scan, mark a cut and grow the colours around creases and openings. Fit one region at a time, check the reopened STEP against the selected mesh and compare adjacent rims. The synthetic bonnet example preserves both vent openings. The two independent sheets passed a 0.1 mm sampled fit tolerance.

## Automatic multi-surface reconstruction

[Inspect a bent cover](http://127.0.0.1:5230/surface/?case=cover) · [Check curvature at the shoulders](http://127.0.0.1:5230/surface/?case=blend) · [Inspect a solid housing](http://127.0.0.1:5230/surface/?case=machined) · [How reconstruction works](docs/multi-surface.md)

![Separating the nine recovered faces of a bridge cover](docs/surface/exploded.png)

Surface Lab can reconstruct several joined CAD surfaces from an unlabelled STL. Switch between the input triangles and the reopened STEP, isolate a face, or select a seam to check where the two sides meet. The cover recovers four planes, four circular bends and one curved roof. All eight seams pass the sampled tangency check. The flanges retain all four openings.

## Scan repair

[Review a damaged curved panel](http://127.0.0.1:5230/surface/?case=panel) · [Scan repair, examples and limits](docs/scan-repair.md)

![Reviewing two missing regions while preserving four round ports](docs/surface/repair.png)

Open a binary STL in the browser, review likely scan gaps and approve individual curved patches. The original stays available. A trimmed panel fit can reconstruct a single smooth sheet around its openings. Design X3D reopens the STEP to check boundary topology, surface distances and protected points before offering it as a new revision.

## Surface Lab

[Open Surface Lab](http://127.0.0.1:5230/surface/) · [CFD generations](http://127.0.0.1:5230/surface/?run=flow) · [FEA generations](http://127.0.0.1:5230/surface/?run=fea) · [Installation, results and limits](docs/surface.md)

![A fitted quad cage and protected centre collar in Surface Lab](docs/surface/cage.png)

Inspect a fitted mesh, a subdivision preview, the reopened STEP and a two-way deviation report. A local search adds controls where the measured flow or stress suggests an edit. Pinned coordinates remain fixed. STEP conversion is a separate revision with its own geometry and simulation checks. The included examples work without the optional Meshsmith converter. Live conversion runs locally on Windows.

## Flow Studio · STL cage

[Open the STL cage](http://127.0.0.1:5230/flow/?demo=wrap) · [Workflow, results and limits](docs/flow-wrap.md) · [Original survey pod](wwwroot/flow/pod/survey.stl)

![Survey pod, fitted cage, painted collar and generation timeline](docs/flow/mesh-cage.png)

Flow Studio now fits a nine-ring cage to a closed binary STL. Paint areas to keep fixed, adjust sections, then run a local WebGPU search. Play the baseline and three generations, inspect their flow and export the selected mesh in the original coordinates. The included survey pod retained 99.11% of its volume and reduced simulated drag by 4.22% on Standard and 4.24% on Fine. The grids rank the best two shapes differently.

## Two-element wing

[Play the wing generations](http://127.0.0.1:5230/flow/?demo=evolve) · [Search method, results and limits](docs/flow-evolve.md)

![Flow Studio showing the final subdivision cage and generation timeline](docs/flow/evolution.png)

Evolve adapts the main wing and flap with two subdivision cages. The original, eight generation leaders and their Standard-grid fields are ready to inspect. Generation 8 reduced simulated drag by 2.77% on Standard and 2.01% on Fine, with downforce within 1% of the original on each grid. These are low-Reynolds-number preview results.

## Flow Studio

[Open Flow Studio](http://127.0.0.1:5230/flow/) · [Compare two solved flap angles](http://127.0.0.1:5230/flow/?demo=flap) · [Study, limitations and tests](docs/flow.md)

![Flow Studio showing a two-element wing with streamlines](docs/flow/overview.png)

Edit a two-element wing or open a closed binary STL. Explore pressure, wake, curl, a velocity section and animated traces without changing the camera. WebGPU runs a coarse 3D free-air simulation locally. Two saved fields are available without WebGPU. These results are for comparing concepts at matching settings. The native [FluidX3D tunnel](http://127.0.0.1:5230/tunnel.html) remains available for separate studies, including moving-road cases.

[NA / 01 printed roadster study](docs/chassis/README.md) · [Part simulations](docs/chassis/parts/README.md) · [Full report](docs/chassis/NA01-report.pdf) · [Blender film](docs/chassis/NA01.mp4)

[Explore the sensitivity scan](http://127.0.0.1:5230/solutions.html?generation=5). Compare eight controlled cage perturbations, inspect the predicted and measured stress changes for four new shapes and review both finalists with WebGPU H8 and NGSolve P2. [Results, method and tests](docs/sensitivity.md).

[Inspect the fourth generation](http://127.0.0.1:5230/solutions.html?generation=4). Follow a recurring stress peak from a parent’s independent P2 solve to an editable cage region. Compare two reinforcement widths, then inspect the same location on the parent and the finished child. [Feedback method, results and limits](docs/feedback.md).

[Explore three generations](http://127.0.0.1:5230/solutions.html?generation=3). Trace a design to its parents, compare mass against displacement or stress, and inspect the two finalists in each generation with WebGPU H8 and NGSolve P2. [Results, method and tests](docs/generations.md).

[Watch five shapes compete](http://127.0.0.1:5230/solutions.html). Replay the cage changes, inspect finished solids, then follow the two finalists through shifted WebGPU and adaptive NGSolve checks. In Studio, select **Evolve generations** on a checked subdivision cage to run a new search. [Recorded results, ranking and limitations](docs/solutions.md).

[Compare the same region on two designs](http://127.0.0.1:5230/probe.html) with the linked stress probe. Click either surface, adjust the radius and inspect the local average, maximum and area above a chosen stress. Switch loads and refinements or export all passes as CSV. In Studio, choose **Compare regions** on a refined design. [Method, recorded results and tests](docs/probe.md).

[Compare local stress relief trials](http://127.0.0.1:5230/relief.html) on the three-bore arm. Inspect the original and two rounded alternatives under both loads. Studio can now find inside corners near mesh-sensitive peaks, test local PicoGK blends and rerun WebGPU and NGSolve on each finished solid. Both examples failed the checks, so the original stayed selected. [Method, results and limits](docs/relief.md).

[Inspect the recorded mesh refinement study](http://127.0.0.1:5230/convergence.html) on both versions of the arm. Switch loads, compare the four tetrahedral meshes and zoom to a peak. Studio now refines locally when WebGPU and NGSolve disagree. An unresolved stress peak keeps the design on hold. [Method, thresholds and tests](docs/convergence.md).

[Replay stress-driven shape evolution](http://127.0.0.1:5230/studio.html?evolve=1) on the three-bore arm or enable **Evolve shape** on a fitted cage. Inspect where the solid grows, trims and bends, see rejected trials roll back, then compare the starting and final finished STLs with two FEA solvers. [Workflow, checks and limitations](docs/evolution.md).

[Run the Pareto design search](http://127.0.0.1:5230/studio.html?frontier=1) on a two-foot bridge or import your own geometry. Compare competing solid designs, change priorities, inspect the subdivision wrap and cross-check the recommended STL using NGSolve. See the [setup, methods and limits](docs/trade-study.md).

**New in v0.27** — [Explore the titanium redesign](http://127.0.0.1:5230/titanium.html). Compare a material swap with a new open truss, filter 18 designs by mass and movement, and inspect the same seven load cases with two solvers. [Study notes and reproduction steps](docs/titanium.md) explain the higher stress and the limits of this suspension concept.

**New in v0.26** — [Explore the MX-5 front lower wishbone](http://127.0.0.1:5230/wishbone.html). Trace seven road events through the upright, inspect ten shapes, then compare WebGPU and NGSolve on the machined concepts. The [study notes](docs/wishbone.md) separate donor measurements from design assumptions and explain the limits of the checks. This is a concept study for simulation, with no vehicle-fit or road-use approval.

**New in v0.25** — [Replay the bearing correction](http://127.0.0.1:5230/repair.html?replay=1). See where stress concentrated, how the subdivision cage grew around the fixed cut and how both solvers checked the finished STL. The refined radial seat peak fell from 25.89 to 20.61 MPa at a cost of 2.99 g. [Inspect the method, animation and limitations](docs/seat-correction.md).

[Thermal CFD on NVIDIA](http://127.0.0.1:5230/thermal.html) shows three OpenRheo natural convection cases. Switch between temperature and velocity, inspect individual cells or export a slice. See the [build and verification notes](docs/thermal.md).

**New in v0.24** — [Compare the two FEA solvers](http://127.0.0.1:5230/compare.html). Inspect WebGPU and NGSolve results on three finished arm STLs, toggle the tetrahedral mesh, sample shared locations and download the paired stresses. See the [reproduction guide](docs/solver-comparison.md).

**New in v0.23** — [Redistribute material](http://127.0.0.1:5230/bearing.html?balance=1) under a mass cap. Inspect inward and outward cage movement, paint locks, enforce collar thickness and run two or three load cases together. The example reaches 206.94 g. [Inspect the exported STL checks](http://127.0.0.1:5230/bearing.html?balance=1&verify=1) or read the [method, results and limits](docs/redistribution.md).

**New in v0.22** — [Replay the bearing-seat study](http://127.0.0.1:5230/bearing.html). Watch stress in the finished arm guide the next cage change. Compare solved passes, inspect the machined section, reverse the load and rerun on WebGPU. The [study guide](docs/seat-study.md) explains the fixtures, measurements, limits and exports.

**New in v0.21** — [Edit the mounting details](http://127.0.0.1:5230/bores.html?features=mounts) or [inspect the thread](http://127.0.0.1:5230/bores.html?features=thread). Select a bore and choose **Cutaway** to inspect the inside of a machined feature. The editor supports counterbores, countersinks, bearing seats, spotfaces and a custom helical thread. Save features locally, export a closed STL or keep the cuts live in Blender. See the [machining guide](docs/machining.md) for measurements and limits.

**New in v0.20** — [Inspect the Boolean cuts](http://127.0.0.1:5230/bores.html) in the optimised arm. Compare the subdivided surface before and after drilling, look through the bores and export the cut STL. Open **Bore cuts** on a saved wrap to use your own features. The [Blender guide](docs/bore-cuts.md) shows how to keep the three operations editable.

**New in v0.19** — [Optimise a subdivision cage](http://127.0.0.1:5230/studio.html?optimise=1). See where material moves, compare each saved step and inspect why other trials failed. A proposal must pass two additional GPU grids before the search can advance. The viewer now shows the whole model at zero section depth, including positive offsets beyond the input box. Read the [cage study](docs/cage-optimisation.md) for measurements and mesh checks.

**New in v0.18** — [Try subdivision wrap](http://127.0.0.1:5230/studio.html?wrap=1) on a generated arm. Inspect the quad cage, adjust the outset in millimetres and compare the rebuilt PicoGK solid under the same loads. To guide the next design, [paint directly on the solid](http://127.0.0.1:5230/studio.html?sculpt=1). See the [surface tools guide](docs/surface-tools.md) for the Blender workflow, measurements and limits.

**New in v0.17** — [Explore 20 structural layouts](http://127.0.0.1:5230/studio.html?gallery=1) under one engineering brief. Browse five design families, sort the verified solids by weight or deflection, then develop four variations from a chosen layout. The [gallery guide](docs/families.md) covers the search, manual edits, contact checks and limitations. The example runs locally and can take several minutes on first use.

**New in v0.16** — [Compare surface blends](http://127.0.0.1:5230/studio.html?refine=1) on the same solid topology. Inspect the base and refined parts side by side, look for ripples in Zebra view, and review the mass, motion, contact and bore checks for each exported mesh. The [surface study](docs/refinement.md) runs independently of the lightest-solid search.

**New in v0.15** — [Open the engineering workspace](http://127.0.0.1:5230/studio.html) or [run the two-load example](http://127.0.0.1:5230/studio.html?demo=1). Save a design brief, lock patches, add material and switch between Manual, Guided and Auto. Inspect remeshed PicoGK alternatives against the source with linked cameras and common field scales. [Workspace guide and limits](docs/studio.md).

**New in v0.14** — [Run the multi-load arm](http://127.0.0.1:5230/structure.html?demo=1&multi=1&view=compare&steps=16&precondition=mg) or [recheck a smooth solid](http://127.0.0.1:5230/structure.html?demo=1&multi=1&view=compare&steps=16&precondition=mg&finish=smooth). Structural studio includes geometric multigrid on WebGPU, interface recognition, up to four load cases, and implicit PicoGK reconstruction. See [settings and limitations](docs/structure.md).

**New in v0.13** — [Structural studio](http://127.0.0.1:5230/structure.html?demo=1&view=compare) runs 3D finite element analysis and topology optimisation locally in the browser. Open a closed mesh, mark protected regions, solve with WebGPU and compare the original with the exported solid. See the [method, tests and scope](docs/structure.md).

**New in v0.12** — [Flight modes](docs/flight.md) compares adaptive and trim-only wings at fixed balance. Replay five steady poses, inspect span loads and change the actuator budget.

**New in v0.11** — Explore [a flying wing and its mirrored subdivision cage](docs/wing.md), including pitch balance, measured propeller curves, range comparisons and editable rails. [Replay the hatchback with a moving road](docs/car.md#moving-road) and compare longer force histories. The studies are local and optional.

**New in v0.10** — [Explore a Pareto frontier](docs/pareto.md) from any completed engineering review. Reweight drag, mass, stiffness and projected wall thickness, pin additional controls and prepare another verified solid. The separate [hatchback study](docs/car.md) compares fixed-size car meshes, shows successive drag improvements and lets you inspect the original and selected wakes.

**New in v0.9** — Open a completed [Shape search](http://127.0.0.1:5230/search.html) and choose **Check engineering limits**. Compare fine-grid drag and lift with protected space, static stress, displacement, mass, projected wall and machine travel. Inspect the 3D fields and use your limits to screen new proposals before CFD. [See the method, example inputs and limitations](docs/engineering.md).

**New in v0.8** — [Shape search](http://127.0.0.1:5230/search.html) can use a Gaussian process to select CFD trials. Compare simulated drag and departure from the original in a 3D gallery, inspect the predictions against actual solver results and extend a completed study with three additional simulations. [Read about the two methods, objectives and grid checks](docs/search.md).

**New in v0.7** — [Shape search](http://127.0.0.1:5230/search.html) generates Freeform cage revisions, verifies their STEP solids and uses measured GPU drag to choose the next pair of shapes. Pause after one case or round, or let the search run through a second grid. Pinned controls, perimeter, extrusion and material volume stay fixed. See the [walkthrough, constraints and limitations](docs/search.md).

**New in v0.6** — [Wind tunnel](http://127.0.0.1:5230/tunnel.html) takes a closed source or verified CAD rebuild through a PicoGK solid mask into a persistent GPU worker. Compare three fairings at equal volume, repeat on a finer grid, inspect the wake and see when the drag ranking changes. This optional personal-use integration requires a separate local copy of [FluidX3D by Dr. Moritz Lehmann](https://github.com/ProjectPhysX/FluidX3D). Read the [setup, licence and limits](docs/tunnel.md).

**New in v0.5** — [Aero](http://127.0.0.1:5230/aero.html?example=foil) compares camber variations at fixed lift. Inspect the pressure difference, section profiles and grid sensitivity, then save a chosen shape as a separate Freeform revision. The linear wing solver estimates induced drag only. Read the [study guide and assumptions](docs/aero.md).

![Wing study with pressure and loading comparisons](docs/aero.png)

[Freeform studio](http://127.0.0.1:5230/cage.html) fits an editable B-spline cage to a rectangular quad mesh. Drag and pin points, subdivide, inspect surface reflections and measure the fit. Save a checked STEP solid for SolidCraft and PicoGK. See the [examples, test shots and limits](docs/freeform.md).

![Freeform studio fitting a canopy with 35 controls](docs/freeform.png)

[Recover CAD](http://127.0.0.1:5230/import.html) recognises concentric bolt circles and three-section circular lofts. Pin a feature against proposed changes, adjust the pitch diameter or reshape the [curved loft](http://127.0.0.1:5230/import.html?example=curved). Compare the unedited rebuild, saved changes and PicoGK field. See [setup, geometry checks and export limits](docs/recovery.md).

A local workspace for testing a generative engineering pipeline. The first benchmark asks a concrete question. How light can an annular gauge be while keeping the bore, fillet and height fixed and meeting an axial displacement limit?

![Original gauge at left and the selected smaller diameter at right, rendered by Blender](wwwroot/sample/preview.png)

The prototype keeps the editable design, analytical surfaces, voxel fields, solver mesh and visualisation separate. One revision records their shared dimensions, coordinate frame, design constraints and measurements. That lets us compare what was preserved with what a different representation can actually recover.

## Start the workspace

Use the [.NET 10 SDK](https://dotnet.microsoft.com/download/dotnet/10.0) on Windows x64 and a browser with WebGL 2. Run from the repository root.

```sh
dotnet restore --locked-mode
dotnet run -c Release
```

| Local page | What to try |
| --- | --- |
| [Workspace](http://127.0.0.1:5230/studio.html) | Compare solid designs with a saved engineering brief and locked interfaces. |
| [Fixed shape infill](http://127.0.0.1:5230/infill.html) | Separate FFF experiment for an existing STL. Preserve the outside triangles and vary the internal gyroid. |
| [Pipeline](http://127.0.0.1:5230/) | Compare the included run, orbit the selection and download editable CAD, STEP, STL or a reconstruction based on the mesh. |
| [Recover CAD](http://127.0.0.1:5230/import.html) | Drop a trusted STEP, STL or triangulated PLY, or start with the flange or loft. Requires Python, NumPy, SciPy and FreeCAD. SolidCraft CLI is optional for .sc export. |
| [Freeform](http://127.0.0.1:5230/cage.html) | Fit and refine a quad panel locally in WebGL 2. Saving STEP revisions uses the same CAD dependencies as Recover CAD. |
| [Aero](http://127.0.0.1:5230/aero.html) | Compare a thin wing with up to three camber variations. The browser uses the Freeform dependencies. CUDA-enabled PyTorch is optional. |
| [Wind tunnel](http://127.0.0.1:5230/tunnel.html) | Screen closed bodies in air. The [optional worker](docs/tunnel.md) uses PicoGK and an OpenCL GPU. Saved runs can be inspected with the worker offline. |
| [Shape search](http://127.0.0.1:5230/search.html?demo=1) | Search a Freeform solid for lower drag. Uses the Freeform dependencies and the optional wind tunnel. |
| [3D topology](http://127.0.0.1:5230/structure.html) | Inspect a closed triangle mesh or use Recover CAD. Paint supports, loads and protected areas. Compare displacement and stress, then export STL and JSON. |
| [2D topology](http://127.0.0.1:5230/design.html) | Optimise a 2D structure, compare three material budgets and generate a solid extrusion in PicoGK. |
| [Study lab](http://127.0.0.1:5230/lab.html) | Inspect a separate 48-solve elasticity benchmark or open your own study and compare physical measurements. |

The included result and topology tool work without external CAD and FEA programs. **Running new gauge revisions** requires the tools below. The lab accepts reports from `tools/study.py`. Its report format is separate from the gauge pipeline. See [topology, field transfer and study methods](docs/studies.md).

## Run a revision

The browser sets the bore, fillet, load, machine and outside-diameter lock. A value typed by the designer becomes a fixed input to the next revision. The slider controls the search.

- **Manual** evaluates the 40 mm reference at the entered settings.
- **Suggest** returns a proposed dimension without creating CAD. The browser uses the CPU for this small search to avoid CUDA startup time.
- **Automatic** selects the lightest eligible diameter on a discrete grid and creates a new revision. A conflict with a lock stops before the CAD build and returns a proposal if available.

For a reproducible conflict, keep the 16 mm bore and 2 mm fillet, lock the 40 mm diameter, select Automatic and set 165 N. The proposed diameter is 41.04 mm. The existing model stays unchanged. Clear the lock and return to 100 N to reproduce the included run.

The local HTTP endpoint accepts only the bounded gauge controls on `127.0.0.1`. Browser runs are stored in `out/browser/<id>/`. Keep the revision URL to reopen a completed run. The server runs one gauge job at a time. Stop it with Ctrl+C. Generated files stay local unless you share them.

### Dependencies for new gauge runs

The pipeline uses Python 3.10+ and NumPy. Install SciPy for Recover CAD and the STL checker. A CUDA-enabled PyTorch installation enables GPU screening for the gauge. NumPy performs the same calculation on CPU.

```sh
python -m pip install numpy scipy
dotnet build -c Release
python pipeline/run.py --spec pipeline/gauge.json --backend cpu --out out/first
```

Use a fresh output directory for each run. Omit `--backend` for automatic selection, use `--backend cuda` to require CUDA, or add `--skip-blender` to run the CLI without rendering. A passed run or a suggestion exits with code zero. Conflicts, infeasible searches and revisions marked for review exit nonzero. Read `report.json` and the per-stage logs. Only run trusted local configurations.

| Tool | Tested location or version | Override |
| --- | --- | --- |
| Python | `python` on PATH, including NumPy | `DX_PYTHON` for the browser runner |
| [SolidCraft](https://github.com/tangency-labs/solidcraft) | `SolidCraft/solidcraft-cli.exe` under Program Files | `DX_SOLIDCRAFT` |
| [FreeCAD](https://www.freecad.org/) | 1.0.2 bundled `bin/python.exe` with the Part module | `DX_FREECAD_PYTHON` |
| [Gmsh](https://gmsh.info/) | 4.13.1 bundled with FreeCAD 1.0 | `DX_GMSH` |
| [CalculiX](https://www.calculix.de/) | 2.22, `ccx.exe` bundled with FreeCAD 1.0 | `DX_CCX` |
| [PicoGK](https://github.com/leap71/PicoGK) | 2.4.1 via locked .NET restore | `DX_DOTNET` for the dotnet executable |
| [Blender](https://www.blender.org/) | Blender Foundation/Blender 5.2 | `DX_BLENDER` |

Set overrides to absolute executable paths before starting the server. No cloud services or LLM credentials are needed. Autonomy in this version is a deterministic search and edit policy. The Python and JSON interfaces are also usable by an external agent.

## What the benchmark proves

The [reference run](wwwroot/sample/report.json) examined 2,001 diameters from 24 to 44 mm in steps of 0.01 mm. It kept the 16 mm bore, 12 mm height and 2 mm outer fillet. The selected 33.54 mm outside diameter reduced volume by 35.5%. The material is a synthetic isotropic reference polymer.

| Stage | What is measured |
| --- | --- |
| Fast screen | Integrate cross-sectional area and axial flexibility through the rounded edge using 128 midpoint samples. At 100 N the selected design predicts 0.7121 µm. A configurable 5% reserve is used during selection. |
| CAD | SolidCraft rebuilds the parameterised source into a separate .sc file. FreeCAD independently opens the exported AP242 STEP and checks validity, dimensions and analytic cylinders and torus. |
| Geometry transfer | PicoGK samples the tessellation at 0.30 and 0.15 mm. A separate fit recovers the dimensions from the resulting triangles. The largest fine-mesh error across the four fitted dimensions was 0.0061 mm. |
| Verification | Gmsh generates two tetrahedral meshes of the selected STEP. CalculiX solves a fixed base under a distributed axial force. Area-weighted mean displacement was 0.7033 µm on the finer 29,031-element mesh, below 0.75 µm. The two meshes differed by 2.51%. |
| Presentation | Blender imports the source and selected CAD tessellations, verifies scale, and stores a separate scene and comparison image. Display translations apply only in the scene. |

The fitter assumes an upright, centred annulus with two concentric cylinders and one quarter-round. It estimates the dimensions without reading their nominal values. A successful fit creates `measured.sc` for comparison. The CAD used by the solver is `model.step`, which comes directly from the selected editable `model.sc`. The measured reconstruction never drives a locked edit. See [the revision contract](docs/pipeline.md).

The gauge search is limited to this model family. Its geometry transfer test does not reconstruct arbitrary scans or recover unknown CAD history. The search runs on CPU or CUDA. CAD, voxelisation, meshing, structural solves and rendering have separate execution paths. The example uses small-strain linear elasticity, an illustrative material and idealised supports. Mesh agreement alone cannot establish physical performance, strength, fatigue life or printability. No manufacturing hardware is driven. Fusion integration and unrestricted agent modelling remain outside this release.

## Checks

```sh
python -m unittest discover -s pipeline
python -m unittest discover -s tools
node tools/test_topology.cjs
python tools/check.py out/first/model.stl out/first/fine.stl
```

The geometry checks require NumPy and SciPy. The topology checks use Node.js without additional packages. The topology studio, study runner and field tools originated in [Generative Modeling](https://github.com/daanpol/Generative-Modeling/tree/305a1c53de47cb2962d7e8c900cd61ed755f4dc5).

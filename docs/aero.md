# Aero · Wing study

Start the [local workspace](../README.md#start-the-workspace) and open the [tapered wing example](http://127.0.0.1:5230/aero.html?example=foil). You need Python with NumPy and SciPy, plus FreeCAD for saving panels. The default CPU path runs without PyTorch. CUDA uses float64 PyTorch tensors for the influence matrix and dense circulation solves. Auto selects CUDA when available. Starting a new Python and CUDA process for a small lattice can take longer than solving on the CPU.

## Try it

1. Set airspeed, lift coefficient and the maximum displacement of each movable control. Select **Run study**. The first example run saves a base wing. Every subsequent run makes a new study of that same base.
2. Select **Base**, **Wing A**, **Wing B** or **Wing C**. The camera stays put. Pressure jump is lower minus upper pressure in Pa. All shapes in a study share one colour scale. The displayed colours average neighbouring cells. The study JSON preserves each panel value.
3. Choose **Shape change** for vertical displacement from the base. This scale adapts to the chosen variation. The section chart can show either height or pressure jump. Slide the station to compare sections. For pressure, the chart uses the containing strip and labels its centre.
4. Check the fine-grid drag, trim and change between the medium and fine grids. **Lowest** marks the smallest eligible induced drag. **Pick** favours the smallest edit whose fine-grid drag coefficient lies within the medium-to-fine change of the lowest result. This tie-break is a heuristic. Grid drift is neither a physical uncertainty bound nor a measure of solver bias.
5. Select **Save as a new revision** to build a separate checked STEP solid. A saved variation links back to its parent and study. The base, imported samples and pins remain unchanged. In Freeform, **Voxels & SolidCraft** opens the CAD inspector. **Study in Aero** starts a fresh comparison from that revision.

![Wing comparison](aero.png)

## Geometry and constraints

The model is a full thin lifting sheet with span along increasing X, chord from leading to trailing edge along increasing Y and height along Z, all in mm. Each control column needs a common X station within 0.001% of span. Control rows must progress along Y. The solver limits aspect ratio to 2–20, minimum tip or local chord to 2% of span and overall control height variation to 12% of span. It uses the fitted sheet and ignores extrusion depth. A constant-depth solid is a geometry handoff. Its finite thickness and edges require separate analysis.

To try a custom panel, import an aligned open grid of OBJ quads or an editable panel JSON in [Freeform](http://127.0.0.1:5230/cage.html). Check the axis orientation. Pin individual control points, save the base and open the study from the saved controls. The tapered wing starts with 63 controls, one centre pin and 18 fixed edge controls, leaving 44 free. A pin freezes its coefficient. Adjacent coefficients can still change the surface near it. Pin the full influencing neighbourhood to preserve a surface region.

The search changes only Z on unpinned controls away from the leading and trailing edges. It solves bounded least squares at 25%, 50% and 100% of the movement budget. Identical results are collapsed. The objective combines induced drag with small penalties on movement and second differences of the displacement net. Weights for displacement, chordwise and spanwise differences are 0.12, 0.32 and 0.22, respectively, before division by span and squaring. A fully pinned model produces just the base. Applying a proposal checks the panel digest, revision, pin set, edges and displacement limit against the saved study. The server reads coordinates from that study.

## Flow calculation and scope

The linear vortex-lattice method projects the lifting sheet onto the planform. The [Cambridge description of 3D vortex lattices](https://www-mdp.eng.cam.ac.uk/web/library/enginfo/aerothermal_dvd_only/aero/vlm/vlm.html) explains the quarter-chord horseshoe and three-quarter-chord boundary condition. We use straight semi-infinite wakes, cosine-spaced span stations and uniform chord parameters. A factorisation solves for control effects and unit incidence together. The incidence is then adjusted algebraically to match the requested lift coefficient. This is a fixed-lift comparison. The incidence can differ between wings.

For unit freestream speed, panel circulation Γ gives a pressure jump coefficient of 2Γ divided by projected local panel chord. Multiplying by dynamic pressure gives Pa at the specified speed. The air density is fixed at 1.225 kg/m³. Spanwise loading sums circulation along the chord. Induced drag uses half the far-wake downwash weighted by circulation. See the [MIT AVL primer on Trefftz-plane drag and strip loading](https://web.mit.edu/drela/Public/web/avl/AVL_User_Primer.pdf#page=29).

The search uses 32 × 8 panels. All distinct shapes are independently re-solved and trimmed on 64 × 14 and 96 × 20 panels before ranking. A shape is held for review if its medium-to-fine relative drag coefficient change exceeds 2%, absolute trim exceeds 8° or sampled absolute chord slope exceeds 0.28. These are screening thresholds. They do not establish attachment or convergence. A badly aligned or steep base can be refused before ranking.

This method assumes steady, attached, inviscid, incompressible flow and small slopes. It omits skin friction, separation, stall, compressibility, structural deformation and thickness effects. Changing speed scales loads at fixed coefficient. It cannot predict Reynolds-number effects. A refined calculation using the same model cannot validate real performance or authorise fabrication. Use appropriate viscous analysis and physical testing for consequential decisions.

## Reproduce the example

At 30 m/s, target CL 0.45 and 6 mm travel, the synthetic 960 mm wing gives about 37.71 N lift. The fine-grid induced drag is about 0.9824 N for the original, 0.8854 N for A, 0.8829 N for B and 0.8825 N for C. A requires 1.50 mm of movement and C requires 4.60 mm. The small predicted difference leads to the recommendation of A.

For the CLI, use a saved panel directory and an edits JSON file such as the following.

```json
{"mode":"aero","speed":30,"target":0.45,"travel":6,"backend":"cpu"}
```

```sh
python pipeline/geometry.py revise out/panel --edits settings.json --out out/wing-study
python -m unittest discover -s pipeline -p test_aero.py
node tools/test_surface.mjs
node tools/test_aero.cjs 5231
```

The browser test needs Playwright, Chrome and the Release server running on port 5231. It creates a separate study and CAD revision, tests pin preservation, and rejects applying a result to a different revision.

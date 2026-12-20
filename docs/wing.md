# Flying wing and subdivision study

The first study searches for the longest still-air cruise path of a 1.5 m flying wing with one motor. The second takes its leading shape and edits the outboard surfaces with a mirrored cubic cage. Both are comparative numerical models. Neither establishes safe balance, structural strength, control authority, thermal limits or flight performance.

## Run locally

Start Design X3D from the same directory as the studies. The following commands use the tested Windows Python 3.10 environment. The first run downloads seven numeric APC 9×6E tables from the [UIUC Propeller Database, Volume 1](https://m-selig.ae.illinois.edu/props/volume-1/propDB-volume-1.html). The private cache is under `.work/uiuc`. The two search commands overwrite their respective scratch JSON files. The model commands create new immutable studies and print their browser links.

```powershell
python -m venv .work/wing-env
$py='.work/wing-env/Scripts/python.exe'
& $py -m pip install neuralfoil==0.3.2 aerosandbox==4.2.10 numpy==2.2.6 scipy==1.15.3 manifold3d==4.0.0
$env:OPENBLAS_NUM_THREADS='1'
& $py tools/wing_search.py
& $py tools/wing_model.py --port 5230
& $py tools/wing_adapt.py
& $py tools/wing_model.py --cage --port 5230
& $py tools/test_wing.py
```

Open the printed links once to associate the two pages with those local studies. **Play steps** on the first page animates improvements. The second page shows five controlled experiments, including shapes with lower performance. Use **Front** to compare bent wings, **Top** for sweep and taper and **Cage** to inspect the controls. **Show subdivision** inserts knots on both axes with the same Freeform subdivision routine. The limit surface stays fixed.

Five sliders move entire sections vertically. The values beside them are quarter-chord control heights in millimetres. Each slider uses an offset of ±80 mm from its own tested shape. The two fixed inner rails protect the centre pod and motor. Local changes persist separately per model in the browser. The preview deforms the saved mesh, hides the old performance and disables the tested STL link. **Reset** clears only the selected model's offsets. **Save cage** downloads the edited control lattice. Recalculate a saved edit from the repository root with the following command.

```powershell
& $py tools/wing_recheck.py "$HOME/Downloads/wing-cage-4.json"
```

The recheck rejects changes to locked rails, mismatched controls, invalid geometries and edits without a feasible cruise solution. It writes the resulting 912-panel estimate and a closed concept STL to a new local directory. The STL is a solid exterior with a representative propeller. It contains no production spars, joints, actuator mechanisms, cavities or flight-ready propeller design.

## Power and mission assumptions

* A [Gens ace Soaring 3S 2200 mAh](https://gensace.de/collections/soaring/products/gens-ace-g-tech-soaring-2200mah-11-1v-30c-3s1p-lipo-battery-pack-with-xt60-plug) represents the pack. The mass assumption is 174 g. The model checks the 106.5 × 35 × 21.5 mm envelope and allows additional packaging space in the elliptical pod. Nominal energy is 24.42 Wh. With 20% reserved the cruise budget is 19.536 Wh.
* The [Cobra C2213/26](https://innov8tivedesigns.com/downloads/Cobra_2213-26_Specs.htm) is the reference motor. The model uses 950 rpm/V, 0.134 ohm, 0.45 A no-load current, 61 g and a 14 A limit. A single APC 9×6E is represented by measured thrust and power coefficients interpolated by advance ratio and rpm. At each speed the model solves for thrust equal to drag, then estimates current from shaft power and back EMF. Controller efficiency is assumed to be 94% with 2 W ancillary draw. This simple motor model extrapolates the no-load loss at part throttle. Measure the actual drive at cruise before relying on the result.
* Range in km is 3.6 times usable Wh times speed in m/s divided by electrical watts. This is total level-cruise distance. It excludes wind, turns, climb, launch, battery sag, thermal effects, reserve use and return planning. Many solutions approach the 4,003 rpm lower edge of the measured map. Performance below this speed remains unknown.
* The mass estimate includes 0.98 kg/m² for the wing, 65 g of fixed structure, a pod surface allowance, motor, prop, pack, electronics and installation. The same-mass comparison adds ideal ballast at the balance point. The roughness sensitivity changes transition and adds 15% drag. Both reselect speed and pack position. These checks are scenarios, not confidence intervals.

## Flat-wing search

The search changes root chord, taper, sweep, washout, reflex section and three pod dimensions. The first pass uses a symmetric nonlinear Fourier lifting-line solve with [NeuralFoil](https://github.com/peterdsharpe/NeuralFoil) section polars, pitch moment and confidence at local Reynolds number. Planform and airfoil loads determine a trim point. The pack must fit there, the local section lift must remain within the screening envelope, and predicted static margin must be 4–12%. Drag combines profile, induced, wetted pod, fin and installation allowances. A separate [AeroSandbox](https://github.com/peterdsharpe/AeroSandbox) vortex lattice analysis checks the lifting surface. It has its own trim prediction. Differences in static margin and incidence require physical validation.

## Non-planar cage experiment

The clamped bicubic patch has 7 spanwise and 4 chordwise controls per half. It starts 120 mm from the centreline. The same spline controls define the quarter-chord locus and local chord and twist for the solver and solid loft. The cross sections retain the selected airfoil. Positive centre height means the centre is above the tips. The absolute pod frame stays fixed. The search changes the rails symmetrically, retaining both tips at 750 mm from the centreline. No mass credit is given for reducing area. Extra developed area and curvature incur a mass allowance.

The non-planar comparison recomputes the original flat reference with the same 3D vortex lattice method as the bent wings. Comparing directly with the earlier lifting-line distance would mix methods. Spanwise panel forces feed an inverse viscous section lookup. Integrated inviscid drag, profile drag and installation losses feed the same propeller model. The panel model accepts a 4–17% estimated static margin at its own trim point. Static margin is a local pitch indicator only. The solver interpolates between 4°, 7° and 10° and rejects operating points outside that interval. Its lifting panels exclude the housing, discrete tip fins and propeller. Those losses are approximated separately.

Seven initial shapes and seven batches of 100 trials explore the cage. A finer coordinate search adjusts ten variables independently before checks at 320, 600 and 912 panels. The last two controls in the experiment compare identical sweep, chord and twist with and without the adapted bend. All five cards use the 912-panel recheck. The small differences are sensitive to drag assumptions, airfoil finish, balance, measured mass, turbulence, motor losses and the lower rpm cut-off. The search establishes a best tested candidate only.

## Bird-like gliding shapes

After running the cage study, run `& $py tools/wing_birds.py` followed by `& $py tools/wing_model.py --birds --port 5230`. Use **Compare** to enlarge the six models. The front profile shows the quarter-chord heights exaggerated vertically by a factor of three. The model and STL keep true proportions.

This study fixes the adapted planform, section and twist and only changes the five free vertical rail offsets. A gull shoulder rises inboard and drops toward the tip. An inverted gull does the reverse. The arched variant combines a raised shoulder with a second upward turn. The search requires an interior extremum at least 15 mm beyond both end heights. It ranks candidates again on finer grids. The level control is the adapted flat planform, and **Previous best** is the earlier 3D cage on that same planform. The model covers static geometry in steady cruise, with no flapping, flexible feathers or active shape changes.

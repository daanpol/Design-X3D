# Flight modes

After the [wing search and cage setup](wing.md#run-locally), run the following from the same directory as the running server.

```powershell
$py='.work/wing-env/Scripts/python.exe'
$env:OPENBLAS_NUM_THREADS='1'
& $py tools/wing_mission.py --trials 96 --port 5230
& $py tools/test_wing.py
node tools/test_mission.mjs STUDY_ID
node tools/test_mission_browser.cjs 5230 STUDY_ID
```

Open the printed address. The browser test requires Playwright and Chrome. Use `--edit file.json` with an edit saved in Shape lab to start with manual offsets. Any edited rail stays locked throughout trim and adaptation. Infeasible baseline trim stops the run. Use `--compute-only` for offline calculations and `--publish .work/wing-mission-ID.json` to import those results later.

The battery position and centre of gravity stay fixed at their starting values. The structural mass model assumes a 25 g mechanism at the centre of gravity. **Trim only** uses equivalent ballast. **Light** omits it. Symmetric twist trims all three. Adaptive flight adds three bend and two twist variables to the outer half-wing cage. Every stage retains a zero-motion option. A change of shape can require extra skin and spar length, shown as a change of developed half-span.

The solver balances pitching moment and required lift using 144, 320, 600 and 912 vortex panels with the [existing drag and propulsion assumptions](wing.md). It accounts for the along-track component of weight in a [steady climb](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/forces-in-a-climb/) and uses [power-off glide equilibrium](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/three-forces-on-a-glider/) for descent. At a 35° bank the vertical component of lift must support the weight. The turn objective is the first moment of vertical strip loading on one half of the wing about the centre plane. It excludes inertia, torsion and structure. The colour map uses 38 spanwise samples on each side.

Climb and cruise minimise power. The turn minimises root moment with up to 2.5% extra propulsion and hotel power. Glide maximises L/D and approach minimises L/D at fixed speed. The schedule integrates horizontal path along track including turns, with 20% battery reserve. The slider adds a constant average actuator draw to adaptive flight only. Power-off descent still draws 2 W for avionics. Windmilling, wind, launch, transition energy, roll entry, transient aerodynamics, structural feasibility and flight testing are outside this model. Intermediate animation frames interpolate sections for illustration. Only the endpoints have solved data and downloadable solids.

In the 96-trial-per-mode example the turn moment fell from 1.437 to 1.408 N·m at equal mass. At 80 m climb, two minutes in turns and 0.25 W extra actuation the light aircraft led with 62.30 km against 60.16 km adaptive. Even at zero draw the adaptive advantage over the ballasted control was only about 23 m, below practical model precision. These are screening results for the tested family.

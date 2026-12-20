# Fixed-size hatchback study

This benchmark searches a family of closed car meshes. It uses the geometry API, PicoGK solid sampling and the optional [FluidX3D worker](tunnel.md). The car is separate from the single-patch Freeform solver. Each saved STL includes the body, wheels and axles. Trim colours in the viewport are illustrative.

## Run locally

Follow the [worker setup, licence and limitations](tunnel.md). Rebuild the worker with this revision for paired force samples on the 256 grid. Start the server from the same checkout. With NumPy and SciPy installed, run these commands from the repository root.

```powershell
python -m pip install --target .work/car-lib --no-deps manifold3d==4.0.0
python tools/car_study.py --port 5230 --count 38
```

Open the printed URL after completion. For interrupted work, repeat the same command with `--resume <study-id>`. To reuse a smaller completed study, choose a larger count and supply `--extend <study-id>`. Each study has its own directory. Keep the local output geometry and tunnel data with the study.

## What changes

The vehicle is 4,300 mm long, 1,800 mm wide and 1,450 mm high. Axle centres are 825 and 3,475 mm from the nose, with four stationary wheels of radius 322 mm. The ground clearance at the centre of the floor stays 158 mm. A Boolean containment check protects a 1,500 × 1,220 × 960 mm passenger box. The solid includes the cabin, so enclosed volume is a shape constraint, not a measure of material consumption or usable luggage capacity.

Each body uses transverse section rings spaced 25 mm apart, with longitudinal profiles interpolated by monotone piecewise cubics. The first family varies the nose, windscreen, roof fall, lateral taper, window shoulder and bonnet. The second uses a continuous hood and screen, different rear taper and underfloor ramps. Each family explores a starting set and perturbs measured leaders with a deterministic random seed. The two additional broad-crown probes at indices 36 and 37 fill out the upper edges near the highest roof station without raising the peak.

Every candidate must form one connected watertight solid, retain the original bounding box and have at least the original volume. Every CFD comparison also checks the count of projected frontal cells against the original on that grid. Even a one-cell loss excludes that design on that grid. Shape order can change across grids.

## Reading the comparison

**Play steps** walks through successive record-low eligible drag values in design order on the selected grid. Each card loads the actual simulated STL. Steps can skip unsuccessful designs and closely spaced intermediate records. They are a comparison of tested shapes, not a claim that one was derived from the previous one. **Show every design** includes unsuccessful candidates with the grid identified on each row. Switch grids to compare like with like. **Show original** swaps the main viewer while preserving the chosen candidate for comparison.

The comparison under the model lists the selected design's change in drag relative to the original at each measured resolution. Switching grids keeps the same model if measured there. **View leader** loads the best eligible shape on that grid.

The air speed is 12 m/s. The domain, centre and air properties stay fixed. Screening uses 4.2 million cells and one duration unit. Shortlisted shapes are repeated at 14.2 and 33.6 million cells for two units. Final selection minimises mean drag force on the largest grid among the rechecked passing shapes. The pressure and speed views use the final instantaneous plane, while drag uses the final quarter of the trace. The car script rejects an extreme force change between the two larger grids.

Wheel gaps can approach one lattice cell. The 256 worker starts a region around the car at rest and uses paired odd and even time-step forces. It rejects a final-quarter parity difference above 10%. The car report records the difference and requires the paired worker. This diagnostic can catch oscillations even when a single-phase force history looks steady. It cannot establish grid convergence. Flow is in free air with fixed wheels, no road, no mirrors or cooling ducts. The result is a screening comparison among a bounded set of bodies. Validate with a moving ground, rotating wheels, resolved gaps, longer averaging and independent measurements before interpreting it as road performance.

Use `python -m unittest discover -s tools -p test_car.py` for the offline shape and gate tests with Manifold installed.

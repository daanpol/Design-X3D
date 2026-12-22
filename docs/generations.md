# Generational shape search · v0.34

[Explore the third generation](http://127.0.0.1:5230/solutions.html?generation=3). Choose a shape in the tree to highlight its ancestors. In **Growth map** or **Cage**, choose a parent under **Show changes from**. Scrub the cage from 0% to 100% to see that parent's contribution to the child. Orange marks outward movement and blue marks inward movement. Parent comparisons use their own colour scale so you can see small changes. The default source comparison uses one scale across all generations.

![Family tree, Pareto frontier, growth map and decision for the three-bore arm](generations.png)

**Compare all** shows the current generation beside the locked reference. **Replay search** steps through that generation's cage changes and the mesh refinements of its finalists. In **Review checks**, inspect the individual loads and open **Compare regions** to look at the same spot on two finished parts. The probe lets you select finalists across generations. All load checks compare against the original source, even while the viewer shows a parent.

## What happened on the three-bore arm

Five [first-generation shapes](solutions.md) supplied the starting population. We reused those five saved results and verified the STL identities for the reference and the two earlier finalists. Eight new solids went through WebGPU H8 on the same grid and fixtures. Each generation's top two received a second H8 check with the grid origin shifted by a quarter cell in all three directions and an independent adaptive NGSolve P2 tetrahedral solve. The forces were 500 N in −Z and 280 N in +Y.

| Design | Mass (g) | H8 max motion (mm) | H8 peak (MPa) | Score ↓ | P2 peak LC1 (MPa) | P2 peak LC2 (MPa) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Source | 212.65 | 0.08414 | 26.231 | 1.0000 | 43.97 | 44.67 |
| G1 Graded thickness | 220.93 | 0.07397 | 26.285 | 0.9760 | 51.96 | 39.20 |
| G1 Redistribution | 211.46 | 0.08006 | 26.442 | 0.9909 | 47.47 | 43.83 |
| G2 Selective ribs | 219.52 | 0.07445 | 26.279 | 0.9779 | 47.87 | 43.29 |
| G2 Balanced blend | 216.80 | 0.07656 | 26.336 | 0.9822 | 44.84 | 42.41 |
| G3 Selective ribs | 219.23 | 0.07449 | 26.285 | 0.9782 | 48.48 | 43.63 |
| G3 Balanced blend | 218.45 | 0.07539 | 26.289 | 0.9795 | 51.68 | 45.01 |

**No finalist passed retention.** Graded thickness still had the lowest screening score. G3 Selective ribs shed 0.29 g compared with its G2 namesake, with slightly more displacement. Relative to the source it reduced H8 maximum displacement by 11.5% for 3.1% more mass. Its first-load peak rose on both H8 grids and the last P2 mesh. P2 refinement reached the pass limit for the reference and all finalists. The table shows the last observed peaks. Their values remain sensitive to mesh refinement. This linear static example cannot establish a safe working load.

## Run on your own cage

1. In [Studio](http://127.0.0.1:5230/studio.html), select a checked subdivision cage and click **Evolve generations**. For a sample, start with the [editable arm](http://127.0.0.1:5230/studio.html?evolve=1). Live searches need the [local solver setup](evolution.md).
2. Step through generation one or choose **Run search**. A missing adaptive reference solve runs first. Individual steps save to this browser profile and origin. **Stop** cancels active work. Reopen the same project to resume.
3. After the finalists finish, choose **Plan only** or a budget of one to three additional generations and click **Breed next generation**. Planning writes the proposed parent pairs without running any solvers. A search ends early if fewer than two distinct eligible parents remain. Revisit earlier generations using the tabs.
4. Only a passing finalist offers **Keep revision**. This creates a separate Studio revision. The original, manual locks and selection stay intact. A changed brief or set of edits requires a current study.

## How children are generated

The search is deterministic. The eligible pool comes from the previous generation. It excludes geometry failures, changed interfaces, duplicate STLs and other hard screening failures. Parents on verification hold can still contribute traits. Every child needs its own evidence.

| Child | Lead and second parent | Base lead share | Mutation |
| --- | --- | ---: | --- |
| Balanced blend | Two lowest scores | 52% | Variable fillets |
| Lean core | Light alternative and a distinct stiff shape | 82% | Redistribution |
| Selective ribs | Lowest score and a distinct low-peak shape | 68% | Load-path ribs |
| Smooth junctions | Same parents as Selective ribs in reverse order | 72% | Variable fillets |

For both parent cages we measure signed motion along the original cage normals. The last three recipes adjust weights locally with stress demand. The lead parent's H8 field drives a fresh change whose strength decays by 18% per generation. Applying the combination to the original cage keeps the original motion and protection limits in force. The generator buffers locks, limits thinning, checks the cage, subdivides and rebuilds the solid with PicoGK before cutting the bores. It verifies the resulting fixtures and measured bores. The growth map is an interpolation for display. Intermediate slider positions have no simulation results.

The score uses the worst per-load ratio against the source for peak stress (40%), motion (25%) and load work (15%), plus the mass ratio (20%). The plotted Pareto frontier separately minimizes mass and the chosen H8 measure across all eligible screens and the source. A point on the line can still fail verification. A pass requires an improved score, intact interfaces, no per-load regression on either H8 grid or the independent P2 comparison, and resolved convergence.

## Reproduce the checks

Run `node tools/test_breeding.mjs`, `node tools/test_solutions.mjs` and `node tools/test_generations.mjs` from the repository root. With the app on port 5230 and Playwright plus Chrome available, run `node tools/test_generations.cjs 5230` and `node tools/test_solutions.cjs 5230`.

The [recorded child results](../wwwroot/generations-arm/results.json) contain the lineage, scores, full STL hashes and verification histories. The viewer downloads reduced surfaces, the control cages and the saved P2 fields. The live Studio path uses full finished STLs. The recorded viewer cannot continue a search without the original project files.

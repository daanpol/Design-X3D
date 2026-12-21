# Refining a solid in Design X3D

[Open the surface study](http://127.0.0.1:5230/studio.html?refine=1) in a WebGPU browser with the local server running. The first visit generates the arm and its alternatives. Later visits reopen the local project. The [lightest-solid example](http://127.0.0.1:5230/studio.html?demo=1) remains separate.

## Workflow

1. Select **Smoothest surface** under Study goal. Set **Initial keep** for the topology, the minimum weight saving and maximum motion. The example uses 43% retained before reconstruction, 40% minimum saving and 0.1 mm maximum motion.
2. **Auto** solves a single topology, reconstructs the base solid, then builds three alternatives from the same binary mask. Blend lengths are one, two and three design cells. **Guided** pauses before each step. **Manual** solves one budget. Choose **Build & verify solid** and then **Refine & verify** to run specific radii yourself.
3. To refine an existing finished part, leave its brief unchanged and select the solid in its study. Enter a blend radius in mm, up to three design cells. Reusing an existing radius retrieves the saved result. Each alternative starts from the same topology. Repeated refinements do not compound. Historical proposals retain their inputs. A change to the brief or to manual locks starts a new study.
4. Choose **Base solid** or **Original** as the comparison. Both sides share a camera and stress or motion legend. **Zebra** renders reflection stripes from the surface normals. Orbit the model and watch how the stripes bend around shoulders and break at hard edges. The section slider clips the display. Exports keep the complete part.
5. The star identifies the lowest normal turning among the checked options that meet the brief. Mass breaks a tie. **Lightest solid** continues to rank by mass. **Accept selected** always requires a user action. The solid STL, the PLY with the chosen field and the project report are separate downloads.

## The method

The radius is a smoothing length. It does not specify a constant-radius CAD fillet. The original quadratic occupancy reconstruction is still available at radius zero. The optional [fair field](../FairField.cs) computes a truncated signed distance to the occupied and empty cell boxes. A separable Gaussian kernel with standard deviation 0.55 times the blend radius suppresses grid steps. A local correction limits loss of thin webs at retained cell centres. This is a geometric heuristic. Check openings and minimum section sizes on every result.

A tensor cubic B-spline interpolates the free field. Its basis has continuous first and second derivatives across knots. A distance guard restores the original implicit field near fixtures, hand edits and protected features. Fully enclosed cells of confirmed through-bore collars can use the cylindrical seat. Proximity to another protected interface or manual mark takes precedence. A final analytic cutter uses the stored bore axis, centre, radius and limits. Hard interfaces and clipping planes can deliberately retain creases. The exported triangle surface has no formal CAD continuity guarantee. Smoothing may add mass, change the design envelope or alter free openings.

**Normal turning** is the sum over shared triangle edges of edge length multiplied by the unsigned angle between the two adjacent face normals, divided by total area. The report also includes total edge length at angles of at least 30°. Lower turning measures a change in the distribution of surface normals at the chosen extraction pitch. Compare at matching resolution. It does not establish dimensional accuracy, strength or surface finish after manufacturing.

## Checks on the exported part

- Each PicoGK mesh is revoxelised and solved on WebGPU for every load case using the [structural method](structure.md). The base verification grid fixes the pitch and lattice origin. The grid bounds can grow in whole-cell increments. An older local project can recover its lattice from the saved STL and recorded pitch.
- The initial mapping of coarse patches to the base mesh still has discretisation error. For blends the recheck compares **positions and orientations** of all support and load faces with the base on that same lattice. A changed footprint excludes the part from recommendations. Missing manually marked centres reject the reconstruction.
- For each confirmed through-bore, section the exported triangles at 8%, 29%, 50%, 71% and 92% of the axial span. From each nominal centre, 48 radial rays measure the first surface hit. An incomplete set or a maximum radial error over half the extraction pitch excludes the blend. The sample screen cannot certify a hole tolerance or detect every local obstruction.
- Large or poorly resolved features can exceed the mesh or grid limits. The workflow retains completed steps after a failed candidate. A failed trial is never accepted automatically.

## Two-load reference experiment

The aluminium example starts with a 360.1 g voxel source. Three bore axes are protected. The extreme X faces carry the fixture and load. A 500 N downward force and a separate 280 N lateral force define the two load cases. The design grid has a 2.5 mm pitch and PicoGK samples at 0.36 mm.

| Surface | Mass | Saved from source | Max motion | Peak stress | Turning |
| --- | ---: | ---: | ---: | ---: | ---: |
| Base solid | 171.8 g | 52.3% | 0.0933 mm | 21.6 MPa | 0.401 rad/mm |
| 2.5 mm | 175.6 g | 51.2% | 0.0963 mm | 18.2 MPa | 0.319 rad/mm |
| 5 mm | 190.4 g | 47.1% | 0.0889 mm | 18.5 MPa | 0.309 rad/mm |
| 7.5 mm | 202.9 g | 43.7% | 0.0837 mm | 19.7 MPa | 0.302 rad/mm |

The smallest blend captured about 83% of the largest measured reduction in turning, for 3.8 g above the base. The widest blend added 31.1 g. The contact patches mapped to about 99.03% of the coarse area for all four surfaces. Maximum sampled radial deviation was about 0.0073 mm. Results depend on the input grid and numerical solver. These are linear-elastic screening results. They need mesh convergence, engineering review and physical validation.

Run the numerical and browser checks with Node, Playwright and Chrome.

~~~sh
node tools/test_fairness.mjs
node tools/test_refine.cjs 5230 fair
~~~

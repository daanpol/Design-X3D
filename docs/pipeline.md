# Revision contract

## Geometry ownership

The [input](../pipeline/gauge.json) describes design intent in millimetres, in a right-handed coordinate system with the positive Z axis up. The origin is at the centre of the base. The owner of a feature is explicit in the input. The CAD template recognises four dimensions.

| Feature | Meaning | Default ownership |
| --- | --- | --- |
| `OD` | Outside diameter of the straight cylindrical surface | Search, unless locked |
| `Bore` | Coaxial through hole diameter | Designer |
| `H` | Height above the base | Designer |
| `Rim` | Radius tangent to the top plane and external cylinder | Designer |

The browser only changes baseline settings and the lock on OD. In the CLI, `request_mm` carries proposed numeric edits. A request to change a locked dimension records the conflict and halts automation. Manual mode always checks the baseline. Unlocked inputs may be explicitly requested. Only OD is searched. A proposed revision is separate from the original directory. Existing directories are never reused.

## Which files to keep

Each run stores `intent.json`, `machine.json`, `proposal.json` and `report.json`. A completed report records SHA-256 digests of the main generated artifacts. The checked-in sample includes a subset of those artifacts for browser inspection. Its report records the full local run.

| Artifact | Use |
| --- | --- |
| `source.sc`, `model.sc` | Source and selected parametric timelines. Rebuild future design changes from nominal values. |
| `model.step` | Analytical exchange and meshing. FreeCAD checks the STEP independently against the requested dimensions. |
| `model.stl` | CAD tessellation at a requested 0.008 mm chord setting. Input for PicoGK and Blender. |
| `draft.vdb`, `fine.vdb` | Sparse volumetric representations. Each has a companion STL sampled from the grid. |
| `measured.sc` | Independent reconstruction from the fine STL. Created only when the fit meets the declared limits. |
| `coarse/`, `refined/` | Gmsh meshes, CalculiX decks, logs, displacements and support reactions. |
| `design.blend`, `preview.png` | Blender scene with display-only translations, and its rendered image. |

The machine-readable interfaces separate a proposed edit, a locked source and a measured approximation. Keep raw surfaces or scan data alongside any fit when adding new geometry adapters. A cylinder fit alone does not determine whether its original feature was a cut, a revolve or a casting.

## Measurements and decisions

The [feature fitter](../pipeline/features.py) samples a binary STL, separates the two cylindrical surfaces by the radial gap and fits circles by least squares. It checks angular coverage and bounds the radial residuals and centre offset. The upper fillet is estimated using distances to the outside cylinder and top plane. This family-specific method needs a visible straight wall and enough samples on the arc. Compare nominal dimensions only after measurement. The fit error is distinct from a pointwise surface deviation or manufacturing tolerance.

The axial screen uses `δ = (F/E) ∫ dz/A(z)`. Eligibility also requires remaining top land, the selected process envelope and, for the example mill, tool reach and diameter. The H2D single-nozzle envelope follows the [Bambu Lab specification](https://cdn1.bambulab.com/documentation/h2d/en/H2D_Laser_Full_Combo_20250305.pdf#page=34). The 1 m printer and three-axis mill entries are example profiles. Confirm actual clearances, cutter access, material, orientation and calibration independently. The 1.6 mm minimum land is an example design requirement.

The [solid analysis](../pipeline/fem.py) finds the top and bottom faces by Z coordinate on the new tetrahedral mesh. It checks loaded area, distributes the axial force using the triangular surface areas, and checks reaction balance to 0.1%. Static C3D4 analysis uses N, mm and MPa. The displacement limit refers to the area-weighted axial mean on the top face. The mesh criterion compares two resolutions and uses the refined result as denominator. The 5% screening reserve and 3% change criterion are tunable benchmark choices. A failed check means review. A failed process leaves the logs for diagnosis.

## Reuse

```sh
dotnet run -c Release -- voxelise input.stl out/field 0.2
python pipeline/features.py out/field.stl
```

Create the output directory first. The voxeliser accepts a mesh in millimetres and writes an OpenVDB field and triangulation with a fresh stem. Run the measurement command only on the supported annular shape.

To support another family, add a dedicated parameter map, authoring and inspection adapters, physical boundary definitions, an independently checkable load case and a geometry test. Protect deliberate human edits when converting between representations. Maintain separate versions for raw inputs, recovered features and generated alternatives. When adding a fluid solver, use explicit inlet, outlet and wall regions on the fluid volume and preserve convergence evidence with each result. The current [force reader](../tools/forces.py) accepts completed force histories only.

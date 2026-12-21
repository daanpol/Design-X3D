"""Build an editable Catmull-Clark model and keep both measured STLs for comparison.

blender --background --factory-startup --python-exit-code 1 --python pipeline/blender_wrap.py -- cage.obj parent.stl wrapped.stl study.blend
"""
import sys
from pathlib import Path

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree


def audit(mesh):
    tree = BVHTree.FromPolygons([v.co.copy() for v in mesh.vertices],
                               [face.vertices[:] for face in mesh.polygons])
    pairs = sum(1 for a, b in tree.overlap(tree)
                if a < b and not set(mesh.polygons[a].vertices).intersection(mesh.polygons[b].vertices))
    print(mesh.name, len(mesh.vertices), "vertices", len(mesh.polygons), "polygons", pairs, "non-adjacent overlaps")
    if pairs:
        raise ValueError("Surface folds detected. Reduce the radius or smoothing passes and refit the cage.")


def read_cage(cage):
    points, quads = [], []
    for line in cage.read_text(encoding="utf-8").splitlines():
        bits = line.split()
        if not bits:
            continue
        if bits[0] == "v":
            points.append(tuple(float(v) for v in bits[1:]))
        if bits[0] == "f":
            if len(bits) != 5:
                raise ValueError("Expected quad faces.")
            quads.append(tuple(int(v) - 1 for v in bits[1:]))
    return points, quads


def main():
    if not bpy.app.background:
        raise RuntimeError("Run as a separate background job.")
    cage, parent, finished, target, *start = [Path(s).resolve() for s in sys.argv[sys.argv.index("--") + 1:]]
    if len(start) > 1:
        raise ValueError("Supply at most one starting cage OBJ after the output path.")
    if target.exists() or target.suffix != ".blend":
        raise ValueError("Select an unused .blend path.")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = .001
    scene.unit_settings.length_unit = "MILLIMETERS"
    scene.view_settings.view_transform = "Standard"
    points, quads = read_cage(cage)
    mesh = bpy.data.meshes.new("Quad cage")
    mesh.from_pydata(points, [], quads)
    mesh.update()
    audit(mesh)
    obj = bpy.data.objects.new("01   Editable cage", mesh)
    scene.collection.objects.link(obj)
    obj.color = (.055, .53, .49, 1)
    obj["geometry"] = "Design surface in mm. Inspect 03 for final mounting features and FEA geometry."
    for f in mesh.polygons:
        f.use_smooth = True
    modifier = obj.modifiers.new("Catmull-Clark  |  2 levels", "SUBSURF")
    modifier.levels = modifier.render_levels = 2
    modifier.show_only_control_edges = True
    modifier.use_limit_surface = False
    checked = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    audit(checked.data)
    if start:
        initial, topology = read_cage(start[0])
        if len(points) != len(initial) or quads != topology:
            raise ValueError("Starting and optimised cages must share the same ordered quads.")
        obj.shape_key_add(name="Optimised", from_mix=False)
        key = obj.shape_key_add(name="Starting wrap", from_mix=False)
        for vertex, position in zip(key.data, initial):
            vertex.co = position
        key.value = 0.0
        obj["comparison"] = "Starting wrap shape key 0 = optimised, 1 = starting cage. Intermediate values are unsolved."
        obj.active_shape_key_index = 0
    for path, name, color in [(parent, "02   Original solid", (.42, .53, .61, 1)),
                              (finished, "03   Verified wrap with interfaces", (.09, .64, .54, 1))]:
        bpy.ops.wm.stl_import(filepath=str(path), use_scene_unit=False)
        solid = bpy.context.object
        solid.name = "02   Starting wrap" if start and name.startswith("02") else name
        solid.color = color
        solid.hide_set(True)
        solid.hide_render = True
        solid.select_set(False)
        for f in solid.data.polygons:
            f.use_smooth = True
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    center = sum((Vector(v) for v in obj.bound_box), Vector()) / 8
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == "VIEW_3D":
                view = area.spaces.active
                view.shading.type = "SOLID"
                view.shading.color_type = "OBJECT"
                view.shading.show_cavity = True
                view.overlay.show_floor = False
                view.overlay.show_axis_x = view.overlay.show_axis_y = False
                view.overlay.show_cursor = False
                view.clip_end = max(obj.dimensions) * 100
                view.region_3d.view_distance = max(obj.dimensions) * 1.6
                view.region_3d.view_location = center
                view.region_3d.view_rotation = Vector((.45, .85, -.38)).to_track_quat("-Z", "Y")
                view.region_3d.view_perspective = "ORTHO"
    bpy.ops.wm.save_as_mainfile(filepath=str(target), compress=True)


if __name__ == "__main__":
    main()

"""Build an editable Catmull-Clark model with live post-subdivision bore cuts.

blender --background --factory-startup --python-exit-code 1 --python pipeline/blender_wrap.py -- cage.obj study.blend
blender --background --factory-startup --python-exit-code 1 --python pipeline/blender_wrap.py -- cage.obj parent.stl wrapped.stl study.blend
"""
import json
import math
import sys
from pathlib import Path

import bpy
import bmesh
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
    bores = []
    for line in cage.read_text(encoding="utf-8").splitlines():
        if line.startswith("# design-x3d-bores-v1 "):
            bores = json.loads(line.split(" ", 2)[2])
            if not isinstance(bores, list) or len(bores) > 64:
                raise ValueError("Invalid through-bore list.")
        bits = line.split()
        if not bits:
            continue
        if bits[0] == "v":
            points.append(tuple(float(v) for v in bits[1:]))
        if bits[0] == "f":
            if len(bits) != 5:
                raise ValueError("Expected quad faces.")
            quads.append(tuple(int(v) - 1 for v in bits[1:]))
    return points, quads, bores


def install_cutters(obj, bores):
    if not bores:
        return
    collection = bpy.data.collections.new("Bore tools  |  mm")
    bpy.context.scene.collection.children.link(collection)
    for i, b in enumerate(bores, 1):
        axis = Vector(b["axis"])
        center = Vector(b["center"])
        radius, extra = b["radius"], b["extra"]
        low, high = b["low"], b["high"]
        n = b["segments"]
        if (len(axis) != 3 or len(center) != 3 or abs(axis.length - 1) > .001
                or not all(math.isfinite(x) for x in [*center, *axis, radius, low, high, extra])
                or high <= low or radius <= 0 or extra <= 0 or n != 256):
            raise ValueError("Invalid Boolean bore dimensions.")
        name = f"Bore {i:02}  |  Ø {2 * radius:g} mm"
        # Local Z is the drill axis. The origin is at mid-depth so XY
        # scaling changes diameter without moving the hole centre.
        height = high - low + 2 * extra
        points = [(radius * math.cos(j * math.tau / n), radius * math.sin(j * math.tau / n), z)
                  for z in (-height / 2, height / 2) for j in range(n)]
        faces = [(j, (j+1) % n, n+(j+1) % n, n+j) for j in range(n)]
        faces.extend([tuple(reversed(range(n))), tuple(range(n, 2*n))])
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(points, [], faces)
        mesh.update()
        tool = bpy.data.objects.new(name, mesh)
        collection.objects.link(tool)
        axis.normalize()
        tool.location = center + axis * ((low + high) / 2)
        tool.rotation_mode = "QUATERNION"
        tool.rotation_quaternion = axis.to_track_quat("Z", "Y")
        tool.display_type = "WIRE"
        tool.hide_render = True
        tool.hide_set(True)
        tool["nominal_diameter_mm"] = radius * 2
        mod = obj.modifiers.new(name, "BOOLEAN")
        mod.operation = "DIFFERENCE"
        mod.solver = "EXACT"
        mod.object = tool
        mod.show_in_editmode = True
    bpy.context.view_layer.update()
    result = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    check = bmesh.new()
    try:
        check.from_mesh(result.data)
        if (not check.faces or any(not v.is_manifold for v in check.verts)
                or any(not e.is_manifold or not e.is_contiguous for e in check.edges)):
            raise ValueError("Boolean result has an open or invalid boundary.")
        print(len(bores), "live bores,", len(check.faces), "evaluated faces, closed and oriented")
    finally:
        check.free()


def main():
    if not bpy.app.background:
        raise RuntimeError("Run as a separate background job.")
    args = [Path(s).resolve() for s in sys.argv[sys.argv.index("--") + 1:]]
    if len(args) in (2, 3):
        cage, target, *start = args
        references = []
    elif len(args) in (4, 5):
        cage, parent, finished, target, *start = args
        references = [(parent, "02   Starting wrap" if start else "02   Original solid", (.42, .53, .61, 1)),
                      (finished, "03   Verified wrap with interfaces", (.09, .64, .54, 1))]
    else:
        raise ValueError("Provide cage.obj [parent.stl finished.stl] study.blend [start.obj].")
    if target.exists() or target.suffix != ".blend":
        raise ValueError("Select an unused .blend path.")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = .001
    scene.unit_settings.length_unit = "MILLIMETERS"
    scene.view_settings.view_transform = "Standard"
    points, quads, bores = read_cage(cage)
    mesh = bpy.data.meshes.new("Quad cage")
    mesh.from_pydata(points, [], quads)
    mesh.update()
    audit(mesh)
    obj = bpy.data.objects.new("01   Editable cage", mesh)
    scene.collection.objects.link(obj)
    obj.color = (.055, .53, .49, 1)
    obj["geometry"] = "Design surface in mm." + (" Inspect 03 for final mounting features and FEA geometry." if references else "")
    for f in mesh.polygons:
        f.use_smooth = True
    modifier = obj.modifiers.new("Catmull-Clark  |  2 levels", "SUBSURF")
    modifier.levels = modifier.render_levels = 2
    modifier.show_only_control_edges = True
    modifier.use_limit_surface = False
    checked = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    audit(checked.data)
    if start:
        initial, topology, initial_bores = read_cage(start[0])
        if len(points) != len(initial) or quads != topology or initial_bores != bores:
            raise ValueError("Starting and optimised cages must share the same ordered quads.")
        obj.shape_key_add(name="Optimised", from_mix=False)
        key = obj.shape_key_add(name="Starting wrap", from_mix=False)
        for vertex, position in zip(key.data, initial):
            vertex.co = position
        key.value = 0.0
        obj["comparison"] = "Starting wrap shape key 0 = optimised, 1 = starting cage. Intermediate values are unsolved."
        obj.active_shape_key_index = 0
    install_cutters(obj, bores)
    for path, name, color in references:
        bpy.ops.wm.stl_import(filepath=str(path), use_scene_unit=False)
        solid = bpy.context.object
        solid.name = name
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

"""Inspect the two v0.21 reference arms after subdivision and live Boolean cuts."""
import math

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

obj = bpy.context.view_layer.objects.active
assert [m.type for m in obj.modifiers] == ["SUBSURF", "BOOLEAN", "BOOLEAN", "BOOLEAN"]
assert obj.modifiers[0].levels == 2
assert all(m.operation == "DIFFERENCE" and m.solver == "EXACT" for m in list(obj.modifiers)[1:])
assert len(obj.data.polygons) == 7368
assert all(len(p.vertices) == 4 for p in obj.data.polygons)
kinds = [m.object["design_kind"] for m in list(obj.modifiers)[1:]]
threaded = kinds == ["spotface", "thread", "seat"]
assert threaded or kinds == ["counterbore", "countersink", "seat"]


def target(slot, y, turn):
    if slot == 0:
        if threaded:
            return 9.5 if y < 2.5 else 5.5
        return 9 if y < 5 else 5.5
    if slot == 2:
        return 12 if y < 7 else 9
    if not threaded:
        return max(5.5, 9 - max(0, y - 1.8))
    # Distance along the helix, in mm, from the middle of a flat root.
    distance = abs((y - 1.5 * turn) % 1.5 - .75)
    return 5.5 + min(.7, max(0, .7 - math.sqrt(3) * (distance - 1.5/16)))


keys = obj.data.shape_keys.key_blocks
for value in [0.0, .5, 1.0]:
    keys["Starting wrap"].value = value
    bpy.context.view_layer.update()
    mesh = obj.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    assert all(v.is_manifold for v in bm.verts)
    assert all(e.is_contiguous and e.is_manifold for e in bm.edges)
    tree = BVHTree.FromBMesh(bm)
    errors = []
    for slot, (x, z, pilot) in enumerate([(13, 13.5, 5.5), (13, 51.5, 5.5), (100, 32.5, 9)]):
        depths = [[2.3, 2.7, 4.8, 5.2], [2, 3.8, 5.1, 5.6], [4.9, 6.8, 7.2]][slot]
        if threaded and slot == 1:
            depths = [3 + i * .11 for i in range(17)] + [9.4, 17.9, 25.2]
        for i in range(72):
            turn = (i + .137) / 72
            ray = Vector((-math.cos(math.tau * turn), 0, math.sin(math.tau * turn)))
            for y in depths + [12, 15, 24]:
                expected = target(slot, y, turn)
                dist = tree.ray_cast(Vector((x, y, z)), ray, expected * 2)[3]
                assert dist is not None, (slot, y, turn)
                assert abs(dist - expected) < .002, (slot, y, turn, dist, expected)
                errors.append(abs(dist - expected))
            for gap in [0, pilot * .999]:
                assert tree.ray_cast(Vector((x, -5, z)) + ray * gap, Vector((0, 1, 0)), 40)[0] is None
    assert bm.calc_volume(signed=True) > 0
    print(kinds, "starting wrap", value, "volume", bm.calc_volume(), "checks", len(errors), "worst error", max(errors))
    bm.free()

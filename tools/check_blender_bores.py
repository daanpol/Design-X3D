"""Test both endpoints of the editable Blender arm's modifier stack in background mode."""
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
    for x, z, radius in [(13, 13.5, 5.5), (13, 51.5, 5.5), (100, 32.5, 9)]:
        for i in range(72):
            angle = (i + .137) * math.tau / 72
            ray = Vector((math.cos(angle), 0, math.sin(angle)))
            for y in [2.4, 8.7, 15, 21.3, 27.6]:
                dist = tree.ray_cast(Vector((x, y, z)), ray, radius * 2)[3]
                assert dist is not None
                errors.append(abs(dist - radius))
            for gap in [0, radius * .999]:
                assert tree.ray_cast(Vector((x, -5, z)) + ray * gap, Vector((0, 1, 0)), 40)[0] is None
    print("Starting wrap", value, "volume", bm.calc_volume(signed=True), "checks", len(errors), "worst error", max(errors))
    assert max(errors) < .001
    bm.free()

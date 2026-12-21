"""Audit the exact binary STLs in a search, before selecting a design.
Run with Blender in background mode. The digests bind this report to the solver inputs.
"""
import hashlib
import json
from pathlib import Path
import sys
import bpy
import bmesh
from mathutils.bvhtree import BVHTree


def audit(file):
    bpy.ops.wm.stl_import(filepath=str(file),use_scene_unit=False)
    obj=bpy.context.object
    mesh=obj.data
    bm=bmesh.new()
    bm.from_mesh(mesh)
    tree=BVHTree.FromBMesh(bm)
    bm.faces.ensure_lookup_table()
    collisions=sum(1 for i,j in tree.overlap(tree)
                   if i<j and not set(bm.faces[i].verts).intersection(bm.faces[j].verts))
    record=dict(hash=hashlib.sha256(file.read_bytes()).hexdigest(),
                closed=all(e.is_contiguous and e.is_manifold for e in bm.edges),
                intersections=collisions,faces=len(bm.faces))
    bm.free()
    bpy.data.objects.remove(obj,do_unlink=True)
    bpy.data.meshes.remove(mesh)
    return record


folder=Path(sys.argv[sys.argv.index("--")+1]).resolve()
parts=json.loads((folder/"parts.json").read_text())["parts"]
results=[audit(folder/f"{i}.stl") for i in range(len(parts))]
(folder/"audit.json").write_text(json.dumps(results,indent=2))
print("Non-adjacent intersections",[(i,q["intersections"]) for i,q in enumerate(results) if q["intersections"]])

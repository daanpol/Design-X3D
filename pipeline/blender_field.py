"""Import a workspace PLY into a new standalone Blender scene in millimetres.

blender --background --factory-startup --python-exit-code 1 \
    --python pipeline/blender_field.py -- input.ply output.blend
"""
from pathlib import Path
import sys

import bpy


def main():
    if not bpy.app.background:
        raise RuntimeError("Run in a separate background Blender process.")
    src, dst = (Path(s).resolve() for s in sys.argv[sys.argv.index("--") + 1:])
    if not src.is_file() or src.suffix.lower() != ".ply":
        raise ValueError("Provide a Design X3D PLY file.")
    if dst.exists() or dst.suffix.lower() != ".blend":
        raise ValueError("Choose a new .blend output path.")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = .001
    scene.unit_settings.length_unit = "MILLIMETERS"
    scene.view_settings.view_transform = "Standard"
    bpy.ops.wm.ply_import(filepath=str(src))
    obj = bpy.context.object
    mesh = obj.data
    attr = mesh.color_attributes.active_color
    if not attr:
        raise ValueError("Expected workspace vertex colours.")
    field = next((name for name in ("motion_mm", "stress_MPa") if mesh.attributes.get(name)), "Solid")
    obj.name = "Design X3D · " + field
    obj["units"] = "mm"
    obj["simulation"] = "Linear elastic screening. Surface values projected from cell centres."
    mat = bpy.data.materials.new(name=field)
    if not mat.node_tree:
        mat.use_nodes = True
    nodes = mat.node_tree.nodes
    colour = nodes.new("ShaderNodeVertexColor")
    colour.layer_name = attr.name
    colour.location = (-500, 300)
    bsdf = nodes.get("Principled BSDF")
    mat.node_tree.links.new(colour.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = .42
    mesh.materials.append(mat)
    bpy.ops.object.shade_smooth()
    center = sum((v.co for v in mesh.vertices), obj.location.copy()) / len(mesh.vertices)
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == "VIEW_3D":
                view = area.spaces.active
                view.shading.type = "SOLID"
                view.shading.color_type = "VERTEX"
                view.overlay.show_overlays = False
                view.clip_end = max(obj.dimensions) * 100
                view.region_3d.view_distance = max(obj.dimensions) * 1.65
                view.region_3d.view_location = center
                view.region_3d.view_perspective = "ORTHO"
    print(field, len(mesh.vertices), "vertices,", len(mesh.polygons), "triangles", tuple(obj.dimensions))
    bpy.ops.wm.save_as_mainfile(filepath=str(dst), compress=True)


if __name__ == "__main__":
    main()

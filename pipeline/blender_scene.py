"""Build a separate Blender scene from the two CAD tessellations. No live session edits."""
import json
from pathlib import Path
import bpy
import bmesh
from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = "METRIC"
scene.unit_settings.scale_length = .001
scene.unit_settings.length_unit = "MILLIMETERS"
scene.render.engine = "CYCLES"
scene.cycles.samples = 28
scene.cycles.use_denoising = True
scene.world = bpy.data.worlds.new("Softbox")
scene.world.use_nodes = True
scene.world.node_tree.nodes.get("Background").inputs[0].default_value = (.45,.49,.55,1)
scene.render.resolution_x = 1440
scene.render.resolution_y = 760
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.render.use_stamp_filename = False
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast"


def material(name,rgb,metal=.12):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*rgb,1)
    mat.use_nodes = True
    p = mat.node_tree.nodes.get("Principled BSDF")
    p.inputs["Base Color"].default_value = (*rgb,1)
    p.inputs["Roughness"].default_value = .33
    p.inputs["Metallic"].default_value = metal
    return mat


def place(obj,location,target):
    obj.location = location
    obj.rotation_euler = (Vector(target)-Vector(location)).to_track_quat("-Z","Y").to_euler()


data = json.loads(Path("presentation.json").read_text())
size = max(d["OD"] for d in data.values())
h = max(d["H"] for d in data.values())
for name,sign,colour in [("source",-1,(.1,.135,.17)),("model",1,(.92,.17,.025))]:
    bpy.ops.wm.stl_import(filepath=str(Path(name+".stl").resolve()),use_scene_unit=False)
    obj = bpy.context.object
    obj.name = "Original" if sign<0 else "Selected"
    obj.data.materials.append(material(obj.name,colour))
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    for f in bm.faces:
        f.smooth = True
    for edge in bm.edges:
        edge.smooth = edge.is_manifold and edge.calc_face_angle(0)<.45
    bm.to_mesh(obj.data)
    bm.free()
    actual = list(obj.dimensions)
    expected = [data[name]["OD"],data[name]["OD"],data[name]["H"]]
    if max(abs(x-y) for x,y in zip(actual,expected))>.05:
        raise ValueError("Blender scale mismatch")
    obj.location.x = sign*.57*size
    obj["placement_for_display_only"] = True

bpy.ops.mesh.primitive_plane_add(size=size*100,location=(0,0,-.01))
bpy.context.object.data.materials.append(material("Ground",(.60,.62,.62),0))
bpy.ops.object.camera_add()
scene.camera = bpy.context.object
place(scene.camera,(.62*size,-4*size,3.55*size),(0,0,h*.4))
scene.camera.data.type = "ORTHO"
scene.camera.data.ortho_scale = max(2.7*size,1.8*size+1.6*h)
scene.camera.data.clip_end = 100*size
for i,(position,power,width) in enumerate([((-2,-2,3),160,2.4),((1,2,2),135,1.7),((2,-1,1),38,1.4)]):
    bpy.ops.object.light_add(type="AREA")
    lamp = bpy.context.object
    lamp.data.energy = power*size**2
    lamp.data.shape = "DISK"
    lamp.data.size = width*size
    place(lamp,Vector(position)*size,(0,0,0))
scene.render.filepath = "//preview.png"
bpy.ops.wm.save_as_mainfile(filepath=str(Path("design.blend").resolve()))
bpy.ops.render.render(write_still=True)
print("DESIGN_X3D_RENDER_COMPLETE")

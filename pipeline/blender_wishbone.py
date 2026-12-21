"""Display an MX-5 study blank with editable profile cutters, in millimetres.
Blender --background --factory-startup --python-exit-code 1 --python pipeline/blender_wishbone.py -- folder id
"""
import sys
import json
from pathlib import Path
import math
import bpy
import bmesh
from mathutils import Vector
from mathutils.bvhtree import BVHTree

folder,idx=sys.argv[sys.argv.index("--")+1:]
folder=Path(folder).resolve()
points=json.loads((folder/"loads.json").read_text())["points"]
run=json.loads((folder/"parts.json").read_text())
part=run["parts"][int(idx)]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene
scene.unit_settings.system="METRIC"
scene.unit_settings.scale_length=.001
scene.unit_settings.length_unit="MILLIMETERS"
scene.render.engine="CYCLES"
scene.cycles.samples=10
scene.cycles.use_denoising=True
scene.cycles.max_bounces=4
scene.render.resolution_x=1440
scene.render.resolution_y=980
scene.render.resolution_percentage=100
scene.view_settings.view_transform="AgX"
scene.world=bpy.data.worlds.new("Workshop")
scene.world.color=(.38,.42,.49)
scene.world.use_nodes=True
scene.world.node_tree.nodes.get("Background").inputs[0].default_value=(.24,.31,.38,1)


def mat(name,color,metallic,roughness):
    m=bpy.data.materials.new(name)
    m.diffuse_color=(*color,1)
    m.use_nodes=True
    shader=m.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value=(*color,1)
    shader.inputs["Metallic"].default_value=metallic
    shader.inputs["Roughness"].default_value=roughness
    return m


bpy.ops.wm.stl_import(filepath=str(folder/("blank"+idx+".stl")),use_scene_unit=False)
arm=bpy.context.object
arm.name="NA front left  /  "+part["name"]+"  /  Concept only"
arm["Analysis STL SHA-256"]=part["hash"]
arm["Notice"]="Visualisation with editable cuts. See the supplied STL for FEA geometry."
if run.get("material",{}).get("name","").startswith("Ti-6Al-4V"):
    arm.data.materials.append(mat("Satin titanium",(.45,.43,.40),.84,.32))
else:
    arm.data.materials.append(mat("Satin aluminium",(.48,.53,.56),.83,.34))
arm.data.materials.append(mat("Bore finish",(.63,.67,.68),.85,.21))
for f in arm.data.polygons:
    f.use_smooth=True
arm.data.set_sharp_from_angle(angle=math.radians(47))
tools=bpy.data.collections.new("Machining tools")
scene.collection.children.link(tools)
for name,(axis,r,*_) in run["ports"].items():
    depth=dict(front=62,rear=62,spring=74,bar=80,ball=110)[name]
    bpy.ops.mesh.primitive_cylinder_add(vertices=144,radius=r,depth=depth,location=points[name],
                                       rotation=(0,math.pi/2 if axis==0 else 0,0))
    cutter=bpy.context.object
    cutter.name=name+"  /  diameter "+str(2*r)
    cutter.data.materials.append(arm.data.materials[1])
    tools.objects.link(cutter)
    for c in list(cutter.users_collection):
        if c!=tools:
            c.objects.unlink(cutter)
    cutter.hide_render=True
    cutter.display_type="WIRE"
    cutter.hide_set(True)
    mod=arm.modifiers.new(cutter.name,"BOOLEAN")
    mod.solver="EXACT"
    mod.operation="DIFFERENCE"
    mod.object=cutter
    mod.material_mode="TRANSFER"
bpy.context.view_layer.update()
mesh=arm.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
bm=bmesh.new()
bm.from_mesh(mesh)
if not all(e.is_contiguous and e.is_manifold for e in bm.edges):
    raise ValueError("Check evaluated cuts")
if abs(bm.calc_volume()/part["volume"]-1)>.0005:
    raise ValueError("Volume mismatch")
tree=BVHTree.FromBMesh(bm)
bm.faces.ensure_lookup_table()
bad=sum(1 for i,j in tree.overlap(tree) if i<j and not set(bm.faces[i].verts).intersection(bm.faces[j].verts))
if bad:
    raise ValueError(("Non-adjacent intersections",bad))
print("Verified closed model",bm.calc_volume(),flush=True)
bm.free()
focus=Vector((-119,144,0))


def aim(obj):
    obj.rotation_euler=(focus-obj.location).to_track_quat("-Z","Y").to_euler()


bpy.ops.mesh.primitive_plane_add(size=3500,location=(0,0,-46))
floor=bpy.context.object
floor.name="Studio floor"
floor.data.materials.append(mat("Graphite",(.036,.054,.072),.2,.51))
floor.hide_set(True)
for pos,size,energy,color in [
        ((-360,200,510),420,5900000,(.81,.92,1.)),
        ((430,100,255),320,3200000,(1.,.89,.74)),
        ((-200,-370,200),300,4500000,(.84,.93,1.)),
        ((30,540,95),230,2400000,(.62,.82,1.))]:
    bpy.ops.object.light_add(type="AREA",location=pos)
    lamp=bpy.context.object
    lamp.data.energy=energy
    lamp.data.size=size
    lamp.data.color=color
    aim(lamp)
    lamp.hide_set(True)
bpy.ops.object.camera_add(location=focus+Vector((600,-255,680)))
cam=bpy.context.object
aim(cam)
cam.data.type="ORTHO"
cam.data.ortho_scale=632
cam.data.clip_end=4000
scene.camera=cam
cam.hide_set(True)
bpy.ops.object.select_all(action="DESELECT")
arm.select_set(True)
bpy.context.view_layer.objects.active=arm
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type=="VIEW_3D":
            space=area.spaces.active
            space.clip_end=10000
            space.region_3d.view_distance=730
            space.region_3d.view_location=focus
            space.region_3d.view_rotation=cam.rotation_euler.to_quaternion()
            space.shading.light="STUDIO"
            space.shading.show_cavity=True
scene.render.filepath=str(folder/("studio-"+idx+".png"))
bpy.ops.wm.save_as_mainfile(filepath=str(folder/("MX5-"+idx+".blend")),compress=True)
bpy.ops.render.render(write_still=True)

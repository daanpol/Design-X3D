"""Blender background audit of the published NA / 01 assembly."""
from pathlib import Path
import bpy, json, numpy as np
from collections import Counter
s=bpy.context.scene
s.frame_set(423)
deps=bpy.context.evaluated_depsgraph_get()
out=Path('.work/chassis/parts')
scene=[];skipped=Counter()
for o in sorted(s.objects,key=lambda a:a.name):
    group=o.users_collection[0].name
    if group in ('Studio','Iterations','Stress map') or o.type not in ('MESH','CURVE') or o.hide_render:
        skipped[group]+=1;continue
    ev=o.evaluated_get(deps)
    me=ev.to_mesh();me.calc_loop_triangles()
    v=np.empty(3*len(me.vertices),np.float32);me.vertices.foreach_get("co",v)
    f=np.empty(3*len(me.loop_triangles),np.int32);me.loop_triangles.foreach_get("vertices",f)
    if not len(f):raise RuntimeError(o.name)
    M=np.array(ev.matrix_world)
    v=(v.reshape(-1,3)@M[:3,:3].T+M[:3,3])*1000
    f=f.reshape(-1,3)
    key='B%04d'%len(scene)
    np.savez(out/(key+'.npz'),v=v,f=f)
    r=dict(id=key,group=group,name=o.name,kind=o.type,appearance=o.active_material.name if o.active_material else '',center=v.mean(0).round(5).tolist(),span=np.ptp(v,axis=0).round(5).tolist(),faces=len(f),member=int(o.name.split()[-1]) if 'section_mm' in o else None)
    scene.append(r)
    ev.to_mesh_clear()
print(len(scene),len(s.objects),skipped)
print(Counter(r['group'] for r in scene))
print(Counter(r['name'].split('.')[0] for r in scene).most_common(35))
print(Counter(r['appearance'] for r in scene))
(out/'scene.json').write_text(json.dumps(dict(objects=scene,skipped=skipped,total=len(s.objects))))

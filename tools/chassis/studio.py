"""Blender 5.1. Run from repository root with -b -P tools/chassis/studio.py -- [mode].
All locations in the modelling routines are in engineering mm. Scene unit is m.
"""
import bpy as b, sys, json, math, time, os, random
from mathutils import Vector as V, Quaternion, Matrix
from math import sin,cos,pi,sqrt,radians
from pathlib import Path
from datetime import datetime
root=Path.cwd()
tmp=root/'.work/chassis'
out=root/'docs/chassis'
def log(s):
    with (tmp/'time.csv').open('a') as f:f.write(datetime.now().astimezone().isoformat()+','+s+'\n')
args=sys.argv[sys.argv.index('--')+1:]
mode=args[0] if args else 'preview'
log('Blender started '+mode)
dat=json.loads((out/'study.json').read_text())
P={k:V(p) for k,p in dat['nodes'].items()}
corners={c:{k:V(v) for k,v in ps.items()} for c,ps in dat['corners'].items()}
b.ops.wm.read_factory_settings(use_empty=True)
sc=b.context.scene
sc.render.engine='CYCLES'
pref=b.context.preferences.addons['cycles'].preferences
try:
    pref.compute_device_type='OPTIX';pref.refresh_devices()
    for dev in pref.devices:dev.use=(dev.type=='OPTIX')
    if any(d.use for d in pref.devices):sc.cycles.device='GPU'
except Exception as e: print(e)
sc.cycles.max_bounces=5;sc.cycles.diffuse_bounces=2;sc.cycles.glossy_bounces=3
sc.cycles.use_denoising=True
sc.cycles.denoiser='OPTIX' if sc.cycles.device=='GPU' else 'OPENIMAGEDENOISE'
sc.render.use_persistent_data=True
sc.render.resolution_percentage=100
sc.render.fps=24
sc.view_settings.exposure=-1.05
sc.view_settings.view_transform='AgX';sc.view_settings.look='AgX - Medium High Contrast'
sc.world=b.data.worlds.new('Studio | fill');sc.world.use_nodes=True
sc.world.node_tree.nodes.get('Background').inputs[0].default_value=(.48,.57,.72,1)
sc.world.node_tree.nodes.get('Background').inputs[1].default_value=.32
wn=sc.world.node_tree
sel=wn.nodes.new('ShaderNodeMixRGB');lp=wn.nodes.new('ShaderNodeLightPath')
sel.inputs[1].default_value=(.48,.57,.72,1);sel.inputs[2].default_value=(.135,.162,.204,1)
wn.links.new(lp.outputs['Is Camera Ray'],sel.inputs[0]);wn.links.new(sel.outputs[0],wn.nodes.get('Background').inputs[0])
def mat(name,rgb,m=0,r=.32,coat=0,emit=0,grain=0):
    a=b.data.materials.new(name);a.use_nodes=True
    p=a.node_tree.nodes.get('Principled BSDF');p.inputs['Base Color'].default_value=(*rgb,1)
    p.inputs['Metallic'].default_value=m;p.inputs['Roughness'].default_value=r
    p.inputs['Coat Weight'].default_value=coat;p.inputs['Coat Roughness'].default_value=.14
    if emit:p.inputs['Emission Color'].default_value=(*rgb,1);p.inputs['Emission Strength'].default_value=emit
    if grain:
        nt=a.node_tree;n=nt.nodes.new('ShaderNodeTexNoise');n.inputs['Scale'].default_value=grain;n.inputs['Detail'].default_value=2.
        tex=nt.nodes.new('ShaderNodeTexCoord');bump=nt.nodes.new('ShaderNodeBump');bump.inputs['Strength'].default_value=.17;bump.inputs['Distance'].default_value=.00038
        nt.links.new(tex.outputs['Object'],n.inputs['Vector']);nt.links.new(n.outputs['Fac'],bump.inputs['Height']);nt.links.new(bump.outputs[0],p.inputs['Normal'])
    a.diffuse_color=(*rgb,1);return a
al=mat('AlSi10Mg | satin peen',(.59,.62,.65),.84,.32,.08,grain=890)
mach=mat('Machined edges',(.76,.78,.81),.92,.17)
steel=mat('17-4 PH | gunmetal',(.132,.157,.194),.88,.27)
gold=mat('Anodised bronze',(.53,.295,.116),.83,.24,.21)
orange=mat('Vermilion pearl',(.82,.061,.009),.43,.235,.58)
ember=mat('Ember | calipers',(.95,.12,.011),.18,.27,.25)
black=mat('Black anodised',(.014,.019,.026),.68,.27)
rubber=mat('Tyre',(.018,.021,.024),.01,.57,grain=320)
tread=mat('Tyre shoulder',(.027,.03,.032),.01,.49)
trim=mat('Cabin trim',(.028,.039,.048),.17,.43,grain=680)
hide=mat('Leather',(.084,.092,.10),.12,.53,grain=950)
cyan=mat('Marker',(.046,.83,.72),.2,.23,emit=1.5)
white=mat('LED',(.67,.92,1.),.05,.14,emit=7.)
red=mat('Tail',(.92,.006,.003),.2,.2,emit=3)
matte=mat('Backdrop',(.061,.074,.09),.16,.34,grain=27)
heat=[mat('MPa '+str(i),c,.18,.36,emit=.1) for i,c in enumerate([(.022,.115,.26),(.014,.61,.68),(.98,.57,.054),(1.,.165,.025),(.96,.012,.04)])]
glass=mat('Windscreen',(.12,.21,.26),.17,.084,.4)
glass.node_tree.nodes.get('Principled BSDF').inputs['Transmission Weight'].default_value=.76
layers={};gr='Studio';counter=0
def section(label):
    global gr
    gr=label
    if gr not in layers:
        col=b.data.collections.new(gr);sc.collection.children.link(col)
        parent=b.data.objects.new(gr,None);col.objects.link(parent);layers[gr]=(col,parent)
def obj(name,data,m=None,p=(0,0,0)):
    ob=b.data.objects.new(name,data)
    col,par=layers[gr];col.objects.link(ob);ob.parent=par
    ob.location=V(p)*.001
    if m:data.materials.append(m)
    return ob
def mesh(name,verts,faces,m,smooth=True,bev=0,loc=(0,0,0)):
    data=b.data.meshes.new(name);data.from_pydata([V(v)*.001 for v in verts],[],faces);data.update()
    if smooth:data.polygons.foreach_set('use_smooth',[True]*len(faces))
    ob=obj(name,data,m,loc)
    if bev:
        mod=ob.modifiers.new('Fillet','BEVEL');mod.width=bev*.001;mod.segments=3;mod.limit_method='ANGLE';mod.angle_limit=.5;mod.harden_normals=True
        ob.modifiers.new('Weighted normals','WEIGHTED_NORMAL')
    return ob
def lathe(p,axis,profile,m,N=32,name='Turned',cap=False,close=False):
    vs=[(r*cos(t*2*pi/N),r*sin(t*2*pi/N),z) for z,r in profile for t in range(N)]
    faces=[];size=len(vs)
    for i in range(len(profile)-1+int(close)):
        for t in range(N):
            a=i*N+t;b1=i*N+(t+1)%N
            faces.append((a,b1,(b1+N)%size,(a+N)%size))
    if cap:faces.extend([tuple(reversed(range(N))),tuple(range(size-N,size))])
    ob=mesh(name,vs,faces,m,loc=p)
    ob.rotation_mode='QUATERNION';ob.rotation_quaternion=V(axis).to_track_quat('Z','Y')
    if cap:
        for i in [-2,-1]:ob.data.polygons[i].use_smooth=False
    return ob
def rod(a,b1,r,m=al,n=20,name='Shaft'):
    a=V(a);v=V(b1)-a;h=v.length;f=min(.11*r,.18*h,2)
    return lathe(a,v,[(0,r-f),(f,r),(h-f,r),(h,r-f)],m,n,name,True)
def ring(p,axis,R,r,m=mach,N=64,n=10):
    return lathe(p,axis,[(r*sin(2*pi*i/n),R+r*cos(2*pi*i/n)) for i in range(n)],m,N,'Lip',close=True)
def ball(p,r,m=al):
    return lathe(p,(0,0,1),[(r*sin(pi*i/12),r*max(.001,cos(pi*i/12))) for i in range(-6,7)],m,20,'Boss')
def box(p,dims,m,bev=3,rot=(0,0,0),name='Part'):
    x,y,z=[t*.5 for t in dims];vs=[(a*x,c*y,d*z) for d in [-1,1] for a,c in [(-1,-1),(1,-1),(1,1),(-1,1)]]
    ob=mesh(name,vs,[(3,2,1,0),(4,5,6,7)]+[(k,(k+1)%4,(k+1)%4+4,k+4) for k in range(4)],m,False,bev,p);ob.rotation_euler=rot;return ob
def pipe(path,r,m=mach,n=3,name='Line'):
    cu=b.data.curves.new(name,'CURVE');cu.dimensions='3D';cu.bevel_depth=r*.001;cu.bevel_resolution=n;cu.use_fill_caps=True
    s=cu.splines.new('POLY');s.points.add(len(path)-1)
    for a,v in zip(s.points,path):a.co=(*(.001*V(v)),1)
    return obj(name,cu,m)
def skin(rows,m,name,thick=0,sub=2):
    vs=sum(rows,[]);w=len(rows[0]);f=[(i,i+1,i+1+w,i+w) for i in range(len(vs)-w) if (i+1)%w]
    ob=mesh(name,vs,f,m)
    if sub:
        mod=ob.modifiers.new('Surface','SUBSURF');mod.levels=mod.render_levels=sub
    if thick:
        mod=ob.modifiers.new('Shell','SOLIDIFY');mod.thickness=thick*.001
        mod=ob.modifiers.new('Edge','BEVEL');mod.width=.0018;mod.segments=2
    return ob
Z=V((0,0,1));X=V((1,0,0));Y=V((0,1,0))
section('Studio')
def point(ob,dest):ob.rotation_euler=(V(dest)-ob.location).to_track_quat('-Z','Y').to_euler()
def lamp(name,p,w,h,W,col=(1.,1.,1.),target=(0,0,.2)):
    d=b.data.lights.new(name,'AREA');d.shape='RECTANGLE';d.energy=W;d.size=w;d.size_y=h;d.color=col
    l=obj(name,d);l.location=p;point(l,target)
lamp('Softbox',(1.2,1,5.3),5,2.4,410,(1,.96,.9))
lamp('Rim',(-2.2,-2.8,2.75),5,.72,550,(.76,.86,1))
lamp('Front strip',(4,-1.7,1.5),4,.42,230)
lamp('Long reflection',(-1,4.35,1.88),5,.62,300,(1,.81,.65))
lamp('Cyclorama',(-3,0,4),3.7,3.8,390,target=(-4,-2,0))
box((0,0,-66),(180000,180000,120),matte,0)
cam=obj('Lens',b.data.cameras.new('Lens'));sc.camera=cam;cam.data.clip_start=.015;cam.data.clip_end=160
def view(p,target=(0,0,.36),lens=53):
    cam.location=p;cam.data.lens=lens;point(cam,target)
def render(label,w=1440,h=840,samples=10,to=tmp):
    sc.cycles.samples=samples;sc.render.resolution_x=w;sc.render.resolution_y=h
    sc.render.filepath=str(to/(label+'.png'))
    b.ops.render.render(write_still=True)
def show(choose):
    for k,(col,par) in layers.items():
        col.hide_render=k!='Studio' and not choose(k)
def build(module):exec((root/('tools/chassis/'+module+'.py')).read_text(encoding='utf-8'),globals())
build('structure')
if mode!='skeleton':
    build('running')
    build('coach')
build('shots')
log('Blender completed '+mode)

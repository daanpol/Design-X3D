"""Animation uses measured family vectors, then an illustrative assembly sequence."""
def entire(k):return k not in ('Iterations','Stress map')
def move(k,start,end,offset):
    ob=layers[k][1];ob.location=offset;ob.keyframe_insert('location',frame=start)
    ob.location=(0,0,0);ob.keyframe_insert('location',frame=end)
def animate():
    def visibility(col,start,last):
        for ob in col.objects:
            if ob.type=='EMPTY':continue
            for f,status in [(start-1,True),(start,False),(last,False),(last+1,True)]:
                ob.hide_render=ob.hide_viewport=status
                ob.keyframe_insert('hide_render',frame=f);ob.keyframe_insert('hide_viewport',frame=f)
    for k,(col,par) in layers.items():
        if k=='Studio':continue
        if k=='Iterations':visibility(col,1,104)
        elif k=='Stress map':visibility(col,105,144)
        elif frame(k):
            visibility(col,145,432)
            if k.startswith('Links'):move(k,145,177,(0,.36 if k[-1]=='L' else -.36,.17))
            elif k=='Arch':move(k,145,188,(0,0,.60))
            elif k=='Front':move(k,145,173,(.53,0,.05))
            elif k=='Rear':move(k,145,173,(-.53,0,.05))
        elif k.startswith('Brakes'):
            visibility(col,181,432);move(k,181,208,(0,1.66 if k[-1]=='L' else -1.66,.25))
        elif k=='Rack' or k.startswith('Suspension'):
            visibility(col,174,432);move(k,174,201,(0,0,1.75))
        elif k.startswith('Wheel'):
            visibility(col,212,432);move(k,212,246,(0,2.4 if k[-1]=='L' else -2.4,0))
        else:
            start={'Mechanical':266,'Floor':270,'Cabin':279,'Trim':293,'Paint':300,'Screen':318}[k]
            visibility(col,start,432);move(k,start,start+32,(0,0,2.25 if k!='Floor' else -.85))
    for i,ob in enumerate(variables):
        a,b1,g=ed[i]
        start=round(1+24*abs(P[a].x)/1820)
        ob.scale=(.001,.001,.001);ob.keyframe_insert('scale',frame=start)
        ob.scale=(.75,.75,1);ob.keyframe_insert('scale',frame=start+12)
        for t,step in enumerate(dat['am']['history']):
            r=max(.001,step['spec'][g][0]/40)
            ob.scale=(r,r,1);ob.keyframe_insert('scale',frame=40+round(t*60/(len(dat['am']['history'])-1)))
        if 'correction' in dat and g=='Upper arm':
            ob.scale=(best['D'][i]/40,best['D'][i]/40,1);ob.keyframe_insert('scale',frame=104)
        ob.data.materials[0]=al
    sc.frame_start=1;sc.frame_end=432
    for f,t in [(1,'01  /  Hardpoints'),(40,'02  /  Section search'),(105,'03  /  Stress'),(145,'04  /  Structure'),(181,'05  /  Running gear'),(266,'06  /  Roadster'),(352,'07  /  Assembly')]:
        sc.timeline_markers.new(t,frame=f)
    for f in range(1,433):
        if f<=144:
            a=radians(116-f*.49);incl=radians(69-f*.30);dist=7.65-.006*f
            center=(0,0,.30);lens=54
        elif f<=265:
            t=(f-145)/120;a=radians(21+t*56);incl=radians(31+8*sin(t*pi));dist=9.15-1.97*t
            center=(.08,0,.34);lens=54
        elif f<352:
            t=(f-266)/86;a=radians(123-31*t);incl=radians(22+10*t);dist=8.2
            center=(0,0,.56);lens=54
        else:
            t=(f-352)/80;a=radians(69-33*t);incl=radians(14-6*sin(pi*t));dist=7.3
            center=(.15,.06,.40);lens=54
        view(V(center)+dist*V((cos(a)*cos(incl),sin(a)*cos(incl),sin(incl))),center,lens)
        cam.keyframe_insert('location',frame=f);cam.keyframe_insert('rotation_euler',frame=f)
    sc.frame_set(423)
    sc.render.resolution_x=1280;sc.render.resolution_y=720;sc.cycles.samples=9
    sc.cycles.max_bounces=3;sc.cycles.diffuse_bounces=1;sc.cycles.glossy_bounces=2
    sc.cycles.sample_clamp_indirect=1.5;sc.render.image_settings.file_format='PNG'
    sc.render.image_settings.compression=11
    sc.render.filepath='//frames/'
if mode in ('film','save','draft'):
    animate()
    if mode=='save':
        b.context.preferences.filepaths.save_version=0
        b.ops.wm.save_as_mainfile(filepath=str(out/'NA01.blend'),compress=True)
    elif mode=='draft':
        for f in [17,80,120,145,192,251,315,401]:
            sc.frame_set(f);render('test%03d'%f,640,360,4)
    else:
        folder=tmp/'framesB';folder.mkdir(exist_ok=True)
        sc.frame_start=int(args[1]) if len(args)>1 else 1
        sc.frame_end=int(args[2]) if len(args)>2 else 432
        sc.render.filepath=str(folder)+'/';sc.render.use_overwrite=False
        b.ops.render.render(animation=True)
elif mode in ('stills','evidence','final'):
    def plate(key,mask,p,at,mm,w=2240,h=1260,s=48):
        show(mask);view(p,at,mm);render(key,w,h,s,out)
    if mode in ('evidence','final'):
        plate('heat',lambda k:k=='Stress map',(4,5.9,5.4),(0,0,.29),62,1760,990,24)
        plate('structure',frame,(4.5,6.6,4.35),(0,0,.36),68,1920,1080,32)
        plate('cell',lambda k:k in ['Cell','Arch'],(2.5,3.8,2.6),(0,0,.47),56,1400,920,32)
        plate('cradle',lambda k:k=='Front',(3.7,1.8,1.72),(1.2,0,.35),55,1400,920,32)
        plate('corner',lambda k:k.endswith(' FL') and not k.startswith('Wheel'),(2.46,1.36,.965),(1.0,.515,.335),75,1400,920,44)
        plate('kit',lambda k:k in ('Brakes FL','Suspension FL','Rack','Wheel FR'),(3.43,1.88,1.61),(1.12,-.11,.26),72,1400,920,32)
    else:
        plate('hero',entire,(5.15,5.3,1.72),(.16,0,.421),56,2880,1620,96)
        plate('chassis',roll,(4.8,5.65,3.8),(.11,0,.345),62,2480,1395,72)
        plate('rear',entire,(-4.84,5.62,2.19),(-.15,.07,.421),56,2080,1170,64)
        plate('detail',bare,(2.288,2.45,1.08),(.973,.53,.352),76,1920,1080,56)
        for k,(col,par) in layers.items():
            if k in ('Paint','Screen','Trim'):par.location.z=1.02
            if k in ('Cabin','Mechanical','Floor'):par.location.z=.5
            if k.startswith('Wheel'):par.location.y=1.1 if k[-1]=='L' else -1.1
            if k.startswith(('Brakes','Suspension','Links')):par.location.y=.50 if k[-1]=='L' else -.50
        plate('exploded',entire,(5.7,7.92,4.6),(0,0,.92),58,2400,1500,56)

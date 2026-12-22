"""Blender cutoff shot of the swept coil envelope and upper link."""
poses=json.loads((tmp/'poses.json').read_text())
section('Swept')
show(lambda k:k=='Swept')
obs={};folder=tmp/'motion';folder.mkdir(exist_ok=True)
for f in range(1,97):
    t=min(31,max(0,min(f-1,96-f)))
    data=poses[t];p=V(data['spring']);v=V(data['tower'])-p;h=v.length;u=v.normalized()
    # Show the analysis cylinders, including the complete spring envelope.
    values=list(map(V,data['points'].values()))
    for i,(a,c) in enumerate(zip(values,values[1:])):
        if f==1:
            obs[i]=rod(a,c,31,al,48)
            obs[i+10]=ball(a,31,al)
        ob=obs[i];ob.location=a*.001;ob.rotation_quaternion=(c-a).to_track_quat('Z','Y')
        ob.scale.x=ob.scale.y=1 if f<=48 else 23/31
        ob=obs[i+10];ob.location=a*.001;ob.scale=(1,)*3 if f<=48 else (23/31,)*3
    if f==1:
        obs[14]=ball(values[-1],31,al)
        spring=rod(p+102*u,p+(h-68)*u,49,orange,64);L=h-170
        inner=rod(p,p+v,21,steel,28);H=h
        lips=[ring(p,u,49.5,1.3,black,56,6) for i in range(14)]
    obs[14].scale=obs[13].scale
    spring.location=(p+102*u)*.001;spring.rotation_quaternion=u.to_track_quat('Z','Y');spring.scale.z=(h-170)/L
    inner.location=p*.001;inner.rotation_quaternion=spring.rotation_quaternion;inner.scale.z=h/H
    for i,lip in enumerate(lips):
        lip.location=(p+u*(114+i*(h-193)/13))*.001;lip.rotation_quaternion=spring.rotation_quaternion
    view((.64+.00175*f,.974,1.35),(1.095,.498,.343),91)
    render('%04d'%f,1280,720,8,folder)

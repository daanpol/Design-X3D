"""Purchased items and packaging. Detailed rotating hardware for close shots."""
def span(p,ax,a,b1,r,m,n=40):return rod(p+a*ax,p+b1*ax,r,m,n)
def radial(phi):return X*cos(phi)+Z*sin(phi)
section('Rack')
rod(P['FLrack']+Z*40,P['FRrack']+Z*40,27,steel,28)
for t in range(-2,3):
    span(V((1246,0,239)),Y,94*t-6,94*t+6,30,al)
for c,p in corners.items():
    s=1 if c[1]=='L' else -1;d=1 if c[0]=='F' else -1
    ax=s*Y;w=p['wheel'];a=p['spring'];u=(p['tower']-a).normalized();h=(p['tower']-a).length
    section('Suspension '+c)
    span(a,u,0,h,12,mach);span(a,u,8,h*.51,23,black)
    span(a,u,39,h*.40,24,gold)
    for i in range(13):span(a,u,45+i*6,48+i*6,24.5,steel)
    for z in [91,103,h-66]:
        span(a,u,z-6,z+6,38,black)
        ring(a+u*z,u,37,2.1,gold,32)
    y=u.cross(X).normalized()
    pipe([a+u*(110+(h-185)*j/245)+42*(X*cos(j*pi/16)+y*sin(j*pi/16)) for j in range(246)],6.6,ember,4,'Powder coated spring')
    for ep in [a,p['tower']]:
        span(ep,X,-28,28,21,steel);span(ep,X,-34,34,11,mach,6)
    for ep in ['upper','ball','tie','bar']:
        e=p[ep];span(e,Z,-17,21,16,steel);span(e,Z,21,29,11,gold,6)
    rod(p['tie'],p['rack']+(Z*40 if d>0 else V((0,0,0))),10,steel)
    if d>0:
        q=p['rack']+Z*40;v=(p['tie']-q).normalized()
        lathe(q,v,[(i*4.3,(24 if i%2 else 17)-i*.34) for i in range(23)],rubber,24,'Rack gaiter',True)
    else:
        span(w,-ax,0,182,26,steel)
        lathe(w,-ax,[(76+i*4.6,(26 if i%2 else 36)-i*.45) for i in range(15)],rubber,24,'CV joint',True)
    rod(p['bar'],P[c+'bar'],9,steel)
    section('Brakes '+c)
    span(w,ax,-55,44,55,black)
    span(w,ax,13,28,131,steel,80)
    for off in [10,29]:
        span(w,ax,off-2,off+2,135,al,80)
        ring(w+ax*off,ax,134,1.3,mach)
    for r in [85,91,107,117,129]:ring(w+ax*31.15,ax,r,.36,steel,80,5)
    span(w,ax,30,39,76,steel,64)
    span(w,ax,39,45,56,black,64)
    for j in range(10):
        phi=j*pi/5
        span(w+radial(phi)*66,ax,39,42,5,mach,6)
        for k in range(4):
            q=w+radial(phi+k*.072)*(96+k*10);span(q,ax,31,31.7,3.8,black,10)
    q=w-X*(119*d)+Z*24
    box(q,(65,72,148),ember,21,(0,d*.19,0),'Brake caliper')
    box(q+ax*33,(38,10,109),orange,5,(0,d*.19,0))
    for j in [-1,1]:span(q+Z*j*44,ax,35,43,6,mach,8)
    for j in range(-2,3):box(q+ax*39+Z*9*j,(24,4,3.6),black,1)
    section('Wheel '+c)
    # 542 mm render envelope, axis aligned with the analysed wheel centre.
    prof=[(-87,201),(-99,212),(-102,229),(-100,244),(-93,257),(-86,264),(-77,268)]
    for l in [-56,-20,20,56]:prof.extend([(l-3.5,270),(l-2,264.5),(l+2,264.5),(l+3.5,270)])
    prof+= [(-x,r) for x,r in reversed(prof[:7])]
    lathe(w,ax,prof,rubber,112,'Performance tyre',close=True)
    for r in [216,222,247,251]:ring(w+ax*(101 if r!=251 else 97),ax,r,.94,tread,96,6)
    # Shoulder grooves
    for j in range(52):
        t=2*pi*j/52
        for sign in [-1,1]:
            pipe([w+ax*z*sign+radial(t+dt)*R for z,R,dt in [(94,256,0),(86,264,.009),(77,268,.026),(60,269.7,.054),(55,268,.065)]],1.45,black,1)
    lathe(w,ax,[(-96,204),(-94,209),(-88,209),(-87,201),(82,201),(83,211),(97,211),(98,204),(95,195),(89,191),(-96,192)],black,96,'Wheel barrel',close=True)
    ring(w+ax*95,ax,201,4.7,gold,96);ring(w+ax*99,ax,208,1.2,mach,96)
    ring(w+ax*87,ax,192,3,gold,80)
    for j in range(7):
        t=2*pi*j/7
        for sign in [-1,1]:
            rows=[]
            for r,dt,depth,width in [(35,0,62,18),(67,.025,67,13),(99,.064,72,9),(156,.16,89,6),(200,.18,91,8)]:
                base=t+sign*dt+.045*r/200
                rows.append([w+ax*(depth+z)+radial(base+n*width/r)*r for n,z in [(-1,-6),(-.83,1),(.38,2.4),(1,-1)]])
            skin(rows,gold,'Split spoke',10,1)
    span(w,ax,47,74,56,gold,56)
    span(w,ax,73,80,27,black,40);ring(w+ax*80,ax,23,1,mach)
    span(w,ax,80,81,12,orange,6)
    for i in range(4):
        q=w+radial(pi/4+pi/2*i)*42
        span(q,ax,73,76,10,black,24);span(q,ax,75,84,7.3,mach,6)
    for arc in [0,pi]:
        for j in range(8):
            phi=arc+.5+.044*j
            pipe([w+ax*102.1+radial(phi+t*.009)*R for R,t in [(229,0),(240,1)]],1.9,hide,2)

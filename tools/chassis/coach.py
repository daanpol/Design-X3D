"""Roadster package, controls and removable presentation panels."""
section('Floor')
for s in (-1,1):
    box((0,s*377,174),(1210,495,22),black,10)
    box((63,s*141,274),(1260,18,211),trim,8)
box((0,0,391),(1202,299,37),trim,13)
box((583,0,493),(172,1120,230),trim,48)
box((-600,0,428),(48,1140,438),black,22)
section('Cabin')
for s in (-1,1):
    p=V((-290,s*408,230))
    box(p+X*75,(454,390,90),trim,42,(0,-.08,0),'Bucket base')
    box(p+V((-152,0,255)),(96,373,549),trim,46,(0,-.23,0),'Seat spine')
    box(p+V((-217,0,545)),(103,262,193),black,50,(0,-.12,0),'Head restraint')
    for sign in (-1,1):
        a=p+Y*sign*171
        box(a+V((60,0,50)),(378,67,128),hide,32,(0,.07,0))
        box(a+V((-100,0,259)),(156,74,431),hide,36,(0,-.24,0))
        pipe([a+V((210,0,108)),a+V((-5,0,124)),a+V((-71,0,380)),a+V((-136,0,483))],2.7,ember)
        box(p+V((-69,sign*92,261)),(15,46,403),orange,5,(0,-.23,0))
    for j in range(6):box(p+V((-48-16*j,0,91+j*62)),(52,273,57),hide,19,(0,-.24,0))
    for j in range(4):box(p+V((22+76*j,0,42)),(68,252,31),hide,14)
    box(p+V((-161,0,548)),(16,177,49),trim,8)
    for j in [-1,0,1]:box(p+V((-151,j*24,548)),(5,14,24),mach,1,(.25,0,0))
o=V((241,390,596));ax=V((.92,0,-.37)).normalized();v=ax.cross(Y)
rod(o,V((640,371,463)),33,black)
ring(o,ax,147,16,rubber)
for d in [Y,-Y,-v]:rod(o,o+d*136,15,steel)
span(o,ax,-26,20,48,black);span(o,ax,-30,-26,25,orange)
box((473,376,621),(89,288,125),black,17)
box((423,376,621),(15,252,85),steel,6)
for i in range(-9,10):box((413,377+11*i,631),(5,7,9),cyan if i<6 else red,1)
rod((-43,0,397),(-68,0,522),13,steel)
ball((-68,0,522),31,mach)
section('Mechanical')
for s in (-1,1):
    rod((-1133,s*163,265),(-1133,s*594,265),21,steel)
    box((-1125,0,293),(305,290,201),steel,48)
    box((947,s*142,476),(472,123,150),black,28)
    for j in range(5):box((947,s*(102+j*17),553),(370,8,7),mach,3)
    for j in range(4):
        xx=787+j*108
        pipe([(xx,s*180,466),(xx+26,s*220,432),(xx+6,s*260,328),(xx-60,s*240,277),(645,s*209,254)],23,gold)
    for j in range(2):
        pos=V((-1725,s*(265+j*102),205))
        span(pos,X,-129,60,45,steel);span(pos,X,-130,-128,39,black);ring(pos-X*130,X,44,2,mach)
box((965,0,383),(550,357,210),steel,31)
box((1500,0,391),(52,728,255),black,16,(0,-.18,0))
rod((833,0,247),(-1103,0,247),53,steel)
section('Paint')
# Blended bonnet with high arches over the two top mounts.
def body(d,m):
    sections=[(485,559,656,604),(536,618,675,611),(653,647,687,606),(860,598,684,563),(1095,561,682,537),(1278,544,665,497),(1475,573,595,411),(1640,642,492,355),(1785,683,409,327),(1863,677,370,302),(1886,640,325,244)]
    if d<0:sections=[(640,611,697,626),(709,632,713,613),(1003,566,701,554),(1210,538,696,537),(1480,569,642,479),(1712,632,553,389),(1841,652,524,309),(1871,644,490,292)]
    rows=[]
    for x,w,z,edge in sections:
        shape=[(0,z-21),(.102,z-20),(.121,z-19.85),(.137,z-19.65),(.31,z-18),(.63,z-7),(.78,z),(.91,z-4),(.985,(z+edge)*.52),(1,edge)]
        row=[(x*d,s*w*t,h) for s,seq in [(-1,reversed(shape[1:])),(1,shape)] for t,h in seq]
        rows.append(row)
    shell=skin(rows,m,'Nose shell' if d>0 else 'Deck',10,3)
    shell.data.materials.append(black)
    for face in shell.data.polygons:
        if face.index%18 in (6,8,9,11):face.material_index=1
body(1,orange);body(-1,orange)
for s in (-1,1):
    for d in (-1,1):
        # Exposed separate cycle wings
        xs=[-66,-65,-46,-26,-4,16,41,66,79,80]
        def arch(t,off,h):return (1133*d+sin(radians(t))*h,s*((705 if d>0 else 714)+off),265+cos(radians(t))*h)
        skin([[arch(t,k,h) for k,h in [(-126,281),(-124,298),(-98,313),(-45,321),(44,324),(104,315),(124,303),(126,282)]] for t in xs],orange,'Cycle wing',7,2)
        for k in (-112,112):
            pipe([arch(-64+i*2.35,k,310) for i in range(61)],1.9,black)
        for t in [-41,32]:
            rod(arch(t,-113,283),(1133*d,s*538,395),9,black)
        for k in range(4):
            t=-28+5*k
            pipe([arch(t,y,324-abs(y)*.07) for y in range(-66,68,6)],2.8,black)
    section('Trim')
    box((0,s*673,127),(1334,165,48),black,22)
    box((0,s*753,152),(1260,19,21),orange,9)
    box((0,s*695,177),(1210,59,30),black,9)
    # Uncovered side web with a satin black insert
    skin([[(x,s*y,z) for y,z in [(w-10,203),(w+3,224),(w+9,h)]] for x,w,h in [(-636,590,443),(-562,643,387),(-307,675,377),(240,666,396),(592,588,445)]],black,'Side recess',7)
    for j in range(4):
        box((-486+j*37,696*s,276),(14,26,142-j*9),steel,6,(0,.23,0))
    pipe([(500,s*555,630),(424,s*652,715),(408,s*746,725)],11,black)
    box((401,s*740,745),(85,154,53),orange,25,(0,0,-.14*s))
    box((362,s*740,745),(9,124,39),mach,4,(0,0,-.14*s))
    # Headlight pod
    box((1839,s*505,351),(120,274,88),black,36,(0,.32,-.085*s))
    box((1806,s*500,380),(165,284,54),black,22,(0,.39,-.08*s))
    for j in range(2):
        path=[(1912-i*.082+j*6,s*(413+i),336+j*20+i*.011) for i in range(0,201,10)]
        pipe(path,4.4,white,4)
    for j in range(4):
        box((1876,s*(465+29*j),369+j*.4),(43,20,7),mach,3,(0,.32,-.085*s))
    section('Paint')
    for k in range(6):
        box((839+k*45,s*245,670+k*.1),(21,142,8),black,3,(0,.01,-.14*s))
    box((1814,s*564,229),(153,239,205),orange,49,(0,-.11,0))
    box((1884,s*573,225),(37,145,111),black,16,(0,-.11,0))
    for j in range(3):box((1904,s*573,194+j*27),(9,129,7),steel,3)
    for k in range(5):box((1190+k*42,s*230,654-k*6),(27,175,26),black,7,(0,.16,.17*s))
    box((-1781,s*554,343),(202,194,228),orange,47)
section('Trim')
box((1799,0,210),(157,1212,198),black,62)
box((1886,0,236),(16,845,122),steel,7)
for i in range(-26,27):
    box((1896,i*15.3,237),(14,7,103),black,3,(.20,0,0))
box((1755,0,112),(358,1449,39),black,17)
box((1838,0,303),(100,950,39),black,18)
box((1927,0,120),(23,1289,11),orange,5)
box((1870,0,362),(39,82,7),mach,3,(0,.39,0))
box((-1844,0,411),(66,1244,115),black,27)
for j in [-1,1]:
    pipe([(-1883,553*j,445),(-1889,531*j,451),(-1891,130*j,455)],7,red)
box((-1706,0,118),(436,1398,29),black,13)
for y in range(-600,601,150):box((-1761,y,139),(299,12,111),steel,4,(0,-.18,0))
section('Screen')
def wind(t,f):
    return (559-123*t*t-213*f,(573-56*f)*t,643+(230-11*t*t)*f-19*t*t)
skin([[wind(j/10,f) for j in range(-10,11)] for f in [0,.5,1]],glass,'Aeroscreen',5)
for t in [-1,1]:rod(wind(t,0),wind(t,1),12,black)
for f in [0,1]:pipe([wind(i/40,f) for i in range(-40,41)],9 if f else 16,black)

"""Print-intent geometry along the measured axes. Flared junctions are visual allowances."""
ed=dat['edges'];best=dat['best']
def family(a,g):
    if dat['parts'][a]!='Frame':return 'Links '+a[:2]
    if g in ('Main hoop','Hoop stays'):return 'Arch'
    if a.startswith(('FL','FR')) or g in ['Lower rails','Corner webs','Tower stays','Upper rails'] and a[1]=='0':return 'Front'
    if a.startswith(('RL','RR')) or g in ['Lower rails','Corner webs','Tower stays','Upper rails'] and a[1]=='3':return 'Rear'
    return 'Cell'
def axis(i):return P[ed[i][0]],P[ed[i][1]]
def frame(k):return k in ('Cell','Front','Rear','Arch') or k.startswith('Links')
def roll(k):return frame(k) or k.startswith(('Suspension','Rack','Wheel','Brakes'))
def bare(k):return roll(k) and not k.startswith('Wheel')
links={};boss={}
for i,(a,b1,g) in enumerate(ed):
    d=best['D'][i]
    if d:
        for t in (a,b1):
            links.setdefault(t,[]).append(i);boss[t]=max(boss.get(t,0),d*.58)
for i,(a,b1,g) in enumerate(ed):
    r=best['D'][i]*.5
    if not r:continue
    section((('Knuckle ' if g=='Upright' else 'Wishbones ')+a[:2]) if mode=='parts' and family(a,g).startswith('Links') else family(a,g))
    v=P[b1]-P[a];h=v.length
    metal=steel if g=='Upright' else al
    B0=min(r*1.6,boss[a]*.95);B1=min(r*1.6,boss[b1]*.95)
    neck=min(r*2.85,h*.43)
    profile=[(0,B0),(.23*neck,B0*.98),(.59*neck,.72*r+.28*B0),(neck,r),(h-neck,r),(h-.59*neck,.72*r+.28*B1),(h-.23*neck,B1*.98),(h,B1)]
    ob=lathe(P[a],v,profile,metal,24,g+'   '+str(i),True)
    ob['section_mm']=str(r*2)+' x '+str(best['wall'][i]);ob['screen_MPa']=best['stress'][i]
    if h>425 and r>16:
        for s in (-1,1):
            point1=P[a]+v*.5+v.normalized()*s*7
            ring(point1,v,r,.85,steel,28,6)
        rod(P[a]+v*.5-v.normalized()*5,P[a]+v*.5+v.normalized()*5,r+.5,mach)
for k,rad in boss.items():
    i=links[k][0];a,b1,g=ed[i]
    section((('Knuckle ' if g=='Upright' else 'Wishbones ')+a[:2]) if mode=='parts' and family(a,g).startswith('Links') else family(a,g));metal=steel if g=='Upright' else al
    ball(P[k],rad,metal)
    if k.endswith(('front','rear','upperFront','upperRear','tower','rack')) and dat['parts'][k]=='Frame':
        pos=P[k];d=Z if k.endswith('tower') else X
        rod(pos-d*43,pos+d*43,rad*.86,steel)
        for t in [-1,1]:
            rod(pos+d*t*40,pos+d*t*46,rad*.77,mach)
            rod(pos+d*t*46,pos+d*t*52,rad*.46,black,6)
    if len(links[k])>=4 and dat['parts'][k]=='Frame':
        direction=Y if abs(P[k][1])>500 else Z
        for sign in (-1,1):
            u=direction*sign
            rod(P[k]+u*rad*.82,P[k]+u*rad*1.02,rad*.47,mach)
            rod(P[k]+u*rad*1.02,P[k]+u*rad*1.06,rad*.33,black,6)
if mode in ('film','save','draft','evidence','final'):
    variables=[]
    for i,(a,b1,g) in enumerate(ed):
        section('Iterations')
        v=P[b1]-P[a]
        ob=rod(P[a],P[b1],20,steel,12,g)
        variables.append(ob)
        if best['D'][i]:
            section('Stress map')
            rod(P[a],P[b1],best['D'][i]/2,heat[min(4,int(best['stress'][i]/22))],16,g)

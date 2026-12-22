"""NA package. Equilibrated free bodies in N, mm. +X nose, +Y driver, +Z up."""
import numpy as np
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import mx5_loads as old
OUT=Path('docs/chassis')
TEMP=Path('.work/chassis')
# name, braking g, lateral g, all wheel multiplier, individual bump corner
events=[('Static',0,0,1,''),('Heave',0,0,3,''),('Brake',1,0,1,''),
        ('Turn L',0,-1,1,''),('Turn R',0,1,1,''),('Trail L',.6,-.65,1,''),
        ('Trail R',.6,.65,1,'')]+[('Bump '+c,0,0,1,c) for c in ('FL','FR','RL','RR')]+[('Twist',0,0,0,'')]
names=[e[0] for e in events]
P={}; edges=[]; parts={}; corners={}; options=['Sill web','Floor diagonal','Tower stays','Bulkhead web','Tunnel web','Nose web','Hoop stays']
def node(k,p,part='Frame'):
    assert k not in P
    P[k]=np.array(p,float);parts[k]=part
def bar(a,b,g):
    assert a in P and b in P and parts[a]==parts[b] and not any(set([a,b])==set(e[:2]) for e in edges),(a,b,g)
    edges.append((a,b,g))
def chain(keys,g):
    for a,b in zip(keys,keys[1:]): bar(a,b,g)
def grid():
    for s,side in [(1,'L'),(-1,'R')]:
        for i,(x,y) in enumerate([(630,620),(240,709),(-190,716),(-620,655)]):
            k=side+str(i)
            for tag,w,h in [('s',y,145),('r',y+5,[526,420,411,550][i]),('t',128,145),('p',118,352)]:
                node(k+tag,[x,s*w,h])
                if i: bar(side+str(i-1)+tag,k+tag,'Keel' if tag in 'tp' else 'Rocker')
            chain([k+'r',k+'s'],'Cabin ribs');bar(k+'t',k+'p','Cabin ribs')
            if i in (1,2):bar(k+'s',k+'t','Cabin ribs')
            if i:
                a=side+str(i-1)
                bar(a+'r' if i%2 else a+'s',k+'s' if i%2 else k+'r','Sill web')
                bar(a+'s' if i%2 else a+'t',k+'t' if i%2 else k+'s','Floor diagonal')
                bar(a+'t' if i%2 else a+'p',k+'p' if i%2 else k+'t','Tunnel web')
            if i in (0,3):
                node(k+'b',[x,s*332,145]);bar(k+'s',k+'b','Cabin ribs')
                node(k+'h',[x,s*357,580 if not i else 617])
                chain([k+'r',k+'h',k+'b',k+'t'],'Bulkheads')
                bar(k+'b',k+'r','Bulkhead web');bar(k+'h',k+'p','Bulkheads')
                bar(k+'b',k+'p','Bulkhead web')
        # Continuous main hoop and rear stays. No rollover rating implied.
        for j,(y,z) in enumerate([(585,851),(489,1015),(322,1058)]):
            node(side+'H'+str(j),[-628-j*20,s*y,z])
        chain([side+'3r',side+'H0',side+'H1',side+'H2'],'Main hoop')
        bar(side+'3h',side+'H1','Hoop stays')
        for d,ax in [(1,'F'),(-1,'R')]:
            c=ax+side
            o=np.array([d*(1133-37),s*((705 if d==1 else 714)-375),179.])
            p={k:o+np.array([d,s,1])*v for k,v in old.POINTS.items()}
            corners[c]={k:v.tolist() for k,v in p.items()}
            for k in ('front','rear','upperFront','upperRear','tower','rack','bar'):
                node(c+k,p[k] if k!='bar' else (p[k]+[0,-s*132,96]))
            node(c+'nose',[d*1545,s*422,245]);node(c+'end',[d*1810,s*571,284])
            node(c+'crown',p['tower']+[0,-s*132,12])
            bar(c+'tower',c+'crown','Cup bridge')
            node(c+'cap',[d*1480,s*399,472])
            prefix=side+('0' if d==1 else '3')
            def line(g,*sequence):
                chain([prefix+t[1:] if t.startswith('_') else c+t for t in sequence],g)
            line('Lower rails','_b','rear','front','rack','nose','end')
            line('Upper rails','_h','upperRear','crown','upperFront','cap','nose')
            line('Corner webs','_h','rear','upperRear','front');line('Corner webs','upperFront','rack','cap')
            line('Corner webs','_s','rear');line('Corner webs','_r','upperRear')
            line('Tower legs','crown','bar','front');line('Tower legs','bar','upperFront')
            line('Tower stays','_r','crown','cap')
            line('Nose web','cap','end')
            if d<0: bar(c+'crown',side+'H1','Hoop stays')
            for g,m in [('Lower arm',['front','rear','ball','spring','bar']),('Upper arm',['upperFront','upperRear','upper']),('Upright',['upper','tie','ball','wheel'])]:
                for t in m:node(c+g+t,p[t],c+g)
                def links(*ts): chain([c+g+t for t in ts],g if g!='Lower arm' else ax+' lower')
                if g=='Lower arm':
                    node(c+g+'bend',p['ball']+[-d*151,-s*86,0],c+g)
                    links('front','bar','spring','ball','bend','rear','spring');links('bar','rear')
                elif g=='Upper arm':
                    node(c+g+'fore',o+[d*114,s*264,158],c+g)
                    node(c+g+'aft',o+[-d*108,s*266,158],c+g)
                    links('upperFront','fore','upper','aft','upperRear')
                else:links('upper','wheel','ball','tie','wheel');links('tie','upper')
    for i in range(4):
        for t in ('p','t')+ (('h',) if i in [0,3] else ()):
            bar('L'+str(i)+t,'R'+str(i)+t,'Bulkheads' if t in 'hb' else 'Keel')
    bar('LH2','RH2','Main hoop')
    for ax in 'FR':
        for t in ['rear','front','rack','nose','end','cap','crown']:
            bar(ax+'L'+t,ax+'R'+t,'End beams' if t in ['nose','end','cap'] else 'Cradle')
        for side in 'LR':
            node(ax+side+'fork',[1650*(1 if ax=='F' else -1),180*(1 if side=='L' else -1),270])
            chain([ax+side+'end',ax+side+'fork',ax+side+'nose'],'Nose web')
    # Keep every node connected when optional families are removed.
    for i,(a,b,g) in enumerate(edges):
        if a.endswith('fork') or b.endswith('fork'):edges[i]=(a,b,'End beams')
grid()
keys=list(P); index={k:i for i,k in enumerate(keys)}
xyz=np.array(list(P.values())); F=np.zeros((len(names),len(P),6))
def force(j,k,v,point=None):
    F[j,index[k],:3]+=v
    if point is not None:F[j,index[k],3:]+=np.cross(point-P[k],v)
def residual(p,f):
    return np.r_[f[:,:3].sum(0),(np.cross(p,f[:,:3])+f[:,3:]).sum(0)]
def corner(j,c,road,anti):
    p={k:np.array(v) for k,v in corners[c].items()}
    b,u,t=p['ball'],p['upper'],p['tie']
    dirs=np.array([old.unit(p[k]-a) for k,a in [('upperFront',u),('upperRear',u),('rack',t)]])
    q=np.linalg.solve(np.cross([u-b,u-b,t-b],dirs).T,-np.cross(p['tyre']-b,road))
    top=q[:2]@dirs[:2];tie=q[2]*dirs[2];ball=road+top+tie
    spring=old.unit(p['spring']-p['tower'])
    M=np.cross(b-p['front'],ball)+np.cross(p['bar']-p['front'],anti)
    spring*=-M[0]/np.cross(p['spring']-p['front'],spring)[0]
    M+=np.cross(p['spring']-p['front'],spring)
    total=ball+spring+anti; dx=p['rear'][0]-p['front'][0]
    rear=np.array([-total[0]/2,-M[2]/dx,M[1]/dx])
    for t,v in dict(front=-total-rear,rear=rear,ball=ball,bar=anti,spring=spring).items():
        force(j,c+'Lower arm'+t,v)
        if t in ('front','rear'):force(j,c+t,-v)
    force(j,c+'tower',-spring);force(j,c+'bar',-anti,p['bar'])
    for i,t in enumerate(['upperFront','upperRear']):
        force(j,c+'Upper arm'+t,q[i]*dirs[i]);force(j,c+t,-q[i]*dirs[i])
    force(j,c+'Upper armupper',-top)
    force(j,c+'rack',-tie)
    for k,v in dict(upper=top,ball=-ball,tie=tie).items():force(j,c+'Upright'+k,v)
    force(j,c+'Uprightwheel',road,p['tyre'])
    return ball,spring
def loads():
    W=old.MASS*old.G
    # Inertia represented at eight pairs of engine, cockpit and rear mounts.
    mounts=[a+t for a in ('L','R') for t in ('0b','0h','1s','1t','2t','2s','3b','3h')]
    mounts += [c+t for c in corners for t in ('front','upperRear')]
    H=np.array([np.r_[v,np.cross(P[k],v)] for k in mounts for v in np.eye(3)]).T
    loadlog=[]
    for j,(name,br,ay,mult,which) in enumerate(events[:-1]):
        row={}
        for c in corners:
            d=1 if c[0]=='F' else -1
            s=1 if c[1]=='L' else -1
            frac=.51 if d==1 else .49
            axle=W*(frac+d*br*460/2266)
            transfer=W*ay*460*(.55/1410 if d==1 else .45/1428)*s
            z=axle/2+transfer
            road=np.array([-br*W*(.71 if d==1 else .29)*z/axle,-ay*frac*W*z/axle,z+(mult-1+1.5*(c==which))*frac*W/2])
            anti=np.array([0.,0.,-.28*transfer*375/144-700*(c==which)])
            b,sp=corner(j,c,road,anti)
            row[c]=dict(road=road.tolist(),ball=b.tolist(),spring=sp.tolist())
        loadlog.append(row)
        f=F[j].copy()
        frame=np.array([parts[k]=='Frame' for k in keys])
        required=-residual(xyz[frame],f[frame])
        reactions=H.T@np.linalg.solve(H@H.T,required)
        for k,r in zip(mounts,reactions.reshape(-1,3)):force(j,k,r)
    for c in corners:
        force(-1,c+'tower',[0,0,(1 if c in ['FL','RR'] else -1)*1e6/(930 if c[0]=='F' else 948)])
    for part in sorted(set(parts.values())):
        ii=[index[k] for k in keys if parts[k]==part]
        assert max(np.abs(residual(xyz[ii],f[ii])).max() for f in F)<1e-6
    for j,e in enumerate(old.EVENTS[:5]):
        a=old.solve(e)['forces']
        assert np.allclose(loadlog[[0,1,2,4,6][j]]['FL']['ball'],a['ball'])
    return loadlog
roads=loads()
if __name__=='__main__':print(len(keys),len(edges),names)

"""Manufacturing budget, capsule interference flags and sensitivity checks."""
import math,csv
from study import *
from copy import deepcopy
from datetime import datetime
d=json.loads((OUT/'study.json').read_text())
ref=d['ref'];am=d['best']
def clearance(a,b,c,d):
    v=b-a;w=d-c;k=a-c
    def gap(s,t):return np.linalg.norm(k+v*s-w*t)
    D=(v@v)*(w@w)-(v@w)**2
    pairs=[(s,np.clip((k+s*v)@w/(w@w),0,1)) for s in [0,1]]
    pairs+=[(np.clip((t*w-k)@v/(v@v),0,1),t) for t in [0,1]]
    if D>1e-8*(v@v)*(w@w):
        s=((w@k)*(v@w)-(v@k)*(w@w))/D
        t=((w@k)*(v@v)-(v@k)*(v@w))/D
        if 0<=s<=1 and 0<=t<=1:pairs.append((s,t))
    return min(gap(*p) for p in pairs)
def investigate(r):
    # Skip connections that meet at a common joint or coincident hinge centre.
    D=r['D'];hits=[]
    for i,(a,b,_) in enumerate(edges):
        if not D[i]:continue
        for j in range(i):
            c,e,_=edges[j]
            if not D[j] or any(np.array_equal(P[x],P[y]) for x in [a,b] for y in [c,e]):continue
            R=(D[i]+D[j])/2
            if np.any(np.maximum(np.minimum(P[a],P[b]),np.minimum(P[c],P[e]))-np.minimum(np.maximum(P[a],P[b]),np.maximum(P[c],P[e]))>=R):continue
            gap=clearance(P[a],P[b],P[c],P[e])-R
            if gap<-.001:hits.append((i,j,a,b,c,e,round(float(gap),2),parts[a]!=parts[c]))
    return sorted(hits,key=lambda entry:entry[-2])
hits=investigate(am)
with (OUT/'clearance.csv').open('w',newline='') as f:
    w=csv.writer(f);w.writerow(['member A','member B','a','b','c','d','surface gap mm','different bodies']);w.writerows(hits)
with (OUT/'members.csv').open('w',newline='') as f:
    w=csv.writer(f);w.writerow(['id','start','end','group','body','length mm','alloy','OD mm','wall mm','kg','steel reference kg','max screen MPa','governing event','axial 350mm segments'])
    for i,(a,b,g) in enumerate(edges):
        w.writerow([i,a,b,g,parts[a],round(L[i],3),'17-4 PH' if g=='Upright' else 'AlSi10Mg',am['D'][i],am['wall'][i],round(am['memberKg'][i],5),round(ref['memberKg'][i],5),round(am['stress'][i],3),names[np.argmax(am['stressCases'][i])] if am['D'][i] else 'Removed',math.ceil(L[i]/350) if am['D'][i] else 0])
# Check nominal tube interference with the moving damper/spring envelope at ride height.
spring=[]
for c,pp in corners.items():
    u=np.array(pp['spring']);v=np.array(pp['tower']);axis=old.unit(v-u)
    for i,(a,b,g) in enumerate(edges):
        if not am['D'][i] or not (parts[a].endswith('Upper arm') or parts[a]=='Frame'):continue
        # Distance to a finite, flat-ended cylinder. Oversample its opposing
        # segment and subtract half a sample pitch for a conservative bound.
        length=np.linalg.norm(v-u)
        n=math.ceil(L[i]*2)
        pp=np.linspace(P[a],P[b],n+1)-u
        z=pp@axis
        radial=np.linalg.norm(pp-np.outer(z,axis),axis=1)
        gap=float(np.hypot(np.maximum(radial-49,0),np.maximum(0,np.maximum(102-z,z-length+68))).min()-L[i]/(2*n)-am['D'][i]/2)
        if gap<0:spring.append((c,a,b,round(gap,2)))
# Derate all moduli or take a uniform material loss on all aluminium walls.
sens=[]
for name,em,loss in [('Nominal',1.,0),('E minus 10%',.90,0),('Al wall minus 0.2',1.,.2),('Combined',.90,.2)]:
    spec=deepcopy(am['spec'])
    for g,p in spec.items():
        p[2]*=em
        if p[1] and g!='Upright':p[1]-=loss
    sens.append(dict(name=name,**solve(spec)))
susp=['Upright','Upper arm','F lower','R lower']
def mass(r,gs):return sum(r['groupKg'][g] for g in gs)
bucket={'Cell + hoop':groups[:10],'Ends + cradles':[g for g in groups[10:] if g not in susp],'Wishbones':susp[1:],'Uprights':['Upright']}
buckets={k:[mass(r,v) for r in [ref,am]] for k,v in bucket.items()}
assert all(abs(sum(v[i] for v in buckets.values())-r['mass'])<.001 for i,r in enumerate((ref,am)))
bought={'Four coilovers':[950,1800,3200],'Rack, links + column':[550,1100,2100],'Four brake corners':[1400,2700,5600],'Wheel + tyre sets':[1200,1900,3300],'Bearings, joints + bars':[1100,1900,3500],'Fasteners + lines':[500,900,1750]}
fixed={'Fixtures + joining':[7000,14000,32000],'Heat + machining':[8500,18000,39000],'Inspection + assembly':[6500,14500,35000]}
rates=[3,6,15]
budgets=[]
for j in range(3):
    amfactor=[1.15,1.25,1.40][j];steelFactor=[1.08,1.12,1.2][j]
    al=am['mass']-am['groupKg']['Upright'];ss=am['mass']-al
    volume=(al/2.67+ss/7.75)*1000*amfactor
    purchase=sum(x[j] for x in bought.values());extra=sum(x[j] for x in fixed.values())
    budgets.append(dict(amKg=amfactor*am['mass'],steelKg=steelFactor*ref['mass'],rate=rates[j],volume=volume,print=volume*rates[j],bought=purchase,extra=extra,total=volume*rates[j]+extra+purchase))
active=L[np.array(am['D'])>0]
audit=dict(buckets=buckets,scenarios=sens,cost=budgets,bought=bought,fixed=fixed,active=len(active),totalLength=sum(active)/1000,longest=max(active),segments=int(np.ceil(active/350).sum()),over350=int(sum(active>350)),flags=len(hits),cross=sum(int(x[-1]) for x in hits),spring=spring)
for prefix in ['initial','minimal']:
    p=TEMP/(prefix+'.json')
    if p.exists():
        r=json.loads(p.read_text())
        audit[prefix]={k:{tag:r[k][tag] for tag in ['kt','mass','stressMax','util','frameMotion','cornerMotion']} for k in ['ref','best']}
        audit[prefix]['count']=sum(r[k]['count'] for k in ['steel','am'])
(OUT/'audit.json').write_text(json.dumps(audit,indent=2))
for k in ['buckets','scenarios','cost','active','segments','over350','flags','cross','spring']:print(k,audit[k])
print(hits[:3])
with (TEMP/'time.csv').open('a') as f:f.write(datetime.now().astimezone().isoformat()+',Evaluated tolerances and packaging and cost scenarios\n')

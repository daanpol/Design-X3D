"""Feasible discrete family search. Save measured iterates for Blender."""
from study import *
from copy import deepcopy
from datetime import datetime
import random
def stamp(msg):
    s=datetime.now().astimezone().isoformat()
    with (TEMP/'time.csv').open('a') as f:f.write(s+','+msg+'\n')
def limiting(r):
    return max(8500/r['kt'],r['util']/.875,r['buck']/.275,r['frameMotion']/2.95,r['cornerMotion']/.80)
def catalog(g,ref):
    if g=='Cup bridge':return [(steel if ref else al)(d,t) for d,t in [(58,3),(66,3),(68,4),(76,4),(80,4),(82,5),(82,6),(86,7)]]
    if g=='Upright':
        return [(steel if ref else inox)(d,t) for d,t in [(38,2),(42,2.5),(46,2.5),(46,3),(48,3),(50,3),(50,4),(52,5)]]
    if g.endswith('lower'):
        return ([steel(d,t) for d,t in [(38,2),(42,3),(46,3.5),(48,4),(50,4),(55,4),(55,5),(60,5)]]
              if ref else [al(d,t) for d,t in [(57,3),(60,4),(64,4),(65,4.5),(68,4.5),(68,5.5),(70,6),(72,7)]])
    if ref:
        return [steel(d,t) for d,t in [(25,1.5),(30,1.5),(32,1.8),(38,1.8),(38,2),(42,2),(45,2),(48,2),(50,2),(55,2),(60,2),(63,2.5),(70,2.5)]]
    return [al(d,t) for d,t in [(32,2),(38,2),(43,2),(48,2),(54,2),(58,2),(62,2.25),(66,2.25),(70,2.5),(74,2.5),(78,2.5),(82,2.75)]]
def search(ref):
    init=base if ref else candidate
    history=[];tried={}; trace=[]
    cat={g:catalog(g,ref) for g in groups}
    for g in options:
        if g not in ['Hoop stays','Sill web']:
            cat[g].insert(0,(steel if ref else al)(0,0))
    def spec(ids):return {g:cat[g][k] for g,k in zip(groups,ids)}
    def test(ids):
        key=tuple(ids)
        if key not in tried:
            r=solve(spec(ids));tried[key]=r
            trace.append(dict(n=len(tried),limit=float(limiting(r)),**r,ids=list(map(int,ids))))
        return tried[key]
    def keep(ids):
        s=spec(ids);r=test(ids)
        history.append(dict(n=len(tried),**r,spec=deepcopy(s)))
    # Start safely inside the search box. Remove only entire symmetric families.
    x=[len(cat[g])-1 for g in groups]
    assert limiting(test(x))<=1,test(x)
    keep(x)
    rng=random.Random(826)
    for it in range(10):
        if it>0:
            # Try allocating a larger section to a different load path.
            for j in rng.sample(range(len(groups)),6):
                a=x.copy();a[j]=min(a[j]+rng.choice([1,3,5]),len(cat[groups[j]])-1)
                if a==x or limiting(test(a))>1:continue
                for i in rng.sample(range(len(groups)),len(groups)):
                    if i==j:continue
                    while a[i]>0:
                        y=a.copy();y[i]-=1
                        if limiting(test(y))>1:break
                        a=y
                if test(a)['mass']<test(x)['mass']-1e-4:x=a;keep(x)
        while True:
            moves=[]
            for i,k in enumerate(x):
                if not k:continue
                for z in sorted(set([k-1,max(0,k-3),0])):
                    y=x.copy();y[i]=z;r=test(y)
                    if limiting(r)<=1:
                        merit=(test(x)['mass']-r['mass'])/(.03+max(0.,7000/r['kt']-7000/test(x)['kt']))
                        moves.append((merit,y))
            if not moves:break
            x=max(moves)[1];keep(x)
        if it>=3 and len(tried)==last:break
        last=len(tried)
    tag='steel' if ref else 'print'
    with (OUT/(tag+'-search.csv')).open('w',newline='') as f:
        writer=csv.writer(f);writer.writerow([k for k in trace[0] if k!='ids']+groups)
        for t in trace:writer.writerow([v for k,v in t.items() if k!='ids']+t['ids'])
    print(tag,len(tried),test(x),spec(x),flush=True)
    return dict(count=len(tried),history=history,catalog=cat,initial=solve(init),result=solve(spec(x),True,True))
if __name__=='__main__':
    stamp('Started discrete steel and printed family optimization')
    s=search(True);a=search(False)
    data=dict(cases=names,parts=parts,nodes={k:list(v) for k,v in P.items()},edges=edges,corners=corners,
        loads=F.tolist(),roads=roads,fixed=fixed,ref=s.pop('result'),best=a.pop('result'),steel=s,am=a)
    (TEMP/'verify.json').write_text(json.dumps(data))
    for k in ['ref','best']:data[k].pop('displacements')
    (OUT/'study.json').write_text(json.dumps(data,allow_nan=False))
    stamp('Completed optimization and captured load cases for second solver')

"""Search the subdivision rails of the best flat wing, then recheck on finer panels."""
import json
import numpy as np
from wing_cage import cage, solution, GREVILLE
from wing_aero import polars
from wing_prop import ROOT, data


def offsets(p):
    u=GREVILLE
    # Shape functions control the bend, sweep, chord and twist of both sides.
    a,b,c,d,e,f,g,h,i,j=p
    local=4*u*(1-u)
    o=np.array([d*u+e*local,
                a*u**2+b*local+c*local*(2*u-1),
                f*u+g*local+h*local*(2*u-1),
                i*u+j*local])
    o[:,:2]=0
    return o


def search():
    parent=json.loads((ROOT/".work/wing-search.json").read_text())["rows"][-1]
    polar=polars(5,"xlarge")
    curves=data()
    rng=np.random.default_rng(535)
    records=[]
    low=np.array([-95,-40,-24,-65,-30,0,-28,-18,-2,-2])
    high=np.array([95,40,24,65,30,20,20,18,3,2])
    def score(p,n=12,k=6):
        return solution(parent,cage(parent,offsets(p)),polar,curves,n,k)
    def screen(p):
        r=score(p)
        records.append([r["km"] if r else None,*p.tolist()])
        return r["km"] if r else -1
    zero=np.zeros(10)
    tests=[]
    for z in [0,-65,65,-90,-40,40,90]:
        p=zero.copy()
        p[0]=z
        screen(p)
        tests.append(p)
    candidates=tests.copy()
    for stage in range(7):
        for _ in range(100):
            if stage==0:
                x=rng.uniform(low,high)
                if rng.random()<.4:
                    x[3:]=0
            else:
                x=candidates[rng.integers(len(candidates))].copy()
                x+=rng.normal(size=10)*(high-low)*.22*.74**(stage-1)
                x=np.clip(x,low,high)
            screen(x)
        ranked=sorted([row for row in records if row[0]],reverse=True)
        candidates=[np.array(row[1:]) for row in ranked[:16]]
        print("Pass",stage,len(ranked),ranked[0][0],flush=True)
    def checked(p,n,k):
        r=score(p,n,k)
        if r:
            r["controls"]=p.tolist()
        return r
    fine=[checked(p,20,8) for p in candidates+tests]
    fine=sorted([r for r in fine if r],key=lambda r:-r["km"])
    detailed=[checked(np.array(r["controls"]),30,10) for r in fine[:6]]
    top=max((r for r in detailed if r),key=lambda r:r["km"])
    best=np.array(top["controls"])
    # Refine one control at a time using a finer solver so the optimiser
    # cannot win purely by exploiting the coarse mesh.
    final=[top]
    for radius in [.14,.075,.035]:
        for param in [0,1,2,9,8,7,6,5,4,3]:
            proposals=[checked(best,18,8)]
            for sign in [-1,1]:
                trial=best.copy()
                trial[param]+=sign*radius*(high[param]-low[param])
                trial=np.clip(trial,low,high)
                proposals.append(checked(trial,18,8))
            choices=[r for r in proposals if r]
            if choices:
                best=np.array(max(choices,key=lambda r:r["km"])["controls"])
        candidate=checked(best,30,10)
        if candidate:
            final.append(candidate)
        leader=max(final,key=lambda r:r["km"])
        best=np.array(leader["controls"])
        print("Finer pass",radius,leader["km"],flush=True)
    flat=best.copy()
    flat[:3]=0
    rows=[]
    for title,p in zip(["Flat reference","Centre up","Centre down","Adapted flat","Adapted 3D"],tests[:3]+[flat,best]):
        r=checked(p,30,10)
        if not r:
            raise ValueError(f"No feasible cruise for {title}")
        more=score(p,38,12)
        coarse=score(p,20,8)
        r.update(title=title,repeat=more["km"] if more else None,coarse=coarse["km"] if coarse else None)
        print(title,r["km"],r["repeat"],r["centre"],r["sm"],flush=True)
        rows.append(r)
    return dict(status="wing-cage",rows=rows,reference=parent,tested=len(records),
                accepted=len(ranked),archive=records,span=1.5)


if __name__=="__main__":
    (ROOT/".work/wing-cage.json").write_text(json.dumps(search(),allow_nan=False))

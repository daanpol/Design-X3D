"""Gliding, non-monotone wing bends. Only vertical subdivision offsets may change."""
import json
import numpy as np
from wing_aero import polars
from wing_cage import stations, solution
from wing_prop import ROOT, data


def bend(flat,heights):
    pts=np.array(flat["points"])
    pts[:,2]+=np.tile([0.,0.,*heights],4)
    return dict(flat,points=pts.tolist())


def search():
    parent=json.loads((ROOT/".work/wing-cage.json").read_text())
    ref=parent["reference"]
    flat=parent["rows"][-2]["cage"]
    curves=data()
    polar=polars(5,"xlarge")
    rng=np.random.default_rng(8145)
    shapes={"Level":[0,0,0,0,0],"Gull":[32,78,50,11,-7],"Inverted gull":[-30,-70,-44,-6,16],
            "Arched tips":[20,41,-5,19,44]}
    archive=[]
    y=np.linspace(.12,.75,81)
    def score(p,n,k):
        return solution(ref,bend(flat,p),polar,curves,n,k)
    def opposite(p):
        # Require a genuine shoulder or elbow, at least 15 mm beyond both ends.
        z=1000*stations(ref,bend(flat,p),y)[1]
        return max(z.max()-max(0,z[-1]),min(0,z[-1])-z.min())>=15
    seeds=list(shapes.values())[1:]
    for stage in range(5):
        used=0
        for _ in range(3000):
            p=np.array(seeds[rng.integers(len(seeds))])+rng.normal(0,20*.74**stage,5)
            p=np.clip(p,-95,95).round(2)
            if not opposite(p):
                continue
            r=score(p,12,6)
            archive.append([r["km"] if r else None,*p.tolist()])
            if r:
                used+=1
            if used>=70:
                break
        ranked=sorted([row for row in archive if row[0]],reverse=True)
        seeds=[r[1:] for r in ranked[:16]]+list(shapes.values())[1:]
        print("Bend pass",stage,len(ranked),ranked[0],flush=True)
    shortlist=[]
    for p in seeds:
        r=score(p,20,8)
        if r:
            shortlist.append((r["km"],p))
    # Also refine the vertical offsets at 320 panels. A coarse solver can
    # prefer too little tip rise, so include bends near the previous wing.
    for seed in ([ -20,-28,-2,35,62 ],[14,40,28,30,17],max(shortlist)[1]):
        p=np.array(seed,dtype=float)
        for radius in (15,7):
            for i in [2,0,3,1,4]:
                trials=[]
                for step in (0,-radius,radius):
                    q=p.copy()
                    q[i]+=step
                    if not opposite(q) or np.max(abs(q))>95:
                        continue
                    r=score(q,20,8)
                    if r:
                        trials.append((r["km"],q.tolist()))
                if trials:
                    shortlist.append(max(trials))
                    p=np.array(max(trials)[1])
    top=[]
    shortlist=list({tuple(p):(score,p) for score,p in shortlist}.values())
    for _,p in sorted(shortlist,reverse=True)[:6]:
        r=score(p,30,10)
        if r:
            top.append((r["km"],p))
    shapes["Tuned bend"]=max(top)[1]
    rows=[]
    for title,p in shapes.items():
        r=score(p,30,10)
        more=score(p,38,12)
        coarse=score(p,20,8)
        if not (r and more and coarse):
            raise ValueError(f"No feasible cruise on all three resolutions for {title}.")
        r.update(title=title,repeat=more["km"],coarse=coarse["km"],zMm=p)
        rows.append(r)
    rows.insert(1,dict(parent["rows"][-1],title="Previous best"))
    for r in rows:
        print(r["title"],r["coarse"],r["km"],r["repeat"],flush=True)
    return dict(status="wing-cage",birds=True,rows=rows,reference=ref,tested=len(archive),
                accepted=len(ranked),archive=archive,span=1.5)


if __name__=="__main__":
    (ROOT/".work/wing-birds.json").write_text(json.dumps(search(),allow_nan=False))

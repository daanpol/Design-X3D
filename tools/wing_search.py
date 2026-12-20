"""Staged, bounded search. Retain the best checked geometry from each design family."""
import json
from pathlib import Path
import numpy as np
from wing_aero import BASE, LOW, HIGH, FOILS, polars, evaluate
from wing_prop import data, ROOT, ENERGY


def search():
    rng=np.random.default_rng(202612)
    curves=data()
    pol=polars()
    fine=polars(5,"xlarge")
    rough=polars(3,"large")
    speeds=np.arange(8,16.01,.25)
    check=np.arange(8,16.01,.05)
    rows=[]
    archive=[]
    def screen(batch):
        values=[]
        for i in range(0,len(batch),96):
            d,ok,*_=evaluate(batch[i:i+96],pol,curves,speeds)
            values.extend(np.max(np.where(ok,d["km"],0),axis=1))
        archive.extend([[round(float(v),5),*p.tolist()] for v,p in zip(values,batch)])
        return np.array(values)
    def refine(batch,title):
        result=None
        for offset in range(0,len(batch),16):
            p=batch[offset:offset+16]
            d,ok,y,local,chords=evaluate(p,fine,curves,check,18)
            for i in range(len(p)):
                if not ok[i].any():
                    continue
                j=int(np.argmax(np.where(ok[i],d["km"][i],0)))
                if result and result["km"]>=d["km"][i,j]:
                    continue
                result={k:float(v[i,j]) for k,v in d.items()}
                result.update(params=p[i].tolist(),title=title,section=FOILS[int(p[i,4])].tolist(),
                              load=(local[i,j]*chords[i]).tolist(),y=y.tolist(),
                              envelope=[[round(float(check[t]),3),float(d["km"][i,t]),float(d["pack"][i,t])]
                                        for t in np.flatnonzero(ok[i])])
        if result is None:
            raise ValueError(f"No valid design at {title}")
        if rows and result["km"]<=rows[-1]["km"]:
            return
        param=np.array([result["params"]])
        for key,table,n,extra in [("repeat",fine,26,0),("rough",rough,18,.15)]:
            extra_d,extra_ok,*_=evaluate(param,table,curves,check,n,extra)
            result[key]=float(np.max(np.where(extra_ok,extra_d["km"],0)))
        # Sensitivity only. A theoretical ballast at the CG holds total mass
        # fixed without changing the predicted battery station.
        delta=rows[0]["mass"]-result["mass"] if rows else 0
        fixed,valid=evaluate(param,fine,curves,check,18,ballast=delta)[:2]
        result["equalMass"]=float(np.max(np.where(valid,fixed["km"],0)))
        rows.append(result)
        print(title,round(result["km"],3),round(result["repeat"],3),round(result["rough"],3),result["params"],flush=True)

    screen(BASE[None,:])
    refine(BASE[None,:],"Reference")
    for title,dims in [("Planform",3),("Twist & reflex",5),("Centre pod",8)]:
        batch=rng.uniform(LOW,HIGH,(640,8))
        if dims==8:
            batch[:320,:5]=rows[-1]["params"][:5]
        batch[:,dims:]=BASE[dims:]
        batch[:,4]=rng.integers(0,len(FOILS),len(batch)) if dims>=5 else BASE[4]
        values=screen(batch)
        refine(batch[np.argsort(-values)[:24]],title)
    elite=np.array([row["params"] for row in rows])
    for step in range(6):
        generation=elite[rng.integers(len(elite),size=384)].copy()
        generation+=rng.normal(size=generation.shape)*(HIGH-LOW)*(.21*.65**step)
        generation=np.clip(generation,LOW,HIGH)
        generation[:,4]=generation[:,4].round()
        generation[:60,4]=rng.integers(0,len(FOILS),60)
        scores=screen(generation)
        elite=np.vstack((elite,generation[np.argsort(-scores)[:22]]))
        elite=elite[np.argsort(-screen_elite(elite,archive))[:22]]
        if step in (1,5):
            refine(elite,"Refine "+str(step+1))
    return dict(rows=rows,tested=len(set(tuple(x[1:]) for x in archive)),energy=ENERGY,
                archive=archive,status="wing",span=1.5)


def screen_elite(elite,archive):
    lookup={tuple(r[1:]):r[0] for r in archive}
    return np.array([lookup[tuple(p)] for p in elite])


if __name__=="__main__":
    report=search()
    (ROOT/".work/wing-search.json").write_text(json.dumps(report,allow_nan=False))

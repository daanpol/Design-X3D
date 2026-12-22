"""Local clearance-driven optimization, retain all other dimensions."""
from search import *
import subprocess,sys,shutil
if __name__=='__main__':
    d=json.loads((TEMP/'verify.json').read_text())
    assert d['best']['spec']['Upper arm'][:2]==[62,2.25]
    shutil.copyfile(OUT/'motion.csv',OUT/'motion-before.csv')
    stamp('Started suspension clearance correction with original hardpoints')
    prev=d['best'];trials=[];choices=[]
    # Five mm desired gap over all sampled poses. OD change shifts every gap by half its amount.
    before=np.loadtxt(OUT/'motion-before.csv',delimiter=',',usecols=5,skiprows=1).min()
    for od in range(40,49,2):
        for wall in np.arange(3,10.25,.25):
            s=deepcopy(prev['spec']);s['Upper arm']=al(od,float(wall))
            r=solve(s)
            gap=before+(62-od)/2
            weak=deepcopy(s)
            for g,p in weak.items():
                p[2]*=.9
                if g!='Upright' and p[0]:p[1]-=.2
            w=solve(weak)
            ok=bool(limiting(r)<=1 and gap>=5 and w['kt']>=7000 and w['frameMotion']<=3.6 and w['cornerMotion']<=.8 and w['util']<=1)
            trials.append([od,wall,r['mass'],r['cornerMotion'],gap,w['cornerMotion'],ok])
            if ok:choices.append((r['mass'],s))
    with (OUT/'upper-search.csv').open('w',newline='') as f:
        writer=csv.writer(f);writer.writerow(['OD','wall','kg','corner motion mm','minimum bound mm','derated corner motion mm','eligible']);writer.writerows(trials)
    s=min(choices,key=lambda p:p[0])[1];res=solve(s,True,True)
    d['correction']={'before':prev['spec']['Upper arm'],'beforeMass':prev['mass'],'tried':len(trials),'eligible':len(choices),'minBefore':float(before)}
    d['best']=res
    print(s['Upper arm'],res['mass'],res['kt'],res['cornerMotion'],d['correction'])
    (TEMP/'verify.json').write_text(json.dumps(d))
    for k in ('best','ref'):d[k].pop('displacements')
    (OUT/'study.json').write_text(json.dumps(d))
    for script in ('audit','motion','plot'):
        subprocess.run([sys.executable,str(Path(__file__).with_name(script+'.py'))],check=True)
    assert np.loadtxt(OUT/'motion.csv',delimiter=',',usecols=5,skiprows=1).min()>=5
    stamp('Verified revised sweep of all 204 positions')

"""Independent post-fit scoring. Only the test runner reads the held-out data."""
import argparse
import json
from pathlib import Path
import sys
import numpy as np
from scipy.optimize import linear_sum_assignment

sys.path.insert(0,str(Path(__file__).resolve().parent/'surface'))
from worker import surface,distances,digest,boundary,signed_volume


def check(ok,reason):
    if not ok:
        raise ValueError(reason)


def score(reference,job):
    record=json.loads(reference.read_text())
    report=json.loads((job/'report.json').read_text())
    audit=report['audit']
    check(digest(job/'source.stl')==report['sourceHash']==record['sha256'],'Scan provenance mismatch.')
    check(report['status'] in ('solid','components') and not audit['badEdges'] and audit['closed']
          and audit['valid'] and audit['solids']==len(record['parts']),'Body checks failed.')
    check(digest(job/'model.step')==audit['sha256'] and digest(job/'cad.stl')==audit['meshHash'],'Changed export.')
    truth=[]
    for i,sha in enumerate(record['parts']):
        file=reference.with_name(reference.stem+str(i)+'.stl')
        check(digest(file)==sha,'Reference changed.')
        truth.append(surface(file))
    parts=audit.get('parts')
    if parts:
        fitted=[]
        for p in parts:
            file=job/'parts'/(p['file']+'.stl')
            check(digest(file)==p['stlHash'],'Changed individual body.')
            fitted.append(surface(file))
    else:
        fitted=[surface(job/'cad.stl')]
    # Assignment is independent of labels, feature order and vertex density.
    def midpoint(mesh):
        v=mesh[0]
        return (v.max(0)+v.min(0))/2
    costs=[[np.linalg.norm(midpoint(a)-midpoint(b)) for b in fitted] for a in truth]
    _,order=linear_sum_assignment(costs)
    scores=[]
    for i,j in enumerate(order):
        a,b=truth[i],fitted[j]
        check(not boundary(*b),'Open export.')
        fwd,rev=distances(a,b)[1],distances(b,a)[1]
        volume=(parts[j] if parts else audit)['volume']
        error=abs(volume/signed_volume(*a)-1)
        check(max(fwd['maximum'],rev['maximum'])<=.1 and error<=.01,'Surface or volume outside tolerance.')
        scores.append(dict(truth=i,part=int(j+1),toCAD=fwd,toTruth=rev,volumeError=error))
    summary=dict(parts=scores,sourceHash=report['sourceHash'],solidcraft=report['history']['solidcraft'])
    if reference.stem=='bolted':
        plate=parts[order[0]]
        cylinders=sorted(plate['cylinders'],key=lambda c:((np.array(c['center'])-record['translation'])@record['rotation'])[0])
        check(len(cylinders)==3 and cylinders[0]['mate']==order[1]+1 and cylinders[2]['mate']==order[2]+1
              and not cylinders[1].get('mate'),'Incorrect bore assignment.')
        check(all(abs(c['clearance']-.25)<.01 for c in (cylinders[0],cylinders[2])),'Incorrect clearance.')
        errs=[]
        for cylinder,x,r in zip(cylinders,(-36,0,36),(5.25,7,5.25)):
            center=(np.array(cylinder['center'])-record['translation'])@record['rotation']
            axis=np.array(cylinder['axis'])@record['rotation']
            for side in (-1,1):
                endpoint=center+np.sign(axis[2])*side*axis*cylinder['half']
                errs.append(float(np.linalg.norm(endpoint-[x,0,7*side])+abs(cylinder['radius']-r)))
        check(max(errs)<.1,'Bore location or radius outside tolerance.')
        summary.update(maxBoreEndError=max(errs),mates=2)
    else:
        summary.update(nominalMassG=160*40*32*.0027,recoveredMassG=audit['volume']*.0027)
    return summary


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('reference',type=Path)
    parser.add_argument('job',type=Path)
    args=parser.parse_args()
    print(json.dumps(score(args.reference,args.job),indent=2))

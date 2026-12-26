"""Score only completed replacement packages against withheld synthetic ground truth."""
import argparse
import json
from pathlib import Path
import sys
import zipfile
import numpy as np
sys.path.insert(0,str(Path(__file__).resolve().parent/'surface'))
from worker import digest,surface,boundary
from score_scan_challenge import check,score


def evaluate(reference,root):
    test=json.loads(reference.read_text())
    fit=json.loads((root/'report.json').read_text())
    check(fit['status']=='assembled' and fit['sourceHash']==test['sha256'],'Wrong reference or export.')
    parent=root.parent/fit['parent']
    original=score(reference,parent)
    check(fit['brief']['part']==original['parts'][0]['part'],'Wrong selected part.')
    check(digest(root/'parts.zip')==fit['archiveHash'],'Archive changed.')
    checks=json.loads((root.parent/fit['comparison']/'report.json').read_text())
    check(checks['structural'] and checks['candidate']==fit['candidate']
          and checks['models']['design']['stepHash']==fit['replacement']['stepHash'],'Unverified candidate.')
    check(digest(root/'model.step')==fit['stepHash'] and digest(root/'cad.stl')==fit['meshHash'],'Modified export.')
    with zipfile.ZipFile(root/'parts.zip') as archive:
        check(archive.testzip() is None,'Corrupt package.')
        for name in ['assembly','replacement']:
            for file in ['model.step','cad.stl','model.FCStd','model.sc']:
                original_path=root/file if name=='assembly' else root.parent/fit['candidate']/file
                if name=='replacement' and file=='model.sc':
                    original_path=root/'replacement'/file
                check(archive.read(name+'/'+file)==original_path.read_bytes(),'Unexpected '+name+' payload.')
    R=np.array(test['rotation'])
    at=lambda p:(np.asarray(p)-test['translation'])@R
    mouths=sorted(fit['mouths'],key=lambda x:at(x[0]['center'])[0])
    errors=[]
    check(len(mouths)==3,'Missing bore.')
    for ends,x,r in zip(mouths,[-36,0,36],[5.25,7,5.25]):
        for sign,m in zip([-1,1],sorted(ends,key=lambda e:at(e['center'])[2])):
            errors.append(float(np.linalg.norm(at(m['center'])-[x,0,7*sign])+abs(m['radius']-r)))
    item=fit['layout'][fit['brief']['part']-1]
    v,f=surface(root/'cad.stl')
    check(not boundary(v,f),'An assembly mesh is open.')
    plate=at(v[np.unique(f[item['start']:item['start']+item['count']])])
    env=np.array([54.,23.,7.])
    envelope=float(max(max(abs(plate.min(axis=0)+env)),max(abs(plate.max(axis=0)-env))))
    check(len(fit['mates'])==2 and len(fit['pairs'])==3,'Incomplete mate audit.')
    gaps=[x for m in fit['mates'] for side in m['mouthGaps'] for x in side]
    heads=[x for m in fit['mates'] for x in m['headGap']]
    check(max(errors+[envelope])<=.1,'Interface or envelope exceeds tolerance.')
    check(max(abs(x-.25) for x in gaps)<=.1 and max(abs(x-.30) for x in heads)<=.1,'Mate outside tolerance.')
    check(fit['process']['spacing']>=2 and max(fit['replacement']['lockLossMm3'])<.001,'Minimum section or protected region failed.')
    check(fit['solidcraft']==fit['partSolidcraft']=='imported','Incomplete SolidCraft handoff.')
    return dict(maxBoreEndMm=max(errors),envelopeMm=envelope,radialMm=[min(gaps),max(gaps)],
                headMm=[min(heads),max(heads)],spacingMm=fit['process']['spacing'],
                minClearanceMm=min(p['distance'] for p in fit['pairs']),savingPct=fit['replacement']['saving'])


if __name__=='__main__':
    args=argparse.ArgumentParser()
    args.add_argument('reference',type=Path)
    args.add_argument('job',type=Path)
    flags=args.parse_args()
    print(json.dumps(evaluate(flags.reference,flags.job),indent=2))

"""Regression check for the published geometry, verification and motion transfer."""
from search import *
d=json.loads((OUT/'study.json').read_text())
v=json.loads((OUT/'crosscheck.json').read_text())
a=json.loads((OUT/'audit.json').read_text())
assert len(P)==154 and len(edges)==293
assert all(list(x)==y for x,y in zip(edges,d['edges']))
assert np.allclose(F,d['loads'])
for key in ('ref','best'):
    r=d[key];replay=solve(r['spec'],True)
    assert limiting(replay)<=1
    for field in ('stressCases','mass','kt','util','cornerMotion','D','wall'):
        np.testing.assert_allclose(r[field],replay[field],rtol=1e-7,atol=1e-6)
    assert abs(r['kt']-v[key]['shear']['kt'])<1e-4
    assert v[key]['shear']['maxAbsStress']<1e-4 and v[key]['shear']['maxAbsU']<1e-5
assert a['flags']==0 and not a['spring']
assert sum(bool(i) for i in d['best']['D'])==a['active']==275
for path,count in [('motion',0),('motion-before',44)]:
    rows=list(csv.reader((OUT/(path+'.csv')).open()))[1:]
    assert len(rows)==204 and sum(float(x[-1])<0 for x in rows)==count
    if not count:assert min(float(x[-1]) for x in rows)>5
for q in a['cost']:
    assert abs(q['volume']*q['rate']+q['bought']+q['extra']-q['total'])<.01
assert a['scenarios'][-1]['kt']>7000 and a['scenarios'][-1]['cornerMotion']<.8
print('Balanced loads, both finalists, 12 spans of results, sweep and cost checks passed.')

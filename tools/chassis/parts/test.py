"""Verify the shipped case library, equilibrium, binary field sizes and analytic tube response."""
from common import *
from members import solve_tube
from collections import Counter
import zlib,base64

def read(name):
    with (OUT/name).open(encoding='utf-8',newline='') as f:return list(csv.DictReader(f))

def tube_test():
    loads=np.zeros((6,2))
    loads[0,0]=2000
    loads[3,1]=50000
    r=solve_tube(np.array([[0,20],[100,20]]),3,(69000,.33),loads,-loads,(32,3,7))
    A=np.pi*(20**2-17**2);J=np.pi*(20**4-17**4)/2
    theory=[2000/A,np.sqrt(3)*50000*20/J,200000/(A*69000)]
    actual=[*r['inside'],r['tip'][0]]
    np.testing.assert_allclose(actual,theory,rtol=.05)
    print('Tube gauge axial, torsion and tip movement errors in %',np.round(100*(np.array(actual)/theory-1),3))

def run():
    tube_test()
    recovered,_=recover()
    meta=json.loads((OUT/'results.js').read_text(encoding='utf-8').split('=',1)[1].strip().rstrip(';'))
    assert meta['source']==hashlib.sha256(source).hexdigest()
    rows={r['id']:r for r in meta['rows']}
    assert len(rows)==len(meta['rows'])==2464
    assert Counter(o['type'] for o in rows.values())==dict(Body=12,Gear=45,Member=275,Joint=154,Fixture=1978)
    assert {o['object'] for o in rows.values() if 'object' in o}=={'B%04d'%i for i in range(2407)}
    assert sum(meta['skipped'].values())==605
    table=read('cases.csv')
    keys=set()
    for x in table:
        o=rows[x['id']]
        case=(['X','Y','Z'] if o['type']=='Fixture' else names).index(x['case'])
        keys.add((o['id'],case))
        assert np.isfinite(float(x['value'])) and float(x['value'])==o['peaks'][case]
        assert float(x['displacement_mm'])==o['disp'][case]
        assert x['unit']==('mm' if o['type']=='Fixture' else 'MPa')
    assert len(keys)==len(table)==11721
    for o in rows.values():
        assert o['govern']==np.argmax(o['peaks'])
        assert len(o['peaks'])=={'Fixture':3,'Gear':11}.get(o['type'],12)
        assert np.min(o['peaks'])>=0 and np.isfinite(o['disp']).all()
        assert o['residual']<.01
        if 'coarse' in o:
            assert o['cells']>o['coarseCells'] and np.min(o['energy'])>-1.e-6
        if 'regions' in o:
            np.testing.assert_allclose(np.max(list(o['regions'].values()),axis=0),o['peaks'])
    for model in ['Body','Gear','Member','Joint','Fixture']:
        group=[o for o in rows.values() if o['type']==model]
        print(model,len(group),Counter(o['status'] for o in group),'max residual',max(o['residual'] for o in group))
    assert {r['id'] for r in read('inventory.csv')}==set(rows)
    assert len(read('wheel-regions.csv'))==4*16*11
    assert len(read('hardware.csv'))==44 and len(read('rack.csv'))==11
    assert len(read('wheel-sensitivity.csv'))==48
    actions=read('actions.csv')
    assert len(actions)==6600
    for x in actions:
        i=int(x['member']);end=edges[i][:2].index(x['endpoint'])
        v=[float(y) for y in list(x.values())[3:]]
        np.testing.assert_allclose(v,recovered[i,end,:,names.index(x['case'])],atol=1.e-5)
    seen=set()
    for i in range(6):
        src=(OUT/('fields-%d.js'%i)).read_text(encoding='utf-8')
        data=json.loads(src.split(',',1)[1].strip().removesuffix(');'))
        for k,r in data.items():
            assert k not in seen and rows[k]['shard']==i
            seen.add(k)
            def unpack(q,fmt):return np.frombuffer(zlib.decompress(base64.b64decode(r[q])),dtype=fmt)
            assert len(unpack('xyz','<i2'))==r['n']*3
            val=unpack('val','u1')
            assert len(val)==r['n']*len(rows[k]['peaks'])
            faces=unpack('faces','<u2')
            assert len(faces)==3*r['tri'] and (not len(faces) or faces.max()<r['n'])
    assert seen==set(rows)
    print('Checked',len(rows),'fields,',len(keys),'cases,',len(actions),'end actions')
if __name__=='__main__':run()

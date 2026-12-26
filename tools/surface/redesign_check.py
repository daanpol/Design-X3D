"""Only compare immutable, hash-checked CAD jobs with a common physical brief."""
import json
import math
from uuid import UUID
from worker import digest
from component_model import Unsupported,require
from redesign import plan


def read_job(folder,key):
    try:
        require(type(key) is str and str(UUID(key))==key,'Invalid revision ID.')
    except ValueError:
        raise Unsupported('Invalid revision ID.')
    path=folder.parent/key/'report.json'
    require(path.is_file(),'Missing revision.')
    return json.loads(path.read_text(encoding='utf-8'))


def validate_gpu(records,stock,brief):
    require(type(records) is list and len(records)==2,'Both grid levels required.')
    levels=(162,216) if stock['holes'] else (120,160)
    def number(v):
        return type(v) in (float,int) and math.isfinite(v)
    for r,res in zip(records,levels):
        require(isinstance(r,dict) and str(r.get('solver','')).startswith('WebGPU') and r.get('res')==res
                and number(r.get('h')) and abs(r['h']*res-max(stock['size']))<1e-5
                and type(r.get('cells')) is int and 0<r['cells']<=1250000,'Wrong solver or grid.')
        require(type(r.get('dims')) is list and r['dims']==[round(v/r['h']) for v in stock['size']]
                and all(type(r.get(k)) is int and r[k]>0 for k in ('fixedFaces','loadFaces'))
                and type(r.get('areas')) is list and len(r['areas'])==len(stock['holes'])
                and all(number(a) and a>0 for a in r['areas'])
                and number(r.get('depth')) and 0<=r['depth']<=.025
                and type(r.get('corrected')) is int and r['corrected']>=0,'Incomplete fixture audit.')
        require(type(r.get('cases')) is list and len(r['cases'])==len(brief['loads']),'Missing load cases.')
        for c in r['cases']:
            require(isinstance(c,dict) and all(number(c.get(k)) for k in ('relative','maxMove','peak','p99','imbalance'))
                    and c['peak']>=c['p99']>0 and c['maxMove']>0 and c['relative']>=0
                    and all(type(c.get(k)) is list and len(c[k])==3 and all(number(v) for v in c[k])
                            for k in ['peakAt','reaction']),'Incomplete GPU solution.')
    require(records[1]['cells']>records[0]['cells'],'Grid did not refine.')


def compare(models,spec,saving):
    issues=[]
    rows=[]
    def test(value,limit,why,strict=False):
        if not math.isfinite(value) or value>limit or (strict and value==limit):
            issues.append(why)
    test(spec['saving']-saving,0,'Mass saving below the specified target')
    for solver in ['webgpu','ngsolve']:
        for name in ['source','design']:
            coarse,fine=models[name][solver]
            if fine['cells']<=coarse['cells']:
                issues.append(solver+' '+name+' did not refine')
            for i,(force,direction) in enumerate(spec['loads']):
                c=fine['cases'][i]
                prefix=solver+' '+name+' case '+str(i+1)+' · '
                for label,result in [('coarse',coarse['cases'][i]),('fine',c)]:
                    react=result['reaction']
                    err=math.sqrt(sum((f+(force*(1 if direction%2 else -1) if direction//2==j else 0))**2
                                      for j,f in enumerate(react)))/force
                    test(max(err,result['imbalance']),.01,prefix+label+' force imbalance',True)
                    test(result['relative'],.001 if solver=='webgpu' else 1e-6,prefix+label+' residual')
                def delta(k,other):
                    return 100*abs(c[k]/other[k]-1)
                # Changes are relative to the finer solution.
                dm=100*abs(coarse['cases'][i]['maxMove']/c['maxMove']-1)
                ds=100*abs(coarse['cases'][i]['p99']/c['p99']-1)
                test(dm,3,prefix+'motion did not converge')
                test(ds,10,prefix+'P99 did not converge')
                test(c['maxMove'],spec['motion'],prefix+'absolute motion limit')
                test(c['p99'],spec['stress'],prefix+'P99 stress limit',True)
                ref=models['source'][solver][-1]['cases'][i]
                rise=100*(c['maxMove']/ref['maxMove']-1)
                test(rise,spec['rise'],prefix+'motion increase %.2f%%'%rise)
                other=models[name]['ngsolve'][-1]['cases'][i]
                crossMove=delta('maxMove',other)
                crossP99=delta('p99',other)
                if solver=='webgpu':
                    test(crossMove,10,prefix+'solver disagreement on motion')
                    test(crossP99,20,prefix+'solver disagreement on P99')
                rows.append(dict(solver=solver,part=name,case=i+1,motion=c['maxMove'],rise=rise,p99=c['p99'],
                                 peak=c['peak'],peakAt=c['peakAt'],refineMove=dm,refineP99=ds,
                                 crossMove=crossMove if solver=='webgpu' else None,
                                 crossP99=crossP99 if solver=='webgpu' else None))
    return dict(issues=issues,rows=rows,structural=not issues)


def check(folder,request):
    require(type(request) is dict and set(request)=={'study','candidate','source','design'},'Missing comparison inputs.')
    parent=(folder/'parent.txt').read_text().strip()
    data=read_job(folder,request['study'])
    require(data.get('status')=='generated' and data['parent']==parent,'Mismatched design study.')
    spec=data['brief']
    job=plan(read_job(folder,parent),spec,folder.parent/parent)
    require(data['sourceStep']==job['stepHash'] and data['stock']==job['stock'],'Unexpected source geometry.')
    match=[r for r in data['results'] if r['id']==request['candidate'] and not r.get('error')]
    require(len(match)==1,'Unknown candidate.')
    item=match[0]
    root=folder.parent/item['id']
    require(item['stepHash']==digest(root/'model.step') and item['meshHash']==digest(root/'cad.stl')
            and item['nativeHash']==digest(root/'model.FCStd'),'Candidate files changed.')
    models={}
    for key,sha in [('source',job['stepHash']),('design',item['stepHash'])]:
        validate_gpu(request[key],job['stock'],spec)
        models[key]=dict(stepHash=sha,webgpu=request[key])
    for a,b in zip(models['design']['webgpu'],models['source']['webgpu']):
        require(all(a[k]==b[k] for k in ['dims','fixedFaces','loadFaces','areas']),
                'Support or loaded area changed on a voxel grid.')
    try:
        from redesign_tet import levels
        for key,step,vol in [('source',job['step'],job['volume']),('design',root/'model.step',item['volume'])]:
            models[key]['ngsolve']=levels(step,job['stock'],spec,vol)
    except (ValueError,RuntimeError,ImportError) as exc:
        raise Unsupported('Independent check inconclusive. '+str(exc)) from exc
    return dict(mode='redesign',status='comparison',parent=parent,study=request['study'],candidate=item['id'],
                brief=spec,models=models,origin='Browser WebGPU and local NGSolve on STEP',
                **compare(models,spec,item['saving']))

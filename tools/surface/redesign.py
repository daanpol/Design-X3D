"""Bounded search on verified section stock. Dimensions always come from the parent job."""
import json
from pathlib import Path
import math
import subprocess as sp
from uuid import uuid4,UUID
import numpy as np
from worker import FC,digest,surface,boundary,signed_volume
from component_model import require,Unsupported

MATERIALS={'al':2.7,'ti':4.43,'steel':7.85,'pla':1.24}
MACHINES={'powder':('al ti steel',[250,250,300]),'h2d':('pla',[325,320,325]),
          'creatbot':('pla',[1000]*3),'mill':('al ti steel pla',[250,150,80])}
FAMILIES={'beam':['spar','twin','flange'],'plate':['rails','waist','channel','shoulders','steps','swept']}


def plan(source,brief,root):
    require(type(brief) is dict and set(brief)==set('part material machine saving rise motion stress wall lock role loads generation family autonomy'.split()),'Use a complete design brief.')
    def number(x,lo,hi):
        return type(x) in (int,float) and lo<=x<=hi
    def integer(x,lo,hi):
        return type(x) is int and lo<=x<=hi
    audit=source.get('audit') or {}
    h=source.get('history') or {}
    part=brief['part']
    require(source.get('mode')=='history' and audit.get('valid') and audit.get('closed') and audit.get('badEdges')==0,'A checked source is required.')
    if part is None:
        require(source['status'] in ['solid','edited'] and audit.get('solids')==1,'Choose a single closed solid.')
        stock=h.get('stock')
        vol=audit['volume']
        step=root/'model.step'
        key=audit['sha256']
    else:
        require(source['status']=='components' and integer(part,1,len(audit['parts'])),'Choose a closed component.')
        body=audit['parts'][part-1]
        stock=body.get('stock')
        vol=body['volume']
        step=root/'parts'/(body['file']+'.step')
        key=body['stepHash']
    require(stock and step.is_file() and digest(step)==key and digest(root/'cad.stl')==audit['meshHash'],
            'The selected section or its registered STEP is unavailable. Reopen a checked stock.')
    require(source['status']!='edited' and not h.get('operations') and not any(f.get('edited') for f in h.get('fields',{}).values()),
            'Manually edited stock requires a dedicated preservation check. Its geometry stays unchanged.')
    stock=json.loads(json.dumps(stock))
    size=stock['size']
    holes=stock['holes']
    kind='plate' if holes else 'beam'
    for k,a,b in [('saving',1,95),('rise',0,200),('motion',.000001,1000),('stress',.01,10000),
                  ('wall',.5,50),('lock',.5,1000)]:
        require(number(brief[k],a,b),'Check the '+k+' limit.')
    lock=brief['lock']
    wall=brief['wall']
    family=brief['family']
    loads=brief['loads']
    require(brief['autonomy'] in ('manual','guided','auto') and integer(brief['generation'],0,2)
            and (family=='all' or family in FAMILIES[kind]),'Choose a valid generation and family.')
    require(type(loads) is list and 1<=len(loads)<=4 and all(type(row) is list and len(row)==2 and number(row[0],.01,1e6)
            and integer(row[1],0,5) for row in loads),'Specify one to four forces and scanner directions.')
    require((brief['autonomy']=='manual')==(family!='all'),'Manual mode takes one family. Guided and Auto compare all families.')
    mat,machine=brief['material'],brief['machine']
    require(type(mat) is str and type(machine) is str and machine in MACHINES and mat in MACHINES[machine][0].split(),
            'Material is unavailable on the selected machine.')
    require(all(a<=b for a,b in zip(size,MACHINES[machine][1])),'The design exceeds the machine envelope in the fitted orientation.')
    role=brief['role']
    if kind=='beam':
        require(integer(role,0,5),'Choose a fixed end.')
        axes=np.asarray(stock['axes'])
        # Local +X always points from the fixed end towards the loaded end.
        i=int(np.argmax(size))
        axes=np.roll(axes,-i,axis=0)
        size=size[i:]+size[:i]
        require(abs(axes[0][role//2])>=.98,'Pick the end normal closest to the length of the blank.')
        if axes[0][role//2]*(1 if role%2 else -1)>0:
            axes[:2]*=-1
        stock.update(size=size,axes=axes.tolist())
        floor=2*lock/size[0]
        require(floor<=1-brief['saving']/100+1e-10,
                'Infeasible brief. Locked pads alone require %.2f%% of the original volume. Keep the pads and reduce the target.'%(100*floor))
        require(min(size[1:])>6*wall and size[0]-2*lock>10*wall,'Insufficient space around the protected ends.')
    else:
        require(2<=len(holes)<=12 and integer(role,0,len(holes)-1),'Assign one loaded sleeve and at least one support.')
        ordered=sorted(holes,key=lambda h:h['xy'][0])
        require(all(abs(h['xy'][1])<.05*size[1] and abs(h['xy'][0])+h['radius']+lock<size[0]/2
                    and abs(h['xy'][1])+h['radius']+lock<size[1]/2 for h in holes),
                'This search needs a row of through bores with room for complete interface rings.')
        require(all(b['xy'][0]-a['xy'][0]>a['radius']+b['radius']+2*lock+wall for a,b in zip(ordered,ordered[1:])),
                'There is too little space between protected rings.')
        floor=math.pi*size[2]*sum((h['radius']+lock)**2-h['radius']**2 for h in holes)/vol
        require(floor<=1-brief['saving']/100,'Protected bore rings exceed the requested material budget.')
    return dict(parent=root.name,stock=stock,volume=vol,step=str(step.resolve()),stepHash=key,kind=kind,
                families=FAMILIES[kind] if family=='all' else [family],density=MATERIALS[mat],brief=brief,minimum=floor)


def record(folder,payload):
    """Keep local, client-reported screens attached to one immutable generation."""
    require(isinstance(payload,dict) and set(payload)=={'id','screens'},'Expected one generation.')
    parent=(folder/'parent.txt').read_text().strip()
    key=payload['id']
    require(isinstance(key,str) and len(key)==36 and all(c in '0123456789abcdef-' for c in key)
            and key.count('-')==4,'Invalid study.')
    path=folder.parent/key/'report.json'
    require(path.is_file(),'Unknown generation.')
    data=json.loads(path.read_text(encoding='utf-8'))
    require(data.get('status')=='generated' and data.get('parent')==parent,'Different scan revision.')
    source=folder.parent/parent
    original=json.loads((source/'report.json').read_text(encoding='utf-8'))
    job=plan(original,data['brief'],source)
    require(job['stepHash']==data['sourceStep'],'Missing registered STEP.')
    screens=payload['screens']
    candidates=data['results']
    require(type(screens) is list and len(screens)==len(candidates)+1,'Incomplete screen set.')
    for i,screen in enumerate(screens):
        require(type(screen) is dict and set(screen)<=set(['fea','failure','id']),'Unknown screen fields.')
        if i:
            row=candidates[i-1]
            require(screen.get('id')==row['id'],'Design order changed.')
            if row.get('error'):
                require(not screen.get('fea'),'Failed design has no mesh.')
                continue
            root=folder.parent/row['id']
            require(digest(root/'cad.stl')==row['meshHash'] and digest(root/'model.step')==row['stepHash'],
                    'Candidate files changed.')
        if 'failure' in screen:
            require(type(screen['failure']) is str and 'fea' not in screen,'Invalid screen failure.')
            continue
        fea=screen.get('fea')
        require(type(fea) is dict and type(fea.get('solver')) is str and fea['solver'].startswith('WebGPU')
                and isinstance(fea.get('cases'),list) and len(fea['cases'])==len(data['brief']['loads']),
                'Missing WebGPU cases.')
        for c in fea['cases']:
            require(type(c) is dict and all(type(c.get(k)) in (int,float) and math.isfinite(c[k])
                    for k in ('relative','maxMove','peak','p99','imbalance')) and
                    all(isinstance(c.get(k),list) and len(c[k])==3 and
                        all(type(v) in (int,float) and math.isfinite(v) for v in c[k]) for k in ('peakAt','reaction')),
                    'Invalid load result.')
    return dict(mode='redesign',status='screen',parent=parent,study=key,screens=screens,
                origin='Browser reported. Unverified.')


def run(folder,brief):
    parent=(folder/'parent.txt').read_text().strip()
    require(str(UUID(parent))==parent,'Unknown source revision.')
    source=folder.parent/parent
    original=json.loads((source/'report.json').read_text(encoding='utf-8'))
    require(digest(folder/'source.stl')==original['sourceHash'],'Source scan changed.')
    job=plan(original,brief,source)
    job['ids']=[str(uuid4()) for _ in job['families']]
    (folder/'search.json').write_text(json.dumps(job,allow_nan=False))
    with (folder/'design.log').open('wb') as log:
        proc=sp.run([FC,str(Path(__file__).with_name('redesign_cad.py')),str(folder.resolve())],stdout=log,stderr=sp.STDOUT)
    require(proc.returncode==0,'CAD worker could not finish. Check design.log in this local revision.')
    results=[]
    for name,key in zip(job['families'],job['ids']):
        root=folder.parent/key
        item=json.loads((root/'result.json').read_text())
        if not item.get('error'):
            try:
                v,f=surface(root/'cad.stl')
                require(not boundary(v,f) and abs(signed_volume(v,f)/item['volume']-1)<.002,
                        'STL closure or signed volume check failed.')
                item.update(meshHash=digest(root/'cad.stl'),nativeHash=digest(root/'model.FCStd'),
                            stepHash=digest(root/'model.step'),triangles=len(f),mass=item['volume']*job['density']/1000,
                            saving=100*(1-item['volume']/job['volume']))
            except ValueError as exc:
                item={'error':str(exc)}
        item.update(family=name,id=key)
        if not item.get('error'):
            child=dict(mode='redesign',status='candidate',parent=parent,study=folder.name,brief=brief,result=item)
            (root/'report.json').write_text(json.dumps(child,allow_nan=False,indent=2))
        results.append(item)
    return dict(mode='redesign',status='generated',parent=parent,sourceStep=job['stepHash'],stock=job['stock'],
                kind=job['kind'],brief=brief,mass=job['volume']*job['density']/1000,results=results)

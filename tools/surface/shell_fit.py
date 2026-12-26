"""Recognise closed shells independently. Never read a filename, nominal or fixture reference."""
import json
from pathlib import Path
import shutil
import subprocess as sp
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

from component_model import audit,require
from history_model import parameters
from scan_fit import infer


def shells(mesh):
    from worker import boundary,signed_volume
    v,f=mesh
    graph=coo_matrix((np.ones(f.size),(f.ravel(),np.roll(f,1,1).ravel())),shape=(len(v),len(v)))
    count,labels=connected_components(graph,directed=False)
    require(2<=count<=32,'Expected two to thirty-two distinct closed shells.')
    parts=[]
    for i in range(count):
        ids,idx=np.unique(f[labels[f[:,0]]==i],return_inverse=True)
        a,b=v[ids],idx.reshape(-1,3)
        volume=float(signed_volume(a,b))
        require(len(b)>=12 and not boundary(a,b) and volume>0,'An open, inverted or incomplete shell needs review.')
        parts.append((a,b,volume))
    return sorted(parts,key=lambda p:(-p[2],*p[0].mean(0)))


def stock(plan):
    """Fitted rectangular profile and exact through cuts for later design work."""
    if plan['kind']!='stack' or len(plan['layers'])!=1 or plan.get('finishes'):
        return None
    base,*cuts=plan['features']
    if base['form']!='rectangle' or not all(c['cut'] and c['form']=='circle' for c in cuts):
        return None
    value=lambda key:plan['fields'][key]['value']
    angle=np.radians(base['angle'])
    ca,sa=np.cos(angle),np.sin(angle)
    frame=np.array(plan['axes'])
    rot=np.array([[ca,sa,0],[-sa,ca,0],[0,0,1]])
    axes=rot@frame
    height=value(plan['layers'][0])
    sizes=[value(base['w']),value(base['l']),height]
    center=np.array(plan['origin'])+.5*height*frame[2]
    holes=[dict(xy=(rot[:2,:2]@[value(c['X']),value(c['Y'])]).tolist(),radius=value(c['d'])/2) for c in cuts]
    return dict(center=center.tolist(),axes=axes.tolist(),size=sizes,holes=holes)


def cylinders(plan):
    """Finite extents and directions derived from the section history, in scanner space."""
    origin,axes=np.array(plan['origin']),np.array(plan['axes'])
    z=np.r_[0,np.cumsum(plan['heights'])]
    items=[]
    for f in plan['features']:
        if f['form']!='circle':
            continue
        lo,hi=z[f['start']],z[f['end']]
        mid=origin+np.r_[f['xy'],(lo+hi)/2]@axes
        items.append(dict(center=mid.tolist(),axis=axes[2].tolist(),radius=f['dims'][0]/2,
                          half=float(hi-lo)/2,cut=f['cut'],through=f['start']==0 and f['end']==len(z)-1))
    return items


def interfaces(records):
    # A likely coaxial mate requires finite axial overlap and a positive
    # radial clearance along the fitted shank. Never infer physical contact.
    for i,p in enumerate(records,1):
        for h in p['cylinders']:
            if not h['cut']:
                continue
            axis=np.array(h['axis'])
            for j,other in enumerate(records,1):
                if i==j:
                    continue
                for shaft in other['cylinders']:
                    if shaft['cut']:
                        continue
                    v=np.array(shaft['axis'])
                    cos=axis@v
                    gap=h['radius']-shaft['radius']
                    if abs(cos)<.9994 or not 0<gap<=.12*h['radius']:
                        continue
                    offset=np.subtract(shaft['center'],h['center'])
                    d=offset@axis
                    low=max(-h['half'],d-shaft['half']*abs(cos))
                    high=min(h['half'],d+shaft['half']*abs(cos))
                    if high-low<=.2*min(h['half'],shaft['half']):
                        continue
                    error=max(np.linalg.norm(offset+v*((z-d)/cos)-axis*z) for z in (low,high))
                    if error<gap:
                        h['mate']=j
                        h['axisError']=float(error)
                        h['clearance']=gap
                        h['overlap']=float(high-low)
                        shaft['mate']=i
                        shaft['clearance']=gap
                        break
                if 'mate' in h:
                    break


def fit_assembly(root,source,cleaned,span):
    from worker import FC,surface,distances
    trial=root/'shells'
    trial.mkdir()
    try:
        sections=shells(cleaned)
        records=[]
        center=(cleaned[0].min(0)+cleaned[0].max(0))*.5
        for i,(v,f,volume) in enumerate(sections,1):
            size=float(np.ptp(v,axis=0).max())
            plan=infer(v,f,size)
            require(plan and plan['kind']=='stack','Could not fit every closed shell as a section history.')
            items=cylinders(plan)
            parameters(plan)
            delta=(v.min(0)+v.max(0))*.5-center
            index=np.argmax(abs(delta))
            travel=np.eye(3)[index]*np.sign(delta[index])*.36*span if np.linalg.norm(delta)>.08*span else np.zeros(3)
            label='Prismatic body' if plan['features'][0]['form']=='rectangle' else 'Round body'
            records.append(dict(name=label+' %02d'%i,plan=plan,cylinders=items,stock=stock(plan),direction=travel.tolist()))
        interfaces(records)
        radius=span/8
        data=dict(parts=records,radius=radius)
        (trial/'sections.json').write_text(json.dumps(data,allow_nan=False))
        with (trial/'components.log').open('wb') as log:
            sp.run([FC,str(Path(__file__).with_name('shell_cad.py')),str(trial.resolve())],
                   check=True,stdout=log,stderr=sp.STDOUT)
        checked=json.loads((trial/'checked.json').read_text())
        require(len(checked)==len(sections),'Unexpected part count.')
        for part,(v,f,volume) in zip(checked,sections):
            mesh=surface(trial/'parts'/(part['file']+'.stl'))
            limit=float(np.clip(np.ptp(v,axis=0).max()*.002,.055,.4))
            fit=[distances(a,b)[1] for a,b in [((v,f),mesh),(mesh,(v,f))]]
            require(abs(part['volume']/volume-1)<.01 and
                    all(d['p95']<limit and d['maximum']<limit*2 for d in fit),
                    'One shell failed the independent scan and volume check.')
            part['fit']=dict(forward=fit[0],reverse=fit[1],limit=limit)
        (trial/'checked.json').write_text(json.dumps(checked,allow_nan=False))
        result=audit(trial,source,cleaned,radius)
    except (ValueError,sp.CalledProcessError,np.linalg.LinAlgError) as exc:
        (trial/'reason.txt').write_text(str(exc)[:300])
        return None
    for name in ('model.FCStd','model.step','cad.stl','distance.bin','checked.json','parts.zip','components.log'):
        shutil.copyfile(trial/name,root/name)
    shutil.copytree(trial/'parts',root/'parts')
    frame=dict(rotation=np.eye(3).tolist(),translation=[0,0,0])
    return result,dict(frame=frame,editRadius=radius,baseKind='shells',title='Recovered assembly')

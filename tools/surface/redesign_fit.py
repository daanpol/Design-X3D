"""Reassemble an independently checked replacement. Write a new immutable local job."""
from pathlib import Path
import json
import shutil
import struct
import subprocess as sp
from zipfile import ZipFile,ZIP_DEFLATED
from worker import digest,surface,signed_volume,boundary,FC
from component_model import require,Unsupported
from history_sc import export
from redesign_check import read_job
from redesign import plan
from specimens import specimens,report


def rebuild(folder,key):
    parent=(folder/'parent.txt').read_text().strip()
    src=folder.parent/parent
    original=read_job(folder,parent)
    check=read_job(folder,key)
    require(check.get('status')=='comparison' and check['parent']==parent and check['structural'] and not check['issues'],
            'A successful independent structural result is required.')
    study=read_job(folder,check['study'])
    job=plan(original,study['brief'],src)
    brief=job['brief']
    require(study['parent']==parent and brief==check['brief'] and job['stepHash']==check['models']['source']['stepHash'],
            'Source identity mismatch.')
    require(brief['part'] and job['kind']=='plate' and brief['machine']=='powder',
            'This assembly check supports a through-cut plate in a recovered assembly for the powder process.')
    result=next(r for r in study['results'] if r['id']==check['candidate'])
    child=folder.parent/result['id']
    require(result['stepHash']==check['models']['design']['stepHash'] and all(digest(child/file)==result[k]
            for k,file in [('meshHash','cad.stl'),('nativeHash','model.FCStd'),('stepHash','model.step')]),
            'The selected design has changed since verification.')
    parts=original['audit']['parts']
    idx=brief['part']-1
    require(all(digest(src/'parts'/(p['file']+'.step'))==p['stepHash'] for p in parts),
            'A neighbouring STEP changed.')
    data=dict(source=str(src.resolve()),child=str(child.resolve()),index=idx,parts=parts,tip=result['tip'],
              stock=job['stock'],brief=brief)
    (folder/'fit.json').write_text(json.dumps(data,allow_nan=False))
    with (folder/'fit.log').open('wb') as log:
        proc=sp.run([FC,str(Path(__file__).with_name('redesign_fit_cad.py')),str(folder.resolve())],
                    stdout=log,stderr=sp.STDOUT)
    if proc.returncode:
        last=(folder/'fit.log').read_text(errors='replace').strip().splitlines()
        reason=next((x[12:] for x in reversed(last) if x.startswith('ValueError: ')),None)
        raise Unsupported(reason or 'Assembly, feature or spacing check inconclusive. Inspect the local fit log.')
    fit=json.loads((folder/'fit-result.json').read_text())
    checked=json.loads((folder/'checked.json').read_text())
    blocks=[]
    layout=[]
    count=0
    for i,p in enumerate(checked):
        file=folder/'parts'/(p['file']+'.stl')
        v,f=surface(file)
        require(not boundary(v,f) and abs(signed_volume(v,f)/p['volume']-1)<.002,'Failed assembly STL readback.')
        layout.append(dict(name=p['name'],start=count,count=len(f),changed=i==idx,volume=p['volume'],
                           stepHash=digest(file.with_suffix('.step')),meshHash=digest(file)))
        count+=len(f)
        blocks.append(file.read_bytes()[84:])
    (folder/'cad.stl').write_bytes(bytes(80)+struct.pack('<I',count)+b''.join(blocks))
    require(not boundary(*surface(folder/'cad.stl')),'Combined STL contains coincident or open edges.')
    sc=export(folder,dict(kind='components'),FC)
    pack=folder/'replacement'
    pack.mkdir()
    for filename in ['model.step','model.FCStd','cad.stl']:
        shutil.copyfile(child/filename,pack/filename)
    part_sc=export(pack,dict(kind='components'),FC)
    summary=dict(mode='redesign',status='assembled',parent=parent,candidate=result['id'],comparison=key,
                 sourceHash=original['sourceHash'],replacement=result,brief=brief,layout=layout,
                 meshHash=digest(folder/'cad.stl'),stepHash=digest(folder/'model.step'),nativeHash=digest(folder/'model.FCStd'),
                 solidcraft=sc,partSolidcraft=part_sc,**fit)
    if sc=='imported':
        summary['scHash']=digest(folder/'model.sc')
    if part_sc=='imported':
        summary['partScHash']=digest(pack/'model.sc')
    summary['bench']=specimens(folder,src,child,job['stock'],parts[idx],result,check)
    report(folder,summary,check)
    with ZipFile(folder/'parts.zip','w',ZIP_DEFLATED) as z:
        z.write(Path(__file__).resolve().parents[2]/'docs'/'bench-protocol.md','bench/protocol.md')
        for f in (folder/'bench').iterdir():
            z.write(f,'bench/'+f.name)
        for directory,prefix in [(folder,'assembly'),(pack,'replacement')]:
            for filename in ['model.step','model.FCStd','cad.stl','model.sc']:
                if (directory/filename).is_file():
                    z.write(directory/filename,prefix+'/'+filename)
        for f in (folder/'parts').iterdir():
            z.write(f,'parts/'+f.name)
        z.writestr('inspection.json',json.dumps(summary,indent=2,allow_nan=False))
        z.writestr('verification.json',json.dumps(check,indent=2,allow_nan=False))
    return dict(summary,archiveHash=digest(folder/'parts.zip'))

"""One immutable scan job. Library hits are explicit and can always be bypassed."""
import json
from pathlib import Path
import shutil
import subprocess as sp
import sys
import numpy as np
from scan_fit import clean, write_mesh, infer, references
from history_model import parameters, revise
from history_sc import export
from worker import ROOT, FC, digest, readback, boundary, signed_volume, surface
from edge_finish import highlights


def save(path,data):
    path.write_text(json.dumps(data,allow_nan=False,indent=2),encoding='utf-8')


def read(path):
    return json.loads(path.read_text(encoding='utf-8'))


def describe(plan):
    result = {k:plan[k] for k in ('kind','title','fields','groups','note') if k in plan}
    if plan.get('review'):
        result.update(review=plan['review'],patches=plan['features'],frame=plan['review']['frame'])
    return result


def save_components(folder,metadata,audit,extras):
    sc = export(folder,dict(kind='components'),FC)
    report = dict(kind='components',parent=(folder/'parent.txt').read_text().strip() if (folder/'parent.txt').exists() else None,
                  fields={},groups=[],solidcraft=sc,nativeHash=digest(folder/'model.FCStd'),**extras)
    if sc=='imported':
        report['scHash'] = digest(folder/'model.sc')
    save(folder/'cage.json',[])
    metadata.update(status='components',audit=audit,history=report)
    save(folder/'report.json',metadata)


def history(folder,src,mode):
    v,f = src
    q,t,cleanup = clean(v,f)
    write_mesh(folder/'cleaned.stl',q,t)
    key = digest(folder/'source.stl')
    root = ROOT/'.work/scan-library'/key
    edits = (folder/'edits.json').exists()
    library = not edits and mode=='history' and (root/'entry.json').is_file()
    bad = boundary(v,f)
    metadata = dict(sourceHash=key,cleanHash=digest(folder/'cleaned.stl'),vertices=len(v),triangles=len(f),
        span=np.ptp(v,axis=0).tolist(),cleanup=cleanup,mode='history',requestedMode=mode,
        requestedQuads=1200,badEdges=bad,quads=0,components=0,creaseCount=0,
        volume=None if bad else abs(signed_volume(v,f)),recognition={})
    request = None
    assemble = False
    if edits:
        payload = read(folder/'edits.json')
        if isinstance(payload,dict) and set(payload)=={'redesignFit'}:
            from redesign_fit import rebuild,Unsupported
            try:
                result=rebuild(folder,payload['redesignFit'])
            except Unsupported as exc:
                result=dict(mode='redesign',status='unmatched',reason=str(exc))
            save(folder/'report.json',result)
            return
        if isinstance(payload,dict) and set(payload)=={'redesignCheck'}:
            from redesign_check import check,Unsupported
            try:
                result=check(folder,payload['redesignCheck'])
            except Unsupported as exc:
                result=dict(mode='redesign',status='unmatched',reason=str(exc))
            save(folder/'report.json',result)
            return
        if isinstance(payload,dict) and set(payload) in ({'redesign'},{'redesignRecord'}):
            from redesign import run,record,Unsupported
            try:
                result=run(folder,payload['redesign']) if 'redesign' in payload else record(folder,payload['redesignRecord'])
            except Unsupported as exc:
                result=dict(mode='redesign',status='unmatched',reason=str(exc))
            save(folder/'report.json',result)
            return
        if isinstance(payload,dict) and set(payload)=={'componentEdit'}:
            from component_edit import apply,Unsupported
            try:
                audit,extra = apply(folder,src,(q,t),metadata,payload['componentEdit'])
            except Unsupported as exc:
                save(folder/'report.json',dict(mode='history',status='unmatched',reason=str(exc)))
                return
            save(folder/'plan.json',dict(kind='components'))
            save_components(folder,metadata,audit,extra)
            return
        plan = read(folder/'plan.json')
        if plan['kind'] not in ('stack','loft','references','joint'):
            raise ValueError('This revision has no editable plan.')
        if plan.get('review'):
            from feature_review import selections
            selections(plan,payload)
            request = payload.pop('fitElbow',None)
            assemble = payload.pop('assemble',False)
            if type(assemble) is not bool or (assemble and request is not None):
                raise ValueError('Specify one reconstruction operation.')
        revise(plan,payload)
        if request is not None:
            from elbow import guided
            target = guided(plan,q,t,request)
            if not target:
                save(folder/'report.json',dict(mode='history',status='unmatched',
                    reason='No supported bend between these ends. Pick adjacent cylinders with a visible curved transition.'))
                return
            revise(plan,{})
    elif library:
        plan = read(root/'entry.json')
        for file in ('model.FCStd','model.step'):
            if digest(root/file)!=plan['files'][file]:
                raise ValueError('Reference checksum mismatch.')
            shutil.copyfile(root/file,folder/file)
    else:
        if 2<=cleanup['components']<=32 and not bad:
            from shell_fit import fit_assembly
            result = fit_assembly(folder,src,(q,t),cleanup['span'])
            if result:
                audit,extra = result
                save(folder/'plan.json',dict(kind='components'))
                save_components(folder,metadata,audit,extra)
                return
        plan = infer(q,t,cleanup['span']) if cleanup['components']==1 else None
        if plan is None:
            plan = references(q,t,cleanup['span'])
        if not plan:
            metadata.update(status='cleaned',reason='No consistent sections or supported surface patches. Inspect the cleaned mesh in Surface Lab.')
            save(folder/'report.json',metadata)
            return
        parameters(plan)
    save(folder/'plan.json',plan)
    if assemble:
        from component_model import reconstruct,Unsupported
        try:
            audit = reconstruct(folder,src,(q,t),plan)
        except Unsupported as exc:
            save(folder/'report.json',dict(mode='history',status='unmatched',reason=str(exc)))
            return
        save_components(folder,metadata,audit,dict(title='Valve assembly',frame=plan['review']['frame']))
        return
    if plan.get('review') and (not edits or request is not None):
        # Store independent evidence before producing any reference CAD.
        metadata.update(status='reviewing',history=describe(plan))
        if edits:
            metadata['history'].update(parent=(folder/'parent.txt').read_text().strip(),focus=target)
        save(folder/'report.json',metadata)
        return
    try:
        if not library:
            with (folder/'fit.log').open('wb') as log:
                sp.run([FC,str(Path(__file__).with_name('history_cad.py')),str(folder)],
                       stdout=log,stderr=sp.STDOUT,check=True)
        audit = readback(folder,src)
        if not audit['valid'] or (plan['kind']!='references' and not audit['closed']):
            raise ValueError('Invalid CAD after STEP reimport.')
    except (sp.CalledProcessError,ValueError):
        if edits or library:
            raise
        # Keep the source and cleanup available. Never expose a failed CAD candidate.
        failed = folder/'rejected'
        failed.mkdir()
        for name in ('model.FCStd','model.step','cad.stl','distance.bin','plan.json'):
            if (folder/name).exists():
                (folder/name).rename(failed/name)
        metadata.update(status='cleaned',reason='The candidate failed CAD checks. Review the cleaned mesh in Surface Lab.')
        save(folder/'report.json',metadata)
        return
    status = 'review'
    if plan['kind']=='references':
        status = 'partial'
    elif library:
        status = 'library'
    elif edits:
        status = 'edited'
    else:
        limit = float(np.clip(cleanup['span']*.0015,.04,.45))
        peak = max(audit[d]['maximum'] for d in ('forward','reverse'))
        if (peak<=limit*2 and max(audit[d]['p95'] for d in ('forward','reverse'))<=limit
            and not audit['badEdges'] and not bad and audit['solids']==1 and metadata['volume']
            and abs(audit['volume']/metadata['volume']-1)<.01):
            status = 'solid'
    if plan['kind']=='joint' and audit.get('saddles'):
        for group in plan['groups']:
            if group.get('finish')=='fillet':
                group['ranges'] = [[p['start'],p['end']] for p in audit['saddles']]
    if plan.get('finishes'):
        highlights(plan,surface(folder/'cad.stl',1500000))
    sc = export(folder,plan,FC)
    save(folder/'cage.json',[])
    report = describe(plan)
    if plan['kind']=='stack':
        from shell_fit import stock
        report['stock'] = stock(plan)
    if plan['kind']=='joint':
        # Show even an arbitrarily oriented scan side-on, with the boss upright.
        report['frame'] = dict(rotation=np.asarray(plan['axes']).T.tolist(),translation=plan['origin'])
    if library and (root/'alignment.json').is_file():
        report['frame'] = read(root/'alignment.json')
    report['solidcraft'] = sc
    report['nativeHash'] = digest(folder/'model.FCStd')
    if sc in ('parametric','imported'):
        report['scHash'] = digest(folder/'model.sc')
    if edits:
        report['parent'] = (folder/'parent.txt').read_text().strip()
    metadata.update(status=status,audit=audit,history=report)
    save(folder/'report.json',metadata)


def register(source,native,step,note):
    """CLI only. Register an already verified native document and its scanner-frame STEP."""
    from zipfile import ZipFile
    from xml.etree import ElementTree as ET
    with ZipFile(native) as file:
        document = ET.fromstring(file.read('Document.xml'))
    groups = []
    for obj in document.findall('./ObjectData/Object'):
        typ = document.find("./Objects/Object[@name='%s']"%obj.get('name'))
        if typ is None or typ.get('type')!='App::Part':
            continue
        label = obj.find("./Properties/Property[@name='Label']/String")
        if label is not None:
            groups.append(dict(title=label.get('value'),keys=[]))
    root = ROOT/'.work/scan-library'/digest(source)
    root.mkdir(exist_ok=False,parents=True)
    shutil.copyfile(native,root/'model.FCStd')
    shutil.copyfile(step,root/'model.step')
    save(root/'entry.json',dict(kind='library',title='Saved reconstruction',groups=groups,
        fields={},note=note,files={n:digest(root/n) for n in ('model.FCStd','model.step')}))


if __name__=='__main__':
    if len(sys.argv)!=5:
        raise SystemExit('Usage: scan_history.py source.stl model.FCStd scanner-frame.step "Review notes"')
    register(*map(Path,sys.argv[1:4]),sys.argv[4])

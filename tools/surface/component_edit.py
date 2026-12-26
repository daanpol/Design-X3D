"""Bounded edits of a verified local CAD revision. The client never supplies files or CAD code."""
from pathlib import Path
import json
import math
import shutil
import subprocess as sp
from uuid import UUID

from component_model import Unsupported, require, audit


def validate_edit(edit,count):
    require(type(edit) is dict, 'Choose one component operation.')
    kind = edit.get('kind')
    fields = {'start':set(), 'merge':{'part','other'}, 'split':{'part','normal','offset'},
              'bore':{'part','through','diameter'}}
    require(type(kind) is str and kind in fields and set(edit)==fields[kind]|{'kind'},
            'Unexpected component edit fields.')
    require((kind=='start')==(count==0), 'Open the component workspace before editing a part.')
    for key in ('part','other'):
        if key in edit:
            require(type(edit[key]) is int and 1<=edit[key]<=count, 'Choose an existing component.')
    def number(x):
        return type(x) in (int,float) and abs(x)<=2e7 and math.isfinite(x)
    def vector(v):
        return type(v) is list and len(v)==3 and all(number(x) for x in v)
    if kind=='merge':
        require(edit['other']!=edit['part'], 'Pick a different second component.')
    if kind=='split':
        require(count<32, 'This workspace supports up to 32 components.')
        require(vector(edit['normal']) and abs(math.hypot(*edit['normal'])-1)<1e-5 and number(edit['offset']),
                'Specify a unit normal and a finite plane offset.')
    if kind=='bore':
        pair = edit['through']
        require(type(pair) is list and len(pair)==2 and all(vector(p) for p in pair)
                and math.dist(*pair)>.01 and number(edit['diameter']) and edit['diameter']>=.1,
                'Pick two distinct points and a positive diameter of at least 0.1 mm.')


def apply(root,source,cleaned,metadata,edit):
    from worker import FC,digest
    key = (root/'parent.txt').read_text().strip()
    require(str(UUID(key))==key, 'Missing parent revision.')
    previous = root.parent/key
    parent = json.loads((previous/'report.json').read_text())
    old = parent.get('audit') or {}
    history = parent.get('history') or {}
    parts = old.get('parts',[])
    validate_edit(edit,len(parts))
    require(parent.get('mode')=='history' and old.get('closed') and old.get('valid')
            and old.get('solids')==(len(parts) or 1) and not old.get('badEdges')
            and (parent.get('status')=='components' if parts else parent.get('status') in ('solid','edited')),
            'Start from a checked solid or an assembly.')
    require(metadata['sourceHash']==parent['sourceHash'] and metadata['cleanHash']==parent['cleanHash'],
            'Source or cleanup changed. Start a fresh revision.')
    operations = history.get('operations',[])
    require(len(operations)<32,'Maximum edit history reached. Return to an earlier revision.')
    # The original parametric history stays in the parent when starting from one STEP.
    src,checksum = ('model.FCStd',history['nativeHash']) if parts else ('model.step',old['sha256'])
    require(digest(previous/src)==checksum,'The saved CAD file changed. Reload a verified revision.')
    target = root/('base'+Path(src).suffix)
    shutil.copyfile(previous/src,target)
    require(digest(target)==checksum,'The input changed during copying.')
    frame = history.get('frame') or dict(rotation=[[1,0,0],[0,1,0],[0,0,1]],translation=[0,0,0])
    radius = history.get('editRadius') or (old['clearance']/.0016 if parts else max(metadata['span'])/8)
    inputs = [{k:p[k] for k in ('group','tip','direction','name','note','volume')} for p in parts]
    spec = dict(edit=edit,parts=inputs,frame=frame,radius=radius)
    (root/'operation.json').write_text(json.dumps(spec,allow_nan=False))
    with (root/'components.log').open('wb') as log:
        proc = sp.run([FC,str(Path(__file__).with_name('edit_cad.py')),str(root.resolve())],
                      stdout=log,stderr=sp.STDOUT)
    if proc.returncode:
        reason = root/'edit-error.txt'
        raise Unsupported(reason.read_text() if reason.exists() else
                          'CAD checks failed. Try another location or inspect the local components log.')
    try:
        result = audit(root,source,cleaned,radius)
    except Unsupported:
        raise
    except ValueError as exc:
        raise Unsupported('Mesh check failed. '+str(exc)) from exc
    op = json.loads((root/'applied.json').read_text())
    op.update(command=edit,parent=key,deltaVolume=result['volume']-old['volume'])
    return result,dict(frame=frame,operations=operations+[op],editRadius=radius,
                       title='Component workshop' if not parts else history['title'],
                       baseKind=history.get('baseKind','valve' if parts else history['kind']))

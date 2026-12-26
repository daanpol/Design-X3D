"""One source and one STEP revision per directory. No CAD code runs in the web process."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess as sp
import sys
import numpy as np
from vtkmodules.vtkCommonCore import vtkPoints, reference
from vtkmodules.vtkCommonDataModel import vtkCellArray, vtkPolyData, vtkStaticCellLocator
from vtkmodules.util.numpy_support import numpy_to_vtk, numpy_to_vtkIdTypeArray

ROOT=Path(__file__).resolve().parents[2]
CLI=Path(os.environ.get('DESIGNX3D_MESHSMITH', ROOT/'.work/Meshsmith/src/Meshsmith.Cli/bin/Release/net8.0-windows7.0/Meshsmith.Cli.exe'))
FC=os.environ.get('DESIGNX3D_FREECAD_PYTHON', r'C:\Program Files\FreeCAD 1.0\bin\python.exe')
def digest(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()

def surface(path,max_faces=500000):
    data=path.read_bytes()
    n=int.from_bytes(data[80:84],'little')
    if not 0<n<=max_faces or len(data)!=84+n*50:
        raise ValueError('Choose a binary STL in mm with up to 500,000 triangles.')
    tri=np.frombuffer(data,dtype=[('n','<3f4'),('p','<f4',(3,3)),('a','<u2')],offset=84)['p']
    if not np.isfinite(tri).all() or np.max(np.abs(tri))>1e7:
        raise ValueError('Invalid STL coordinates.')
    # Preserve the same first-encounter vertex order as the browser.
    v,first,ids=np.unique(tri.reshape(-1,3),axis=0,return_index=True,return_inverse=True)
    order=first.argsort()
    v=v[order].astype(float)
    f=order.argsort()[ids].reshape(-1,3)
    if np.ptp(v,axis=0).max()<1e-5:
        raise ValueError('Empty mesh.')
    return v,f

def signed_volume(v,f):
    a,b,c=(v-v.mean(axis=0))[f].transpose(1,0,2)
    return np.einsum('ij,ij->',a,np.cross(b,c))/6

def boundary(v,f):
    e=np.vstack((f[:,[0,1]],f[:,[1,2]],f[:,[2,0]]))
    a,b=e.T
    ids,inv,counts=np.unique(np.minimum(a,b)*len(v)+np.maximum(a,b),return_inverse=True,return_counts=True)
    unmatched=np.bincount(inv.ravel(),weights=np.sign(a-b))
    return int(np.count_nonzero((counts!=2)|(unmatched!=0)))

def locator_for(target):
    p,t=target
    points=vtkPoints()
    points.SetData(numpy_to_vtk(np.ascontiguousarray(p),deep=True))
    cells=vtkCellArray()
    cells.SetData(numpy_to_vtkIdTypeArray(np.arange(len(t)+1,dtype=np.int64)*3,deep=True),
                  numpy_to_vtkIdTypeArray(t.astype(np.int64).ravel(),deep=True))
    poly=vtkPolyData()
    poly.SetPoints(points)
    poly.SetPolys(cells)
    locator=vtkStaticCellLocator()
    locator.SetDataSet(poly)
    locator.BuildLocator()
    return locator

def distances(source,target):
    # Point-to-triangle queries. Include centroids to detect errors between vertices.
    v,f=source
    locator=locator_for(target)
    closest=[0.,0.,0.]
    cell,sub,d=reference(0),reference(0),reference(0.)
    xyz=np.vstack([v,v[f[::max(1,(len(f)+99999)//100000)]].mean(axis=1)])
    out=np.empty(len(xyz))
    for j,x in enumerate(xyz):
        locator.FindClosestPoint(x,closest,cell,sub,d)
        out[j]=float(d)
    out=np.sqrt(out)
    return out[:len(v)],dict(median=float(np.median(out)),p95=float(np.percentile(out,95)),
                             maximum=float(out.max()),samples=len(out))

def convert(folder,mode,count):
    folder.mkdir(exist_ok=True,parents=True)
    cage=(folder/'cages.jsonl').resolve()
    if cage.exists() or (folder/'model.step').exists():
        raise ValueError('Use a fresh revision folder.')
    if mode == 'multi':
        from regions import prepare
        result = prepare(surface(folder/'source.stl'), folder)
        with (folder/'log.txt').open('wb') as log:
            sp.run([FC, str(Path(__file__).with_name('stitch.py')), str(folder.resolve())],
                   stdout=log, stderr=sp.STDOUT, check=True)
        (folder/'faces.json').write_text(json.dumps(dict(kind='multi',
            summary=dict(regions=len(result['pieces']),joins=len(result['neighbors'])))))
        return
    if mode in ('trimmed', 'guided'):
        from panel import prepare
        prepare(surface(folder/'source.stl'), folder, guided=mode == 'guided')
        with (folder/'log.txt').open('wb') as log:
            sp.run([FC, str(Path(__file__).with_name('trim.py')), str(folder.resolve())],
                   stdout=log, stderr=sp.STDOUT, check=True)
        (folder/'faces.json').write_text(json.dumps(dict(kind=mode)))
        return
    if mode=='faceted':
        with (folder/'log.txt').open('wb') as log:
            sp.run([FC,str(Path(__file__).with_name('facets.py')),str(folder.resolve())],stdout=log,stderr=sp.STDOUT,check=True)
        (folder/'faces.json').write_text('{"kind":"faceted"}')
        return
    cmd=[str(CLI),'convert',str((folder/'source.stl').resolve()),'--units','mm','--mode',mode,
         '--target-quads',str(count),'--fill-holes','0','--denoise','0','--no-iges','--verify',
         '--quiet','--faces',str(folder.resolve()/'faces.json'),'-o',str(folder.resolve()/'model.step')]
    with (folder/'log.txt').open('wb') as log:
        proc=sp.run(cmd,env={**os.environ,'DX3D_CAGE_FILE':str(cage)},stdout=log,stderr=sp.STDOUT)
    if proc.returncode not in (0,5) or not (folder/'model.step').is_file():
        raise ValueError('Meshsmith could not reconstruct this mesh. Try another mode or repair the source.')

def readback(folder,source):
    span=np.ptp(source[0],axis=0).max()
    with (folder/'freecad.log').open('wb') as log:
        sp.run([FC,str(Path(__file__).with_name('readback.py')),str(folder.resolve()),str(span)],
               stdout=log,stderr=sp.STDOUT,check=True)
    cad=surface(folder/'cad.stl',1500000)
    audit=json.loads((folder/'readback.json').read_text())
    audit['badEdges']=boundary(*cad)
    audit['sha256']=digest(folder/'model.step')
    audit['meshHash']=digest(folder/'cad.stl')
    delta,audit['forward']=distances(source,cad)
    _,audit['reverse']=distances(cad,source)
    delta.astype('<f4').tofile(folder/'distance.bin')
    return audit

def finish(folder,source,mode,count):
    log=(folder/'log.txt').read_text(encoding='utf-8',errors='replace')
    info=json.loads((folder/'faces.json').read_text(encoding='utf-8-sig'))
    if info['kind']=='prismatic' and not (folder/'cages.jsonl').exists():
        # A separate freeform pass supplies handles only. Keep the analytic STEP.
        sub=folder/'handles'
        sub.mkdir()
        (sub/'source.stl').write_bytes((folder/'source.stl').read_bytes())
        try:
            convert(sub,'freeform',count)
        except ValueError:
            if not (sub/'cages.jsonl').exists():
                print('No cage from independent freeform pass.')
        if (sub/'cages.jsonl').exists():
            (folder/'cages.jsonl').write_bytes((sub/'cages.jsonl').read_bytes())
    pieces=[]
    if (folder/'cages.jsonl').exists():
        pieces=[json.loads(line) for line in (folder/'cages.jsonl').read_text().splitlines() if line.strip()]
    (folder/'cage.json').write_text(json.dumps(pieces,separators=(',',':')))
    audit=readback(folder,source)
    v,f=source
    bad=boundary(v,f)
    volume=abs(signed_volume(v,f)) if not bad else None
    verified=bool(re.search(r'\bartifact=verified\b',log) and 'watertight=True' in log and 'accepted=True' in log)
    if info['kind']=='faceted':
        verified=not bad and not audit['badEdges'] and audit['closed'] and abs(audit['volume']/volume-1)<1e-5
    status='solid' if verified and audit['closed'] and audit['valid'] and audit['solids']==1 else 'shell' if not audit['solids'] else 'review'
    if mode == 'multi':
        seams = audit['regions']
        consistent = (not bad and audit['closed'] and audit['solids']==1 and not audit['badEdges']
                      and volume and abs(audit['volume']/volume-1) <= .01)
        sheet = bad and not audit['closed'] and not audit['solids'] and audit['badEdges']
        status = 'review'
        if audit['valid'] and seams['passed']:
            status = 'solid' if consistent else 'shell' if sheet else 'review'
    metadata=dict(status=status,mode=info['kind'],requestedMode=mode,requestedQuads=count,
        vertices=len(v),triangles=len(f),sourceHash=digest(folder/'source.stl'),
        span=np.ptp(v,axis=0).tolist(),volume=volume,badEdges=bad,audit=audit,
        quads=sum(len(p['quads']) for p in pieces),components=len(pieces),
        creaseCount=sum(len(p['creases']) for p in pieces),recognition=info.get('summary',{}))
    if (folder/'pins.bin').is_file():
        pins = np.fromfile(folder/'pins.bin', dtype=np.uint8)
        if len(pins) > len(v) or np.any(pins > 1):
            raise ValueError('The protection mask does not match the mesh.')
        metadata['protectedVertices'] = np.flatnonzero(pins).tolist()
    (folder/'report.json').write_text(json.dumps(metadata,allow_nan=False,indent=2))
    print(folder.name,status,len(f),audit['faces'],metadata['quads'],audit['badEdges'],
          audit['forward']['p95'],audit['reverse']['p95'],volume,audit['volume'],flush=True)

if __name__=='__main__':
    folder=Path(sys.argv[1]).resolve()
    mode=sys.argv[2]
    count=int(sys.argv[3])
    if not (128<=count<=6000 and mode in ['freeform','prismatic','auto','faceted','trimmed','multi','guided','history','fresh']):
        raise ValueError('Invalid mode or resolution.')
    src=surface(folder/'source.stl')
    if mode in ('history','fresh'):
        from scan_history import history
        history(folder,src,mode)
        sys.exit(0)
    if sys.argv[4:]!=['--existing']:
        convert(folder,mode,count)
    finish(folder,src,mode,count)

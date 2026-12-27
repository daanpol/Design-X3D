"""Paired, full-size measurement articles and predictions. No slicer or machine control."""
import csv
from pathlib import Path
import math
import numpy as np
from worker import surface,signed_volume,boundary,digest
from scan_fit import write_mesh
from component_model import require


def arrange(src,dest,stock,volume):
    axes=np.asarray(stock['axes'])
    require(np.max(np.abs(axes@axes.T-np.eye(3)))<1e-6 and np.linalg.det(axes)>.999999,'Invalid build frame.')
    v,f=surface(src)
    q=(v-stock['center'])@axes.T
    offset=-q.min(axis=0)
    write_mesh(dest,q+offset,f)
    a,b=surface(dest)
    require(not boundary(a,b) and abs(signed_volume(a,b)/volume-1)<.002,'Print mesh failed closure or volume check.')
    back=(a-offset)@axes+stock['center']
    drift=float(np.linalg.norm(back[b]-v[f],axis=2).max())
    require(drift<.0001 and abs(a[:,2].min())<.0001,'Build placement error.')
    return dict(name=dest.name,meshHash=digest(dest),sourceMeshHash=digest(src),dimensions=np.ptp(a,axis=0).tolist(),
                offset=offset.tolist(),registrationError=drift,volume=volume)


def specimens(folder,source,child,stock,part,result,check):
    root=folder/'bench'
    root.mkdir()
    original=source/'parts'/(part['file']+'.stl')
    require(digest(original)==part['stlHash'],'Baseline tessellation changed.')
    pair=[arrange(original,root/'baseline-mm.stl',stock,part['volume']),
          arrange(child/'cad.stl',root/'replacement-mm.stl',stock,result['volume'])]
    targets=[]
    brief=check['brief']
    with (root/'measurements.csv').open('w',newline='',encoding='utf-8') as stream:
        writer=csv.writer(stream)
        writer.writerow(['part','case','repeat','fraction','setpoint_N','actual_N','raw_um','fixture_um',
                         'expanded_uncertainty_um','mass_g','specimen_id','notes'])
        for i,(force,d) in enumerate(brief['loads']):
            for label,key in [('baseline','source'),('replacement','design')]:
                predictions={}
                for solver in ['webgpu','ngsolve']:
                    c=check['models'][key][solver][-1]['cases'][i]
                    value=c.get('loadMove')
                    if value is not None:
                        require(math.isfinite(value) and 0<value<=1.00001*c['maxMove'],'Invalid sleeve displacement.')
                        predictions[solver]=1000*value
                vector=np.eye(3)[d//2]*(1 if d%2 else -1)
                targets.append(dict(part=label,case=i+1,forceN=force,scannerDirection=vector.tolist(),
                                    buildDirection=(stock['axes']@vector).tolist(),projectedUm=predictions))
                for repeat in range(1,4):
                    for ratio in [0,.25,.5,.75,1,0]:
                        writer.writerow([label,i+1,repeat,ratio,ratio*force]+['']*7)
    return dict(units='mm',articles=pair,axes=stock['axes'],center=stock['center'],targets=targets,
                conversion='scanner = (build - article.offset) @ axes + center',tested=False)


def report(folder,summary,check):
    bench=summary['bench']
    result=summary['replacement']
    lines=['# Design X3D | Paired specimens','',
           '**Simulation and inspection record. No physical measurements have been taken.**','',
           'Use the two millimetre STLs in this folder for the paired trial. See the protocol before any build.',
           'The design history, assembly and simulation use the original scanner coordinates. See inspection.json for the inverse transforms.','',
           '## Geometry and constraints','',
           'Material profile '+check['brief']['material']+' · process '+check['brief']['machine']+
           ' · requested saving %.2f%% · permitted motion increase %.2f%%.'%(check['brief']['saving'],check['brief']['rise']),
           'Replacement %.3f g at the chosen density. Calculated saving %.3f%%. Minimum profile spacing %.3f mm.'%
           (result['mass'],result['saving'],summary['process']['spacing']),'',
           '## Sleeve displacement predictions','',
           'Area-weighted motion of the loaded patch projected on the force. Values in µm. A blank prediction requires a new two-solver run.','',
           '| Part | Case | N | Unit direction in print frame | WebGPU | NGSolve |',
           '| --- | ---: | ---: | --- | ---: | ---: |']
    for row in bench['targets']:
        vals=row['projectedUm']
        display=lambda k:'%.6f'%vals[k] if k in vals else '—'
        lines.append('| %s | %d | %.3f | (%s) | %s | %s |'%(row['part'],row['case'],row['forceN'],
                     ', '.join('%.7f'%x for x in row['buildDirection']),display('webgpu'),display('ngsolve')))
    lines+=['','## Fine-grid checks','',
            '| Solid | Solver | Case | Maximum mm | Rise % | P99 MPa | Peak MPa | Peak in scanner mm |',
            '| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |']
    for r in check['rows']:
        lines.append('| %s | %s | %d | %.8f | %.3f | %.4f | %.4f | (%s) |'%(r['part'],r['solver'],r['case'],
                     r['motion'],r['rise'],r['p99'],r['peak'],', '.join('%.3f'%x for x in r['peakAt'])))
    lines+=['','Inspect verification.json for mesh sizes, reactions, residuals and convergence. The stress limit uses the volume-weighted 99th percentile. Local peaks may differ between solvers.','']
    (folder/'bench'/'predictions.md').write_text('\n'.join(lines),encoding='utf-8')

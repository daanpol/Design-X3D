"""Use native SolidCraft operations when representable. Verify every published SC by reimport."""
import json
import math
from pathlib import Path
import subprocess as sp
import sys
import shutil
import numpy as np
from history_model import order,extent,edge_points,saddle_point

sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'pipeline'))
from solidcraft_export import executable


def script(plan):
    steps = []
    def add(command,**params):
        steps.append(dict(command=command,params=params))
    for k,f in plan['fields'].items():
        add('parameters.add',name=k,expression='%.9f mm'%f['value'])
    axes = np.array(plan['axes'])
    if plan['kind']=='joint':
        add('solid.cylinder',name='Barrel',diameter='BarrelDiameter',height='BarrelLength',
            base=['-BossOffset',0,0],axis=[1,0,0],operation='new',body_name='Scan')
        add('solid.cylinder',name='Upright boss',diameter='BossDiameter',height='BossHeight',
            base=[0,0,0],operation='join')
        add('solid.fillet',name='Saddle fillet',edges=[saddle_point(plan)],radius='StemRootRadius')
        if 'RunBore' in plan['fields']:
            add('solid.cylinder',name='Barrel passage',diameter='RunBore',height='BarrelLength + 2 mm',
                base=['-BossOffset - 1 mm',0,0],axis=[1,0,0],operation='cut')
        if 'BranchBore' in plan['fields']:
            add('solid.cylinder',name='Branch passage',diameter='BranchBore',height='BossHeight + 1 mm',
                base=[0,0,0],operation='cut')
    angle = plan['features'][0].get('angle',0) if plan['features'] else 0
    a = math.radians(angle)
    c,s = math.cos(a),math.sin(a)
    axes[:2] = np.array([[c,s],[-s,c]])@axes[:2]
    for i,f in enumerate(order(plan)):
        z,h = extent(plan,f)
        start = ' + '.join(z) or '0 mm'
        height = ' + '.join(h)
        x,y = 0,0
        if 'X' in f:
            x,y = f['X'],f['Y']
            if angle:
                x,y = ('%s * (%.13f) + %s * (%.13f)'%(x,c,y,s),
                       '%s * (%.13f) - %s * (%.13f)'%(y,c,x,s))
        options = dict(operation='cut' if f['cut'] else 'join') if i else dict(operation='new',body_name='Scan')
        if f['form']=='circle':
            add('solid.cylinder',name=f['title'],diameter=f['d'],height=height,base=[x,y,start],**options)
        else:
            if abs((f['angle']-angle+90)%180-90)>1e-6:
                raise ValueError('Rotated secondary box.')
            add('solid.box',name=f['title'],length=f['w'],width=f['l'],height=height,
                center=[x,y,start+' + ('+height+') / 2'],**options)
    for finish in plan.get('finishes',[]):
        picks = [[c*x+s*y,c*y-s*x,z] for x,y,z in edge_points(plan,finish)]
        key = 'radius' if finish['type']=='fillet' else 'distance'
        add('solid.'+finish['type'],edges=picks,name=finish['title'],**{key:finish['key']})
    matrix = [[*axis,off] for axis,off in zip(axes.T.tolist(),plan['origin'])]+[[0,0,0,1]]
    if not np.allclose(matrix,np.eye(4),atol=1e-10):
        add('solid.move',bodies=['Scan'],name='Scan frame',matrix=matrix)
    return dict(commands=steps)


def export(folder,plan,fc):
    if plan['kind']=='references':
        return 'surfaces'
    try:
        cli = executable()
    except ValueError:
        return 'unavailable'
    modes = ['parametric','imported'] if plan['kind'] in ('stack','joint') else ['imported']
    for mode in modes:
        dest = folder/mode
        dest.mkdir()
        with (dest/'check.log').open('wb') as log:
            try:
                args = ['--in',str(folder/'model.step')]
                if mode=='parametric':
                    (dest/'commands.json').write_text(json.dumps(script(plan),allow_nan=False))
                    args = ['commands.json','--param-check','strict']
                for command in ([cli,'run',*args,'--save','model.sc','--quiet'],
                                [cli,'run','--in','model.sc','--out','roundtrip.step','--quiet'],
                                [fc,str(Path(__file__).with_name('history_check.py'))]):
                    sp.run(command,cwd=dest,stdin=sp.DEVNULL,stderr=sp.STDOUT,stdout=log,check=True,timeout=45)
                shutil.copyfile(dest/'model.sc',folder/'model.sc')
                return mode
            except (ValueError,sp.SubprocessError,OSError) as exc:
                log.write(str(exc).encode('utf-8'))
    return 'failed'

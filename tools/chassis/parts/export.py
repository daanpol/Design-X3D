"""Lossless numeric tables plus compact, quantized display fields for the offline viewer."""
from common import *
import base64,zlib
from bodies import tasks
from collections import Counter
def read(name):return json.loads((TEMP/name).read_text())
def packed(x):return base64.b64encode(zlib.compress(x,6)).decode('ascii')
def field(p,v,scale,faces=None):
    if faces is None:faces=np.empty((0,3),'i')
    c=(np.max(p,0)+np.min(p,0))*.5
    scaleP=np.linalg.norm(p-c,axis=1).max()
    xyz=np.rint((p-c)/scaleP*30000).astype('<i2')
    q=np.rint(np.minimum(v/np.maximum(np.asarray(scale),1e-14),1)*255).astype('u1')
    assert len(p)<65536 or not len(faces)
    return dict(n=len(p),tri=len(faces),size=round(float(scaleP),6),xyz=packed(xyz.tobytes()),val=packed(q.tobytes()),faces=packed(faces.astype('<u2').tobytes()),center=c.tolist())
def label(s):
    return {'FL':'Front left','FR':'Front right','RL':'Rear left','RR':'Rear right'}[s[:2]]+' '+s[2:].lower()
def objfield(o,f):
    with np.load(TEMP/(o['id']+'-output.npz')) as x:
        return field(x['p'],x['mag'],f['disp'],x['f'])
def tube(r):
    # Display an axial / angular patch map of through-wall maxima. Each cell has one flat value.
    i=r['id'];raw=np.load(TEMP/('field-%03d.npz'%i))['raw']
    m,n,c=raw.shape
    profile=np.array(r['profile']);x=np.array(r['stations'])*st.L[i]
    # Recover exact endpoints from saved cell midpoints.
    xs=[0.]
    for station in x:xs.append(2*station-xs[-1])
    rad=np.interp(xs,*profile.T)
    z,t=np.meshgrid(xs,np.arange(n+1)*np.pi*2/n,indexing='ij')
    xyz=np.stack([z-st.L[i]/2,rad[:,None]*np.cos(t),rad[:,None]*np.sin(t)],axis=-1)
    p=np.stack([xyz[:-1,:-1],xyz[:-1,1:],xyz[1:,1:],xyz[1:,:-1]],2).reshape(-1,3)
    ix=(np.arange(m*n)[:,None,None]*4+np.array([[0,1,2],[0,2,3]])).reshape(-1,3)
    return field(p,np.repeat(raw.reshape(-1,c),4,axis=0),r['max'],ix)
def solidfield(file,r):
    with np.load(TEMP/(file+'.npz')) as x:
        p=x['points' if 'points' in x else 'coords'];v=x['vm']
        return field(p,v,r['max'])
def publish():
    objs=read('registry.json');joints=read('joints.json');others={o['id']:o for o in read('fixtures.json')}
    assert len(others)==1978 and len(joints)==154
    rows=[];fields={};numeric=[];reactions=[]
    def record(x,fieldv):
        pk=np.array(x['peaks']);x['govern']=int(pk.argmax())
        unit='mm' if x['type']=='Fixture' else 'MPa'
        if x.get('coarse') is not None:
            x['change']=float(100*(pk.max()-max(x['coarse']))/max(pk.max(),1e-9))
        if x['type']=='Fixture':
            x['status']='Outside range' if pk.max()>.01*max(x['span']) else 'Fixture only'
        elif x.get('part')=='Coil spring':x['status']='Outside range'
        elif x.get('sensitive'):x['status']='Review load'
        elif pk.max()>x.get('limit',np.inf):x['status']='Over screen'
        elif abs(x['change'])>10 and pk.max()>1:x['status']='Review mesh'
        else:x['status']='Proxy only' if x['type']=='Gear' else 'Screened'
        cases=['X','Y','Z'] if unit=='mm' else names[:len(pk)]
        for i,k in enumerate(cases):
            numeric.append(dict(id=x['id'],blender=x.get('object',''),title=x['title'],model=x['type'],method=x['method'],case=k,value=pk[i],unit=unit,first_grid=x['previous'][i] if x.get('previous') else '',p99=x['p99'][i] if 'p99' in x else '',coarse=x['coarse'][i] if 'coarse' in x else '',displacement_mm=x['disp'][i],energy_Nmm=x['energy'][i] if 'energy' in x else '',status=x['status']))
        rows.append(x);fields[x['id']]=fieldv
    pairs={}
    for body,pitch,shift in tasks():
        base=body.replace(' ','-')+'-'+str(pitch)+'-'+str(shift)
        pairs.setdefault(body,[]).append((base,read(base+'.json')))
    for b,((_,coarse),(file,r)) in pairs.items():
        key='V'+b[:2]+'-'+b[2:].split()[0]
        steel=b.endswith('Upright')
        previous=None
        if b.endswith('Upper arm'):
            previous=coarse['max']
            coarse=r
            file=b.replace(' ','-')+'-2.2-0.19'
            r=read(file+'.json')
        fieldspec=solidfield(file,r)
        record(dict(id=key,title=label(b),type='Body',body=b,method='Voxel H8',limit=225 if steel else 105,alloy='17-4 PH' if steel else 'AlSi10Mg',
            peaks=r['max'],previous=previous,coarse=coarse['max'],disp=r['disp'],p99=r['p99'],energy=r['energy'],hotspot=r['hotspot'],cells=r['cells'],nodes=r['nodes'],pitch=r['pitch'],coarsePitch=coarse['pitch'],coarseCells=coarse['cells'],meshKg=r['meshKg'],residual=r['residual']),fieldspec)
    regions=[]
    files=sorted(TEMP.glob('gear-*.json'),key=lambda f:('Wheel' not in f.name,f.name))
    assert len(files)==45
    for f in files:
        r=read(f.name)
        assert r['coarse'] and len(r['peaks'])==11
        title=label(r['corner']+r['part']) if r['corner']!='F' else 'Front rack housing'
        for part,series in r.get('regions',{}).items():
            for case,vm in zip(names,series):
                regions.append(dict(corner=r['corner'],region=part,case=case,peak_MPa=vm))
        gearLoc={'Wheel':'wheel','Caliper':'wheel','Rotor':'wheel','Coil':'spring','Tie':'tie','Rod':'spring','BallPin':'ball','UpperPin':'upper','TiePin':'tie','BarPin':'bar','Bar':'bar'}
        r['center']=st.corners[r['corner']][gearLoc[r['id'].split('-')[1]]] if r['corner']!='F' else [1246,0,199]
        r.update(title=title,type='Gear',body=r['part'],method='Voxel H8')
        record(r,solidfield(f.stem,{'max':r['peaks']}))
    table(OUT/'wheel-regions.csv',regions)
    for o in objs:
        obj=o['id'];name=o['name'];group=o['group']
        base=dict(object=obj,group=group,scene=name,center=o['center'])
        if o['member'] is not None:
            i=o['member'];r=read('M%03d.json'%i);a,b,g=edges[i];steel=g=='Upright'
            for j,case in enumerate(names):
                for h,k in enumerate((a,b)):
                    reactions.append(dict(member=i,endpoint=k,case=case,**{t:float(r['end'][h][z][j]) for z,t in enumerate(['Nx_N','Vy_N','Vz_N','Tx_Nmm','My_Nmm','Mz_Nmm'])}))
            record(dict(**base,id='M%03d'%i,title=g+' · '+a+' → '+b,body=parts[a],method='Flared H8',type='Member',limit=225 if steel else 105,
                alloy='17-4 PH' if steel else 'AlSi10Mg',peaks=r['max'],coarse=r['coarse'],coarseCells=r['coarseCells'],inside=r['inside'],cells=r['cells'],nodes=r['nodes'],disp=r['tip'],energy=r['energy'],
                diameter=best['D'][i],wall=best['wall'][i],ends=[P[a],P[b]],length=st.L[i],beam=best['stressCases'][i],residual=r['balance']),tube(r))
        elif 'joint' in o:
            k=o['joint'];r=joints[k];ii=index[k];steel=parts[k].endswith('Upright')
            record(dict(**base,id='J%03d'%ii,title=k+' · socket',body=parts[k],type='Joint',method='NGSolve P1',limit=225 if steel else 105,
                alloy='17-4 PH' if steel else 'AlSi10Mg',peaks=r['max'],previous=r['previous'],coarse=r['coarse'],coarseCells=r['coarseCells'],cells=r['cells'],nodes=r['nodes'],disp=r['disp'],energy=r['energy'],radius=r['radius'],hotspot=r['hotspot'],residual=r['residual'],
                branches=len(r['caps']),sensitive=k.endswith('Uprightwheel')),solidfield('joint-%03d'%ii,r))
        else:
            r=others[obj]
            record(dict(**base,id=obj,title=group+' · '+name,body=group,type='Fixture',method=r['method'],fixture=r['fixture'],fixed=r['fixed'],dofs=r['dofs'],cells=r['facets'],alloy=r['material'],thickness=r['thickness'],peaks=r['disp'],disp=r['disp'],E=r['E'],nu=r['nu'],density=r['density'],residual=r['residual'],span=o['span']),objfield(o,r))
    assert len(rows)==len(fields)==2464
    for x in rows:assert np.isfinite(x['peaks']).all()
    table(OUT/'cases.csv',numeric);table(OUT/'actions.csv',reactions)
    table(OUT/'inventory.csv',[dict(id=x['id'],blender=x.get('object',''),name=x['title'],model=x['type'],method=x['method'],body=x['body'],material=x['alloy'],peak=max(x['peaks']),unit='mm' if x['type']=='Fixture' else 'MPa',status=x['status'],residual=x['residual']) for x in rows])
    meta=dict(cases=names,rows=rows,source=hashlib.sha256(source).hexdigest(),skipped=read('scene.json')['skipped'])
    # Shard by row number. Keep the report offline, with no fetch or CORS dependency.
    batches=[{} for _ in range(6)]
    for i,x in enumerate(rows):
        x['shard']=i%6;batches[i%6][x['id']]=fields[x['id']]
    for i,data in enumerate(batches):
        (OUT/f'fields-{i}.js').write_text('Object.assign(window.Fields,'+json.dumps(data,separators=(',',':'))+');\n')
    (OUT/'results.js').write_text('window.Study='+json.dumps(meta,separators=(',',':'),allow_nan=False,default=lambda v:v.tolist())+';\n',encoding='utf-8')
    for t in ['Body','Member','Joint','Gear','Fixture']:
        rr=[r for r in rows if r['type']==t];w=max(rr,key=lambda r:max(r['peaks']))
        print(t,len(rr),Counter(r['status'] for r in rr),ascii(w['title']),max(w['peaks']))
    print('cases',len(numeric),'actions',len(reactions))
if __name__=='__main__':publish()

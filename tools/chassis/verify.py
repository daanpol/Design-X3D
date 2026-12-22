"""Independently assemble in OpenSees, compare all displacements and end stress screens."""
from pathlib import Path
import numpy as np
import json
try:import openseespywin.opensees as ops
except ImportError:import openseespy.opensees as ops
data=json.loads(Path('.work/chassis/verify.json').read_text())
nodes=data['nodes'];idx={k:i+1 for i,k in enumerate(nodes)}
def test(key,timo=False):
    result=data[key]; err=[];errors=[];ratios=[]
    coords=np.array(list(nodes.values()))
    total=0.
    for j,f in enumerate(data['loads']):
        ops.wipe();ops.model('basic','-ndm',3,'-ndf',6)
        for k,pos in nodes.items():ops.node(idx[k],*pos)
        for i in data['fixed']:ops.fix(i+1,1,1,1,1,1,1)
        sections={}
        for i,(a,b,g) in enumerate(data['edges'],1):
            d,t,E,rho,nu=result['spec'][g]
            if not d:continue
            R=d/2;A=np.pi*(R*R-(R-t)**2);I=np.pi*(R**4-(R-t)**4)/4
            x=np.subtract(nodes[b],nodes[a]);G=E/(2*(1+nu))
            if not j:total+=np.linalg.norm(x)*A*rho*1e-6
            ops.geomTransf('Linear',i,*([1.,0.,0.] if abs(x[2])/np.linalg.norm(x)>.85 else [0.,0.,1.]))
            if timo:ops.element('ElasticTimoshenkoBeam',i,idx[a],idx[b],E,G,A,float(2*I),I,I,.5*A,.5*A,i)
            else:ops.element('elasticBeamColumn',i,idx[a],idx[b],A,E,G,float(2*I),I,I,i)
            sections[i]=A,I,R
        ops.timeSeries('Linear',1);ops.pattern('Plain',1,1)
        for i,v in enumerate(f,1):
            if any(v):ops.load(i,*v)
        ops.constraints('Plain');ops.numberer('RCM');ops.system('BandSPD')
        ops.algorithm('Linear');ops.integrator('LoadControl',1.);ops.analysis('Static')
        assert ops.analyze(1)==0
        u=np.array([ops.nodeDisp(i) for i in idx.values()])
        err.append(float(np.abs(u-np.array(result['displacements'])[:,:,j]).max()))
        calc=np.zeros(len(data['edges']))
        if timo:
            for i,(A,I,R) in sections.items():
                q=np.array(ops.eleResponse(i,'localForce')).reshape(2,6)
                n=np.abs(q[:,0])/A+np.hypot(q[:,4],q[:,5])*R/I
                tau=2*np.hypot(q[:,1],q[:,2])/A+np.abs(q[:,3])*R/(2*I)
                calc[i-1]=np.sqrt(n**2+3*tau**2).max()
            errors.append(float(np.abs(calc-np.array(result['stressCases'])[:,j]).max()))
        if j==len(data['loads'])-1:
            def angle(a,w):return (u[idx[a+'Ltower']-1,2]-u[idx[a+'Rtower']-1,2])/w
            kt=1000/abs(np.rad2deg(angle('F',930)-angle('R',948)))
    assert abs(total-result['mass'])<.001
    if timo:assert max(err)<1e-5 and max(errors)<1e-4,(err,errors)
    return dict(maxAbsU=max(err),maxAbsStress=max(errors) if errors else None,kt=kt,kg=total)
report={}
for k in ('ref','best'):
    report[k]=dict(EB=test(k),shear=test(k,True))
ops.wipe()
print(report)
Path('docs/chassis/crosscheck.json').write_text(json.dumps(report,indent=2))

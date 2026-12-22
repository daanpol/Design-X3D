"""Rigid-link continuation. No tyre envelopes or ball travel limits assumed."""
from model import *
import json,csv
from scipy.optimize import root
from scipy.spatial.transform import Rotation as R
d=json.loads((OUT/'study.json').read_text())
D=d['best']['D']
def check_corner(c,z,travel,export=False):
    p={k:np.array(v) for k,v in corners[c].items()}
    unit=old.unit;B=p['ball'];U=p['upper']
    axis=unit(U-B)
    def pose(q):
        rl=R.from_rotvec(q[0]*unit(p['rear']-p['front']))
        ru=R.from_rotvec(q[1]*unit(p['upperRear']-p['upperFront']))
        def l(x):return rl.apply(x-p['front'])+p['front']
        def u(x):return ru.apply(x-p['upperFront'])+p['upperFront']
        vec=u(U)-l(B);n=unit(vec);k=np.cross(axis,n)
        swivel=R.from_rotvec(q[2]*n)*R.from_quat(np.r_[k,1+axis@n])
        def hub(x):return swivel.apply(x-B)+l(B)
        r=p['rack']+[0,travel,0]
        errors=[np.linalg.norm(vec)-np.linalg.norm(U-B),np.linalg.norm(hub(p['tie'])-r)-np.linalg.norm(p['tie']-p['rack']),hub(p['wheel'])[2]-p['wheel'][2]-z]
        return errors,u,l,swivel
    sol=root(lambda q:pose(q)[0],[0.,0.,0.])
    errors,upper,lower,rotation=pose(sol.x)
    assert max(np.abs(errors))<1e-5
    spring=lower(p['spring']);v=p['tower']-spring;ax=unit(v)
    if export:
        return dict(spring=spring.tolist(),tower=p['tower'].tolist(),points={k:upper(P[c+'Upper arm'+k]).tolist() for k in ['upperFront','fore','upper','aft','upperRear']})
    # Minimum gap to the 98 mm coil cylinder, capped at both ends.
    def gap(i,a,b):
        pts=np.linspace(upper(P[a]),upper(P[b]),801)-spring
        h=pts@ax;rr=np.linalg.norm(pts-np.outer(h,ax),axis=1)
        return float(np.hypot(np.maximum(rr-49,0),np.maximum(0,np.maximum(102-h,h-np.linalg.norm(v)+68))).min()-D[i]/2-np.linalg.norm(P[a]-P[b])/1600)
    val=min(gap(i,a,b) for i,(a,b,g) in enumerate(edges) if parts[a]==c+'Upper arm')
    direction=rotation.apply([1.,0.,0.])
    return [c,z,travel,round(float(np.degrees(np.arctan2(direction[1],direction[0]))),3),round(float(np.linalg.norm(v)),2),round(val,3)]
data=[check_corner(c,dz,rack) for c in corners for dz in range(-40,41,5) for rack in ([0,15,-15,30,-30] if c[0]=='F' else [0])]
with (OUT/'motion.csv').open('w',newline='') as f:
    w=csv.writer(f);w.writerow(['corner','wheel stroke mm','rack travel mm','wheel heading deg','eye distance mm','nominal upper arm to spring lower gap bound mm']);w.writerows(data)
print(len(data),min(data,key=lambda d:d[-1]),max(data,key=lambda d:d[-1]),data[40],sum(d[-1]<0 for d in data))
poses=[check_corner('FL',float(z),-15,True) for z in np.linspace(0,-40,32)]
(TEMP/'poses.json').write_text(json.dumps(poses))

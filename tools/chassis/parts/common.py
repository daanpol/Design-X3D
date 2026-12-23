"""One force convention for the vehicle and all cut models. N, mm, MPa."""
import os
for k in ('OMP_NUM_THREADS','MKL_NUM_THREADS','OPENBLAS_NUM_THREADS'):os.environ[k]='1'
from pathlib import Path
import sys, json, csv, time, math, hashlib
import numpy as np
from scipy import sparse
from scipy.sparse.linalg import splu
from datetime import datetime
ROOT=Path(__file__).resolve().parents[3]
sys.path.insert(0,str(ROOT/'tools/chassis'))
import study as st
OUT=ROOT/'docs/chassis/parts';TEMP=ROOT/'.work/chassis/parts'
OUT.mkdir(exist_ok=True,parents=True);TEMP.mkdir(exist_ok=True,parents=True)
source=(OUT.parent/'study.json').read_bytes()
d=json.loads(source);best=d['best'];names=d['cases'];edges=d['edges'];keys=list(d['nodes'])
assert [list(x) for x in st.edges]==edges and keys==st.keys and np.allclose(st.F,d['loads'])
P=st.P;index=st.index;parts=st.parts;xyz=st.xyz;F=st.F;T=st.T
active=[i for i,v in enumerate(best['D']) if v>0]
incident={k:[] for k in keys}
for i in active:
    for side,k in enumerate(edges[i][:2]):incident[k].append((i,side))
boss={k:max(best['D'][i]*.58 for i,_ in inc) for k,inc in incident.items()}
def profile(i):
    a,b,_=edges[i];r=best['D'][i]/2;h=st.L[i];neck=min(r*2.85,h*.43)
    l,u=[min(r*1.6,boss[k]*.95) for k in [a,b]]
    return np.array([(0,l),(.23*neck,l*.98),(.59*neck,.72*r+.28*l),(neck,r),(h-neck,r),(h-.59*neck,.72*r+.28*u),(h-.23*neck,u*.98),(h,u)])
def dump(path,data):
    path.write_text(json.dumps(data,allow_nan=False,separators=(',',':'),default=lambda x:x.tolist()),encoding='utf-8')
def table(path,rows):
    with path.open('w',newline='',encoding='utf-8') as f:
        w=csv.DictWriter(f,list(rows[0]));w.writeheader();w.writerows(rows)
def stamp(msg):
    s=datetime.now().astimezone().isoformat(timespec='seconds')
    print(s,msg,flush=True)
    with (TEMP/'run.log').open('a') as f:f.write(s+' '+msg+'\n')
def recover():
    # Use the final selected wall schedule, including the post-search arm correction.
    s=st.solve(best['spec'],True,True)
    np.testing.assert_allclose(s['stressCases'],best['stressCases'],atol=1.e-6)
    u=np.array(s['displacements']).reshape(-1,len(names))
    D,t,E,rho,nu,A,I=st.props(best['spec'])
    phi=48*(1+nu)*I/(np.maximum(A,1)*st.L**2)
    ka,kj,kb=[x[0] for x in st.forms]
    k=ka*(E*A)[:,None,None]+kj*(E*I/(1+nu))[:,None,None]+(kb+st.extra*phi[:,None,None])*(E*I/(1+phi))[:,None,None]
    q=k@(T@u[st.dof]);glob=(T.transpose(0,2,1)@q).reshape(len(edges),2,6,-1)
    q=q.reshape(len(edges),2,6,-1)
    for k,inc in incident.items():
        np.testing.assert_allclose(sum(glob[i,j] for i,j in inc),F[:,index[k]].T,atol=3e-4)
    for i in active:
        a,b=q[i]
        assert abs(a[:3]+b[:3]).max()<1e-5
        assert abs(a[3:]+b[3:]+np.cross([st.L[i],0,0],b[:3].T).T).max()<1e-4
    return q,glob
def material(E,nu):
    mu=E/(2*(1+nu));la=E*nu/((1+nu)*(1-2*nu));D=np.eye(6)*mu
    D[:3,:3]=np.eye(3)*2*mu+la
    return D
def strain(grad):
    n,c,_=grad.shape;B=np.zeros((n,6,c*3))
    for k in range(3):
        j=(k+1)%3
        B[:,k,k::3]=grad[:,:,k]
        B[:,3+k,k::3]=grad[:,:,j]
        B[:,3+k,j::3]=grad[:,:,k]
    return B
def mises(s):
    x,y,z,a,b,c=s.transpose(1,0,2)
    return np.sqrt(.5*((x-y)**2+(y-z)**2+(z-x)**2)+3*(a*a+b*b+c*c))
def assemble(elems,k,N):
    ix=(elems[:,:,None]*3+np.arange(3)).reshape(len(elems),-1)
    rr,cc=np.broadcast_arrays(ix[:,:,None],ix[:,None,:])
    return sparse.coo_matrix((k.ravel(),(rr.ravel(),cc.ravel())),shape=(3*N,3*N)).tocsc(),ix
def rigid(x):
    G=np.zeros((len(x),3,6));G[:,:,:3]=np.eye(3)
    for j in range(3):G[:,:,3+j]=np.cross(np.eye(3)[j],x)
    return G.reshape(-1,6)
def h8_B(coord,p):
    loc=np.array([[a,b,c] for a in [-1,1] for b in [-1,1] for c in [-1,1]])
    deriv=np.array([loc[:,i]*np.prod(1+np.delete(loc*p,i,axis=1),axis=1)/8 for i in range(3)]).T
    J=coord.transpose(0,2,1)@deriv
    det=np.linalg.det(J)
    assert np.min(det)>1e-12
    return strain(deriv@np.linalg.inv(J)),det
def h8_stiff(coord,mat):
    k=0
    for p in np.ndindex(2,2,2):
        B,det=h8_B(coord,(np.array(p)*2-1)/np.sqrt(3))
        k=k+(B.transpose(0,2,1)@mat@B)*det[:,None,None]
    return k
if __name__=='__main__':
    q,glob=recover()
    print(len(active),len(incident),len(names),np.max(abs(q[:,1,:3])))

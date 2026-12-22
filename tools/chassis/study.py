"""Direct stiffness 3D Timoshenko frame, circular section families.
One reference node per balanced free body only removes rigid motion.
"""
from model import *
import json, time, csv
from scipy.sparse import coo_matrix
from scipy.sparse.linalg import splu
groups=list(dict.fromkeys(e[2] for e in edges))
gi=np.array([groups.index(e[2]) for e in edges])
ij=np.array([[index[a],index[b]] for a,b,g in edges])
L=np.linalg.norm(xyz[ij[:,1]]-xyz[ij[:,0]],axis=1)
dof=(6*ij[:,:,None]+np.arange(6)).reshape(-1,12)
dofN=6*len(P)
allparts=list(dict.fromkeys(parts.values()))
fixed=[index[next(k for k in keys if parts[k]==part)] for part in allparts]
free=np.setdiff1d(np.arange(dofN),(np.array(fixed)[:,None]*6+np.arange(6)).ravel())
rows,cols=np.broadcast_arrays(dof[:,:,None],dof[:,None,:])
m=len(edges)
T=np.zeros((m,12,12))
for i,(a,b,g) in enumerate(edges):
    x=(P[b]-P[a])/L[i];z=np.eye(3)[np.argmin(np.abs(x))]
    y=old.unit(np.cross(z,x));T[i]=np.kron(np.eye(4),[x,y,np.cross(x,y)])
def form(kind):
    K=np.zeros_like(T)
    if kind<2:
        i=3*kind
        for a,b in ((i,i+6),(i+6,i)):
            K[:,a,a]=1/L;K[:,a,b]=-1/L
    else:
        for i,j,s in ((1,5,1),(2,4,-1)):
            for a,b,c,d,q in [(i,j,i+6,j+6,s),(i+6,j+6,i,j,-s)]:
                K[:,a,a]=12/L**3;K[:,a,c]=-12/L**3
                K[:,a,b]=K[:,b,a]=K[:,a,d]=K[:,d,a]=q*6/L**2
                K[:,b,b]=4/L;K[:,b,d]=2/L
    return K,T.transpose(0,2,1)@K@T
forms=[form(i) for i in range(3)]
A,B,C=[f[1] for f in forms]
extra=np.zeros_like(C)
for i in [4,5]:
    extra[:,i,i]=extra[:,i+6,i+6]=1/L
    extra[:,i+6,i]=extra[:,i,i+6]=-1/L
X=T.transpose(0,2,1)@extra@T
aparts=[np.array([index[k] for k in keys if parts[k]==p]) for p in allparts]
def project(ii):
    origin=xyz[ii].mean(0)
    mat=np.vstack([np.column_stack([np.eye(3),np.cross(np.eye(3),p-origin).T]) for p in xyz[ii]])
    return mat,np.linalg.pinv(mat)
proj=[project(ii) for ii in aparts]
def props(spec):
    D,t,E,rho,nu=np.array([spec[g] for g in groups])[gi].T
    area=np.pi*t*(D-t);I=np.pi*(D**4-(D-2*t)**4)/64
    return D,t,E,rho,nu,area,I
def solve(spec,detail=False,store=False):
    D,t,E,rho,nu,area,I=props(spec)
    ae=area*E;ei=E*I;gj=ei/(1+nu)
    phi=48*(1+nu)*I/(np.maximum(area,1)*L**2)
    def mix(a,b,c,x):
        return a*ae[:,None,None]+b*gj[:,None,None]+(c+x*phi[:,None,None])*(ei/(1+phi))[:,None,None]
    kg=mix(A,B,C,X)
    full=coo_matrix((kg.ravel(),(rows.ravel(),cols.ravel())),shape=(dofN,dofN)).tocsc()
    reduced=full[free][:,free]
    u=np.zeros((dofN,len(names)))
    u[free]=splu(reduced).solve(F.reshape(len(names),-1).T[free])
    if detail:assert np.abs(full@u-F.reshape(len(names),-1).T).max()<2e-4
    q=(mix(*[k for k,_ in forms],extra)@(T@u[dof])).reshape(m,2,6,-1)
    r=np.divide(D/2,I,out=np.zeros_like(D),where=I>0)
    normal=np.abs(q[:,:,0,:])/np.maximum(area,1)[:,None,None]+np.linalg.norm(q[:,:,4:,:],axis=2)*r[:,None,None]
    # Conservative combined shear screen, torsion plus twice the mean transverse shear.
    shear=np.abs(q[:,:,3,:])*r[:,None,None]*.5+2*np.linalg.norm(q[:,:,1:3,:],axis=2)/np.maximum(area,1)[:,None,None]
    v=np.sqrt(normal**2+3*shear**2).max(1)
    buck=np.maximum(q[:,0,0],0).max(1)*L**2/(np.pi**2*np.maximum(ei,1))
    w=u.reshape(len(P),6,-1)
    def ang(a,span):return (w[index[a+'Ltower'],2]-w[index[a+'Rtower'],2])/span
    kt=1000/abs(np.rad2deg((ang('F',930)-ang('R',948))[-1]))
    mass=L*area*rho*1e-6 # mm^3 times g/cm^3
    disps=[]
    for ii,(mat,inv) in zip(aparts,proj):
        p=w[ii,:3].reshape(-1,len(names))
        disps.append(np.linalg.norm((p-mat@(inv@p)).reshape(-1,3,len(names)),axis=1).max(0))
    util=v/np.where(E>1e5,225.,105.)[:,None]
    res=dict(mass=float(sum(mass)),kt=float(kt),stressMax=float(v.max()),util=float(util.max()),buck=float(buck.max()),
             frameMotion=float(max(disps[0][:-1])),cornerMotion=float(np.max(disps[1:])))
    if detail:
        res.update(D=D.tolist(),wall=t.tolist(),stress=v.max(1).tolist(),stressCases=v.tolist(),
                   memberKg=mass.tolist(),motion=np.array(disps).tolist(),spec=spec,
                   groupKg={g:float(sum(mass[gi==i])) for i,g in enumerate(groups)},
                   caseMax=v.max(0).tolist(),caseUtil=util.max(0).tolist(),
                   utilization=util.max(1).tolist(),governing=[edges[int(i)] for i in np.argmax(util,axis=0)])
    if store:res.update(displacements=w.tolist())
    return res
def steel(D,t):return [D,t,205000,7.85,.30]
def inox(D,t):return [D,t,195000,7.75,.29]
def al(D,t):return [D,t,69000,2.67,.33]
heavy=['Rocker','Cradle','Lower rails','Tower legs','Main hoop','Bulkheads','Keel']
mid=['Upper rails','Cabin ribs','End beams','Corner webs','Tower stays','Upright','F lower','R lower']
base={g:steel(45,2) if g in heavy else steel(38,2) if g in mid else steel(32,1.8) for g in groups}
candidate={g:al(72,3) if g in heavy else al(57,3) if g in mid else al(48,2.5) for g in groups}
candidate['Upright']=inox(46,3)
if __name__=='__main__':
    for s in (base,candidate):
        print(solve(s))
        r=solve(s,True)
        for g in groups:
            print(g,round(r['groupKg'][g],1),round(max(np.array(r['stress'])[gi==groups.index(g)]),1))

"""One standardized inertial fixture per evaluated non-frame Blender object.
Star solids use linear tetrahedra. Curved and ring-like geometry uses a triangular
Mindlin skin with independent rotations and a weak drilling constraint.
This is a geometry response test, never a service rating for purchased hardware.
"""
from common import *
from concurrent.futures import ProcessPoolExecutor
from scipy.spatial import cKDTree
scene=json.loads((TEMP/'scene.json').read_text())['objects']
by_id={o['id']:o for o in scene}
def identify():
    # Match the exact node despite coincident hinges on different free bodies.
    ordered=list(dict.fromkeys(k for i in active for k in edges[i][:2]))
    bosses=[r for r in scene if r['name'].split('.')[0]=='Boss' and r['group']!='Cabin']
    assert len(bosses)==len(ordered)
    for k,obj in zip(ordered,bosses):
        assert np.linalg.norm(np.array(obj['center'])-P[k])<.01
        obj['joint']=k
    assert {obj['member'] for obj in scene if obj['member'] is not None}==set(active)
    return [r for r in scene if r['member'] is None and not r.get('joint')]
objects=identify()
def geom(r):
    with np.load(TEMP/(r['id']+'.npz')) as file:
        p=file['v'];f=file['f']
    # Weld split cap vertices at 0.0001 mm. Drop zero-area facets.
    pp,idx,inv=np.unique(p.round(4),axis=0,return_inverse=True,return_index=True)
    p=p[idx];f=inv.reshape(-1)[f]
    x=p[f];cr=np.cross(x[:,1]-x[:,0],x[:,2]-x[:,0])
    f=f[np.linalg.norm(cr,axis=1)>1.e-7]
    used,f2=np.unique(f.ravel(),return_inverse=True)
    p=p[used];f=f2.reshape(-1,3)
    return p,f
def classify(r):
    look=r['appearance']
    if 'spring' in r['name']:return ('Spring steel proxy',205000.,.30,7.85)
    if 'caliper' in r['name']:return ('Aluminium proxy',69000.,.33,2.67)
    if look in ('Tyre','Tyre shoulder','Cabin trim','Leather'):return ('Soft linear proxy',30.,.4,1.1)
    if look in ('LED','Windscreen','Tail','Marker'):return ('Polymer proxy',2300.,.37,1.2)
    if look in ('Machined edges','17-4 PH | gunmetal') or r['group'].startswith(('Suspension','Rack')):return ('Steel proxy',195000.,.29,7.75)
    return ('Aluminium proxy',69000.,.33,2.67)
def normal(p,f):
    pp=p[f];x=pp[:,1]-pp[:,0];y=pp[:,2]-pp[:,0];n=np.cross(x,y);area=np.linalg.norm(n,axis=1)
    return n/area[:,None],area*.5
def star(p,f):
    n,A=normal(p,f)
    edge=np.sort(np.vstack([f[:,[0,1]],f[:,[1,2]],f[:,[2,0]]]),axis=1)
    _,counts=np.unique(edge,axis=0,return_counts=True)
    dist=np.einsum('ij,ij->i',p[f[:,0]]-p.mean(0),n)
    return np.all(counts==2) and (np.all(dist>1.e-5) or np.all(dist< -1.e-5))
def tetra(p,f,E,nu):
    P=np.vstack((p,p.mean(0)));tet=np.column_stack([f,np.full(len(f),len(p),int)])
    x=np.concatenate([np.ones((len(tet),4,1)),P[tet]],axis=2)
    vol=abs(np.linalg.det(x))/6
    B=strain(np.linalg.inv(x)[:,1:,:].transpose(0,2,1))
    D=material(E,nu);db=D@B
    K,ids=assemble(tet,(B.transpose(0,2,1)@db)*vol[:,None,None],len(P))
    weight=np.bincount(tet.ravel(),np.repeat(vol/4,4),minlength=len(P))
    return P,K,weight,3
def shell(p,f,E,nu,h):
    n,A=normal(p,f);x=p[f[:,1]]-p[f[:,0]]
    x/=np.linalg.norm(x,axis=1)[:,None];y=np.cross(n,x)
    axes=np.stack([x,y,n],axis=1)
    uv=(p[f]-p[f[:,:1]])@axes[:,:2].transpose(0,2,1)
    grad=np.linalg.inv(np.concatenate([np.ones((len(f),3,1)),uv],axis=-1))[:,1:]
    mx,my=grad[:,0],grad[:,1]
    # [u,v,w,rx,ry,rz] per vertex in facet axes. Membrane, bending, shear, drill.
    B=np.zeros((len(f),9,18))
    B[:,0,0::6]=mx;B[:,1,1::6]=my;B[:,2,0::6]=my;B[:,2,1::6]=mx
    B[:,3,4::6]=mx;B[:,4,3::6]=-my;B[:,5,4::6]=my;B[:,5,3::6]=-mx
    B[:,6,2::6]=mx;B[:,6,4::6]=1/3;B[:,7,2::6]=my;B[:,7,3::6]=-1/3
    B[:,8,5::6]=1/3;B[:,8,1::6]=-.5*mx;B[:,8,0::6]=.5*my
    B=np.einsum('frqi,fij->frqj',B.reshape(len(f),9,6,3),axes).reshape(len(f),9,18)
    C=E/(1-nu**2)*np.array([[1.,nu,0],[nu,1.,0],[0,0,(1-nu)/2]])
    mu=E/(2*(1+nu))
    D=sparse.block_diag([h*C,h**3/12*C,np.diag([5/6,5/6,.001])*h*mu]).toarray()
    K=(B.transpose(0,2,1)@D@B)*A[:,None,None]
    ix=(f[:,:,None]*6+np.arange(6)).reshape(-1,18)
    a,b=np.broadcast_arrays(ix[:,:,None],ix[:,None,:])
    S=sparse.coo_matrix((K.ravel(),(a.ravel(),b.ravel())),shape=(6*len(p),)*2).tocsc()
    weight=np.bincount(f.ravel(),np.repeat(A*h/3,3),minlength=len(p))
    return p,S,weight,6
def run(key):
    r=by_id[key]
    p,f=geom(r);mat,E,nu,rho=classify(r)
    anchor=p.mean(0)
    # A repeatable fixture on the negative end of the longest world-aligned span.
    axis=np.ptp(p,axis=0).argmax()
    low=np.min(p[:,axis]);band=np.ptp(p,axis=0)[axis]*.09
    fixed=p[:,axis]<=low+band
    if sum(fixed)<3:fixed[np.argsort(p[:,axis])[:3]]=True
    if sum(fixed)==len(p):raise ValueError(key)
    h=0.
    if star(p,f):
        pl,K,w,n=tetra(p,f,E,nu);fixed=np.r_[fixed,False]
    else:
        h=float(np.clip(min(np.ptp(p,axis=0))*.06,.15,1.5))
        pl,K,w,n=shell(p,f,E,nu,h)
    dofs=np.flatnonzero(~np.repeat(fixed,n))
    force=np.zeros((len(pl),n,3));force[:,:3]=np.eye(3)*w[:,None,None]*rho*9.80665e-6
    a=force.reshape(-1,3);u=np.zeros_like(a)
    A=K[dofs,:][:,dofs].tocsc()
    inv=splu(A,permc_spec='COLAMD')
    u[dofs]=inv.solve(a[dofs])
    reaction=(K@u-a).reshape(-1,n,3)[fixed,:3].sum(0)
    balance=np.linalg.norm(reaction+np.eye(3)*w.sum()*rho*9.80665e-6)/np.linalg.norm(reaction)
    U=u.reshape(-1,n,3)[:,:3]
    umag=np.linalg.norm(U,axis=1)
    resp=umag.max(0)
    np.savez_compressed(TEMP/(key+'-output.npz'),p=p.astype('f'),f=f.astype('i'),mag=umag[:len(p)].astype('f'),fixed=fixed[:len(p)])
    # Three independent unit-acceleration load vectors. Scale only for linear response.
    if not np.all(np.isfinite(resp)) or abs(balance)>.01:raise ValueError((key,balance,resp))
    return dict(id=key,method='Tet4' if n==3 else 'Mindlin',fixture='XYZ'[axis]+'-',material=mat,E=E,nu=nu,density=rho,
                thickness=h,facets=len(f),dofs=len(dofs),fixed=int(sum(fixed)),disp=resp.tolist(),residual=balance)
def safe(key):
    try:return run(key)
    except Exception as e:return dict(id=key,error=str(e))
if __name__=='__main__':
    stamp('Started individual inertial fixtures')
    dump(TEMP/'registry.json',scene)
    subset=[r['id'] for r in objects]
    if len(sys.argv)>1:subset=sys.argv[1:]
    with ProcessPoolExecutor(max_workers=4) as pool:
        out=[]
        for row in pool.map(safe,subset,chunksize=4):
            out.append(row)
            if 'error' in row:print(row,flush=True)
            if len(out)%100==0:print(len(out),flush=True)
        if len(sys.argv)==1:dump(TEMP/'fixtures.json',out)
        print(len(out),sum('error' in row for row in out),flush=True)
    stamp('Finished fixture batch')

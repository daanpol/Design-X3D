"""Solid annular submodels with flared ends, rigid end planes and full Gauss integration."""
from common import *
from concurrent.futures import ProcessPoolExecutor
q,global_q=recover()
def make(section,wall,ncirc,nrad,target):
    # Axial grid passes through every Blender shoulder. Wall is radial, constant.
    xv=np.concatenate([np.linspace(a,b,max(2,math.ceil((b-a)/target)),endpoint=False) for a,b in zip(section[:-1,0],section[1:,0])]+[section[-1:,0]])
    r=np.interp(xv,section[:,0],section[:,1])
    frac=np.linspace(-wall,0,nrad+1)
    theta=np.arange(ncirc)*2*np.pi/ncirc
    x,walloff,ang=np.meshgrid(xv,frac,theta,indexing='ij')
    rad=r[:,None,None]+walloff
    nodes=np.stack([x,rad*np.cos(ang),rad*np.sin(ang)],axis=-1).reshape(-1,3)
    ix=np.arange(len(nodes)).reshape(x.shape)
    cells=np.stack([np.roll(ix,-c,axis=2)[a:a+len(xv)-1,b:b+nrad].ravel() for a,b,c in np.ndindex(2,2,2)],axis=1)
    return nodes,cells,xv
def solve_tube(section,wall,mat,load,want,mesh):
    n,nr,target=mesh
    p,cell,xv=make(section,wall,n,nr,target)
    D=material(*mat);s=n*(nr+1);N=len(p)
    # Rotate first angular sector for all other sectors, preserving physical DOFs.
    R=np.array([[[1,0,0],[0,np.cos(t),-np.sin(t)],[0,np.sin(t),np.cos(t)]] for t in np.arange(n)*2*np.pi/n])
    Q=np.array([np.kron(np.eye(8),r) for r in R])
    local=h8_stiff(p[cell[::n]],D)
    k=(Q[None]@local[:,None]@Q.transpose(0,2,1)[None]).reshape(-1,24,24)
    K,ids=assemble(cell,k,N)
    mid=3*(N-2*s);end=rigid(p[-s:]-[section[-1,0],0,0])
    H=sparse.block_diag((sparse.identity(mid),sparse.csr_matrix(end)),format='csc')
    A=H.T@K[3*s:,3*s:]@H
    rhs=np.zeros((mid+6,len(load.T)));rhs[-6:]=load
    u0=splu(A.tocsc(),permc_spec='NATURAL').solve(rhs)
    u=np.zeros((3*N,len(load.T)));u[3*s:]=H@u0
    reaction=rigid(p[:s]).T@(K[:3*s]@u)
    err=np.max(abs(reaction-want)/np.maximum(1,np.max(abs(want),axis=0)))
    assert err<1e-5,err
    # Maximum Gauss-point von Mises, no extrapolated or smoothed nodal maxima.
    ue=u[ids];peak=np.zeros((len(cell),len(load.T)))
    for pt in np.ndindex(2,2,2):
        B,_=h8_B(p[cell],(np.array(pt)*2-1)/np.sqrt(3))
        peak=np.maximum(peak,mises(D@(B@ue)))
    cube=peak.reshape(len(xv)-1,nr,n,-1)
    band=cube.max(1);govern=int(np.argmax(peak.max(0)))
    flat=np.unravel_index(peak[:,govern].argmax(),(len(xv)-1,nr,n))
    # Also show a gauge excluding the first/last 10% of the member length.
    gate=((xv[1:]+xv[:-1])*.5/section[-1,0]);use=(gate>.10)&(gate<.90)
    return dict(cells=len(cell),nodes=N,max=peak.max(0),inside=band[use].max((0,1)),
        tip=np.linalg.norm(u0[-6:-3],axis=0),energy=.5*(u0[-6:]*load).sum(0),balance=err,
        station=float(gate[flat[0]]),map=band,stations=gate)
def run(i):
    path=TEMP/('M%03d.json'%i)
    if path.exists() and '--fresh' not in sys.argv:return
    g=edges[i][-1];D,w,E,rho,nu=best['spec'][g];section=profile(i)
    results=[]
    for nc,nr,dx in [(16,2,D*.47),(24,3,D*.29)]:
        results.append(solve_tube(section,w,(E,nu),q[i,1],q[i,0],(nc,nr,dx)))
    coarse,fine=results
    # Save the full angular/axial peak envelope for inspection and all individual case maxima.
    j=int(np.argmax(fine['max']))
    raw=fine.pop('map')
    np.savez_compressed(TEMP/('field-%03d.npz'%i),raw=raw.astype('f'))
    if path.exists():
        previous=json.loads(path.read_text());np.testing.assert_allclose(fine['max'],previous['max'],rtol=.0001,atol=.0001)
    scale=max(float(raw.max()),1e-10)
    fine.update(id=i,coarse=coarse['max'],coarseCells=coarse['cells'],coarseInside=coarse['inside'],
        coarseTip=coarse['tip'],end=q[i],stage=j,scale=scale,profile=section,
        envelope=np.rint(raw.max(2)/scale*255).astype('uint8'),criticalMap=np.rint(raw[:,:,j]/scale*255).astype('uint8'))
    dump(path,fine)
if __name__=='__main__':
    todo=[int(x) for x in sys.argv[1:] if x.isdigit()] or active
    stamp('Started annular solids '+str(len(todo)))
    if len(todo)<5:
        for i in todo:
            run(i);r=json.loads((TEMP/('M%03d.json'%i)).read_text());print(i,r['cells'],max(r['max']),max(r['inside']),max(r['coarse']),r['balance'])
    else:
        with ProcessPoolExecutor(max_workers=6) as pool:
            for n,_ in enumerate(pool.map(run,todo)):
                if n%25==0:print(n+1,flush=True)
    stamp('Finished annular solids')

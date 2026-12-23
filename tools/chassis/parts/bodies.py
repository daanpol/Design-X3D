"""One continuous voxel solid for each wishbone and upright. Re-evaluate the loads
at their actual hardpoint centres using balanced, smooth interface load patches.
"""
from common import *
import ngsolve as ng
from scipy import ndimage,linalg
from concurrent.futures import ProcessPoolExecutor
ng.SetNumThreads(1)
bodies=st.allparts[1:]
def shape(body,pitch,offset):
    kk=[k for k in keys if parts[k]==body];ids=[i for i in active if parts[edges[i][0]]==body]
    pts=np.array([P[k] for k in kk]);pad=max(boss[k] for k in kk)+3*pitch
    start=pts.min(0)-pad+pitch*offset
    shape=np.ceil((pts.max(0)+pad-start)/pitch).astype(int)
    # Radial hollow profiles. The corresponding solid spherical cores fill the intersections.
    occ=np.zeros(shape,bool)
    for k in kk+ids:
        if isinstance(k,str):
            a=b=P[k];r=boss[k]
        else:
            a,b=[P[t] for t in edges[k][:2]];r=profile(k)[:,1].max()
        lo=np.maximum(0,np.floor((np.minimum(a,b)-r-start)/pitch).astype(int))
        hi=np.minimum(shape,np.ceil((np.maximum(a,b)+r-start)/pitch).astype(int)+1)
        sl=tuple(slice(x,y) for x,y in zip(lo,hi))
        ranges=np.ogrid[sl]
        x=[v*pitch+v0-c for v,v0,c in zip(ranges,start,a)]
        dist2=sum(v*v for v in x)
        if isinstance(k,str):inside=dist2<=r*r
        else:
            ax=(b-a)/st.L[k]
            pos=sum(u*v for u,v in zip(x,ax));rp=np.sqrt(np.maximum(0,dist2-pos*pos))
            rr=np.interp(pos,*profile(k).T)
            inside=(rp>=rr-best['wall'][k])&(rp<=rr)&(pos>=0)&(pos<=st.L[k])
        occ[sl]|=inside
    label,count=ndimage.label(occ)
    if count!=1:raise ValueError((body,pitch,count))
    ii=np.argwhere(occ);cc=start+ii*pitch
    nodeid=np.zeros(np.array(occ.shape)+1,dtype=np.int32)
    offsets=np.array(list(np.ndindex(2,2,2)))
    for off in offsets:nodeid[tuple((ii+off).T)]=1
    nodes=np.argwhere(nodeid)
    nodeid[tuple(nodes.T)]=np.arange(len(nodes))
    cell=np.array([nodeid[tuple((ii+off).T)] for off in offsets]).T
    return kk,ids,start+(nodes-.5)*pitch,cell,cc
def run(task):
    body,pitch,offset=task
    label=body.replace(' ','-')+'-'+str(pitch)+'-'+str(offset)
    file=TEMP/(label+'.json')
    if file.exists() and '--fresh' not in sys.argv:return
    kk,memberids,p,cell,cc=shape(body,pitch,offset)
    E,rho,nu=best['spec'][edges[memberids[0]][2]][2:]
    mat=material(E,nu);kel=h8_stiff(p[cell[:1]],mat)
    groups=[]
    for i in range(0,len(cell),6000):
        c=cell[i:i+6000]
        block,_=assemble(c,np.broadcast_to(kel,(len(c),24,24)),len(p))
        groups.append(block)
    K=sum(groups);del groups,block
    print('Mesh',label,len(p),len(cell),flush=True)
    # Independent reference, no point force or clamped bushing used as a reaction.
    G=rigid(p-p.mean(0));G[:,3:]/=np.ptp(p,axis=0).max()
    # Find well separated displacement components to remove only rigid motion.
    pool=np.unique((np.r_[np.argmin(p,axis=0),np.argmax(p,axis=0)][:,None]*3+np.arange(3)).ravel())
    fixed=pool[linalg.qr(G[pool].T,pivoting=True)[2][:6]]
    assert np.linalg.matrix_rank(G[fixed])==6
    rhs=np.zeros((len(p),3,len(names)))
    surface=np.bincount(cell.ravel(),minlength=len(p))<8
    for k in kk:
        load=F[:,index[k],:].T
        if not np.any(load):continue
        rel=p-P[k];dist=np.linalg.norm(rel,axis=1)
        pick=surface&(dist<1.10*boss[k])
        if pick.sum()<12:pick=surface&(dist<1.48*boss[k])
        if pick.sum()<12:pick=dist<boss[k]*.92
        H=rigid(rel[pick]);weights=np.exp(-2*(dist[pick]/boss[k])**2)
        WH=H*np.repeat(weights,3)[:,None]
        forces=WH@np.linalg.solve(H.T@WH,load)
        assert np.max(abs(H.T@forces-load))<1e-5
        rhs[pick]+=forces.reshape(-1,3,len(names))
    rhs=rhs.reshape(-1,len(names))
    assert np.max(abs(G.T@rhs))<2e-5
    free=np.delete(np.arange(3*len(p)),fixed)
    A=K[free,:][:,free].tocoo();A.eliminate_zeros()
    ngmat=ng.la.SparseMatrixdouble.CreateFromCOO(A.row.astype('i'),A.col.astype('i'),A.data,len(free),len(free))
    inv=ngmat.Inverse(inverse='sparsecholesky');v=ngmat.CreateColVector()
    U=np.zeros_like(rhs)
    for j in range(len(names)):
        v.FV().NumPy()[:]=rhs[free,j]
        w=(inv*v).Evaluate()
        U[free,j]=w.FV().NumPy()
    err=float(np.abs(K@U-rhs).max())
    assert err<1e-3,err
    U-=G@np.linalg.solve(G.T@G,G.T@U)
    DB=mat@h8_B(p[cell[:1]],np.zeros(3))[0][0]
    vm=np.empty((len(cell),len(names)))
    for i in range(0,len(cell),4000):
        ele=cell[i:i+4000];ix=(ele[:,:,None]*3+np.arange(3)).reshape(len(ele),-1)
        vm[i:i+len(ele)]=mises(DB@U[ix])
    peak=vm.max(0);j=int(peak.argmax());m=vm[:,j]
    result=dict(body=body,pitch=pitch,shift=offset,cells=len(cell),nodes=len(p),meshKg=len(cell)*pitch**3*rho*1e-6,
        max=peak,p99=np.quantile(vm,.99,axis=0),disp=np.linalg.norm(U.reshape(len(p),3,-1),axis=1).max(0),
        case=names[j],hotspot=cc[m.argmax()],residual=err,energy=.5*(U*rhs).sum(0))
    shell=(np.bincount(cell.ravel(),minlength=len(p))[cell]<8).any(1)
    np.savez_compressed(TEMP/(label+'.npz'),points=cc[shell].astype('f'),vm=vm[shell].astype('f'))
    dump(file,result)
    return (body,pitch,len(cell),round(float(peak.max()),2),round(float(result['p99'].max()),2))
def tasks():
    for body in bodies:
        t=best['wall'][next(i for i in active if parts[edges[i][0]]==body)]
        for pitch,offset in [(round(.86*t,2) if t<=4 else 4.,0.),(round(min(3.,.78*t),2),.37)]:
            yield body,pitch,offset
if __name__=='__main__':
    runs=list(tasks());stamp('Started whole-part solids')
    if '--upper' in sys.argv:runs=[(b,2.2,.19) for b in bodies if b.endswith('Upper arm')]
    if '--regrid' in sys.argv:runs=[x for x in runs if x[1] in (3.44,2.58)]
    if '--one' in sys.argv:print(run(runs[0]),flush=True)
    else:
        with ProcessPoolExecutor(max_workers=6) as pool:
            for r in pool.map(run,runs):print(r,flush=True)
    stamp('Completed whole-part solves')

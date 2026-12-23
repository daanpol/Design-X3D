"""Road-load submodels with explicitly assumed metal sections and restraints."""
from common import *
from scipy import ndimage
import ngsolve as ng
ng.SetNumThreads(1)
ids=list(st.corners)
road=np.array([[event[c]['road'] for c in ids] for event in d['roads']]).transpose(1,2,0)
def patch(p,mask,point,forces):
    x=p[mask]-point
    G=rigid(x)
    f=np.vstack([forces,np.zeros_like(forces)])
    load=G@np.linalg.solve(G.T@G,f)
    np.testing.assert_allclose(G.T@load,f,atol=1.e-6)
    return load.reshape(len(x),3,-1)

def solid(grid,h,mask,fixed,load,mat):
    assert ndimage.label(mask)[1]==1
    ii=np.argwhere(mask)
    start=np.array([v.flat[0] for v in grid])
    cc=start+ii*h
    nodeid=np.zeros(np.array(mask.shape)+1,dtype=np.int32)
    offsets=np.array(list(np.ndindex(2,2,2)))
    for off in offsets:nodeid[tuple((ii+off).T)]=1
    nodes=np.argwhere(nodeid)
    nodeid[tuple(nodes.T)]=np.arange(len(nodes))
    cell=np.array([nodeid[tuple((ii+off).T)] for off in offsets]).T
    p=start+(nodes-.5)*h
    return solve(p,cell,cc,fixed,load,mat)

def solve(p,cell,cc,fixed,load,mat):
    D=material(*mat)
    surf=np.bincount(cell.ravel(),minlength=len(p))<8
    block=h8_stiff(p[cell[:1]],D)
    K=sum(assemble(cell[i:i+5000],np.broadcast_to(block,(len(cell[i:i+5000]),24,24)),len(p))[0] for i in range(0,len(cell),5000))
    fix=fixed(*p.T)&surf
    rhs=load(p,surf).reshape(len(p)*3,-1)
    free=np.flatnonzero(~np.repeat(fix,3))
    assert fix.sum()>3 and np.linalg.norm(rhs.reshape(len(p),3,-1)[fix])==0
    A=K[free,:][:,free].tocoo();A.eliminate_zeros()
    ngmat=ng.la.SparseMatrixdouble.CreateFromCOO(A.row.astype('i'),A.col.astype('i'),A.data,len(free),len(free))
    inv=ngmat.Inverse(inverse='sparsecholesky');v=ngmat.CreateColVector()
    u=np.zeros_like(rhs)
    for j in range(len(rhs.T)):
        v.FV().NumPy()[:]=rhs[free,j]
        w=(inv*v).Evaluate()
        u[free,j]=w.FV().NumPy()
    err=np.abs((K@u-rhs)[free]).max()
    assert err<1.e-5
    DB=D@h8_B(p[cell[:1]],np.zeros(3))[0][0]
    stress=np.empty((len(cell),6,len(rhs.T)))
    for i in range(0,len(cell),4000):
        ix=(cell[i:i+4000,:,None]*3+np.arange(3)).reshape(-1,24)
        stress[i:i+4000]=DB@u[ix]
    shell=surf[cell].any(1)
    def evaluate(amplitude):
        vm=mises(stress@amplitude);disp=u@amplitude
        energy=.5*((rhs@amplitude)*disp).sum(0)
        return dict(cells=len(cell),nodes=len(p),peaks=vm.max(0),p99=np.quantile(vm,.99,axis=0),
            disp=np.linalg.norm(disp.reshape(len(p),3,-1),axis=1).max(0),energy=energy,
            residual=err,points=cc[shell].astype('f'),vm=vm[shell].astype('f')),vm
    return evaluate,cc

def grid(box,h):
    return np.ogrid[tuple(slice(lo+.5*h,hi,h) for lo,hi in box)]

def wheel(h):
    g=grid([(-215,215),(-97,100),(-215,215)],h)
    x,y,z=g;r=np.hypot(x,z);a=np.arctan2(z,x)
    barrel=(r>=191)&(r<=np.where((y>80)|(y< -84),210,202))
    hub=(r<=56)&(r>=14)&(y>=47)&(y<=74)
    stations=[35,67,99,156,200]
    # Two radiating branches per Y spoke based on running.py.
    depth=np.interp(r,stations,[62,67,72,89,91])
    phi=np.interp(r,stations,[0,.025,.064,.16,.18])
    width=np.interp(r,stations,[18,13,9,6,8])
    step=2*np.pi/7
    delta=abs((a-.045*r/200+step/2)%step-step/2)
    spoke=(abs(delta-phi)*r<=width)&(r>=35)&(r<=201)&(abs(y-depth)<=6)
    def load(p,surf):
        x,y,z=p.T
        mask=surf&(z< -176)&(abs(x)<70)&(abs(y)>72)
        f=np.zeros((len(p),3,3))
        f[mask]=patch(p,mask,[0,0,-265],np.eye(3))
        return f
    response,p=solid(g,h,barrel|hub|spoke,lambda x,y,z:(np.hypot(x,z)<54)&(y<47+h),load,(69000,.33))
    x,y,z=p.T;rad=np.hypot(x,z);angle=np.arctan2(z,x)-.045*rad/200
    labels=np.where(rad<56,0,np.where(rad>=191,15,np.floor((angle%(2*np.pi))/(step*.5)).astype(int)+1))
    # spoke bins by nearest of seven roots, then which side of that root.
    sector=np.floor(angle/step+.5).astype(int)
    labels=np.where((rad>=56)&(rad<191),1+2*(sector%7)+((angle-sector*step)>0),labels)
    for c,f in zip(ids,road):
        response_c,vm=response(f*np.array([[1],[1 if c[1]=='L' else -1],[1]]))
        region=['Hub']+['Spoke %d%s'%(i+1,side) for i in range(7) for side in ['a','b']]+['Barrel']
        response_c['regions']={r:vm[labels==i].max(0) for i,r in enumerate(region)}
        yield c+'-Wheel','Wheel',c,'Aluminium proxy','Tyre forces and moments are spread over two lower bead patches. The rear hub face is held. Spoke depth is 12 mm. The split branches share the centre and barrel. No lug contact or tyre compliance.',response_c

def save(key,name,c,alloy,note,r,h):
    p,v=r.pop('points'),r.pop('vm')
    base=TEMP/('gear-'+key)
    if base.with_suffix('.json').exists():
        old=json.loads(base.with_suffix('.json').read_text())
        if old['pitch']>h:
            r.update(previous=old.get('coarse'),coarse=old['peaks'],coarseCells=old['cells'],coarsePitch=old['pitch'])
    r.update(id='G'+key,part=name,corner=c,alloy=alloy,note=note,pitch=h)
    dump(base.with_suffix('.json'),r)
    np.savez_compressed(base.with_suffix('.npz'),points=p,vm=v)
    print(key,h,r['cells'],round(max(r['peaks']),2),round(max(r['disp']),3),flush=True)

if __name__=='__main__':
    stamp('Started road-load solids')
    for h in ([3.] if '--fine' in sys.argv else [5.,3.8,3.]):
        for task in wheel(h):save(*task,h)
    stamp('Finished road-load solids')

"""NGSolve 3-D elasticity on idealized solid spherical hubs with equilibrated socket patches.
Identical normalized geometry and linear isotropic material allow reusing one factorization.
"""
from common import *
from netgen.occ import OCCGeometry,Sphere,Pnt
import ngsolve as ng
ng.SetNumThreads(1)
q,glob=recover()
def patch(p,weight,axis,half,load):
    # A smooth cap, corrected for exact force and moment transfer about hub centre.
    axis=np.array(axis,dtype=float);axis/=np.linalg.norm(axis)
    c=np.cos(half)
    w=weight*(np.maximum(0,(p@axis-c)/(1-c)))**1.5
    i=np.where(w>0)[0];G=rigid(p[i]);WG=G*np.repeat(w[i],3)[:,None]
    assert len(i)>3
    r=WG@np.linalg.solve(G.T@WG,load)
    assert np.max(abs(G.T@r-load))<1e-6
    return i,r.reshape(len(i),3,-1)
def build(h,nu):
    m=ng.Mesh(OCCGeometry(Sphere(Pnt(0,0,0),1)).GenerateMesh(maxh=h))
    p=np.array([v.point for v in m.vertices]);N=len(p)
    tet=m.ngmesh.Elements3D().NumPy()['nodes'].copy()-1
    tri=m.ngmesh.Elements2D().NumPy()['nodes'].copy()-1
    vec=ng.VectorH1(m,order=1)
    u,v=vec.TnT();form=ng.BilinearForm(vec)
    form+=(ng.InnerProduct(ng.Sym(ng.Grad(u)),ng.Sym(ng.Grad(v)))/(1+nu)+nu/((1+nu)*(1-2*nu))*ng.div(u)*ng.div(v))*ng.dx
    form.Assemble()
    rows,cols,values=form.mat.COO()
    K=sparse.coo_matrix((np.array(values),(np.array(rows),np.array(cols))),shape=(3*N,3*N)).tocsc()
    order=np.arange(3*N).reshape(3,N).T.ravel()
    K=K[order,:][:,order]
    G=rigid(p)
    assert np.max(abs(K@G))<1e-10
    # Six gauge constraints only. No fixed hot node.
    M=sparse.bmat([[K,sparse.csc_matrix(G)],[sparse.csc_matrix(G.T),None]],format='csc')
    inv=splu(M,permc_spec='MMD_AT_PLUS_A')
    face=p[tri]
    area=.5*np.linalg.norm(np.cross(face[:,1]-face[:,0],face[:,2]-face[:,0]),axis=1)
    weight=np.bincount(tri.ravel(),np.repeat(area/3,3),minlength=N)
    A=np.concatenate([np.ones((len(tet),4,1)),p[tet]],axis=2)
    B=strain(np.linalg.inv(A)[:,1:,:].transpose(0,2,1))
    ids=(tet[:,:,None]*3+np.arange(3)).reshape(len(tet),-1)
    return p,tet,weight,inv,material(1.,nu)@B,ids,G
def run(k,system,width=.85,outboard=False,save=False):
    p,tet,weights,inv,DB,ids,G=system
    inc=incident[k];rad=boss[k];idx=index[k]
    E=best['spec'][edges[inc[0][0]][2]][2]
    load=np.zeros((len(p),3,len(names)));caps=[]
    for i,side in inc:
        other=edges[i][1-side];ax=P[other]-P[k];ax=ax/np.linalg.norm(ax)
        half=np.clip(np.arcsin(best['D'][i]/(2*rad)),.52,1.08)
        demand=-glob[i,side].copy();demand[3:]/=rad
        j,r=patch(p,weights,ax,half,demand);load[j]+=r
        caps.append(dict(id=i,axis=ax,angle=float(half)))
    ext=F[:,idx].T.copy();ext[3:]/=rad
    # Position an assumed lug opposite the incident branches where the true joint is unknown.
    axis=-np.sum([c['axis'] for c in caps],axis=0)
    if np.linalg.norm(axis)<.1:axis=np.array([0.,0.,1.])
    if np.max(abs(ext))>1.e-8:
        if outboard:axis=np.array([0.,np.sign(P[k][1]),0.])
        j,r=patch(p,weights,axis,width,ext);load[j]+=r
    rhs=load.reshape(-1,len(names))
    sol=inv.solve(np.vstack([rhs,np.zeros((6,len(names)))]));u=sol[:-6]
    assert abs(sol[-6:]).max()<1e-5
    v=mises((DB@u[ids])/(rad**2))
    if save:
        np.savez_compressed(TEMP/('joint-%03d.npz'%idx),coords=(p[tet].mean(1)*rad+P[k]).astype('f'),vm=v.astype('f'))
    peak=v.max(0);disp=np.linalg.norm(u.reshape(-1,3,len(names)),axis=1).max(0)/(E*rad)
    energy=(u*rhs).sum(0)*.5/(E*rad)
    assert np.min(energy)>-1e-6
    pos=p[tet[np.argmax(v.max(1))]].mean(0)
    return dict(name=k,body=parts[k],radius=rad,cells=len(tet),nodes=len(p),max=peak,disp=disp,energy=energy,
                residual=float(np.max(abs(G.T@rhs))),hotspot=pos*rad+P[k],caps=caps,external=bool(abs(ext).max()>1e-8))
if __name__=='__main__':
    stamp('Started NGSolve joint patches')
    results=json.loads((TEMP/'joints.json').read_text()) if '--refine' in sys.argv else {}
    for nu in (.33,.29):
        kl=[k for k in keys if best['spec'][edges[incident[k][0][0]][2]][4]==nu]
        for j,h in ([(2,.094)] if '--refine' in sys.argv else enumerate([.19,.125,.094])):
            system=build(h,nu)
            stamp('NGSolve system '+str((nu,h,len(system[0]),len(system[1]),len(kl))))
            for k in kl:
                row=run(k,system,save=j==2)
                if j==2:
                    assert results[k]['cells']<len(system[1]);row.update(previous=results[k]['coarse'])
                if j:row.update(coarse=results[k]['max'],coarseCells=results[k]['cells'],coarseDisp=results[k]['disp'])
                results[k]=row
    dump(TEMP/'joints.json',results)
    stamp('Completed '+str(len(results))+' individual joint models')

"""Independent quadratic, curved tetrahedral check on the reopened STEP in scanner mm."""
from pathlib import Path
import numpy as np
import ngsolve as ng
from netgen.occ import OCCGeometry

ELASTIC={'al':(69000.,.33),'ti':(113800.,.34),'steel':(200000.,.30),'pla':(3200.,.35)}


def require(ok,msg):
    if not ok:
        raise ValueError(msg)


def patches(shape,stock,role):
    L,W,H=stock['size']
    center=np.asarray(stock['center'])
    axes=np.asarray(stock['axes'])
    holes=stock['holes']
    if holes:
        regions=[('loaded' if i==role else 'fixed',center+np.r_[h['xy'],0]@axes,
                  2*np.pi*h['radius']*H) for i,h in enumerate(holes)]
    else:
        regions=[('fixed',center-axes[0]*L/2,W*H),('loaded',center+axes[0]*L/2,W*H)]
    faces=list(shape.faces)
    for face in faces:
        face.name='free'
    for name,p,area in regions:
        hit=[f for f in faces if np.linalg.norm(np.array(tuple(f.center))-p)<.001 and abs(f.mass/area-1)<1e-5]
        require(len(hit)==1 and hit[0].name=='free','A complete CAD fixture face could not be identified.')
        hit[0].name=name
    return regions


def material_stress(u,E,nu):
    strain=ng.Sym(ng.Grad(u))
    return E/(1+nu)*(strain+nu/(1-2*nu)*ng.Trace(strain)*ng.Id(3))


def points(mesh,locations):
    return mesh.MapToAllElements(ng.IntegrationRule(locations,[1.]*len(locations)),ng.VOL)


def evaluate(step,stock,brief,maxh,volume):
    shape=OCCGeometry(str(Path(step).resolve())).shape
    require(len(shape.solids)==1 and abs(shape.mass-volume)<.001,'STEP changed before verification.')
    regions=patches(shape,stock,brief['role'])
    mesh=ng.Mesh(OCCGeometry(shape).GenerateMesh(maxh=maxh))
    require(1<mesh.ne<=95000,'Independent mesh outside the local solve budget.')
    mesh.Curve(2)
    weights=ng.Integrate(1,mesh,element_wise=True).NumPy().copy()
    require(len(weights)==mesh.ne and np.all(weights>0) and abs(weights.sum()/volume-1)<.002,
            'Invalid tetrahedral volume or excess geometric drift.')
    area={}
    for name in ['fixed','loaded']:
        exact=sum(a for k,_,a in regions if k==name)
        area[name]=ng.Integrate(1,mesh,ng.BND,definedon=mesh.Boundaries(name))
        require(abs(area[name]/exact-1)<.002,'Independent fixture area mismatch.')
    E,nu=ELASTIC[brief['material']]
    V=ng.VectorH1(mesh,order=2,dirichlet='fixed')
    u,v=V.TnT()
    K=ng.BilinearForm(V,symmetric=True)
    K+=ng.InnerProduct(material_stress(u,E,nu),ng.Sym(ng.Grad(v)))*ng.dx
    K.Assemble()
    free=V.FreeDofs()
    inv=K.mat.Inverse(free,inverse='sparsecholesky')
    sol=ng.GridFunction(V)
    sig=material_stress(sol,E,nu)
    dev=sig-ng.Trace(sig)*ng.Id(3)/3
    vm=ng.sqrt(1.5*ng.InnerProduct(dev,dev))
    # Use one stress sample per element, weighted by its integrated volume.
    ip=points(mesh,[(.25,.25,.25)])
    require(np.array_equal(ip['nr'],np.arange(mesh.ne)),'Unexpected element ordering.')
    vertices=np.vstack((np.eye(3),np.zeros(3)))
    nodes=points(mesh,[tuple((a+b)*.5) for i,a in enumerate(vertices) for b in vertices[i:]])
    basis=[]
    for field in np.eye(3):
        g=ng.GridFunction(V)
        g.Set(ng.CF(tuple(field)))
        basis.append(g)
    cases=[]
    for force,direction in brief['loads']:
        vector=np.eye(3)[direction//2]*force*(1 if direction%2 else -1)
        f=ng.LinearForm(V)
        f+=ng.InnerProduct(ng.CF(tuple(vector/area['loaded'])),v)*ng.ds('loaded',bonus_intorder=4)
        f.Assemble()
        sol.vec.data=inv*f.vec
        error=sol.vec.CreateVector()
        error.data=K.mat*sol.vec-f.vec
        relative=ng.Norm(ng.Projector(free,True)*error)/ng.Norm(f.vec)
        actual=np.array([ng.InnerProduct(f.vec,b.vec) for b in basis])
        reaction=np.array([ng.InnerProduct(error,b.vec) for b in basis])
        imbalance=float(np.linalg.norm(vector+reaction)/force)
        require(relative<1e-6 and np.linalg.norm(actual-vector)<force*1e-5 and imbalance<.01,
                'Independent force or equilibrium check failed.')
        stress=vm(ip).reshape(-1)
        order=np.argsort(stress)
        p99=stress[order[np.searchsorted(np.cumsum(weights[order]),.99*weights.sum())]]
        move=float(np.linalg.norm(sol(nodes),axis=1).max())
        peak=float(stress.max())
        at=ng.CF((ng.x,ng.y,ng.z))(ip)[stress.argmax()]
        require(np.all(np.isfinite([p99,move,peak])) and move>0 and p99>0,'Invalid independent result.')
        cases.append(dict(loadMove=float(ng.InnerProduct(f.vec,sol.vec)/force),maxMove=move,peak=peak,peakAt=at.tolist(),p99=float(p99),reaction=reaction.tolist(),
                          imbalance=imbalance,relative=relative))
    return dict(solver='NGSolve '+ng.__version__,element='P2 tet',maxh=maxh,cells=mesh.ne,dofs=V.ndof,
                volume=float(weights.sum()),areas=area,cases=cases)


def levels(step,stock,brief,volume):
    length=max(stock['size'])
    ng.SetNumThreads(6)
    with ng.TaskManager():
        return [evaluate(step,stock,brief,length/n,volume) for n in (26,38)]

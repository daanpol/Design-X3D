"""Independent static linear elasticity check for one Studio STL (mm, N, MPa).
The local runner uses a fresh working directory per job. Only the original
coarse fixture faces, loads and material properties come from Studio.
"""
import json
from pathlib import Path
import numpy as np
import pyvista as pv
import ngsolve as ng
from scipy.spatial import cKDTree
from tet_mesh import surface, generate
from tet_solve import boundary, fem_mesh, stress, mises
from adaptive_tet import regions_of_interest, solve_series


def volume(p,t):
    a,b,c=p[t].transpose(1,0,2)
    return np.einsum("ij,ij->",a,np.cross(b,c))/6


def prepare(path,h):
    p,t,key=surface(path)
    ref=volume(p,t)
    span=np.ptp(p,axis=0).max()
    if not (ref>0 and 5<=span/h<=260 and .01<=span<=100000):
        raise ValueError("Check scale, pitch and orientation")
    size=span/29
    tol=min(.09*h,span/850)
    source=path
    # Reduce tessellation noise on dense PicoGK exports for TetWild. Check
    # volume against the original file and sample bidirectional distance.
    drift=0.
    if len(t)>24000:
        mesh=pv.read(path)
        light=mesh.decimate(1-24000/len(t),volume_preservation=True).clean()
        if light.n_open_edges or abs(light.volume/ref-1)>.006:
            raise ValueError("Meshing preview changed volume or connectivity")
        for a,b in [(mesh,light),(light,mesh)]:
            q=np.concatenate([a.points[::max(1,a.n_points//30000)],
                              a.cell_centers().points[::max(1,a.n_cells//30000)]])
            _,near=b.find_closest_cell(q,return_closest_point=True)
            drift=max(drift,float(np.linalg.norm(near-q,axis=1).max()))
        if drift>.24*h:
            raise ValueError("Meshing preview moved too far from the original surface")
        source=Path("surface.stl")
        light.save(source,binary=True)
    generate(source,"body.npz",size,tol)
    data=np.load("body.npz")
    if len(data["t"])>260000 or abs(float(data["vol"])/ref-1)>.018:
        raise ValueError("Too many tetrahedra or excessive volume drift")
    return data["p"],data["t"],dict(hash=key,volume=float(data["vol"]),original=ref,
                    target=size,tolerance=tol,previewDeviation=drift)


def classify(p,faces,patches,h):
    tri=p[faces]
    xyz=tri.mean(axis=1)
    a,b,c=tri.transpose(1,0,2)
    cross=np.cross(b-a,c-a)
    area=np.linalg.norm(cross,axis=1)/2
    normal=cross/(2*area[:,None])
    tags=np.zeros(len(faces),np.int32)
    checks=[]
    for i,patch in enumerate(patches):
        f=np.asarray(patch,float)
        if f.ndim!=2 or f.shape[1]!=4 or not 1<=len(f)<=100000 or not np.isfinite(f).all():
            raise ValueError("Invalid fixture footprint")
        match=np.zeros(len(faces),bool)
        for side in range(6):
            centers=f[f[:,3]==side,:3]
            if not len(centers):
                continue
            axis=side//2
            idx=np.where(normal[:,axis]*(1 if side%2 else -1)>.7)[0]
            # Require the triangle centroid to be within the original face
            # square and close to its plane.
            tree=cKDTree(centers)
            dist,_=tree.query(xyz[idx],p=np.inf)
            match[idx[dist<=.501*h]]=True
        total=area[match].sum()
        ratio=total/(len(f)*h*h)
        if not .8<ratio<1.2:
            raise ValueError(f"Patch {i} has {ratio:.0%} of the original area. Check fixture mapping.")
        centroid=np.average(xyz[match],axis=0,weights=area[match])
        delta=float(np.linalg.norm(centroid-f[:,:3].mean(axis=0)))
        if delta>.6*h:
            raise ValueError(f"Patch {i} moved too far on the tetrahedral mesh")
        if i and np.any(tags[match]&1):
            raise ValueError("Load and support overlap")
        tags[match]|=1<<i
        checks.append(dict(area=total,ratio=ratio,offset=delta,center=centroid.tolist()))
    # Extra load cases may share some or all of their surface with LC1.
    codes,compressed=np.unique(tags,return_inverse=True)
    names=["fixed" if code==1 else "patch"+str(code) for code in codes]
    regions=["|".join(name for code,name in zip(codes,names) if code&(1<<i)) for i in range(len(patches))]
    return compressed.astype(np.int32),names,regions,checks


def solve(p,t,job):
    faces=boundary(t)
    loads=job["loads"]
    if not 1<=len(loads)<=4 or len(job["patches"])!=1+len(loads):
        raise ValueError("Missing or unsupported load cases")
    tags,names,regions,patches=classify(p,faces,job["patches"],job["h"])
    E,nu=job["E"],job["nu"]
    if not (1<E<1e8 and 0<=nu<.49):
        raise ValueError("Check elastic properties")
    mesh=fem_mesh(p,t,faces,tags,names,"studio")
    return solve_series(mesh,job,patches,regions,solve_level)


def solve_level(mesh,p,t,job,patches,regions):
    E,nu=job["E"],job["nu"]
    loads=job["loads"]
    mu=E/(2*(1+nu))
    lame=E*nu/((1+nu)*(1-2*nu))
    V=ng.VectorH1(mesh,order=2,dirichlet="fixed")
    u,v=V.TnT()
    K=ng.BilinearForm(V,symmetric=True)
    K+=ng.InnerProduct(stress(u,mu,lame),ng.Sym(ng.Grad(v)))*ng.dx
    K.Assemble()
    free=V.FreeDofs()
    inv=K.mat.Inverse(free,inverse="sparsecholesky")
    sol=ng.GridFunction(V)
    centers=p[t].mean(axis=1)
    ip=mesh(*centers.T)
    mid=np.unique(np.sort(t[:,[[0,1],[0,2],[0,3],[1,2],[1,3],[2,3]]].reshape(-1,2),axis=1),axis=0)
    nodes=np.vstack((p,p[mid].mean(axis=1)))
    nparts=mesh(*nodes.T)
    if (ip["nr"]<0).any() or (nparts["nr"]<0).any():
        raise ValueError("Point outside tetrahedral domain")
    x,y,z=ng.x,ng.y,ng.z
    basis=[]
    for field in [(1,0,0),(0,1,0),(0,0,1),(0,-z,y),(z,0,-x),(-y,x,0)]:
        g=ng.GridFunction(V)
        g.Set(ng.CF(field))
        basis.append(g)
    a,b,c,d=p[t].transpose(1,0,2)
    weights=np.einsum("ij,ij->i",b-a,np.cross(c-a,d-a))/6
    if not np.all(weights>0):
        raise ValueError("Inverted or flat element after mesh transfer")
    checks=[]
    fields=[]
    for i,case in enumerate(loads,1):
        direction,force=case["direction"],case["force"]
        if direction not in range(6) or not 0<force<=1e9:
            raise ValueError("Invalid load")
        vector=np.eye(3)[direction//2]*force*(1 if direction%2 else -1)
        f=ng.LinearForm(V)
        f+=ng.InnerProduct(ng.CF(tuple(vector/patches[i]["area"])),v)*ng.ds(regions[i])
        f.Assemble()
        sol.vec.data=inv*f.vec
        error=sol.vec.CreateVector()
        error.data=K.mat*sol.vec-f.vec
        relative=ng.Norm(ng.Projector(free,True)*error)/ng.Norm(f.vec)
        actual=np.array([ng.InnerProduct(f.vec,b.vec) for b in basis])
        reaction=np.array([ng.InnerProduct(error,b.vec) for b in basis])
        expected=np.r_[vector,np.cross(patches[i]["center"],vector)]
        if (not relative<1e-6 or not np.allclose(expected,actual,atol=force*1e-6)
                or not np.allclose(actual+reaction,0,atol=force*1e-5)):
            raise ValueError("Check force, moment and equilibrium residuals")
        vm=mises(sol,mu,lame)(ip).ravel()
        if not np.isfinite(vm).all() or vm.max()<=0:
            raise ValueError("Invalid stress field")
        fields.append(vm)
        # A constant field has no unique peak. Ignore roundoff in its
        # position only, reporting the actual maximum value in all cases.
        uniform=bool(np.ptp(vm)<=1e-9*vm.max())
        if uniform:
            centroid=np.average(centers,axis=0,weights=weights)
            peak_id=np.argmin(np.linalg.norm(centers-centroid,axis=1))
        else:
            peak_id=vm.argmax()
        checks.append(dict(force=force,direction=direction,relative=relative,
                       maxMove=np.linalg.norm(sol(nparts),axis=1).max(),peak=vm.max(),
                       p95=float(np.quantile(vm,.95,method="inverted_cdf",weights=weights)),
                       sites=regions_of_interest(centers,vm,job["h"]),
                       uniform=uniform,localSize=float(np.cbrt(weights[peak_id])),
                       peakAt=centers[peak_id].tolist(),reaction=reaction.tolist()))
    return dict(solver="NGSolve "+ng.__version__,cells=len(t),dofs=V.ndof,patches=patches,checks=checks),fields


def run():
    job=json.loads(Path("job.json").read_text())
    p,t,info=prepare(Path("part.stl"),job["h"])
    if info["hash"]!=job["hash"]:
        raise ValueError("STL digest mismatch")
    ng.SetNumThreads(6)
    with ng.TaskManager():
        output=dict(info,**solve(p,t,job))
    Path("result.json").write_text(json.dumps(output,allow_nan=False))


if __name__=="__main__":
    try:
        run()
    except ValueError as e:
        Path("result.json").write_text(json.dumps(dict(error=str(e))))
        raise

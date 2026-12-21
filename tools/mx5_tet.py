"""Fresh tetrahedral elasticity check on a saved wishbone STL, independent of H8."""
import hashlib
import json
from pathlib import Path
import sys
import ngsolve as ng
import numpy as np
from tet_solve import boundary, fem_mesh, stress, mises


def classify(p,faces,ports,points):
    tri=p[faces]
    a,b,c=tri.transpose(1,0,2)
    cross=np.cross(b-a,c-a)
    area=np.linalg.norm(cross,axis=1)*.5
    normal=cross/(2*area[:,None])
    tags=np.zeros(len(faces),np.int32)
    weights={}
    areas={}
    for i,(name,(ax,r,lo,hi)) in enumerate(ports.items(),1):
        diff=tri-points[name]
        radial=diff.copy()
        radial[:,:,ax]=0
        center=diff.mean(axis=1)
        axial=np.abs(center[:,ax])
        inward=(radial.mean(axis=1)*normal).sum(axis=1)<-.8*r
        band=(axial>=lo)&(axial<=hi)&inward&(np.abs(np.linalg.norm(radial,axis=2)-r).max(axis=1)<.6)
        tags[band]=i
        areas[name]=area[band].sum()
        if abs(areas[name]/(4*np.pi*r*(hi-lo))-1)>.25:
            raise ValueError((name,"check contact area",areas))
        if i<=2:
            continue
        # Integrate [1,x,y,z] outer products exactly on each surface triangle.
        # Linear traction weights reproduce the force and moment at the joint.
        q=np.concatenate([np.ones((*tri[band].shape[:2],1)),diff[band]],axis=2)
        A=np.einsum("i,ijk,jl,ilm->km",area[band]/12,q,1+np.eye(3),q)
        coeff=np.linalg.solve(A,[1,0,0,0])
        if (q@coeff).min()<=0:
            raise ValueError("Check load centroid "+name)
        weights[name]=coeff
    return tags,areas,weights


def solve(folder,index):
    study=json.loads((folder/"loads.json").read_text())
    parts=json.loads((folder/"parts.json").read_text())
    ports,points=parts["ports"],study["points"]
    data=np.load(folder/f"tet{index}.npz")
    sha=hashlib.sha256((folder/f"{index}.stl").read_bytes()).hexdigest()
    if sha!=str(data["key"]) or sha!=parts["parts"][index]["hash"]:
        raise ValueError("Tetrahedral mesh does not match the candidate")
    p,t=data["p"],data["t"]
    faces=boundary(t)
    tags,areas,weights=classify(p,faces,ports,points)
    material=parts.get("material",dict(name="aluminium",E=69000.,nu=.33,density=2700.))
    E,nu=material["E"],material["nu"]
    if not (0<E<1e8 and 0<=nu<.49 and 0<material["density"]<1e6):
        raise ValueError("Invalid elastic material")
    mu=E/(2*(1+nu))
    lame=E*nu/((1+nu)*(1-2*nu))
    mesh=fem_mesh(p,t,faces,tags,["free",*ports],material["name"])
    if abs(ng.Integrate(1,mesh)/data["ref"]-1)>.01 or mesh.ne!=len(t):
        raise ValueError("Bad tetrahedral transfer")
    V=ng.VectorH1(mesh,order=2,dirichlet="front|rear")
    u,v=V.TnT()
    K=ng.BilinearForm(V,symmetric=True)
    K+=ng.InnerProduct(stress(u,mu,lame),ng.Sym(ng.Grad(v)))*ng.dx
    free=V.FreeDofs()
    sol=ng.GridFunction(V)
    print("P2",mesh.ne,V.ndof,areas,flush=True)
    K.Assemble()
    inv=K.mat.Inverse(free,inverse="sparsecholesky")
    centers=p[t].mean(axis=1)
    ips=mesh(*centers.T)
    mid=np.unique(np.sort(t[:,[[0,1],[0,2],[0,3],[1,2],[1,3],[2,3]]].reshape(-1,2),axis=1),axis=0)
    nodes=np.vstack((p,p[mid].mean(axis=1)))
    ip=mesh(*nodes.T)
    if (ip['nr']<0).any() or (ips['nr']<0).any():
        raise ValueError("Missing nodes")
    a,b,c,d=p[t].transpose(1,0,2)
    vol=np.einsum("ij,ij->i",b-a,np.cross(c-a,d-a))/6
    fields,moves,checks=[],[],[]
    x,y,z=ng.x,ng.y,ng.z
    basis=[]
    for field in [(1,0,0),(0,1,0),(0,0,1),(0,-z,y),(z,0,-x),(-y,x,0)]:
        g=ng.GridFunction(V)
        g.Set(ng.CF(field))
        basis.append(g)
    for k,case in enumerate(study["cases"]):
        f=ng.LinearForm(V)
        target=np.zeros(6)
        for key,w in weights.items():
            pos=points[key]
            force=case["forces"][key]
            target+=np.r_[force,np.cross(pos,force)]
            scale=float(w[0])+sum(float(q)*(r-o) for q,r,o in zip(w[1:],(x,y,z),pos))
            f+=scale*ng.InnerProduct(ng.CF(tuple(force)),v)*ng.ds(key)
        f.Assemble()
        sol.vec.data=inv*f.vec
        error=sol.vec.CreateVector()
        error.data=K.mat*sol.vec-f.vec
        relative=ng.Norm(ng.Projector(free,True)*error)/ng.Norm(f.vec)
        actual=np.array([ng.InnerProduct(f.vec,b.vec) for b in basis])
        reaction=np.array([ng.InnerProduct(error,b.vec) for b in basis])
        if relative>1e-6 or np.linalg.norm(actual-target)>.001 or np.linalg.norm(reaction+actual)>.02:
            raise ValueError(("Balance",relative,actual-target,actual+reaction))
        vm=mises(sol,mu,lame)(ips).ravel()
        move=sol(ip)
        p95=float(np.quantile(vm,.95,method="inverted_cdf",weights=vol))
        checks.append(dict(k=k,relative=relative,peak=vm.max(),p95=p95,peakAt=centers[vm.argmax()].tolist(),
                           work=ng.InnerProduct(f.vec,sol.vec),move=np.linalg.norm(move,axis=1).max(),
                           applied=actual.tolist(),reaction=reaction.tolist()))
        fields.append(vm)
        moves.append(move[:len(p)])
        print(case["name"],checks[-1]["move"],p95,vm.max(),flush=True)
    out=dict(hash=sha,material=material,solver="NGSolve "+ng.__version__,cells=len(t),dofs=V.ndof,areas=areas,
             volume=float(data["vol"]),h=float(data["size"]),tol=float(data["tol"]),checks=checks)
    (folder/f"p2-{index}.json").write_text(json.dumps(out,indent=2,allow_nan=False))
    np.savez(folder/f"fields-{index}.npz",fields=fields,moves=moves,faces=faces,tags=tags)
    import pyvista as pv
    volume=pv.UnstructuredGrid({pv.CellType.TETRA:t},p)
    for row,field,move in zip(study["cases"],fields,moves):
        label=row["name"].replace(" ","_")
        volume.cell_data[label+"_MPa"]=field
        volume.point_data[label+"_mm"]=move
    volume.save(folder/f"arm-{index}.vtu")


if __name__=="__main__":
    ng.SetNumThreads(6)
    with ng.TaskManager():
        solve(Path(sys.argv[1]),int(sys.argv[2]))

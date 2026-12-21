"""Independent quadratic elasticity check for the reference arm. Units are N, mm, MPa."""
import json
from pathlib import Path
import time
import numpy as np
import ngsolve as ng
import netgen.meshing as net

E, NU = 69000., .33
MU = E/(2*(1+NU))
LAME = E*NU/((1+NU)*(1-2*NU))


def boundary(t):
    faces = t[:, [[1,2,3], [0,3,2], [0,1,3], [0,2,1]]].reshape(-1, 3)
    _, first, count = np.unique(np.sort(faces,axis=1), axis=0, return_index=True, return_counts=True)
    if count.max() > 2:
        raise ValueError("Non-manifold tetrahedral adjacency")
    return faces[first[count == 1]]


def patches(p, faces):
    # Outward-oriented triangles. Restrict to actual pilot, seat and shoulder
    # surfaces. No data from the voxel simulation is used to apply loads.
    tri = p[faces]
    a, b, c = tri.transpose(1, 0, 2)
    cross = np.cross(b-a,c-a)
    area = np.linalg.norm(cross, axis=1)/2
    normal = cross/(2*area[:,None])
    x,y,z = tri.mean(axis=1).T
    nx,ny,nz = normal.T
    tags = np.zeros(len(faces), dtype=np.int32)
    def inner(X,Z,R):
        radii = np.hypot(tri[:,:,0]-X,tri[:,:,2]-Z)
        return (np.max(abs(radii-R),axis=1)<.145) & ((x-X)*nx+(z-Z)*nz < -.90*R)
    for k,Z in enumerate([13.5,51.5]):
        tags[inner(13,Z,5.5) & (y>=8) & (y<=22)] = k+1
    tags[inner(100,32.5,12) & (z<32.5) & (y<7) & (nz>0)] = 3
    r = np.hypot(x-100,z-32.5)
    tags[(np.max(abs(tri[:,:,1]-7),axis=1)<.145) & (ny<-.92) & (r>9) & (r<12)] = 4
    measures = [area[tags==k].sum() for k in (1,2)]
    measures += [area[tags==4].sum()]
    target = np.array([14*11*np.pi]*2+[63*np.pi])
    if np.max(abs(measures/target-1)) > .1:
        raise ValueError("Contact area outside the reference range")
    return tags, measures


def fem_mesh(p,t,faces,tags,names=("free","bottom","top","seat","step"),material="aluminium"):
    m = net.Mesh(dim=3)
    m.AddPoints(np.ascontiguousarray(p))
    region = m.AddRegion(material,dim=3)
    # Netgen's tetrahedral corner ordering is opposite to VTK.
    m.AddElements(3,region,np.ascontiguousarray(t[:,[0,2,1,3]],np.int32))
    for k,name in enumerate(names):
        idx = m.AddRegion(name,dim=2)
        m.AddElements(2,idx,np.ascontiguousarray(faces[tags==k],np.int32))
    m.Compress()
    return ng.Mesh(m)


def stress(u,mu=MU,lame=LAME):
    eps = ng.Sym(ng.Grad(u))
    return 2*mu*eps + lame*ng.Trace(eps)*ng.Id(3)


def mises(u,mu=MU,lame=LAME):
    s = stress(u,mu,lame)
    dev = s-ng.Trace(s)*ng.Id(3)/3
    return ng.sqrt(1.5*ng.InnerProduct(dev,dev))


def solve(src, points_path, dst, refine=False):
    data = np.load(src)
    p,t = data['p'],data['t']
    faces = boundary(t)
    tags, areas = patches(p,faces)
    mesh = fem_mesh(p,t,faces,tags)
    if refine:
        # Keep the fine mesh boundary and its Dirichlet regions unchanged.
        # Bisect around the pilot and step, including the radial hotspot.
        coords = mesh.ngmesh.Coordinates()
        elems = mesh.ngmesh.Elements3D().NumPy()
        x,y,z = coords[elems["nodes"]-1].mean(axis=1).T
        rho = np.hypot(x-100,z-32.5)
        mask = (rho<14.5) & (rho>8) & (y<10)
        for el in mesh.Elements():
            mesh.SetRefinementFlag(el,bool(mask[el.nr]))
        before = len(t)
        mesh.Refine()
        p = mesh.ngmesh.Coordinates().copy()
        t = mesh.ngmesh.Elements3D().NumPy()["nodes"][:,[0,2,1,3]]-1
        surf = mesh.ngmesh.Elements2D().NumPy()
        faces,tags = surf["nodes"]-1,surf["index"]-1
        print("Local refinement",before,"to",len(t),"elements",flush=True)
        if not before<len(t)<3*before:
            raise ValueError("Check local refinement size")
    if mesh.ne!=len(t) or abs(ng.Integrate(1,mesh)-data['vol']) > 1e-4:
        raise ValueError("Tetrahedron transfer failed")
    vspace = ng.VectorH1(mesh,order=2,dirichlet="bottom|top")
    u,v = vspace.TnT()
    stiffness = ng.BilinearForm(vspace,symmetric=True)
    stiffness += ng.InnerProduct(stress(u),ng.Sym(ng.Grad(v)))*ng.dx
    free = vspace.FreeDofs()
    sol = ng.GridFunction(vspace)
    direction = ng.specialcf.normal(3)
    print("Assembling",mesh.ne,"tetrahedra",vspace.ndof,"DOFs",flush=True)
    stiffness.Assemble()
    print("Factoring",flush=True)
    inverse = stiffness.mat.Inverse(free,inverse="sparsecholesky")
    xyz = np.fromfile(points_path,dtype="<f8").reshape(-1,3)
    pts = mesh(*xyz.T,tol=1e-8)
    ok = pts['nr'] >= 0
    print("Matched",ok.sum(),"of",len(pts),flush=True)
    # Evaluate the P2 displacement at vertices and edge midpoints.
    mid = np.unique(np.sort(t[:,[[0,1],[0,2],[0,3],[1,2],[1,3],[2,3]]].reshape(-1,2),axis=1),axis=0)
    nodes = np.vstack((p,p[mid].mean(axis=1)))
    ip = mesh(*nodes.T)
    if (ip['nr']<0).any():
        raise ValueError("Lost displacement nodes")
    centers = mesh(*p[t].mean(axis=1).T)
    if (centers['nr']<0).any():
        raise ValueError("Lost element centres")
    rows, values, fields, moves = [], [], [], []
    # Integrate only the projected width of the loaded arc (including partial
    # triangles), then normalise the discrete resultant to exactly 500 N.
    arc = ng.IfPos(10.2**2-(ng.x-100)**2, ng.IfPos(ng.y-2.5, direction[2], 0), 0)
    for side,axis,newtons,weight in [('seat',2,-500.,arc),('step',1,280.,1)]:
        f = ng.LinearForm(vspace)
        f += weight*v[axis]*ng.ds(side,bonus_intorder=18)
        f.Assemble()
        basis = ng.GridFunction(vspace)
        basis.Set(ng.CF(tuple(int(i==axis) for i in range(3))))
        area = ng.InnerProduct(f.vec,basis.vec)
        nominal = 20.4*4.5 if axis==2 else 63*np.pi
        if abs(area/nominal-1)>.02:
            raise ValueError(("Contact transfer error",area,nominal))
        f.vec.data = (newtons/area)*f.vec
        sol.vec.data = inverse*f.vec
        error = sol.vec.CreateVector()
        error.data = stiffness.mat*sol.vec-f.vec
        # Sum reactions against rigid translations, including all constrained DOFs.
        def resultant(field):
            basis.Set(ng.CF(field))
            return (ng.InnerProduct(error,basis.vec), ng.InnerProduct(f.vec,basis.vec))
        reaction,applied = np.array([resultant(tuple(int(i==j) for j in range(3))) for i in range(3)]).T
        x,y,z = ng.x,ng.y,ng.z
        torques,external = np.array([resultant(c) for c in [(0,-z,y),(z,0,-x),(-y,x,0)]]).T
        moments = torques+external
        residual = ng.Norm(ng.Projector(free,True)*error)/ng.Norm(f.vec)
        if (residual>1e-6 or np.linalg.norm(applied-np.eye(3)[axis]*newtons)>1e-5 or
                np.linalg.norm(reaction+applied)>1e-4 or np.linalg.norm(moments)>.01):
            raise ValueError(("Equilibrium",residual,reaction,moments))
        vm = mises(sol)
        samples = np.full(len(pts),np.nan)
        samples[ok] = vm(pts[ok]).ravel()
        field = vm(centers).ravel()
        motion = sol(ip)
        row = dict(force=abs(newtons),relative=residual,work=ng.InnerProduct(f.vec,sol.vec),
                   move=np.linalg.norm(motion,axis=1).max(),peak=field.max(),
                   reaction=reaction.tolist(),applied=applied.tolist(),momentError=moments.tolist(),area=area)
        print(side,"displacement",row["move"],"residual",residual,"area",area,flush=True)
        rows.append(row)
        values.append(samples)
        fields.append(field)
        moves.append(motion[:len(p)])
    meta = dict(hash=str(data['key']),h=float(data['size']),tol=float(data['tol']),
                volume=float(data['vol']),sourceVolume=float(data['ref']),nodes=len(p),dofs=vspace.ndof,
                cells=len(t),refined=refine,clampedAreas=areas[:2],checks=rows,ngsolve=ng.__version__)
    np.savez(dst,meta=json.dumps(meta,allow_nan=False),samples=values,fields=fields,moves=moves,
             faces=faces,tags=tags,points=xyz,**({"p":p,"t":t} if refine else {}))


if __name__=="__main__":
    import sys
    ng.SetNumThreads(8)
    t0 = time.perf_counter()
    with ng.TaskManager():
        solve(*sys.argv[1:4],refine="--refine-seat" in sys.argv[4:])
    print("Elapsed seconds", round(time.perf_counter()-t0,2))

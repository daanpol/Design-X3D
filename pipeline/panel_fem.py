"""Static linear elasticity on a structured extrusion. Units are mm, N and MPa."""
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.linalg import spsolve
from panel_fit import basis, grid


# Node order within a brick is x (U) fastest, then y (V), then z (extrusion).
SIGNS = np.array([[x,y,z] for z in (-1,1) for y in (-1,1) for x in (-1,1)])
GAUSS = SIGNS / np.sqrt(3)


def material(young, poisson):
    shear = young / (2*(1+poisson))
    lam = 2*shear*poisson/(1-2*poisson)
    d = np.diag([2*shear]*3 + [shear]*3)
    d[:3,:3] += lam
    return d


def derivatives(q):
    factors = 1 + SIGNS*q
    return SIGNS * factors[:, [1,2,0]] * factors[:, [2,0,1]] / 8


def strain_matrix(elements, q):
    local = derivatives(q)
    jac = elements.transpose(0,2,1) @ local
    det = np.linalg.det(jac)
    if not np.all(np.isfinite(det) & (det > 1e-12)):
        raise ValueError("Invalid brick mesh. Check for folded or very small cells.")
    grad = local @ np.linalg.inv(jac)
    b = np.zeros((len(elements), 6, 24))
    for i in range(3):
        j = (i+1) % 3
        b[:,i,i::3] = grad[:,:,i]
        b[:,i+3,i::3] = grad[:,:,j]
        b[:,i+3,j::3] = grad[:,:,i]
    return b, det


def mises(stress):
    x,y,z,xy,yz,zx = stress.T
    return np.sqrt(.5*((x-y)**2+(y-z)**2+(z-x)**2) + 3*(xy**2+yz**2+zx**2))


def solve(doc, cfg, resolution):
    """Clamp the four side faces. Apply uniform traction opposite the extrusion."""
    nx,ny,nz = resolution
    u = basis(doc["cols"])(np.linspace(0,1,nx+1))
    v = basis(doc["rows"])(np.linspace(0,1,ny+1))
    top = np.einsum("pi,ijc,qj->pqc", v, grid(doc,19), u, optimize=True)
    direction = np.array(doc["direction"])
    nodes = (top[None,:,:,:] - np.linspace(doc["depth"],0,nz+1)[:,None,None,None]*direction)
    ids = np.arange(nodes.size//3).reshape(nodes.shape[:3])
    cells = np.stack([ids[k:k+nz,j:j+ny,i:i+nx].ravel()
                      for i,j,k in (SIGNS+1)//2], axis=1)
    dofs = (3*cells[:,:,None]+np.arange(3)).reshape(-1,24)
    xyz = nodes.reshape(-1,3)[cells]
    d = material(cfg["young"], cfg["poisson"])
    ke = np.zeros((len(cells),24,24))
    weights = np.zeros(ids.size)
    # Integrate the upper face with bilinear shape functions, including reactions
    # at fixed nodes. Normalize the resulting force to the requested total.
    faces = cells[-nx*ny:]
    for q in GAUSS[4:]:
        face = np.array([q[0], q[1], 1.])
        jac = xyz[-nx*ny:].transpose(0,2,1) @ derivatives(face)
        area = np.linalg.norm(np.cross(jac[:,:,0], jac[:,:,1]), axis=1)
        shape = np.prod(1+face*SIGNS,axis=1)/8
        np.add.at(weights, faces, area[:,None]*shape)
    force = (-cfg["load"]*weights[:,None]*direction/weights.sum()).ravel()
    for q in GAUSS:
        b, det = strain_matrix(xyz, q)
        ke += (b.transpose(0,2,1) @ d @ b) * det[:,None,None]
    k = coo_matrix((ke.ravel(),(np.repeat(dofs,24,axis=1).ravel(),np.tile(dofs,(1,24)).ravel())),
                   shape=(nodes.size,nodes.size)).tocsr()
    free = (3*ids[:,1:-1,1:-1,None]+np.arange(3)).ravel()
    disp = np.zeros_like(force)
    disp[free] = spsolve(k[free,:][:,free], force[free])
    reactions = k@disp - force
    residual = np.linalg.norm(reactions[free])
    reactions[free] = 0
    reaction = reactions.reshape(-1,3).sum(0)
    error = np.linalg.norm(reaction - cfg["load"]*direction)
    if not max(residual, error) < 1e-6 * cfg["load"]:
        raise ValueError("Structural solve failed the load balance check.")
    # Report the peak over every integration point, separately from the map.
    peak = np.zeros(len(cells))
    ue = disp[dofs,None]
    for q in GAUSS:
        b, _ = strain_matrix(xyz,q)
        peak = np.maximum(peak, mises((d @ b @ ue)[:,:,0]))
    motion = np.linalg.norm(disp.reshape(nodes.shape),axis=-1)
    # Through-thickness envelope, averaged across adjacent columns for display.
    columns = peak.reshape(nz,ny,nx).max(0)
    corners = faces[:,4:].ravel()
    mapped = np.bincount(corners,np.repeat(columns.ravel(),4))[ids[-1]]
    mapped /= np.bincount(corners)[ids[-1]]
    return dict(mesh=list(resolution), reaction_n=reaction.tolist(), residual_n=float(residual),
                stress=float(peak.max()), deflection=float(motion.max()),
                field=dict(stress=mapped.ravel().tolist(), deflection=motion[-1].ravel().tolist()))

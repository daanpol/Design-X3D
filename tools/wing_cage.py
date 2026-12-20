"""Symmetric bicubic cage and non-planar VLM/viscous range calculation."""
import numpy as np
from scipy.interpolate import BSpline
from wing_aero import HALF, section, pod, PACK
from wing_prop import drive, RHO

KNOTS=np.r_[0.,0.,0.,0.,.25,.5,.75,1.,1.,1.,1.]
GREVILLE=np.array([np.mean(KNOTS[i+1:i+4]) for i in range(7)])
JOIN=.12


def cage(reference,offset):
    """Four chord controls per rail, seven rails. XYZ in mm for surface.mjs."""
    r,t,s,w=reference["params"][:4]
    y=JOIN+(HALF-JOIN)*GREVILLE
    dx,h,dc,da=np.array(offset).reshape(4,7)
    c=r*(1-(1-t)*y/HALF)+dc/1000
    x=.25*r+y*np.tan(np.radians(s))+dx/1000
    a=np.radians(w*y/HALF+da)
    u=np.linspace(-.25,.75,4)[:,None]
    pts=np.stack([x+u*c*np.cos(a),np.broadcast_to(y,(4,7)),h/1000+u*c*np.sin(a)],axis=-1)
    return dict(cols=7,rows=4,points=(pts.reshape(-1,3)*1000).tolist(),
                pins=[7*j+i for j in range(4) for i in range(2)],depth=5,fairness=.01)


def stations(ref,doc,y):
    # Evaluate the cubic control rails. Chordwise rows are collinear so the
    # cubic Bezier section is exactly its end-to-end line.
    r,t,s,w=ref["params"][:4]
    y=np.asarray(y)
    u=np.clip((y-JOIN)/(HALF-JOIN),0,1)
    nodes=np.array(doc["points"]).reshape(4,7,3)/1000
    le,te=[BSpline(KNOTS,rail,3)(u) for rail in (nodes[0],nodes[3])]
    tip=y>=JOIN
    vec=te-le
    q=le+.25*vec
    return (np.where(tip,q[...,0],.25*r+y*np.tan(np.radians(s))),
            np.where(tip,q[...,2],0.),
            np.where(tip,np.hypot(vec[...,0],vec[...,2]),r*(1-(1-t)*y/HALF)),
            np.where(tip,np.arctan2(vec[...,2],vec[...,0]),np.radians(w*y/HALF)))


def lattice(ref,y,pos,z,c,angle,area,mac,k,cg=0.):
    """Return one panel solver for repeated incidence checks on this geometry."""
    n=len(y)-1
    dy=np.diff(y)
    ch=(c[1:]+c[:-1])/2
    import aerosandbox as asb
    x=.5-.5*np.cos(np.linspace(0,np.pi,101))
    foil=int(ref["params"][4])
    up,lo=section(foil,x)
    profile=asb.Airfoil(name="reflex",coordinates=np.column_stack([np.r_[x[:0:-1],x],np.r_[up[:0:-1],lo]]))
    xs=[asb.WingXSec(xyz_le=[xi-.25*ci*np.cos(ai),yi,zi-.25*ci*np.sin(ai)],
                     chord=ci,twist=-np.degrees(ai),airfoil=profile) for xi,yi,zi,ci,ai in zip(pos,y,z,c,angle)]
    plane=asb.Airplane(wings=[asb.Wing(symmetric=True,xsecs=xs)],s_ref=area,c_ref=mac,b_ref=1.5,xyz_ref=[cg,0.,0.])
    def solve(a):
        op=asb.OperatingPoint(velocity=10,alpha=a)
        vlm=asb.VortexLatticeMethod(airplane=plane,op_point=op,spanwise_resolution=1,
                                   chordwise_resolution=k,align_trailing_vortices_with_wind=True)
        d=vlm.run()
        # A symmetric thin mesh orders each side from root to tip, then chord.
        yc=abs(vlm.vortex_centers[:,1]).reshape(2,n,k).mean(axis=2)
        if not np.all(np.diff(yc,axis=1)>0):
            raise ValueError("Unexpected panel order.")
        f=vlm.forces_geometry.reshape(2,n,k,3).sum(axis=(0,2)).T
        ar=np.radians(a)
        vertical=(f[2]*np.cos(ar)-f[0]*np.sin(ar))/op.dynamic_pressure()
        local=vertical/(2*dy*ch)
        if abs(2*(local*ch@dy)/area-d["CL"])>.001:
            raise ValueError("Panel load integration error.")
        return [d["CL"],a,d["CD"],d["Cm"],*local]
    return solve


def viscous(polar,foil,reynolds,loads):
    re=(reynolds-40000)/20000
    i=np.clip(re.astype(int),0,22)
    a=np.asarray(loads).T
    def coeff(table,t):
        l=np.clip(t.astype(int),0,87)
        def interp_re(j):
            return table[i,j]+(re-i)*(table[i+1,j]-table[i,j])
        return interp_re(l)+(t-l)*(interp_re(l+1)-interp_re(l))
    lo=np.zeros_like(a)+6
    hi=np.zeros_like(a)+68
    for _ in range(13):
        t=(lo+hi)/2
        lower=coeff(polar[0,foil],t)<a
        lo,hi=np.where(lower,t,lo),np.where(lower,hi,t)
    cd=coeff(polar[1,foil],t)
    conf=coeff(polar[3,foil],t).min(axis=1)
    err=abs(coeff(polar[0,foil],t)-a).max(axis=1)
    return cd,conf,err,re


def solution(ref,doc,polar,curves,n=10,k=5):
    foil=int(ref["params"][4])
    y=HALF*np.sin(np.linspace(0,np.pi/2,n+1))
    pos,z,c,angle=stations(ref,doc,y)
    dy=np.diff(y)
    ds=np.hypot(dy,np.diff(z))
    ch=(c[1:]+c[:-1])/2
    if (np.max(abs(np.diff(z)/dy))>.58 or np.min(c)<.108 or
            np.max(abs(np.diff(pos)/dy))>.85 or np.min(np.diff(pos)/dy)<-.04 or
            np.min(angle)<-.02 or np.max(angle)>.122 or
            np.max(abs(np.diff(c)/dy))>.47 or np.max(abs(np.diff(angle)/dy))>.37):
        return
    area=2*(dy@ch)
    if area<.94*ref["area"] or area>1.08*ref["area"]:
        return
    skin=2*(ds@ch)
    mac=(dy@(ch*ch))/(dy@ch)
    # Keep the original build mass budget. Charge for extra surface but give
    # no mass credit for removing it. Include a small bend allowance.
    mass=ref["mass"]+max(0.,skin-ref["area"])*.98+.15*(ds.sum()-HALF)
    solve=lattice(ref,y,pos,z,c,angle,area,mac,k)
    points=np.array([solve(a) for a in [4.,7.,10.]])
    if not np.all(np.diff(points[:,0])>0):
        return
    coefficients=np.linalg.solve(np.vander(points[:,0],3),points[:,1:])
    def interp(cl):
        return (np.vander(cl,3)@coefficients).T
    v=np.arange(8.5,13.01,.05 if n<=12 else .025)
    q=.5*RHO*v*v
    cl=mass*9.80665/(q*area)
    alpha,cdi,_,*loads=interp(cl)
    def cp(cl):
        a,d,m=interp(cl)[:3]
        return -m/(cl*np.cos(np.radians(a))+d*np.sin(np.radians(a)))
    sm=cl*(cp(cl+.005)-cp(cl-.005))/.01
    cg=cp(cl)*mac
    # Shift the skin centroid with the adapted rails. The tip plates move too.
    xm=pos+.17*c
    centroid=(.5*(xm[1:]+xm[:-1])*ch@ds)/(ch@ds)
    root,taper,sweep,_,_,nose,width,height=ref["params"]
    centre=.25*root+np.tan(np.radians(sweep))*HALF*(1+2*taper)/(3*(1+taper))+.17*ref["mac"]
    other=ref["cg"]*ref["mass"]-PACK*ref["pack"]+(.98*ref["area"]+.065)*(centroid-centre)
    pack=(mass*cg-other-(mass-ref["mass"])*centroid)/PACK
    f=np.minimum(pod((pack+nose-.056)/(ref["mount"]+nose)),pod((pack+nose+.056)/(ref["mount"]+nose)))
    fits=(.043/(width*f+1.e-10))**2+(.0295/(height*f+1.e-10))**2<=1
    # Invert the attached section polar at each strip CL and Reynolds number.
    reynolds=v[:,None]*ch/1.5e-5
    cd,conf,err,re=viscous(polar,foil,reynolds,loads)
    a=np.asarray(loads).T
    induced=cdi*q*area
    profile_drag=2*q*(cd@(ds*ch))
    ratio=(v/ref["v"])**2
    body=ref["body"]*ratio*(np.log10((ref["mount"]+nose)*ref["v"]/1.5e-5)/np.log10((ref["mount"]+nose)*v/1.5e-5))**2.58
    rest=q*(.00036+.0017*skin)
    drag=induced+profile_drag+body+rest
    motor,allowed=drive(curves,v,drag)
    ok=(allowed & fits & (sm>.04)&(sm<.17)&(alpha>=4)&(alpha<=10)&(conf>.80)&(err<.002)
        &(re.min(axis=1)>0)&(re.max(axis=1)<23)&(a.max(axis=1)<.88)&(a.min(axis=1)>-.15)&(cdi>0))
    if not ok.any():
        return
    j=int(np.argmax(np.where(ok,motor["km"],0)))
    row={key:float(value[j]) for key,value in dict(v=v,drag=drag,profile=profile_drag,induced=induced,body=body,
         other=rest,cl=cl,sm=sm,alpha=alpha,cg=cg,pack=pack,ld=mass*9.80665/drag,**motor).items()}
    row.update(area=area,ar=2.25/area,mac=mac,mass=mass,params=ref["params"],mount=ref["mount"],
               tip=c[-1],load=(a[j]*ch)[::-1].tolist(),y=((y[1:]+y[:-1])/2)[::-1].tolist(),cage=doc,
               centre=-z[-1]*1000,panelCount=2*n*k)
    return row

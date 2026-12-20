"""Independent inviscid panel check on the swept lifting surface."""
import numpy as np
from wing_aero import section, HALF


def panel(p,n=14):
    import aerosandbox as asb
    root,taper,sweep,twist,foil,*_=p
    x=.5-.5*np.cos(np.linspace(0,np.pi,101))
    up,lo=section(foil,x)
    profile=asb.Airfoil(name="reflex",coordinates=np.column_stack([np.r_[x[:0:-1],x],np.r_[up[:0:-1],lo]]))
    wing=asb.Wing(symmetric=True,xsecs=[
        asb.WingXSec(xyz_le=[0,0,0],chord=root,airfoil=profile),
        asb.WingXSec(xyz_le=[.25*root*(1-taper)+HALF*np.tan(np.radians(sweep)),HALF,0],
                     chord=root*taper,twist=-twist,airfoil=profile)])
    plane=asb.Airplane(wings=[wing],xyz_ref=[0,0,0])
    def solve(alpha):
        op=asb.OperatingPoint(velocity=10,alpha=alpha)
        d=asb.VortexLatticeMethod(airplane=plane,op_point=op,spanwise_resolution=n,
                                  chordwise_resolution=max(6,n//2),align_trailing_vortices_with_wind=True).run()
        return [alpha,d["CL"],d["CD"],d["Cm"]]
    return np.array([solve(a) for a in (3.,6.,9.)])


def check(matrix,cl):
    alpha,lift,drag,cm=matrix.T
    def interp(y,c):
        return np.polyval(np.polyfit(lift,y,2),c)
    angle=interp(alpha,cl)
    def position(c):
        a=np.radians(interp(alpha,c))
        return -interp(cm,c)/(c*np.cos(a)+interp(drag,c)*np.sin(a))
    cp=position(cl)
    sm=cl*(position(cl+.005)-position(cl-.005))/.01
    return angle,cp,sm,interp(drag,cl)

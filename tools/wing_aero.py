"""Symmetric nonlinear lifting-line and trim screening for a 1.5 m RC flying wing. SI units."""
import numpy as np
from scipy.ndimage import map_coordinates
from wing_prop import drive, RHO

SPAN=1.5
HALF=SPAN/2
PACK=.174
# thickness, mean camber coefficient, reflex coefficient
FOILS=np.array([[.115,.03,.105],[.105,.04,.135],[.095,.035,.12],[.095,.02,.096],
                [.105,.03,.115],[.105,.045,.155],[.10,.02,.125],[.095,.04,.155]])
# root chord, taper, quarter-chord sweep, washout, section, pod nose, width and height
BASE=np.array([.34,.66,24,3.8,0,.165,.115,.090])
LOW=np.array([.235,.38,12,1.,0,.075,.069,.056])
HIGH=np.array([.36,.8,31,5.,len(FOILS)-1,.18,.12,.095])


def section(i,x):
    thick,camber,reflex=FOILS[int(i)]
    yt=5*thick*(.2969*np.sqrt(x)-.126*x-.3516*x**2+.2843*x**3-.1015*x**4)
    z=x*(1-x)*(camber+reflex*(1-2*x))
    return z+yt,z-yt


def polars(ncrit=5,model="large"):
    import neuralfoil as nf
    re,angles=np.meshgrid(np.linspace(40000,500000,24),np.linspace(-8,14,89),indexing="ij")
    x=.5-.5*np.cos(np.linspace(0,np.pi,101))
    fields=[]
    for i in range(len(FOILS)):
        up,lo=section(i,x)
        coords=np.column_stack([np.r_[x[:0:-1],x],np.r_[up[:0:-1],lo]])
        d=nf.get_aero_from_coordinates(coords,alpha=angles.ravel(),Re=re.ravel(),n_crit=ncrit,model_size=model)
        fields.append([d[k].reshape(re.shape) for k in ("CL","CD","CM","analysis_confidence")])
    return np.array(fields).transpose(1,0,2,3).copy()


def pod(t):
    # The same elliptical cross sections are used for battery fit and CAD.
    u=np.clip(t,0,1)
    return 2*np.sqrt(u*(1-u))*(1.15-.38*u)


def plan(p):
    root,taper,sweep,twist,foil,nose,width,height=p.T[:, :,None]
    slope=np.tan(np.radians(sweep))
    area=HALF*root*(1+taper)
    mac=(2/3)*root*(1+taper+taper**2)/(1+taper)
    ybar=HALF*(1+2*taper)/(3*(1+taper))
    # Clear the aft-swept trailing edge through the 114.3 mm propeller radius.
    mount=root+.013+np.maximum(0,(slope-.75*root*(1-taper)/HALF)*.118)
    length=mount+nose
    wet=.77*np.pi*length*(width+height)/2
    # Mass budget in kg. Foam, skins, spars, fixed installation and radio.
    wing=.98*area+.065
    body=.42*wet+.028
    mass=wing+body+PACK+.061+.014+.024+.038+.046
    moment=(wing*(.25*root+slope*ybar+.17*mac)+body*(.44*length-nose)
            +.061*(mount+.014)+.014*(mount+.038)+.024*.012+.038*(root*.52+slope*.37)
            +.046*(.25*root))
    return root,taper,slope,twist,foil,nose,width,height,area,mac,mount,length,wet,mass,moment


def evaluate(p,polar,curves,speeds,stations=10,extra_drag=0,ballast=0):
    root,taper,slope,twist,foil,nose,width,height,area,mac,mount,length,wet,mass,moment=plan(p)
    v=np.broadcast_to(np.asarray(speeds)[None,:],(len(p),len(speeds)))
    q=.5*RHO*v**2
    ar=SPAN**2/area
    target=(mass+ballast)*9.80665/(q*area)
    # Half-span midpoint collocation. Odd Fourier modes enforce symmetry.
    n=stations
    theta=(np.arange(n)+.5)*np.pi/(2*n)
    y=HALF*np.cos(theta)
    chord=root*(1-(1-taper)*y/HALF)
    xac=.25*root+slope*y
    modes=2*np.arange(n)+1
    sine=np.sin(theta[:,None]*modes)
    down=sine*modes/np.sin(theta)[:,None]
    section_cl=4*SPAN*sine/chord[:,:,None]
    rad=180/np.pi
    # Approximate section slope only preconditions the nonlinear iteration.
    system=section_cl+.10*rad*down
    system[:,:,0]=-.10
    inverse=np.linalg.inv(system)
    wash=twist*y/HALF
    re=v[:,:,None]*chord[:,None,:]/1.5e-5
    i,j=np.broadcast_to(foil[:,:,None],re.shape),(re-40000)/20000
    def lift(cl):
        a1=cl/(np.pi*ar)
        a=np.zeros_like(re)
        a[:,:,0]=a1
        alpha=cl*10+twist/2
        for _ in range(10):
            local=alpha[:,:,None]-wash[:,None,:]-rad*(a@down.T)
            coords=np.stack((i,j,4*(local+8)))
            values=map_coordinates(polar[0],coords,order=1,mode="nearest")
            residual=values-a@section_cl.transpose(0,2,1)
            correction=residual@inverse.transpose(0,2,1)
            if np.max(np.abs(residual))<1e-5:
                break
            alpha+=correction[:,:,0]
            a[:,:,1:]+=correction[:,:,1:]
        cm=map_coordinates(polar[2],coords,order=1,mode="nearest")
        weights=HALF*np.pi/n*np.sin(theta)*chord
        cg=np.sum(weights[:,None,:]*(values*xac[:,None,:]-cm*chord[:,None,:]),axis=2)/(cl*area)
        return a,alpha,cg,coords,values,abs(residual).max(axis=2)
    a,alpha,cg,coords,values,err=lift(target)
    # Local neutral point = derivative of nose-down moment / lift, same Re.
    _,_,cg2,_,_,err2=lift(target+.015)
    neutral=(cg2*(target+.015)-cg*target)/.015
    margin=(neutral-cg)/mac
    battery=(mass*cg-moment)/PACK
    f=np.minimum(pod((battery+nose-.056)/length),pod((battery+nose+.056)/length))
    fits=(.043/(width*f+1.e-10))**2+(.0295/(height*f+1.e-10))**2<=1
    cd=map_coordinates(polar[1],coords,order=1,mode="nearest")
    confidence=map_coordinates(polar[3],coords,order=1,mode="nearest").min(axis=2)
    profile=q*np.sum(cd*(HALF*np.pi/n*np.sin(theta)*chord)[:,None,:],axis=2)
    induced=q*area*np.pi*ar*np.sum(a*a*modes,axis=2)*(1+.22*slope**2)
    ratio=length/np.sqrt(width*height)
    cf=.455/np.log10(length*v/1.5e-5)**2.58
    body=q*cf*wet*(1+60/ratio**3+ratio/400)*1.13
    # Fins, fixed installation and seams, using equivalent flat plate areas.
    other=q*(.00036+.0017*area)
    drag=(profile+induced+body+other)*(1+extra_drag)
    motor,prop_ok=drive(curves,v,drag)
    ok=(fits & prop_ok & (margin>=.04)&(margin<=.12)&(values.max(axis=2)<.88)
        &(values.min(axis=2)>-.15)&(confidence>.80)&(err<.0005)&(err2<.0005)
        &(re.min(axis=2)>=45000)&(re.max(axis=2)<=495000)&(alpha<10)&(alpha>0)
        &(coords[2].max(axis=2)<65)&(coords[2].min(axis=2)>4)
        &(chord.min(axis=1,keepdims=True)>=.108)&(mass/area<3.35))
    fields=dict(v=v,area=area,mass=mass+ballast,alpha=alpha,cl=target,cg=cg,sm=margin,pack=battery,
                profile=profile,induced=induced,body=body,other=other,drag=drag,ld=(mass+ballast)*9.80665/drag,
                confidence=confidence,maxCl=values.max(axis=2),ar=ar,mac=mac,neutral=neutral,
                reMin=re.min(axis=2),err=err,mount=mount,**motor)
    return {k:np.broadcast_to(z,ok.shape) for k,z in fields.items()},ok,y,values,chord

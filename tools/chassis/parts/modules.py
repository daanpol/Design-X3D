"""Assumed mechanical sections. Road forces are inherited from the chassis study."""
from gear import *
from concurrent.futures import ProcessPoolExecutor
al=(69000,.33)
steel=(205000,.30)

def run_gear(task):
    name,h0,h1=task
    for h in [h0,h1]:
        for row in globals()[name](h):save(*row,h)

def rotor(h):
    g=grid([(-136,136),(-10,10),(-136,136)],h)
    x,y,z=g;r=np.hypot(x,z)
    occ=(r<=135)&(r>=49)&(abs(y)<9.6)
    def load(p,surf):
        x,y,z=p.T
        f=np.zeros((len(p),3,1))
        for sign in [-1,1]:
            pick=surf&(sign*y>8)&(abs(z)<42)&(abs(x-110)<14)
            f[pick]=patch(p,pick,[110,9.5*sign,0],np.array([[0.],[-sign/.8],[.5]]))
        return f
    response,p=solid(g,h,occ,lambda x,y,z:np.hypot(x,z)<49+h*1.1,load,(120000,.28))
    for c,f in zip(ids,road):
        val,_=response(abs(f[:1])*265/110)
        yield c+'-Rotor','Brake rotor',c,'Iron proxy','Equivalent solid disc, 270 mm OD, 98 mm bore, 19.2 mm nominal thickness. Friction at 110 mm and pad coefficient 0.40. Bore restrained. No heat, vents or wear.',val

def caliper(h):
    g=grid([(-32,32),(-36,36),(-74,74)],h)
    x,y,z=g;occ=((abs(y)>17)|(x>10))&(abs(z)<74)
    def load(p,surf):
        x,y,z=p.T
        f=np.zeros((len(p),3,1))
        for sign in [-1,1]:
            pick=surf&(sign*y<17+h)&(sign*y>17-h)&(abs(z)<42)&(abs(x+11)<14)
            f[pick]=patch(p,pick,[-11,17*sign,0],np.array([[0.],[sign/.8],[-.5]]))
        return f
    response,p=solid(g,h,occ,lambda x,y,z:(y< -36+h)&(abs(abs(z)-54)<10)&(abs(x)<16),load,al)
    for c,f in zip(ids,road):
        val,_=response(abs(f[:1])*265/110)
        yield c+'-Caliper','Brake caliper',c,'Aluminium proxy','C section inside the rendered envelope. Equal opposing pad forces and combined drag reacted at two assumed inboard mount pads. No hydraulic pressure, heat or bolt preload.',val

def coil(h):
    for axle in ['F','R']:
        vehicle=st.corners[axle+'L']
        span=np.linalg.norm(np.subtract(vehicle['tower'],vehicle['spring']))-185
        g=grid([(-49,49),(-49,49),(-7,span+7)],h)
        x,y,z=g;r=np.hypot(x,y)
        turns=245/32;lead=span/turns
        a=np.arctan2(y,x)/(2*np.pi)
        t=a+np.round(z/lead-a)
        occ=((r-42)**2+(z-t*lead)**2<=6.6**2)&(t>=0)&(t<=turns)
        def load(p,surf):
            x,y,z=p.T
            pick=surf&(z>span-lead*.76)&(z>lead*(np.arctan2(y,x)/(2*np.pi)+np.round(z/lead-np.arctan2(y,x)/(2*np.pi))))
            f=np.zeros((len(p),3,1))
            f[pick]=patch(p,pick,[0,0,span],np.array([[0.],[0.],[-1.]]))
            return f
        response,p=solid(g,h,occ,lambda x,y,z:z<lead*.76,load,steel)
        for side in ['L','R']:
            c=axle+side
            val,_=response(np.linalg.norm(F[:-1,index[c+'tower'],:3],axis=1)[None])
            yield c+'-Coil','Coil spring',c,'Spring steel proxy','Full coilover demand on the helical wire. Lower 0.76 turn region fixed. Axial force spread over the upper seat. Large displacement invalidates the linear solution. Coil clash, preload and damper share are unknown.',val

def rack(h):
    g=grid([(-377,377),(-28,28),(-28,28)],h)
    x,y,z=g;r=np.hypot(y,z)
    occ=(abs(x)<375)&(r<=27)&(r>=20)
    def load(p,surf):
        x,y,z=p.T
        f=np.zeros((len(p),3,6))
        for i,s in enumerate([1,-1]):
            pick=surf&(s*x>375-h)
            f[pick,:,3*i:3*i+3]=patch(p,pick,[s*375,0,0],np.eye(3))
        return f
    response,p=solid(g,h,occ,lambda x,y,z:(abs(abs(x)-188)<9)&(np.hypot(y,z)>25),load,steel)
    val,_=response(np.vstack([F[:-1,index[c+'rack'],:3].T[[1,0,2]] for c in ('FL','FR')]))
    yield 'F-Rack','Rack housing','F','Steel proxy','750 mm long tube, 54 mm OD and 7 mm wall, rings fixed at ±188 mm. Tie forces use the study pickup. The rendered front rack is 40 mm higher. No gear teeth, bearings or column.',val

def pins(h):
    g=grid([(-17,17),(-17,17),(-19,19)],h)
    x,y,z=g;occ=(np.hypot(x,y)<=16)&(abs(z)<19)
    def load(p,surf):
        x,y,z=p.T;pick=surf&(z>19-h)
        f=np.zeros((len(p),3,3))
        f[pick]=patch(p,pick,[0,0,19],np.eye(3))
        return f
    response,p=solid(g,h,occ,lambda x,y,z:z< -19+h,load,steel)
    for c in ids:
        for i,k in [('Upper pin','Uprightupper'),('Ball pin','Uprightball'),('Tie pin','Uprighttie'),('Bar pin','Lower armbar')]:
            val,_=response(F[:-1,index[c+k],:3].T)
            yield c+'-'+i.split()[0]+'Pin',i,c,'Steel proxy','32 mm solid pin with 38 mm cantilever span. Full joint resultant on the free end. No ball socket, clearance, threads or taper.',val

def links(h):
    for kind in ['Tie','Bar','Rod']:
        for axle in ['F','R']:
            p=st.corners[axle+'L']
            b,a,r,tag={'Tie':(p['rack'],p['tie'],10,'rack'),'Bar':(P[axle+'Lbar'],p['bar'],9,'bar'),'Rod':(p['tower'],p['spring'],12,'tower')}[kind]
            length=np.linalg.norm(np.subtract(a,b))
            g=grid([(-r,r),(-r,r),(0,length)],h)
            x,y,z=g;occ=(np.hypot(x,y)<=r)&(z<length)
            def load(p,surf):
                x,y,z=p.T;pick=surf&(z>z.max()-.1*h)
                f=np.zeros((len(p),3,3))
                f[pick]=patch(p,pick,[0,0,length],np.eye(3))
                return f
            response,pts=solid(g,h,occ,lambda x,y,z:z<.1*h,load,steel)
            for s in ['L','R']:
                c=axle+s
                amplitude=np.zeros((3,11))
                force=F[:-1,index[c+tag],:3]
                if kind=='Bar':
                    arm=np.subtract(st.corners[c]['bar'],P[c+'bar']);axis=arm/np.linalg.norm(arm)
                    amplitude[2]=force@axis
                    amplitude[0]=force[:,2]*np.sqrt(1-axis[2]**2)
                else:amplitude[2]=np.linalg.norm(force,axis=1)
                val,_=response(amplitude)
                note={'Tie':'Axial force along the analysis hardpoints. The rendered front rack is 40 mm higher. No thread roots or instability.',
                  'Bar':'Inclined link modelled as a cantilever transferring vertical anti-roll demand and the resulting moment. Pin-ended geometry would need a different load path.',
                  'Rod':'Upper bound with the full axial coilover demand assigned to the solid damper rod. The true damping force depends on velocity and valving. No buckling or seals.'}[kind]
                title={'Tie':'Tie rod' if axle=='F' else 'Toe link','Bar':'Anti-roll link','Rod':'Damper rod'}[kind]
                yield c+'-'+kind,title,c,'Steel proxy','%d mm nominal diameter. '%(r*2)+note,val

if __name__=='__main__':
    stamp('Started module solids')
    jobs=[('rotor',3.2,2.4),('caliper',3.,2.),('coil',2.4,1.8),('rack',3.5,2.6),('pins',2.5,1.6),('links',2.5,1.8)]
    if len(sys.argv)>1:jobs=[j for j in jobs if j[0] in sys.argv]
    with ProcessPoolExecutor(max_workers=4) as pool:list(pool.map(run_gear,jobs))
    stamp('Finished module solids')

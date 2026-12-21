"""Left-front NA Miata. X forward, Y outboard, Z up. mm, N and kg.
The tyre and upright are one free body including the brake. See docs/wishbone.md.
"""
import json
from itertools import product
from pathlib import Path
import numpy as np

MASS, G, FRONT = 1080., 9.80665, .51
WB, TRACK, CG = 2266., 1410., 460.
ROLL, BIAS, BAR = .55, .71, .28
# Lower and upper pivot geometry based on Swenson's arm drawings, rounded
# to a horizontal lower hinge. Damper, link and steering coordinates assumed.
POINTS = dict(front=[0,0,0], rear=[-325,0,0], ball=[35,343,0],
              upper=[15,290,210], upperFront=[125,45,187], upperRear=[-85,45,177],
              tyre=[37,375,-179], wheel=[37,375,86],
              tie=[155,350,20], rack=[150,45,20],
              spring=[4,246,22], tower=[0,135,440], bar=[55,144,0])
# Positive turn = right turn, left front outside. Bump factors multiply static Fz.
EVENTS = [
    ("Static",0.,0.,1.,0.),
    ("Symmetric bump",0.,0.,3.,0.),
    ("Hard braking",1.,0.,1.,0.),
    ("Outside turn",0.,1.,1.,0.),
    ("Trail braking",.60,.65,1.,0.),
    ("Inside turn",0.,-.9,1.,0.),
    ("Single-wheel bump",0.,0.,2.5,700.),
]
def unit(v):
    return v/np.linalg.norm(v)


def solve(event, *, cg=CG, roll=ROLL, bar=BAR, dy=0, dz=0, mass=MASS):
    name,brake,turn,bump,link = event
    p = {k:np.array(v,float) for k,v in POINTS.items()}
    p["spring"][1] += dy
    p["rack"][2] += dz
    w = mass*G
    axle = w*(FRONT+brake*cg/WB)
    transfer = w*turn*cg/TRACK*roll
    normal = axle/2+transfer
    if not (0<normal<axle<w) or w*(1-FRONT-brake*cg/WB)/2 <= abs(w*turn*cg/1428*(1-roll)):
        raise ValueError("Wheel lift invalidates four-wheel model")
    # Proportional left/right allocation on the front axle. Rear axle
    # supplies the rest of the longitudinal and lateral demand.
    road = np.array([-w*brake*BIAS,-w*turn*FRONT,axle])*normal/axle
    road[2] += (bump-1)*FRONT*w/2
    mu = np.hypot(*road[:2])/road[2]
    rear_mu = np.hypot(brake*(1-BIAS),turn*(1-FRONT))/(1-axle/w)
    if max(mu,rear_mu)>1.10:
        raise ValueError("Exceeded the assumed high-grip envelope")
    # Unknowns = two link forces in the upper wishbone plane, tie force,
    # and three components at the lower ball. Take moments about lower ball.
    B,U,T = p["ball"],p["upper"],p["tie"]
    arm = lambda a: a-B
    dirs = np.array([unit(p["upperFront"]-U),unit(p["upperRear"]-U),unit(p["rack"]-T)])
    matrix = np.cross([arm(U),arm(U),arm(T)],dirs).T
    q = np.linalg.solve(matrix,-np.cross(arm(p["tyre"]),road))
    top = q[:2]@dirs[:2]
    steer = q[2]*dirs[2]
    ball = road+top+steer  # force ON lower arm
    # Positive roll resists the outside wheel's upward motion. Bar share
    # defined as fraction of the wheel transfer moment about the hinge.
    anti = np.array([0.,0.,-bar*transfer*p["tyre"][1]/p["bar"][1]-link])
    spring = unit(p["spring"]-p["tower"])
    moment = np.cross(B,ball)+np.cross(p["bar"],anti)
    spring *= -moment[0]/np.cross(p["spring"],spring)[0]
    moment += np.cross(p["spring"],spring)
    # Ideal hinge, equal share of longitudinal thrust for the free-body table.
    # The FE fixture solves its own reactions at the two clamped bands.
    total = ball+spring+anti
    rear = np.array([-total[0]/2,-moment[2]/p["rear"][0],moment[1]/p["rear"][0]])
    front = -total-rear
    errors = [np.linalg.norm(road+top+steer-ball),np.linalg.norm(total+front+rear),
              np.linalg.norm(matrix@q+np.cross(arm(p["tyre"]),road)),
              np.linalg.norm(moment+np.cross(p["rear"],rear))]
    if max(errors)>1e-6 or spring[2]>=0:
        raise ValueError((name,"equilibrium or spring sign",errors))
    vectors = dict(tyre=road,upper=top,tie=steer,ball=ball,spring=spring,bar=anti,front=front,rear=rear)
    return dict(name=name,brake=brake,turn=turn,bump=bump,extraLink=link,transfer=transfer,mu=mu,
                rearMu=rear_mu,errors=errors,forces={k:v.tolist() for k,v in vectors.items()})


def study():
    cases=[]
    for event in EVENTS:
        row=solve(event)
        sweep=[solve(event,cg=h,roll=r,bar=b,dy=y,dz=z) for h,r,b,y,z in
               product([420,500],[.50,.60],[.15,.40],[-12,12],[-15,15])]
        row["sensitivity"]={}
        for name in ("ball","spring","bar"):
            vals=[np.linalg.norm(t["forces"][name]) for t in sweep]
            row["sensitivity"][name]=[min(vals),max(vals)]
        cases.append(row)
    return dict(points=POINTS,cases=cases,mass=MASS,g=G,front=FRONT,wheelbase=WB,track=TRACK,
                cg=CG,roll=ROLL,bias=BIAS,bar=BAR,sweep=len(sweep))


if __name__=="__main__":
    import sys
    d=study()
    path=Path(sys.argv[1])
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_text(json.dumps(d,indent=2,allow_nan=False)+"\n")
    for c in d["cases"]:
        print(c["name"],"mu",round(c["mu"],3),round(c["rearMu"],3),
              *[k+str(np.rint(c["forces"][k]).astype(int)) for k in ("tyre","ball","spring","bar")])

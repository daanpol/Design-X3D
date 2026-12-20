"""Fit cruise power to UIUC Volume 1 wind tunnel data, SI except rpm and Kv."""
from pathlib import Path
from urllib.request import urlopen
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT/".work"/"uiuc"
URL = "https://m-selig.ae.illinois.edu/props/volume-1/data/apce_9x6_"
GROUPS = [[(988,4003)],[(990,5000),(989,5013)],[(992,6015),(991,6038)],[(993,6701),(994,6715)]]
RHO, DIAM, KV, R, I0 = 1.225, .2286, 950, .134, .45
ENERGY = 11.1*2.2*.80


def data():
    CACHE.mkdir(parents=True,exist_ok=True)
    curves=[]
    for group in GROUPS:
        tables=[]
        for code,rpm in group:
            name=f"rd{code:04d}_{rpm}.txt"
            path=CACHE/name
            if not path.exists():
                with urlopen(URL+name,timeout=20) as response:
                    txt=response.read(32768)
                if txt.split()[:4]!=[b"J",b"CT",b"CP",b"eta"]:
                    raise ValueError(f"Bad propeller measurement header {name}")
                path.write_bytes(txt)
            table=np.loadtxt(path,skiprows=1)
            if table.shape[1]!=4 or not np.isfinite(table).all():
                raise ValueError(f"Bad UIUC file {name}")
            tables.extend(table.tolist())
        curves.append(np.array(sorted(tables)).T[:3])
    return curves


def drive(curves,v,drag):
    """Match thrust by bisection. No extrapolation beyond measured operating points."""
    knots=np.array([4003,5006.5,6026.5,6708])
    def at(rpm):
        n=rpm/60
        j=v/(n*DIAM)
        ids=np.clip(np.searchsorted(knots,rpm)-1,0,2)
        w=(rpm-knots[ids])/(knots[ids+1]-knots[ids])
        def blend(values):
            low=np.choose(ids,values)
            return low+w*(np.choose(ids+1,values)-low)
        ct=blend([np.interp(j,x,t) for x,t,p in curves])
        cp=blend([np.interp(j,x,p) for x,t,p in curves])
        return RHO*n**2*DIAM**4*ct, RHO*n**3*DIAM**5*cp, j
    a,b=np.full_like(v,knots[0],dtype=float),np.full_like(v,knots[-1],dtype=float)
    for _ in range(19):
        rpm=(a+b)/2
        thrust,shaft,j=at(rpm)
        a,b=np.where(thrust<drag,rpm,a),np.where(thrust<drag,b,rpm)
    amps=shaft*KV/rpm+I0
    volts=rpm/KV+R*amps
    power=amps*volts/.94+2.0
    ok=(abs(thrust-drag)<.001)&(j>.20)&(j<.78)&(volts<10.5)&(amps<14)&(shaft>drag*v)
    return dict(rpm=rpm,power=power,shaft=shaft,amps=amps,volts=volts,advance=j,
                km=ENERGY*3.6*v/power,minutes=60*ENERGY/power),ok


if __name__=="__main__":
    for x,t,p in data():
        print(len(x),x.min(),x.max())

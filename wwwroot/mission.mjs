import {evaluate} from "./surface.mjs";

export const modes=["active","reference","light"];
export const keys=["climb","cruise","turn","glide","approach"];

export function checkStudy(d){
  if(d?.status!=="wing-mission"||d.rows?.length!==keys.length||
    !(d.energy>0)||!(d.hardwareKg>=0))throw Error("Choose a completed flight study.");
  for(const [i,p] of d.rows.entries()){
    if(p.key!==keys[i])throw Error("Missing flight phase.");
    for(const mode of modes){
      const r=p[mode];
      if(!r||r.phase!==p.key||!(/^[a-f0-9]{32}$/).test(r.geometry)||
        !(r.v>0&&r.power>0&&r.ld>0&&r.panelCount===912&&Math.abs(r.cm)<.00002&&Math.abs(r.residual)<.00002)||
        r.cg!==d.base.cg||r.pack!==d.base.pack||Math.abs(r.mass-d.base.mass-(mode==="light"?0:d.hardwareKg))>1.e-9)
        throw Error("Inconsistent installation or untrimmed result.");
      for(const pin of d.base.cage.pins){
        if(r.cage.points[pin].some((x,j)=>x!==d.base.cage.points[pin][j]))throw Error("A locked control moved.");
      }
    }
  }
}

// Compare equal climb height, level turn time and available charge. Cruise
// fills the remaining budget. Distances are along the horizontal track.
export function mission(d,mode,{height,turnMinutes,watts}){
  if(!modes.includes(mode)||![height,turnMinutes,watts].every(x=>Number.isFinite(x)&&x>=0))
    throw Error("Invalid mission inputs.");
  const rows=d.rows.map(p=>p[mode]);
  const overhead=mode==="active"?watts:0;
  const seconds=[height/rows[0].vertical,0,60*turnMinutes,-.75*height/rows[3].vertical,-.25*height/rows[4].vertical];
  if(seconds.some(t=>!Number.isFinite(t)||t<0))throw Error("Invalid climb or descent.");
  const rates=rows.map(r=>r.power+overhead);
  const remaining=d.energy*3600-seconds.reduce((e,t,i)=>e+t*rates[i],0);
  if(remaining<0)return null;
  seconds[1]=remaining/rates[1];
  const phases=rows.map((r,i)=>({
    key:r.phase,seconds:seconds[i],wh:seconds[i]*rates[i]/3600,
    km:seconds[i]*r.v*Math.cos(r.path*Math.PI/180)/1000
  }));
  return {phases,km:phases.reduce((v,p)=>v+p.km,0),minutes:seconds.reduce((a,b)=>a+b)/60};
}

export function breakEven(d,settings,mode){
  const goal=mission(d,mode,settings);
  const distance=watts=>mission(d,"active",{...settings,watts})?.km??-Infinity;
  if(!goal||distance(0)<goal.km)return null;
  let a=0,b=10;
  for(let i=0;i<32;i++){
    const m=(a+b)/2;
    if(distance(m)>goal.km)a=m;
    else b=m;
  }
  return (a+b)/2;
}

// Move complete sections around the cubic quarter-chord line. This preview
// is used only between saved poses. Endpoints display the exact imported STL.
export function transition(mesh,from,to){
  function rails(cage){
    const grid=evaluate(cage,631,2);
    return grid.points.slice(0,631).map(([x,y,z],i)=>{
      const [a,,b]=grid.points[631+i];
      return [x+.25*(a-x),z+.25*(b-z),Math.atan2(b-z,a-x)];
    });
  }
  const start=rails(from),end=rails(to);
  const {positions:p,normals:n,indices}=mesh;
  const positions=p.slice(),normals=n.slice();
  return t=>{
    const transform=start.map(([x,z,a],i)=>{
      const [u,v,b]=end[i];
      return [x,z,x+t*(u-x),z+t*(v-z),Math.cos((b-a)*t),Math.sin((b-a)*t)];
    });
    for(let i=0;i<p.length;i+=3){
      const y=Math.abs(p[i+1]);
      if(y<=120)continue;
      const [x,z,u,v,c,s]=transform[Math.min(630,Math.round(y-120))];
      positions[i]=u+(p[i]-x)*c-(p[i+2]-z)*s;
      positions[i+2]=v+(p[i]-x)*s+(p[i+2]-z)*c;
      normals[i]=n[i]*c-n[i+2]*s;
      normals[i+2]=n[i]*s+n[i+2]*c;
    }
    return {positions,normals,indices};
  };
}

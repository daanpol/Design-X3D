// Local normal displacements are fractions of one cage pitch. A thickness
// change moves opposite skins apart. A bend translates both in one direction.
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const sub=(a,b)=>a.map((v,k)=>v-b[k]);
const clamp=(v,a,b)=>Math.max(a,Math.min(v,b));
const smooth=t=>{t=clamp(t,0,1);return t*t*(3-2*t);};

// Pair only mutual, inward-facing neighbours across a rib. Do not join
// parallel surfaces across a slot. Ambiguous regions use a one-sided move.
export function opposite({points,pitch:h},normals){
  const key=(x,y,z)=>x+2048*y+4194304*z;
  const bins=new Map(),best=new Int32Array(points.length).fill(-1);
  const coords=points.map(p=>p.map((x,k)=>Math.floor((x-points[0][k])/(3*h))));
  coords.forEach((v,i)=>{
    const id=key(...v);
    if(!bins.has(id))bins.set(id,[]);
    bins.get(id).push(i);
  });
  coords.forEach(([x,y,z],i)=>{
    let score=Infinity;
    for(let a=x-2;a<=x+2;a++)for(let b=y-2;b<=y+2;b++)for(let c=z-2;c<=z+2;c++){
      const bin=bins.get(key(a,b,c));
      if(!bin)continue;
      for(const j of bin){
        if(dot(normals[i],normals[j])>-.6)continue;
        const v=sub(points[j],points[i]),d=Math.hypot(...v);
        if(d>6*h||d<.2*h)continue;
        const s=-dot(normals[i],v)/d,t=dot(normals[j],v)/d;
        if(s<.86||t<.86)continue;
        const loss=d/h+8*(2-s-t);
        if(loss<score){score=loss;best[i]=j;}
      }
    }
  });
  return Array.from(best,(j,i)=>j>=0&&best[j]===i?j:-1);
}

export const attemptsPerStep=4;
export function organicSettings(depth,misses,opt={}){
  const [strategy,gain,trim,fair]=[
    ["Load paths",.23,.09,.19],["Rib balance",.16,.045,.08],
    ["Junctions",.105,.02,.22],["Fine trim",.06,.08,.04]
  ][Math.min(misses,attemptsPerStep-1)];
  const rate=Math.pow(.8,depth);
  return {organic:true,strategy,gain:gain*rate,trim,fair:fair*rate,
    thickness:opt.thickness??1,bend:opt.bend??.7,fillet:opt.fillet??1,freeze:2};
}

// A changed set of shape controls defines a new search, not a retry.
export function missesFor(run,row,allowance,opt){
  const p=organicSettings(0,0,opt);
  return (run.cageTrials||[]).filter(t=>t.strategy&&!t.to&&t.from===row.id&&
    t.allowance===allowance&&["thickness","bend","fillet"].every(k=>t.params[k]===p[k])).length;
}

export function evolveField(cage,field,params){
  const {points:p,pitch:h}=cage;
  const {free,normals:n,near,demand,lap,load,weights}=field;
  const pairs=opposite(cage,n);
  // Retain a buffer for Catmull-Clark's two levels of neighbourhood influence.
  for(let k=0;k<params.freeze;k++){
    const old=free.slice();
    free.forEach((v,i)=>{free[i]=Math.min(v,...near[i].map(j=>old[j]));});
  }
  let total=0,balance=0;
  free.forEach((v,i)=>{if(v){total+=v*weights[i];balance+=v*weights[i]*demand[i];}});
  if(!total)throw Error("No free cage region beyond the interface buffer.");
  const hot=demand.map((d,i)=>free[i]?d-balance/total:0);
  // Signed normal curvature along each cage edge, in inverse mm. Fill a
  // stressed concave transition and spread the blend over its neighbours.
  let junctions=0,paired=0,trimStops=0;
  const corner=p.map((v,i)=>{
    if(!free[i])return 0;
    let concave=0;
    for(const j of near[i]){
      const e=sub(p[j],v);
      const k=2*dot(n[i],e)/Math.max(dot(e,e),.04*h*h);
      concave=Math.max(concave,k);
    }
    const amount=smooth((concave*h-.10)/.38)*smooth((hot[i]+.14)/.84);
    if(amount>.05)junctions++;
    return amount;
  });
  const blur=x=>x.map((v,i)=>.5*v+.5*near[i].reduce((a,j)=>a+x[j],0)/near[i].length);
  const fillet=blur(blur(corner));
  const size=hot.map((d,i)=>{
    const j=pairs[i];
    if(j<0||!free[j])return params.thickness*(d-params.trim);
    if(j>i)paired++;
    const shared=params.thickness*((d+hot[j])/2-params.trim);
    const bend=params.bend*(d-hot[j])/2;
    return shared+bend;
  });
  const raw=size.map((v,i)=>free[i]?params.gain*(v+params.fillet*.72*fillet[i])+params.fair*lap[i]:0);
  const offset=blur(raw);
  pairs.forEach((j,i)=>{
    if(j<i)return;
    const distance=Math.hypot(...sub(p[i],p[j]))/h;
    const shrink=-Math.min(0,offset[i]*free[i])-Math.min(0,offset[j]*free[j]);
    const limit=Math.max(0,distance-1.6);
    if(shrink<=limit)return;
    trimStops++;
    if(offset[i]<0)offset[i]*=limit/shrink;
    if(offset[j]<0)offset[j]*=limit/shrink;
  });
  field.offset=offset;
  return {paired,junctions,trimStops,stressSamples:load.filter(Number.isFinite).length};
}

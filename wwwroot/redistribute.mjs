import {seatField,bearing,finish} from "./seat-study.mjs";
import {materials,machines} from "./studio.mjs";
import {extent} from "./surface-field.mjs";
import {sampleStress,propose} from "./cage-search.mjs";
import {readStl} from "./mesh.js";

const smooth=x=>x<=0?0:x>=1?1:x*x*(3-2*x);
export function energyMap(cut,fields,cage){
  return sampleStress(readStl(cut.bytes),fields.energy,cage);
}

// Approximate local swept volume with vertex tributary areas. Only a
// rebuilt and machined solid can pass the actual weight limit.
function neighbours({points,faces}){
  const area=new Float64Array(points.length),links=points.map(()=>[]);
  for(const face of faces){
    const [a,b,c,d]=face.map(i=>points[i]);
    const [x,y,z]=c.map((v,k)=>v-a[k]),[u,v,w]=d.map((q,k)=>q-b[k]);
    const weight=Math.hypot(y*w-z*v,z*u-x*w,x*v-y*u)/8;
    face.forEach((id,j)=>{area[id]+=weight;links[id].push(face[(j+1)%4]);});
  }
  return {links,area};
}

export function redistribution(start,cage,plan,demand,energy,{gain=.54,rib=.10,pins=[],collar=null}={}){
  const b=bearing(plan),seat=seatField(start,cage,b,demand);
  const {links,area}=neighbours(cage);
  if(energy.length!==links.length||!energy.some(x=>x>0))throw Error("Missing strain energy map.");
  let use=energy.map(x=>Number.isFinite(x)?x:0);
  for(let pass=0;pass<4;pass++)use=use.map((x,i)=>
    .5*(x+links[i].reduce((sum,j)=>sum+use[j],0)/links[i].length));
  const add=[],remove=[];
  for(const [i,p] of start.points.entries()){
    const [x,y,z]=p;
    const r=Math.hypot(x-b.x,z-b.z),depth=(y-b.y)*b.sign;
    let free=1;
    for(const t of plan.slice(0,2)){
      const radius=Math.max(t.radius,(t.feature?.diameter||0)/2);
      free*=smooth((Math.hypot(x-t.center[0],z-t.center[2])-radius-1.6)/3.2);
    }
    for(const pin of pins){
      const gap=Math.hypot(...p.map((v,k)=>v-pin.center[k]))-pin.radius;
      // Include the subdivision support and nearby nearly coplanar facets
      // whose triangulation can otherwise change during a Boolean cut.
      free*=smooth(gap/start.pitch-6.5);
    }
    // Preserve the seat comparison volume and the cylindrical pilots.
    const outside=smooth((r-b.R-6)/5);
    const rear=smooth((depth-b.D-6)/6)*smooth((r-b.r-2)/4);
    const allowed=Math.max(outside,rear);
    const sector=Math.round((Math.atan2(z-b.z,x-b.x)/Math.PI/2+1)*96)%96;
    const repair=collar?collar[sector]*smooth((r-b.R+2.6)/1.8)*smooth((b.R+5-r)/3)*smooth((8-depth)/4):0;
    const wall=Math.max(repair,seat.free[i]*seat.demand[i]*gain);
    const web=rib*outside*smooth((use[i]-2.35)/2.8);
    add.push(free*Math.min(.4,wall+web));
    remove.push(free*allowed*(1-smooth((use[i]-.07)/.65))*(1-smooth(wall/.03)));
  }
  const estimate=arr=>arr.reduce((v,x,i)=>v+x*area[i]*cage.pitch*.0027,0);
  return {add,remove,estimate,normals:seat.normals};
}

export function moveStock(start,cage,field,factor){
  const shift=field.add.map((x,i)=>x-field.remove[i]*factor);
  const free=shift.map(v=>Math.abs(v)>1e-10?1:0);
  return propose(cage,start,{free,normals:field.normals,demand:shift,lap:free},{gain:1,trim:0,fair:0}).cage;
}

export function wallRings(plan,wall){
  const b=bearing(plan);
  if(!(wall>=.5&&wall<=4))throw Error("Choose a wall from 0.5 to 4 mm.");
  return [
    ...plan.slice(0,2).map((t,index)=>({index,z:0,height:14,r:t.radius,wall})),
    {index:2,z:b.sign*((2.5+b.D)/2-(plan[2].high-plan[2].low)/2),height:b.D-2.5,r:b.R,wall}
  ];
}

// The lock is in world coordinates on the original cut surface. Compare
// actual vertices in both directions as well as freezing the control net.
export function inspectStock(cut,pins,original){
  const mesh=readStl(cut.bytes),span=extent(mesh);
  if(span.some((v,i)=>v>machines.powder.travel[i]))throw Error("Powder bed travel exceeded.");
  const protectedPoints=new Set(),p=mesh.positions;
  for(const {center:[x,y,z],radius} of pins){
    for(let i=0;i<p.length;i+=3){
      if((p[i]-x)**2+(p[i+1]-y)**2+(p[i+2]-z)**2<=radius**2)
        protectedPoints.add(p[i]+","+p[i+1]+","+p[i+2]);
    }
  }
  if(pins.length&&!protectedPoints.size)throw Error("The lock misses the machined surface.");
  if(original&&(original.size!==protectedPoints.size||[...original].some(v=>!protectedPoints.has(v))))
    throw Error("A locked patch would change. No edits applied.");
  return {protectedPoints,span};
}

const mass=cut=>cut.volume*materials.al.density/1000;

// Find thin sectors by intersecting the actual STL with a plane at the
// front of the load patch. The full-volume ring test remains decisive.
export function collarDemand(cut,plan,wall){
  if(cut.stock[2])return null;
  const {x:X,y:Y,z:Z,sign,R}=bearing(plan),y=Y+sign*2.5;
  const {positions:p,indices:t}=readStl(cut.bytes);
  const radii=new Float64Array(96).fill(Infinity);
  const rays=Array.from(radii,(_,i)=>[Math.cos(i*Math.PI/48),Math.sin(i*Math.PI/48)]);
  for(let k=0;k<t.length;k+=3){
    let a=3*t[k],b=3*t[k+1],c=3*t[k+2];
    const A=p[a+1]<y,B=p[b+1]<y,C=p[c+1]<y;
    if(A===B&&B===C)continue;
    if(A===B)[a,c]=[c,a];else if(A===C)[a,b]=[b,a];
    const at=(j,d)=>p[a+d]+(p[j+d]-p[a+d])*(y-p[a+1])/(p[j+1]-p[a+1]);
    const x=at(b,0)-X,z=at(b,2)-Z,dx=at(c,0)-X-x,dz=at(c,2)-Z-z;
    for(let i=0;i<96;i++){
      const [u,v]=rays[i],det=u*dz-v*dx;
      if(Math.abs(det)<1e-10)continue;
      const s=(x*v-z*u)/det,r=(x*dz-z*dx)/det;
      if(s>=-1e-7&&s<=1.0000001&&r>R+.002)radii[i]=Math.min(radii[i],r);
    }
  }
  return Array.from(radii,(_,i)=>{
    let need=0;
    for(let j=-10;j<=10;j++){
      const gap=radii[(i+j+96)%96]-R;
      need=Math.max(need,Math.min(.4,(wall+.3-gap)/2)*smooth((10-Math.abs(j))/6));
    }
    return need;
  });
}

// Measure an intermediate grown solid and the net result independently.
// The temporary solid is never a candidate or a simulation input.
export async function balanceStep({start,current,plan,demand,energy,settings,previous,attempt,rings,collar}){
  const {budget,pins}=settings,gain=.54/(1+attempt),rib=.10/(1+attempt);
  const field=redistribution(start,current,plan,demand,energy,{gain,rib,pins,collar});
  const capacity=field.estimate(field.remove);
  if(!(capacity>0))throw Error("No unlocked stock to trim.");
  const target=Math.min(budget-.04,previous-1.2/(1+attempt));
  let factor=(field.estimate(field.add)+previous-target)/capacity;
  const grown=await finish(moveStock(start,current,field,0),plan);
  for(let trial=0;trial<3;trial++){
    const cage=moveStock(start,current,field,factor);
    const cut=await finish(cage,plan,rings);
    const miss=cut.stock.indexOf(false);
    if(miss>=0)throw Error("Insufficient "+settings.wall+" mm collar at bore "+(miss+1)+". Review the wall requirement or locks.");
    const measured=mass(cut);
    if(measured<=budget&&measured<previous&&mass(grown)>previous){
      const balance={factor,gain,rib,added:mass(grown)-previous,removed:mass(grown)-measured};
      return {cage,cut,balance};
    }
    if(factor>=.4)break;
    factor=Math.min(.4,factor+1.15*(measured-target)/capacity);
  }
  throw Error("Unable to meet the mass cap with these locks and travel limits.");
}

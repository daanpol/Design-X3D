import {voxelise,lookup,boundary} from "./volume.mjs";
import {problem} from "./elastic.mjs";
import {gpuSolver} from "./elastic-gpu.mjs";
import {contactKeys,compareContacts} from "./structure-finish.mjs";
import {projectField} from "./surface-field.mjs";
import {readStl} from "./mesh.js";
import {booleanSolid} from "./boolean-solid.mjs";
import {vertexNormals} from "./wrap.mjs";
import {propose} from "./cage-search.mjs";
import {materials} from "./studio.mjs";

export const grids=[
  {name:"Search",h:1,origin:[.07,.08,.04]},
  {name:"Shifted",h:1,origin:[.32,.33,.29]},
  {name:"Finer",h:.8,origin:[.07,.08,.04]}
];

export function bearing(plan){
  const b=plan[2],f=b?.feature;
  if(plan.length!==3||f?.kind!=="seat"||plan.some(t=>t.axis[1]!==1))
    throw Error("This study requires the example arm with a bearing seat on bore 3.");
  if(plan.slice(0,2).some(t=>t.feature?.kind==="thread"||t.feature?.floor>7.5))
    throw Error("Use plain mounting pilots between 8 and 22 mm. A thread or deep recess crosses the fixed patches.");
  if(f.depth<4||f.depth>12||f.diameter<22||f.diameter>26)
    throw Error("Use a seat diameter of 22–26 mm and a depth of 4–12 mm for this analysis grid.");
  const sign=f.side==="high"?-1:1;
  return {x:b.center[0],z:b.center[2],y:b.center[1]+(sign>0?b.low:b.high),sign,
    r:b.radius,R:f.diameter/2,D:f.depth};
}

function quantile(values,f=.95){
  if(!values.length)throw Error("No stress samples in the seat.");
  return values.sort((a,b)=>a-b)[Math.ceil(values.length*f)-1];
}

// Apply a uniform traction on the projected area of the loaded bearing arc,
// and a separate axial load on the annular step. All dimensions in mm.
export function bearingContacts(g,plan,up){
  const {x:X,y:Y,z:Z,R,r,D,sign}=bearing(plan),h=g.h;
  const supports=[],loads=[],thrust=[],zones=new Uint8Array(g.xyz.length);
  boundary(g,new Uint8Array(g.xyz.length).fill(1),(i,f)=>{
    const p=g.xyz[i].map((v,k)=>g.origin[k]+h*(v+(k===(f>>1)?(f&1):.5)));
    const [x,y,z]=p,d=sign*(y-Y),a=x-X,c=z-Z,rho=Math.hypot(a,c);
    if(f===(up?4:5)&&(up?c>0:c<0)&&Math.abs(a)<.85*R&&Math.abs(rho-R)<.55*h&&d>=2.5&&d<D-.25*h){
      loads.push([i,f]);zones[i]|=2;
    }
    if(f===(sign>0?2:3)&&Math.abs(d-D)<.55*h&&rho>r+.15*h&&rho<R-.15*h){
      thrust.push([i,f]);zones[i]|=2;
    }
    for(const hole of plan.slice(0,2)){
      const dx=x-hole.center[0],dz=z-hole.center[2];
      if((f>>1)===1||y<8||y>22||Math.abs(Math.hypot(dx,dz)-hole.radius)>.55*h)continue;
      if((f<2?dx:dz)*(f&1?1:-1)>=0)continue;
      supports.push([i,f]);zones[i]|=1;
    }
  });
  if(loads.length<12||thrust.length<30||supports.length<100)throw Error("Insufficient contact faces on the seat or mounting pilots.");
  return {supports,loads,zones,cases:[{faces:thrust,direction:sign>0?3:2,force:280,weight:1}]};
}

// Freeze the comparison population at the *initial* material points. Newly
// grown, lightly loaded cells cannot dilute the stress statistic.
function samples(g,b,reference){
  if(reference)return reference;
  const {x:X,y:Y,z:Z,R,r,D,sign}=b,points=[];
  for(const q of g.xyz){
    const p=q.map((v,k)=>g.origin[k]+g.h*(v+.5));
    const a=p[0]-X,c=p[2]-Z,d=(p[1]-Y)*sign,rho=Math.hypot(a,c);
    if(d>=1.8&&d<D+3&&rho>=r&&rho<=R+4)points.push(p);
  }
  return points;
}
const bins=48;
const sector=(a,c)=>Math.floor((Math.atan2(c,a)/Math.PI/2+1)*bins)%bins;
export function localField(g,b,points,stress){
  const values=[],byAngle=Array.from({length:bins},()=>[]);
  for(const p of points){
    const i=lookup(g,...p.map((x,k)=>Math.floor((x-g.origin[k])/g.h)));
    if(i<0)throw Error("Lost a reference material point near the bearing.");
    const v=stress[i];
    values.push(v);
    byAngle[sector(p[0]-b.x,p[2]-b.z)].push(v);
  }
  const demand=byAngle.map(group=>group.length?Math.sqrt(group.reduce((sum,v)=>sum+v*v,0)/group.length):0);
  return {p95:quantile(values),peak:values.at(-1),demand};
}

export async function analyse(cut,plan,frame,up,reference,overlay=true,options={}){
  const b=bearing(plan),mesh=readStl(cut.bytes);
  const g=voxelise(mesh,240,1800000,false,frame);
  const contacts=bearingContacts(g,plan,up);
  if(options.reverse){
    const reverse=bearingContacts(g,plan,!up);
    contacts.cases.push({faces:reverse.loads,direction:up?4:5,force:500,weight:1});
  }
  let keys=contactKeys(g,contacts,frame.origin);
  if(reference){
    // A thickened lip can expose extra eligible faces. Keep the initial
    // traction footprint exactly and reject any lost contact face.
    const patches=[contacts.supports,contacts.loads,...contacts.cases.map(c=>c.faces)];
    patches.forEach((list,k)=>{
      const keep=new Set(reference.keys[k]);
      const matched=list.filter((_,i)=>keep.has(keys[k][i]));
      list.splice(0,list.length,...matched);
    });
    keys=contactKeys(g,contacts,frame.origin);
    const change=compareContacts(reference.keys,keys);
    if(change.some(c=>c.added||c.removed))throw Error("Load or support faces changed. "+JSON.stringify(change));
  }
  const points=samples(g,b,reference?.points);
  const p=problem(g,{...materials.al,direction:up?5:4,force:500},contacts);
  const sys=p.system(new Uint8Array(p.n).fill(1),true);
  const stress=new Float32Array(p.n),motion=new Float32Array(p.n),checks=[];
  const energy=overlay&&options.transfer?new Float32Array(p.n):null;
  const gpu=await gpuSolver(p,true);
  try{
    for(const c of p.scenarios){
      p.choose(c);
      const u=await gpu.solve(sys),v=p.measure(u,sys);
      const local=localField(g,b,points,v.stress);
      if(options.sample){
        const values=points.map(pt=>v.stress[lookup(g,...pt.map((x,k)=>Math.floor((x-g.origin[k])/g.h)))]);
        await options.sample(points,values,projectField(mesh,g,v.stress,v.motion).stress);
      }
      checks.push({direction:c.direction,force:c.force,relative:v.relative,work:v.work,move:v.maxMove,
        peak:v.peak,seatPeak:local.peak,p95:local.p95});
      for(let i=0;i<p.n;i++){
        if(energy)energy[i]+=v.energy[i]*p.n/(v.work*p.scenarios.length);
        stress[i]=Math.max(stress[i],v.stress[i]);
        motion[i]=Math.max(motion[i],v.motion[i]);
      }
    }
    const {p95,peak,demand}=localField(g,b,points,stress);
    const summary={frame,engine:gpu.label,cells:p.n,points:points.length,contacts:keys.map(k=>k.length),
      p95,seatPeak:peak,checks};
    const fields=overlay?projectField(mesh,g,stress,motion):null;
    if(energy)fields.energy=projectField(mesh,g,energy,motion).stress;
    return {summary,demand,fields,reference:{keys,points}};
  }finally{gpu.close();}
}

const smooth=x=>x<=0?0:x>=1?1:x*x*(3-2*x);
// Smooth local angular stress around the seat. Move exterior control points
// along their own normals, tapering to zero at the cut, back and far web.
export function seatField(start,cage,b,demand){
  const blur=demand.map((_,i)=>[1,2,3,4,3,2,1].reduce((s,w,j)=>s+w*demand[(i+j+bins-3)%bins],0)/16);
  const max=Math.max(...blur);
  if(!(max>0))throw Error("No load near the bearing seat.");
  const normals=vertexNormals(cage.points,cage.faces),free=[],load=[];
  for(const [i,[x,y,z]] of start.points.entries()){
    const a=x-b.x,c=z-b.z,d=(y-b.y)*b.sign,rho=Math.hypot(a,c);
    const w=smooth((rho-b.R-.45)/2.6)*smooth((b.R+17-rho)/10)*smooth((b.D+12-d)/12);
    const t=(Math.atan2(c,a)/Math.PI/2+1)*bins-.5,k=Math.floor(t);
    const v=(blur[k%bins]*(1-t+k)+blur[(k+1)%bins]*(t-k))/max;
    free.push(w);
    load.push(v*v);
  }
  return {free,normals,demand:load,lap:free};
}

export function reinforce(start,cage,b,demand,gain){
  return propose(cage,start,seatField(start,cage,b,demand),{gain,trim:0,fair:0});
}

export async function finish(cage,plan,rings=[]){
  const cut=await booleanSolid(cage,plan,rings);
  if(!cut.checks.every(c=>c.ok))throw Error("A bore lost clearance, support or profile accuracy.");
  return cut;
}

// Keep the original arm mass and deflection brief. Assess every mesh
// independently so a noisy improvement on one grid cannot qualify a step.
export function judgeStep(first,previous,next){
  const issues=[];
  if(!(next.mass<=216.06))issues.push("216.06 g mass limit");
  if(next.grids.length!==grids.length)throw Error("Missing check grid.");
  for(const [j,g] of next.grids.entries()){
    const root=first.grids[j],prev=previous.grids[j],fail=msg=>issues.push(g.frame.name+" · "+msg);
    if(!(g.p95<=prev.p95*.998))fail("seat P95 did not improve by 0.2%");
    if(!(g.seatPeak<=prev.seatPeak))fail("seat peak increased");
    if(g.points!==root.points||g.contacts.some((v,k)=>root.contacts[k]!==v))fail("comparison set changed");
    if(g.checks.length!==root.checks.length||g.checks.length<2)throw Error("Missing load case.");
    for(const [k,c] of g.checks.entries()){
      const base=root.checks[k];
      if(!(c.relative<=.001&&c.work>0&&c.work<=base.work&&c.peak<=base.peak*1.02&&c.move<=.1))
        fail((["radial","axial","reversed radial"][k])+" load limit");
    }
  }
  return issues;
}

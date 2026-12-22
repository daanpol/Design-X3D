import {vertexNormals,checkFolds,subdivide} from "./wrap.mjs";
import {lookup} from "./volume.mjs";

const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const diff=(a,b)=>a.map((v,k)=>v-b[k]);
function area(a,b,c){
  const u=diff(b,a),v=diff(c,a);
  return .5*Math.sqrt(Math.max(0,dot(u,u)*dot(v,v)-dot(u,v)**2));
}

// Pool the RMS of peak load-case stresses near each cage point. Only this
// search direction uses the sampled field. Decisions use the full solves.
export function sampleStress(mesh,stress,cage){
  const {positions:p}=mesh,h=cage.pitch;
  if(!(h>0)||stress?.length!==p.length/3)throw Error("Missing stress field. Verify the wrap first.");
  const bins=new Map(),key=(x,y,z)=>x+4096*y+16777216*z;
  const [ox,oy,oz]=cage.points[0];
  for(let i=0;i<stress.length;i++){
    const s=stress[i];
    if(!Number.isFinite(s))continue;
    const id=key(Math.floor((p[i*3]-ox)/h),Math.floor((p[i*3+1]-oy)/h),Math.floor((p[i*3+2]-oz)/h));
    const b=bins.get(id);
    if(b){b[0]+=s*s;b[1]++;}
    else bins.set(id,[s*s,1]);
  }
  return cage.points.map(([x,y,z])=>{
    x=(x-ox)/h-.5;y=(y-oy)/h-.5;z=(z-oz)/h-.5;
    let total=0,w=0;
    for(let k=Math.ceil(z-2);k<=z+2;k++)
      for(let j=Math.ceil(y-2);j<=y+2;j++)
        for(let i=Math.ceil(x-2);i<=x+2;i++){
          const r2=(x-i)**2+(y-j)**2+(z-k)**2;
          if(r2>=4)continue;
          const b=bins.get(key(i,j,k));
          if(!b)continue;
          const a=(1-r2/4)**2;
          total+=a*b[0]/b[1];w+=a;
        }
    return w?Math.sqrt(total/w):NaN;
  });
}

// Work in the input frame, so repeated steps cannot eat into protected
// regions. Taper around fixtures, feature cells, brush locks and cuts.
export function freedom({g,zones,s},p,pitch){
  const u=p.map((x,k)=>(x-g.origin[k])/g.h);
  let d=3*g.h;
  for(let z=Math.floor(u[2])-3;z<=Math.floor(u[2])+3;z++)
    for(let y=Math.floor(u[1])-3;y<=Math.floor(u[1])+3;y++)
      for(let x=Math.floor(u[0])-3;x<=Math.floor(u[0])+3;x++){
        const id=lookup(g,x,y,z);
        if(id<0||!zones[id]&&!s.voids?.[id])continue;
        d=Math.min(d,g.h*Math.hypot(Math.max(0,Math.abs(u[0]-x-.5)-.5),
          Math.max(0,Math.abs(u[1]-y-.5)-.5),Math.max(0,Math.abs(u[2]-z-.5)-.5)));
      }
  let f=clamp((d/g.h-.8)/1.6,0,1);
  function forbid(a){
    for(let j=0;j<a.length;j+=4){
      const gap=Math.hypot(p[0]-a[j],p[1]-a[j+1],p[2]-a[j+2])-a[j+3];
      f=Math.min(f,clamp(gap/pitch-2,0,1));
    }
  }
  for(const pin of s.surfacePaint?.pins||[])forbid(pin.area);
  if(s.surfacePaint?.cuts)forbid(s.surfacePaint.cuts);
  return f*f*(3-2*f);
}

export function direction(m,cage,mesh,stress,origin=cage){
  const {points:p,faces,pitch:h}=cage;
  const normals=vertexNormals(p,faces),near=p.map(()=>[]),weights=p.map(()=>0);
  for(const face of faces){
    const [a,b,c,d]=face.map(i=>p[i]);
    const w=(area(a,b,c)+area(a,c,d))/4;
    face.forEach((v,j)=>{near[v].push(face[(j+1)%4]);weights[v]+=w;});
  }
  let load=sampleStress(mesh,stress,cage);
  const free=p.map((v,i)=>Number.isFinite(load[i])?Math.min(freedom(m,origin.points[i],h),freedom(m,v,h)):0);
  const total=weights.reduce((sum,w,i)=>sum+w*free[i],0);
  const mean=v=>v.reduce((sum,x,i)=>sum+(free[i]?weights[i]*free[i]*x:0),0)/total;
  const relax=values=>values.map((v,i)=>{
    const ids=near[i].filter(j=>Number.isFinite(values[j]));
    return ids.length ? .5*(v+ids.reduce((a,j)=>a+values[j],0)/ids.length) : v;
  });
  for(let i=0;i<4;i++)load=relax(load);
  const avg=mean(load);
  if(!(total>0&&avg>0))throw Error("No movable, stressed cage region. Review the locks or resolution.");
  const demand=load.map(x=>Math.tanh(2*(x/avg-1)));
  const lap=p.map((v,i)=>near[i].reduce((s,j)=>s+dot(diff(p[j],v),normals[i]),0)/(h*near[i].length));
  const balance=mean(demand),shrink=mean(lap);
  return {free,normals,load,near,weights,demand: demand.map((x,i)=>free[i]?x-balance:0),lap:lap.map(x=>x-shrink)};
}

export function propose(cage,origin,field,{gain=.28,trim=.12,fair=.55}={}){
  const {points,faces,pitch:h}=cage,{free,normals,demand,lap}=field;
  const audit={frozen:0,grow:0,trim:0,max:0};
  const moved=points.map((v,i)=>{
    if(!free[i]){audit.frozen++;return v.slice();}
    const step=h*free[i]*clamp(field.offset?.[i]??(gain*(demand[i]-trim)+fair*lap[i]),-.4,.4);
    const delta=diff(v,origin.points[i]).map((x,k)=>x+step*normals[i][k]);
    const factor=Math.min(1,.85*h/(Math.hypot(...delta)||1e-12));
    const next=delta.map((x,k)=>origin.points[i][k]+factor*x);
    const change=dot(diff(next,v),normals[i]);
    if(change>1e-8)audit.grow++;
    if(change< -1e-8)audit.trim++;
    audit.max=Math.max(audit.max,Math.abs(change));
    return next;
  });
  const result={points:moved,faces,pitch:h};
  if(audit.max<h*1e-6)throw Error("No control points can move.");
  for(const [a,b,c,d] of faces){
    for(const [u,v,w] of [[a,b,c],[a,c,d]]){
      const e=diff(points[v],points[u]),f=diff(points[w],points[u]);
      const x=diff(moved[v],moved[u]),y=diff(moved[w],moved[u]);
      // Dot product of old and proposed triangle normals.
      if(dot(e,x)*dot(f,y)-dot(e,y)*dot(f,x)<=0)throw Error("Cage face inverted.");
    }
  }
  checkFolds(result,h);
  const surface=subdivide(subdivide(result));
  checkFolds(surface,h*.4);
  return {cage:result,surface,audit};
}

export function signedMotion(start,cage){
  if(start.points.length!==cage.points.length)throw Error("Different control meshes.");
  const n=vertexNormals(start.points,start.faces);
  return cage.points.map((p,i)=>dot(n[i],diff(p,start.points[i])));
}

export function settings(depth,misses){
  const scale=Math.pow(.68,depth)*Math.pow(.5,misses);
  return {gain:.28*scale,trim:depth ? .14 : .12,fair:.55*scale};
}

// Keep the scale fixed across the search. Work is compliance under a fixed
// load. The case weights affect the score, never the individual guardrails.
export function objective(root,item,loads){
  let work=0,total=0;
  for(const [i,c] of root.checks.entries()){
    const w=loads[i].weight??1;
    work+=w*item.checks[i].work/c.work;total+=w;
  }
  return .35*item.mass/root.mass+.30*work/total+.15*item.move/root.move+
    .10*item.peak/root.peak+.10*item.verification.surface.turn/root.verification.surface.turn;
}

export function judge(root,previous,item,loads,allowance){
  if(!(allowance>=0&&allowance<=10))throw Error("Set a peak rise limit between 0 and 10%.");
  if(!item.checked||!root.checked||item.checks.length!==root.checks.length||loads.length!==root.checks.length)
    throw Error("Incomplete load checks.");
  const reasons=[...item.reasons],v=item.verification;
  if(v.contactReference!==root.id||!v.comparison?.length||v.missing||v.comparison.some(c=>c.added||c.removed))
    reasons.push("contact or lock check failed");
  if(v.pitch!==root.verification.pitch)reasons.push("analysis pitch changed");
  if(!(item.mass<previous.mass))reasons.push("no weight saving");
  if(!(v.surface.turn<=root.verification.surface.turn*1.01))reasons.push("turning rose over 1%");
  reasons.push(...loadIssues(root.checks,item.checks,allowance));
  const score=objective(root,item,loads),gain=objective(root,previous,loads)-score;
  if(!(gain>=.001))reasons.push("score gain below 0.1%");
  return {reasons,score,gain};
}

export function loadIssues(before,after,allowance,moveLimit=Infinity){
  if(!before.length||before.length!==after.length)throw Error("Incomplete load checks.");
  const reasons=[];
  for(const [i,c] of before.entries()){
    const r=after[i],name="LC"+(i+1);
    if(c.force!==r.force||c.direction!==r.direction)throw Error("Load case changed.");
    if(!(r.work>0&&r.work<=c.work&&r.maxMove>0&&r.maxMove<=c.maxMove))reasons.push(name+" lost stiffness");
    if(r.maxMove>moveLimit)reasons.push(name+" exceeds motion limit");
    const cap=c.peak*(1+allowance/100);
    if(!(r.peak>0&&r.peak<=cap))reasons.push(name+" exceeds peak limit ("+r.peak.toPrecision(5)+" vs "+cap.toPrecision(5)+" MPa)");
  }
  return reasons;
}

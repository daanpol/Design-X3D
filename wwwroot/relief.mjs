import {readStl} from "./mesh.js";
import {trial} from "./study-runner.mjs";
import {digest} from "./seat-record.mjs";
import {read} from "./projects.mjs";
import {subdivide} from "./wrap.mjs";
import {fixtureJob,validateCheck,independent,cautions} from "./trade-study.mjs";
import {interfaceIssues} from "./studio.mjs";

const delta=(a,b)=>a.map((x,i)=>x-b[i]);
const norm=p=>Math.hypot(...p);
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const through=f=>f.on&&f.type==="bore"&&f.through;

export function locked({s},p,margin){
  if(s.marks.some(a=>a.kind===4&&norm(delta(p,a.at))<=a.radius+margin))return true;
  for(const pin of s.surfacePaint?.pins??[]){
    for(let i=0;i<pin.area.length;i+=4)
      if(norm(delta(p,pin.area.slice(i,i+3)))<=pin.area[i+3]+margin)return true;
  }
  return false;
}

// Signed bend across actual STL edges. Only store edges whose midpoint
// is in the search ball. A positive opposite-vertex distance indicates
// a re-entrant edge on a consistently outward-wound shell.
export function corner({positions:p,indices:ids},point,r){
  const edges=new Map(),count=p.length/3,vertex=i=>[p[3*i],p[3*i+1],p[3*i+2]];
  let angle=0;
  for(let i=0;i<ids.length;i+=3){
    const first=3*ids[i];
    if(Math.abs(p[first]-point[0])>2*r||Math.abs(p[first+1]-point[1])>2*r||
       Math.abs(p[first+2]-point[2])>2*r)continue;
    const t=[ids[i],ids[i+1],ids[i+2]],a=vertex(t[0]);
    const [x,y,z]=delta(vertex(t[1]),a),[u,v,w]=delta(vertex(t[2]),a);
    const n=[y*w-z*v,z*u-x*w,x*v-y*u],len=norm(n);
    if(!len)continue;
    const unit=n.map(x=>x/len);
    for(let j=0;j<3;j++){
      const b=t[j],c=t[(j+1)%3],mid=vertex(b).map((x,k)=>(x+p[3*c+k])/2);
      if(norm(delta(mid,point))>r)continue;
      const key=Math.min(b,c)*count+Math.max(b,c),other=edges.get(key);
      if(!other)edges.set(key,unit);
      else if(dot(other,delta(vertex(t[(j+2)%3]),mid))>1e-6)
        angle=Math.max(angle,Math.acos(Math.max(-1,Math.min(1,dot(other,unit))))*180/Math.PI);
    }
  }
  return angle;
}

export function locate(p,patches,bores,h){
  let contact=Infinity,bore=Infinity,face;
  patches.forEach((patch,i)=>{
    for(const f of patch){
      const distance=norm(delta(p,f).map((x,k)=>Math.max(0,Math.abs(x)-(k===(f[3]>>1)?0:h/2))));
      if(distance<contact){contact=distance;face=i?"load "+i:"support";}
    }
  });
  for(const f of bores){
    const d=delta(p,f.center),t=dot(d,f.axis);
    const radial=norm(d.map((x,k)=>x-t*f.axis[k]));
    bore=Math.min(bore,Math.hypot(radial-f.radius,Math.max(f.low-t,0,t-f.high)));
  }
  return {contact,face,bore:Number.isFinite(bore)?bore:null};
}

export async function diagnose(m,row,file){
  const hash=await digest(file.bytes),job=fixtureJob(m,hash);
  if(hash!==row.independent?.hash)throw Error("The finished STL has changed. Refine it again.");
  const series=row.independent.convergence;
  if(!series||series.levels.length<2)throw Error("Refine the finished STL first.");
  const layers=row.independent.layers??await read(row.independent.meshKey,true);
  validateCheck(job,{...row.independent,layers});
  const {levels,limits}=series,{h}=m.g,{pitch}=row.options;
  const mesh=readStl(file.bytes),bores=m.features.filter(through);
  const recent=levels.slice(1).slice(-2),targets=[],sites=[];
  const cases=levels.at(-1).checks.map((c,i)=>{
    const gaps=recent.map(l=>l.changes[i]);
    const sensitive=gaps.some(d=>d.peak>limits.peak);
    const global=gaps.some(d=>d.maxMove>limits.maxMove||d.p95>limits.p95);
    const at=locate(c.peakAt,job.patches,bores,h);
    const angle=corner(mesh,c.peakAt,Math.max(4*pitch,.9*h));
    const label=global?"Check global refinement":!sensitive?"No peak drift":
      locked(m,c.peakAt,2*pitch)?"Review manual lock":
      at.contact<=2*pitch?"Review "+at.face:at.bore!==null&&at.bore<=2*pitch?"Review bore wall":
      angle<15?"No clear inside corner":"Inside corner";
    if(label==="Inside corner"&&series.status!=="stable")targets.push(i);
    return {...at,angle,label,peakAt:c.peakAt,drift:gaps.at(-1).peak};
  });
  for(const level of [...levels].reverse().concat(row)){
    for(const i of targets){
      const c=level.checks[i];
      for(const p of c.sites??[c.peakAt]){
        if(!p||sites.length>=24||sites.some(a=>norm(delta(a,p))<=h*1.6))continue;
        const {contact,bore}=locate(p,job.patches,bores,h);
        if(!locked(m,p,2*pitch)&&contact>2*pitch&&(bore===null||bore>2*pitch))sites.push(p);
      }
    }
  }
  const radii=[...new Set([.8,1.6].map(k=>Math.min(16*pitch,Math.max(2*pitch,h*k))))];
  return {hash,cases,targets,sites,radii};
}

export function decision(base,item,plan,run){
  if(item.checks?.length!==base.checks.length||item.independent?.checks?.length!==base.checks.length)
    return ["Incomplete load checks"];
  const reasons=[...item.reasons,...cautions(item,run.brief,run)];
  if(item.independent.hash===plan.hash)reasons.push("STL unchanged");
  if(!item.independent.convergence)reasons.push("Missing P2 refinement");
  if(!plan.targets.length||plan.hash!==base.independent.hash)reasons.push("Invalid starting evidence");
  for(const [i,c] of base.checks.entries()){
    const name="LC"+(i+1),target=plan.targets.includes(i);
    if(!(item.checks[i]?.work>0&&item.checks[i].work<=c.work))reasons.push(name+" lost stiffness");
    const levels=base.independent.convergence.levels.map(l=>l.checks[i]);
    for(const [solver,old,next] of [["H8",[c],item.checks[i]],["P2",levels,item.independent.checks[i]]]){
      const min=k=>Math.min(...old.map(x=>x[k]));
      if(next?.force!==c.force||next?.direction!==c.direction)reasons.push(name+" load changed");
      if(!(next?.peak>0&&next.peak<=min("peak")))reasons.push(name+" "+solver+" peak exceeds reference");
      else if(target&&next.peak>min("peak")*.98)reasons.push(name+" "+solver+" peak reduction below 2%");
      if(!(next?.maxMove>0&&next.maxMove<=min("maxMove")*1.005))reasons.push(name+" "+solver+" motion increased");
    }
  }
  return [...new Set(reasons)];
}

export async function attempt(m,run,row,file,plan,radius,signal,progress){
  if(!plan.sites.length||!plan.radii.includes(radius)||await digest(file.bytes)!==plan.hash||
     plan.hash!==row.independent.hash)throw Error("No matching repair plan for this STL.");
  const {final}=await read(row.parent,true);
  const surface=file.cage?subdivide(subdivide(file.cage)):undefined;
  const relief={radius,centers:plan.sites.flat()};
  const step={kind:"smooth",parent:row.parent,reference:row.id,radius:row.radius??0,keep:row.keep,recipe:row.recipe,relief};
  const {item,payload}=await trial(m,run,step,signal,progress,new Map(),{surface,final});
  const issues=interfaceIssues(item);
  const bores=x=>x.verification.surface.bores;
  if(bores(row).length!==bores(item).length||bores(row).some((b,i)=>
      ["count","radius","low","high","error"].some(k=>b[k]!==bores(item)[i][k])))
    issues.push("Bore measurements changed");
  if(issues.length)throw Error(issues.join(" · "));
  progress("NGSolve · refining the volume mesh around stress peaks…");
  item.independent=await independent(m,payload.bytes,signal,item.checks,true,run.brief);
  signal.throwIfAborted();
  const reasons=decision(row,item,plan,run);
  return {item,payload,reasons};
}

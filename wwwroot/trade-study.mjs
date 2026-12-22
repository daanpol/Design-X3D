import {frontier} from "./pareto.mjs";
import {designs,buildRoute} from "./families.mjs";
import {regions,dirs} from "./volume.mjs";
import {digest} from "./seat-record.mjs";
import {post} from "./local-job.mjs";
import {validateSeries,convergenceIssues,disagreement} from "./convergence.mjs";

export const objectives=[
  ["mass","Mass","g",1],["move","Motion","mm",5],["peak","Peak","MPa",2],
  ["cost","Process cost","€",2],["amplitude","Reversed LC1","MPa",2]
];
export const defaults={weights:[40,30,20,10,0],kg:50,cm2:.05};
export function settings(run){
  return {...defaults,...run.preferences};
}

// Log-log interpolation requires a user-supplied fully reversed S-N segment.
// No extrapolation and no summing of independent, unordered static cases.
export function cycles(amplitude,curve){
  if(!curve)return null;
  const [s1,n1,s2,n2]=curve;
  if(!(s1>s2&&s2>0&&n2>n1&&n1>=1&&curve.every(Number.isFinite)))
    throw Error("Use decreasing stress amplitudes with increasing cycle counts.");
  if(!(amplitude>=s2&&amplitude<=s1))return null;
  return n1*Math.pow(n2/n1,Math.log(amplitude/s1)/Math.log(s2/s1));
}

export function compare(run){
  const pref=settings(run);
  const rows=run.items.filter(r=>r.checked&&r.kind==="smooth"&&!r.error).map(r=>{
    const amplitude=r.checks[0].peak;
    const cost=r.mass*pref.kg/1000+r.verification.surface.area*pref.cm2/100;
    return {item:r,mass:r.mass,move:r.move,peak:r.peak,cost,amplitude,life:cycles(amplitude,pref.curve)};
  });
  const active=objectives.flatMap(([key],j)=>pref.weights[j]>0?[{key,sign:1,w:pref.weights[j]}]:[]);
  const valid=rows.filter(r=>!r.item.reasons.length&&active.every(a=>Number.isFinite(r[a.key])));
  const front=active.length?frontier(valid,active):[];
  // Normalise only over non-dominated qualifying solids. The max term penalises
  // a bad compromise in one objective even when the remaining values are good.
  for(const a of active){
    const values=front.map(r=>r[a.key]);
    a.low=Math.min(...values);a.width=Math.max(...values)-a.low;
  }
  for(const r of front){
    const regrets=active.map(a=>a.width>1e-12?a.w*(r[a.key]-a.low)/a.width:0);
    r.score=Math.max(...regrets)+.05*regrets.reduce((a,b)=>a+b,0);
  }
  front.sort((a,b)=>a.score-b.score||a.mass-b.mass);
  return {rows,front,best:front[0]?.item,active};
}

// Try one member of each of the five families. Vary the volume budget as
// well as the load-path bias. Never silently relax locks or the design brief.
export function propose(run,minimum,h){
  const plan=[2,6,9,13,18],offset=[0,7,-7,12,-12];
  const pending=run.items.find(r=>r.kind==="voxel"&&!r.error&&!r.duplicate&&
    !run.items.some(q=>q.parent===r.id&&q.kind==="smooth"));
  if(pending)return buildRoute(pending,h);
  const tries=run.items.filter(i=>i.kind==="voxel");
  const i=tries.length;
  if(i>=plan.length)return null;
  const keep=Math.max(10,minimum,Math.min(95,run.brief.keep+offset[i]));
  const recipe=designs()[plan[i]];
  return {kind:"voxel",keep,recipe:{...recipe,name:recipe.name+" · "+keep+"%"}};
}

export function fixtureJob({g,s},hash){
  const r=regions(g,s);
  const patches=[r.supports,r.loads,...r.cases.map(c=>c.faces)].map(faces=>
    faces.map(([i,f])=>[...g.xyz[i].map((x,k)=>g.origin[k]+g.h*(x+.5+.5*dirs[f][k])),f]));
  return {hash,h:g.h,E:s.E,nu:s.nu,patches,loads:[s,...s.extra].map(({force,direction})=>({force,direction}))};
}

export function validateCheck(job,report){
  if(report.hash!==job.hash||report.checks?.length!==job.loads.length||!(report.cells>0)||
     report.patches?.length!==job.patches.length||report.patches.some(p=>!(p.ratio>.8&&p.ratio<1.2&&p.offset<=.6*job.h)))
    throw Error("Independent result does not match the mesh or fixture patches.");
  for(const [i,c] of report.checks.entries()){
    if(c.force!==job.loads[i].force||c.direction!==job.loads[i].direction||
       !(c.maxMove>0&&c.peak>0&&c.relative>=0&&c.relative<1e-6&&Number.isFinite(c.maxMove+c.peak)))
      throw Error("Independent result changed loads or failed equilibrium.");
  }
  validateSeries(job,report);
}

export async function independent(m,bytes,signal,checks,force=false,brief={}){
  const job=fixtureJob(m,await digest(bytes));
  if(checks){
    job.refinement=force?"always":"auto";
    job.ceilings={maxMove:brief.move,peak:brief.peakLimit};
    job.reference=checks.map(({peak,peakAt,maxMove})=>({peak,peakAt,maxMove}));
  }
  const header=new TextEncoder().encode(JSON.stringify(job));
  const prefix=new DataView(new ArrayBuffer(4));
  prefix.setUint32(0,header.byteLength,true);
  const response=await post("/structure/independent",new Blob([prefix.buffer,header,bytes]),signal,"application/octet-stream");
  const report=await response.json();
  validateCheck(job,report);
  return report;
}

export function isEvolution(item,run){
  return !!(item?.cageStep&&(item.cageStep.strategy||run?.cageTrials?.some(t=>t.to===item.id&&t.strategy)));
}

export function cautions(item,brief,run){
  const report=item.independent;
  if(!report)return ["P2 check pending"];
  if(report.error)return [report.error];
  const issues=convergenceIssues(item);
  const evolved=isEvolution(item,run);
  if(!report.convergence&&item.verification?.frame&&
     (evolved||report.checks.some((c,i)=>disagreement(item.checks[i],c,Infinity))))
    issues.push("Refine this STL to check convergence");
  const root=evolved&&run?.items.find(i=>i.id===item.reference);
  const initial=root?.independent?.checks;
  if(evolved&&!initial)issues.push("Starting wrap needs an independent check");
  if(evolved&&initial){
    if(report.convergence&&!root.independent.convergence)issues.push("Refine the starting wrap for comparison");
    issues.push(...convergenceIssues(root).map(t=>"Starting wrap · "+t));
  }
  report.checks.forEach((c,i)=>{
    const label="LC"+(i+1);
    if(c.maxMove>brief.move)issues.push(label+" P2 motion exceeds the brief");
    if(Math.abs(c.maxMove/item.checks[i].maxMove-1)>.2)issues.push(label+" solver motions differ by over 20%");
    if(brief.peakLimit&&c.peak>brief.peakLimit)issues.push(label+" P2 peak exceeds the brief");
    if(initial?.[i]){
      const base=initial[i],cap=item.cageStep.allowance;
      if(c.maxMove>base.maxMove)issues.push(label+" P2 motion increased");
      if(c.peak>base.peak*(1+cap/100))
        issues.push(label+" P2 peak rose "+((c.peak/base.peak-1)*100).toFixed(1)+"% (limit "+cap+"%)");
    }
  });
  return issues;
}

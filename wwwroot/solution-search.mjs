import {shape,verify} from "./cage-runner.mjs?v=36";
import {auditGrid} from "./study-runner.mjs?v=36";
import {read} from "./projects.mjs";
import {digest} from "./seat-record.mjs";
import {readStl} from "./mesh.js";
import {fixtureJob,independent,cautions} from "./trade-study.mjs";
import {interfaceIssues} from "./studio.mjs";
import {loadIssues} from "./cage-search.mjs";
import {convergenceIssues} from "./convergence.mjs";
import {targets} from "./feedback.mjs?v=36";
import {trackedTargets,sameCells} from "./sensitivity.mjs";
import {measure} from "./patch-metrics.mjs?v=36";
import {unpack} from "./mesh-review.js";

export function scoreVariant(base,item){
  if(base.checks.length!==item.checks.length||!base.checks.length)throw Error("Missing load cases.");
  const ratios=base.checks.map((c,i)=>{
    const d=item.checks[i];
    if(d.force!==c.force||d.direction!==c.direction)throw Error("Load changed.");
    return {peak:d.peak/c.peak,move:d.maxMove/c.maxMove,work:d.work/c.work};
  });
  const worst=k=>Math.max(...ratios.map(c=>c[k]));
  const mass=item.mass/base.mass;
  if(![mass,...ratios.flatMap(Object.values)].every(x=>Number.isFinite(x)&&x>0))
    throw Error("Incomplete H8 measurements.");
  return .4*worst("peak")+.25*worst("move")+.15*worst("work")+.2*mass;
}

export function shortlist(rows){
  const valid=rows.filter(t=>!t.reasons.length&&t.hash&&Number.isFinite(t.score));
  const seen=new Set();
  const response=t=>t.response?t.checks[t.feedback.sites[0].lc].probe.mean:0;
  return [...valid].sort((a,b)=>response(a)-response(b)||a.score-b.score||a.family.localeCompare(b.family))
    .filter(t=>!seen.has(t.hash)&&seen.add(t.hash)).slice(0,2).map(t=>t.family);
}

export async function screen(m,run,row,file,family,signal,progress,plan,previous=[],scan){
  const origin=row.cageStep?(await read(row.reference,true)).cage:file.cage;
  const settings={family,patches:fixtureJob(m,"").patches};
  let driver=file;
  if(plan){
    settings.plan=plan;
    settings.parents=[];
    for(const id of plan.parents){
      const parent=previous.find(t=>t.family===id);
      if(!parent||parent.reasons.length)throw Error("Ineligible parent.");
      if(plan.feedback&&parent.hash!==plan.feedback.parent)throw Error("Feedback parent changed.");
      const data=await read(parent.id,true);
      if(await digest(data.bytes)!==parent.hash)throw Error("Parent geometry changed.");
      if(!settings.parents.length)driver=data;
      settings.parents.push(data.cage);
    }
  }
  progress("Building the subdivision cage…");
  const fit=await shape({m:{g:m.g,zones:m.zones,s:{voids:m.s.voids,surfacePaint:m.s.surfacePaint}},
    cage:file.cage,mesh:readStl(driver.bytes),stress:driver.fields.stress,origin,settings},signal);
  if(plan?.response)fit.site=plan.feedback.sites[0];
  const {item,payload}=await verify(m,run,row,fit,signal,progress);
  const hash=await digest(payload.bytes),v=item.verification;
  const reasons=new Set([...item.reasons,...interfaceIssues(item)]);
  if(plan?.response&&!sameCells(scan.reference,item.checks[fit.site.lc].probe))reasons.add("Target H8 cells changed");
  if(hash===await digest(file.bytes))reasons.add("Solid unchanged");
  if(previous.some(t=>t.hash===hash))reasons.add("Duplicate of a previous solid");
  if(v.contactReference!==row.id||!v.comparison?.length)reasons.add("Missing fixture comparison");
  const bores=row.verification.surface.bores;
  if(bores.length!==v.surface.bores.length||bores.some((a,i)=>["radius","count","low","high","error"].some(k=>a[k]!==v.surface.bores[i][k])))
    reasons.add("Bore measurements changed");
  const record={...plan,id:item.id,family,hash,score:scoreVariant(row,item),audit:fit.audit,checks:item.checks,
    engine:item.engine,mass:item.mass,faces:item.faces,move:item.move,peak:item.peak,seconds:item.seconds,
    frame:v.frame,contacts:v.comparison,bores:v.surface.bores,locks:v.locks,missing:v.missing,reasons:[...reasons]};
  return {record,item,payload};
}

// Use identical world coordinates on each of the last two passes. This
// compares a physical region even when the mesh or global peak moves.
export async function inspectTargets(base,t,parent,parentLayers,childLayers){
  const sites=t.response?trackedTargets(base,parent).filter(s=>s.lc===t.feedback.sites[0].lc):targets(base,parent);
  if(parent?.hash!==t.feedback.parent||t.independent.hash!==t.hash||
     JSON.stringify(sites)!==JSON.stringify(t.feedback.sites))
    throw Error("Feedback source no longer matches the verified parent.");
  const areas=t.feedback.sites.map(({lc})=>({lc}));
  for(const [key,row,layers] of [["before",parent,parentLayers],["after",t,childLayers]]){
    if(!layers||layers.length!==row.independent.convergence.levels.length)
      throw Error("Missing feedback mesh layers.");
    for(const bytes of layers.slice(-2)){
      const layer=await unpack(bytes,base.checks.length);
      for(const [i,s] of t.feedback.sites.entries()){
        const {mean,area,max,faces}=measure(layer,s.lc,s.at,s.radius);
        (areas[i][key]??=[]).push({mean,area,max,faces});
      }
    }
  }
  return areas;
}

export function verdict(base,t,brief){
  const reasons=[...t.reasons];
  if(t.response&&!(t.checks[t.feedback.sites[0].lc]?.probe?.mean<t.response.mean))
    reasons.push("Target H8 mean did not improve");
  if(!(t.score<1))reasons.push("No screening improvement");
  if(!t.shifted||!t.independent?.convergence||!base.independent?.convergence)
    return [...reasons,"Verification incomplete"];
  const {before,after}=t.shifted;
  if(t.feedback){
    for(const [i,s] of t.feedback.sites.entries()){
      const a=t.regions?.[i],label="P2 · LC"+(s.lc+1);
      if(a?.lc!==s.lc||![a.before,a.after].every(p=>p?.length===2&&p.every(v=>v.area>0&&v.mean>0)))
        reasons.push(label+" target region incomplete");
      else if(a.after.some((v,j)=>v.mean>=a.before[j].mean))
        reasons.push(label+" regional mean did not fall on both passes");
    }
  }
  if(t.hash!==t.independent.hash||base.hash!==base.independent.hash||t.hash===base.hash)
    reasons.push("Mesh identity mismatch");
  if(before.missing||after.missing||!after.comparison?.length||after.comparison.some(c=>c.added||c.removed))
    reasons.push("Shifted grid changed contacts or locks");
  reasons.push(...loadIssues(base.checks,t.checks,0,brief.move).map(s=>"H8 · "+s));
  reasons.push(...loadIssues(before.checks,after.checks,0,brief.move).map(s=>"Shifted H8 · "+s));
  reasons.push(...convergenceIssues(base).map(s=>"Source · "+s),...cautions(t,brief));
  for(const [i,c] of base.independent.checks.entries()){
    const b=t.independent.checks[i];
    if(b?.force!==c.force||b?.direction!==c.direction)reasons.push("P2 load changed");
    if(!(b?.peak>0&&b.peak<=c.peak))reasons.push("P2 · LC"+(i+1)+" peak increased");
    if(!(b?.maxMove>0&&b.maxMove<=c.maxMove))reasons.push("P2 · LC"+(i+1)+" motion increased");
  }
  return [...new Set(reasons)];
}

export async function verifyFinalist(m,base,source,t,bytes,brief,cache,signal,progress,parent){
  if(t.reasons.length||await digest(bytes)!==t.hash||await digest(source)!==base.hash)
    throw Error("The solver input no longer matches the screened solid.");
  const {h,origin}=base.frame,frame={h,origin:origin.map(v=>v+.25*h)};
  if(!cache.reference){
    progress("WebGPU · rechecking the source on the shifted grid…");
    cache.reference=await auditGrid(m,source,frame,undefined,signal);
  }
  const {verification:before,keys}=cache.reference;
  progress("WebGPU · rechecking every load on a shifted grid…");
  const {verification:after}=await auditGrid(m,bytes,frame,keys,signal);
  progress("NGSolve · refining the same STL around competing peaks…");
  const report=await independent(m,bytes,signal,t.checks,true,brief);
  signal.throwIfAborted();
  const result={...t,shifted:{before,after},independent:report};
  if(t.feedback){
    progress("Comparing the same hotspot on both finished parts…");
    result.regions=await inspectTargets(base,result,parent,await read(parent.independent.meshKey,true),report.layers);
  }
  result.verdict=verdict(base,result,brief);
  return result;
}

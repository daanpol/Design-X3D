import {trial,auditGrid} from "./study-runner.mjs?v=36";
import {read} from "./projects.mjs";
import {interfaceIssues} from "./studio.mjs";
import {settings,judge,signedMotion,loadIssues} from "./cage-search.mjs";
import {organicSettings,missesFor} from "./organic.mjs";

export async function shape(data,signal){
  signal.throwIfAborted();
  const worker=new Worker("cage-worker.js?v=36",{type:"module"});
  let stop;
  try{
    return await new Promise((resolve,reject)=>{
      stop=()=>reject(signal.reason);
      signal.addEventListener("abort",stop,{once:true});
      worker.onerror=e=>reject(Error(e.message));
      worker.onmessageerror=()=>reject(Error("Cage transfer failed."));
      worker.onmessage=e=>e.data.error?reject(Error(e.data.error)):resolve(e.data);
      worker.postMessage(data);
    });
  }finally{
    signal.removeEventListener("abort",stop);
    worker.terminate();
  }
}

export async function verify(m,run,root,fit,signal,progress){
  const {cage,surface}=fit;
  const step={kind:"smooth",wrap:root.wrap??{...fit.opt,quads:cage.faces.length},reference:root.id,
    parent:root.parent,keep:root.keep,recipe:root.recipe,radius:root.radius??0};
  const {final}=await read(root.parent,true);
  const result=await trial(m,run,step,signal,progress,new Map(),{final,surface,site:fit.site});
  result.payload.cage=cage;
  return result;
}

export async function initialWrap(m,run,parent,mesh,signal,progress){
  progress("Fitting the starting cage…");
  const fit=await shape({mesh,settings:{resolution:60,passes:22,offset:.2*m.g.h}},signal);
  const result=await verify(m,run,parent,fit,signal,progress);
  const issues=interfaceIssues(result.item);
  if(issues.length)throw Error(issues.join(" · "));
  return result;
}

export function retries(run,row,allowance){
  return (run.cageTrials||[]).filter(t=>!t.strategy&&t.from===row.id&&t.allowance===allowance&&!t.to).length;
}

// Check sensitivity to discretisation before admitting a provisional win.
// Cache only the two reference solves for the duration of this search.
async function crossCheck(m,root,bytes,record,limit,cache,signal,progress){
  const start=root.verification.frame;
  record.grids=[];
  for(const [name,scale,shift] of [["Coarse",1.25,0],["Shifted",1,.25]]){
    const frame={h:start.h*scale,origin:start.origin.map(x=>x+shift*start.h)};
    if(!cache.has(name)){
      progress(name+" grid · solving the starting wrap…");
      const source=await read(root.id,true);
      cache.set(name,await auditGrid(m,source.bytes,frame,undefined,signal));
    }
    const {verification:before,keys}=cache.get(name);
    progress(name+" grid · checking stiffness, stress and contacts…");
    const {verification:after}=await auditGrid(m,bytes,frame,keys,signal);
    const reasons=loadIssues(before.checks,after.checks,record.allowance,limit);
    if(before.missing||after.missing||!after.comparison?.length||after.comparison.some(c=>c.added||c.removed))
      reasons.push("contact or lock check failed");
    record.grids.push({name,before,after});
    if(reasons.length){
      record.reasons.push(...reasons.map(r=>name+" · "+r));
      break;
    }
  }
}

// Compare to the starting wrap on every pass, including after reload.
// Otherwise small increases in stress could compound across iterations.
export async function advance({m,run,row,mesh,file,allowance,cache,evolve},signal,progress){
  const started=performance.now();
  const root=row.cageStep?file.base.row:row;
  const origin=row.cageStep?file.base.cage:file.cage;
  const depth=row.cageStep?.depth??0;
  const misses=evolve?missesFor(run,row,allowance,evolve):retries(run,row,allowance);
  const params=evolve?organicSettings(depth,misses,evolve):settings(depth,misses);
  const record={root:root.id,from:row.id,depth:depth+1,allowance,params};
  if(evolve)record.strategy=params.strategy;
  progress("Sampling the last stress field and moving the control points…");
  const {g,zones,s}=m;
  let result,trace;
  try{
    const fit=await shape({m:{g,zones,s:{voids:s.voids,surfacePaint:s.surfacePaint}},
      cage:file.cage,mesh,stress:file.fields.stress,origin,settings:params},signal);
    record.audit=fit.audit;
    // Keep attempted positions even when a downstream lock or solve rejects
    // the proposal. Rejected geometry never becomes an exportable part.
    if(evolve)trace=Float64Array.from(fit.cage.points.flat());
    result=await verify(m,run,root,fit,signal,progress);
  }catch(e){
    signal.throwIfAborted();
    if(!/cage folds|face inverted|locked surface changed|protected cell centres missing|disconnected shells|pinched mesh vertex/i.test(e.message))throw e;
    return {record:{...record,reasons:[e.message]},trace};
  }
  const {item}=result;
  if(evolve)record.contacts=item.verification.comparison;
  const decision=judge(root,row,item,run.brief.loads,allowance);
  Object.assign(record,decision,{mass:item.mass,move:item.move,peak:item.peak,turn:item.verification.surface.turn,
    checks:item.checks,cells:item.verification.cells,locks:item.verification.locks,seconds:item.seconds});
  if(!record.reasons.length)await crossCheck(m,root,result.payload.bytes,record,run.brief.move,cache,signal,progress);
  record.seconds=item.seconds=(performance.now()-started)/1000;
  if(record.reasons.length)return {record,trace};
  record.to=item.id;
  const span=Math.max(...signedMotion(origin,result.payload.cage).map(Math.abs));
  item.cageStep={from:row.id,depth:record.depth,score:record.score,allowance,audit:record.audit,span};
  if(evolve)item.cageStep.strategy=params.strategy;
  return {record,result,trace};
}

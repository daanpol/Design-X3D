import {breed,cohort,count,generation,plans} from "./breeding.mjs";
import {corrections} from "./feedback.mjs?v=36";
import {responsePlans,startScan,validateScan,sameCells} from "./sensitivity.mjs";
import {scanStep,geometryFailure} from "./scan-runner.mjs";
import {screen,shortlist,verifyFinalist,verdict} from "./solution-search.mjs?v=36";
import {read,save} from "./projects.mjs";
import {model} from "./studio.mjs";
import {independent} from "./trade-study.mjs";
import {digest} from "./seat-record.mjs";
import {readStl} from "./mesh.js";

const uuid=()=>crypto.randomUUID();

export function nextAction(study){
  if(!study.base.independent?.convergence)return {type:"reference"};
  const scan=study.pendingScan;
  if(scan&&!scan.stop)return {type:"scan",index:scan.tests.length};
  const n=count(study),rows=cohort(study,n);
  const pending=plans(study,n).find(p=>!rows.some(t=>t.family===p.family));
  if(pending)return {type:"screen",family:pending.family,plan:n>1?pending:undefined};
  for(const family of shortlist(rows)){
    if(!study.rows.find(t=>t.family===family).independent)return {type:"verify",family};
  }
  return null;
}

export async function fetchAsset(url){
  const res=await fetch(url,{cache:"no-cache"});
  if(!res.ok)throw Error("Missing study file · "+url);
  return res;
}
export async function recording(){
  const study=await (await fetchAsset("solutions-arm/results.json")).json();
  const original=(await (await fetchAsset("convergence-arm/results.json")).json()).find(r=>r.independent.hash===study.base.hash);
  if(!original)throw Error("Different source for the recorded search.");
  study.base.independent=original.independent;
  const tree=await (await fetchAsset("generations-arm/results.json")).json();
  if(tree.hash!==study.base.hash)throw Error("Mismatched family tree reference.");
  study.scans=tree.scans??{};
  for(const plans of tree.generations){
    const scan=study.scans[count(study)+1];
    if(scan)validateScan(study,scan);
    const expected=scan?responsePlans(scan):plans[0]?.feedback?corrections(study):breed(study);
    if(!expected.length||nextAction(study)||JSON.stringify(plans)!==JSON.stringify(expected))
      throw Error("The recorded lineage does not match the previous screens.");
    (study.generations??=[]).push(plans);
    for(const plan of plans){
      const t=tree.rows.find(t=>t.family===plan.family);
      if(!t||Object.keys(plan).some(k=>JSON.stringify(plan[k])!==JSON.stringify(t[k]))||
         t.independent&&t.independent.hash!==t.hash)throw Error("Missing or mismatched child evidence.");
      if(scan&&!t.reasons.length&&!sameCells(scan.reference,t.checks[scan.site.lc].probe))
        throw Error("Changed probe cells in recorded child.");
      study.rows.push(t);
    }
  }
  if(nextAction(study))throw Error("Incomplete recorded verification.");
  return study;
}
export const folder=t=>generation(t)>1?"generations-arm/":"solutions-arm/";
async function inflate(name){
  const res=await fetchAsset((name.startsWith("g")?"generations-arm/":"solutions-arm/")+name+".bin");
  return new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}
async function preview(name,faces,pitch){
  const data=await inflate(name);
  const [v,n,f,c]=new Uint32Array(data,0,4);
  if(v!==33||!f||!n||!c||data.byteLength!==16+4*(4*n+3*f+3*c))throw Error("Incomplete geometry.");
  const positions=new Float32Array(data,16,n*3),indices=new Uint32Array(data,16+12*n,f*3);
  const stress=new Float32Array(data,16+12*(n+f),n);
  const xyz=new Float32Array(data,16+16*n+12*f);
  const points=Array.from({length:c},(_,i)=>[xyz[3*i],xyz[3*i+1],xyz[3*i+2]]);
  const normals=new Float32Array(n*3);
  for(let i=0;i<indices.length;i+=3){
    const a=3*indices[i],b=3*indices[i+1],d=3*indices[i+2];
    const x=positions[b]-positions[a],y=positions[b+1]-positions[a+1],z=positions[b+2]-positions[a+2];
    const u=positions[d]-positions[a],w=positions[d+1]-positions[a+1],t=positions[d+2]-positions[a+2];
    for(const j of [a,b,d]){
      normals[j]+=y*t-z*w;normals[j+1]+=z*u-x*t;normals[j+2]+=x*w-y*u;
    }
  }
  return {mesh:{positions,indices,normals},stress,cage:{points,faces,pitch}};
}

export async function openStudy(params){
  const pid=params.get("project");
  if(!pid){
    const study=await recording();
    const raw=new Uint32Array(await inflate("faces"));
    const faces=Array.from({length:raw.length/4},(_,i)=>Array.from(raw.subarray(i*4,i*4+4)));
    return {study,recorded:true,
      geometry:t=>preview(t.family,faces,study.pitch),
      layers:key=>{
        const row=[study.base,...study.rows].find(t=>t.independent?.meshKey===key);
        const dir=row===study.base?"convergence-arm/":folder(row);
        return Promise.all(row.independent.convergence.levels.map(async(_,i)=>(await fetchAsset(dir+key+i+".bin")).arrayBuffer()));
      }};
  }
  let project=await read(pid);
  const rid=params.get("run"),id=params.get("item");
  const run=project?.runs.find(r=>r.id===rid),source=run?.items.find(i=>i.id===id);
  if(!source?.wrap||!source.checked||!source.verification?.frame)
    throw Error("Select a checked cage from a saved Studio project in this browser.");
  const file=await read(id,true);
  if(!file?.cage||!file.keys||!file.fields?.stress)throw Error("Rebuild the source cage with H8 fields and contacts.");
  const seed=await read(pid,true),m=model(seed,project.edits.slice(0,run.edits),run.brief);
  const hash=await digest(file.bytes),cache={};
  if(source.search&&source.search.base.hash!==hash)throw Error("The starting STL has changed.");
  const active=run.edits===project.edits.length&&
    JSON.stringify({...run.brief,autonomy:project.brief.autonomy})===JSON.stringify(project.brief);
  let study=source.search??{scene:{dims:m.g.dims,origin:m.g.origin,h:m.g.h},brief:run.brief,
    base:{family:"source",hash,checks:source.checks,frame:source.verification.frame,mass:source.mass,
      peak:source.peak,engine:source.engine,faces:source.faces,bores:source.verification.surface.bores,
      independent:source.independent?.hash===hash&&source.independent.convergence?source.independent:null},rows:[]};
  const sourceRow=p=>p.runs.find(r=>r.id===rid).items.find(t=>t.id===id);
  async function step(signal,progress){
    if(!active)throw Error("Older study. Keep current locks and start from the latest design.");
    const action=nextAction(study);
    if(!action)return;
    const draft=structuredClone(project),target=sourceRow(draft),files=[];
    const next=target.search??=structuredClone(study);
    const storeReport=report=>{
      report.meshKey=uuid();
      files.push([report.meshKey,report.layers]);
      delete report.layers;
    };
    if(action.type==="reference"){
      progress("NGSolve · checking the source before comparing alternatives…");
      const q=await independent(m,file.bytes,signal,source.checks,true,run.brief);
      storeReport(q);
      if(target.independent?.checks)(target.priorChecks??=[]).push(target.independent);
      target.independent=next.base.independent=q;
    }else if(action.type==="scan"){
      await scanStep(next,m,run,source,file,signal,progress);
    }else if(action.type==="screen"){
      const {family}=action;
      const scan=next.scans?.[count(next)];
      if(action.plan?.feedback){
        const prior={...study,generations:study.generations.slice(0,-1)};
        if(scan)validateScan(prior,scan);
        const expected=action.plan.response?responsePlans(scan):corrections(prior);
        if(JSON.stringify(expected)!==JSON.stringify(study.generations.at(-1)))
          throw Error("Feedback plan no longer matches the parent evidence.");
      }
      try{
        const {record,item,payload}=await screen(m,run,source,file,family,signal,progress,action.plan,next.rows,scan);
        next.rows.push(record);
        files.push([record.id,payload]);
        record.candidate=item;
      }catch(e){
        signal.throwIfAborted();
        if(!geometryFailure(e))throw e;
        next.rows.push({...action.plan,family,reasons:[e.message],failed:true});
      }
    }else{
      const k=next.rows.findIndex(t=>t.family===action.family),row=next.rows[k];
      const {bytes}=await read(row.id,true);
      const parent=row.feedback&&next.rows.find(t=>t.family===row.parents[0]);
      const result=await verifyFinalist(m,next.base,file.bytes,row,bytes,run.brief,cache,signal,progress,parent);
      storeReport(result.independent);
      next.rows[k]=result;
    }
    signal.throwIfAborted();
    project=await save(draft,files);
    study=sourceRow(project).search;
  }
  async function extend(feedback=false){
    if(!active||nextAction(study))throw Error("Complete the current generation first.");
    const draft=structuredClone(project);
    const next=sourceRow(draft).search;
    delete next.pendingScan;
    if(feedback==="sensitivity"){
      next.pendingScan=startScan(study);
      if(!next.pendingScan)throw Error("No repeatable P2 regression in this generation.");
    }else{
      const children=feedback?corrections(study):breed(study);
      if(feedback&&!children.length)throw Error("No repeatable P2 regression in this generation.");
      if(!children.length)throw Error("Need two distinct eligible parent shapes.");
      (next.generations??=[]).push(children);
    }
    project=await save(draft);
    study=sourceRow(project).search;
  }
  async function retain(t){
    if(!active||!t.independent||!t.candidate||verdict(study.base,t,run.brief).length||
       !shortlist(cohort(study,generation(t))).includes(t.family))throw Error("This option requires review.");
    const draft=structuredClone(project),items=draft.runs.find(r=>r.id===rid).items;
    if(items.some(x=>x.id===t.id))return;
    if(await digest((await read(t.id,true)).bytes)!==t.hash)throw Error("The verified STL changed.");
    items.push({...t.candidate,independent:t.independent,solution:t.family,solutionName:t.name&&"G"+generation(t)+" · "+t.name});
    sourceRow(draft).search.rows.find(r=>r.id===t.id).retained=true;
    project=await save(draft);
    study=sourceRow(project).search;
  }
  return {get study(){return study;},active,auto:project.brief.autonomy===2,step,retain,extend,
    layers:key=>read(key,true),
    geometry:async t=>{
      const data=t.family==="source"?file:await read(t.id,true);
      if(await digest(data.bytes)!==t.hash)throw Error("Stored mesh does not match the screened surface.");
      return {cage:data.cage,mesh:readStl(data.bytes),stress:data.fields.stress};
    }};
}

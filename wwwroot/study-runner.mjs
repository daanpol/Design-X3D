import {finishBody} from "./structure-finish.mjs";
import {score,finishOptions,millAccess} from "./studio.mjs";
import {read} from "./projects.mjs";
import {guide,compareRoute,routes} from "./families.mjs";
import {preferenceFor,patchCheck} from "./sculpt.mjs";
import {readStl} from "./mesh.js";
import {post} from "./local-job.mjs";
export {post};

function solve(data,signal,progress){
  signal.throwIfAborted();
  const worker=new Worker("structural-worker.js?v=36",{type:"module"});
  let stop;
  return new Promise((resolve,reject)=>{
    stop=()=>reject(signal.reason);
    signal.addEventListener("abort",stop,{once:true});
    let engine;
    worker.onerror=e=>reject(Error(e.message));
    worker.onmessage=({data:m})=>{
      if(m.error)reject(Error(m.error));
      if(m.engine){engine=m.engine;progress("Solving the source · "+engine);}
      if(m.step)progress("Iteration "+m.step+" / "+data.s.steps+" · "+engine);
      if(m.result||m.verification)resolve({...m,engine});
    };
    worker.onmessageerror=()=>reject(Error("Solver data transfer failed."));
    worker.postMessage(data);
  }).finally(()=>{signal.removeEventListener("abort",stop);worker.terminate();});
}
export function auditGrid({s,g},bytes,frame,keys,signal,site){
  return solve({s,g,bytes,frame,keys,res:240,verify:true,audit:true,site},signal,()=>{});
}
export async function trial(m,run,step,signal,progress,masks=new Map(),staged=null){
  const {g,s,zones,features}=m;
  const b=run.brief,mill=b.machine==="mill";
  const item={...step,id:crypto.randomUUID()},start=performance.now();
  let payload;
  if(step.kind==="voxel"){
    async function mask(id){
      if(!masks.has(id))masks.set(id,(await read(id,true)).final.mask);
      return masks.get(id);
    }
    const ancestor=run.from&&!run.paint?await mask(run.from.id):null;
    const preference=preferenceFor(s,step.recipe&&!run.paint?guide(g,zones,step.recipe,ancestor):undefined);
    const {result,engine}=await solve({s:{...s,fraction:step.keep/100,preference},g},signal,progress);
    const {original,final,history}=result;
    if(zones.some((v,i)=>v&&!final.mask[i]))throw Error("A locked voxel is missing. Rejecting this candidate.");
    if(s.voids?.some((v,i)=>v&&final.mask[i]))throw Error("A void filled in. Rejecting this candidate.");
    if(step.recipe&&!run.paint){
      const siblings=new Map();
      for(const row of routes(run))siblings.set(row.id,await mask(row.id));
      Object.assign(item,compareRoute(final.mask,zones,siblings,ancestor));
      masks.set(item.id,final.mask);
    }
    Object.assign(item,{engine,mass:final.mass,checks:final.checks,original:original.checks,history,
      span:g.dims.map(v=>v*g.h),hidden:mill?millAccess(g,final.mask):0});
    payload={original,final};
  }else if(step.kind==="smooth"){
    progress("Building the "+step.kind+" surface in PicoGK…");
    const {final}=staged??await read(step.parent,true);
    const options={...finishOptions(g),radius:step.radius??0};
    let body=finishBody(g,zones,final,options,features,s);
    if(staged?.surface){
      const {points,faces}=staged.surface;
      body=JSON.stringify({...JSON.parse(body),wrap:{points:points.flat(),quads:faces.flat()}});
    }
    if(step.relief){
      let hold;
      if(s.frozen||s.voids){
        const cells=Uint8Array.from(g.cells,i=>s.frozen?.[i]||s.voids?.[i]||0);
        let binary="";
        for(let i=0;i<cells.length;i+=16384)binary+=String.fromCharCode(...cells.subarray(i,i+16384));
        hold=btoa(binary);
      }
      body=JSON.stringify({...JSON.parse(body),relief:{...step.relief,hold}});
    }
    const res=await post("/structure/finish",body,signal);
    const bytes=await res.arrayBuffer();
    const volume=Number(res.headers.get("X-Volume-Cm3"));
    Object.assign(item,{mass:volume*s.density,options,volume,faces:Number(res.headers.get("X-Faces")),
      fragments:Number(res.headers.get("X-Fragments-Mm3"))});
    progress("Rechecking the new mesh on a fresh WebGPU grid…");
    // Reserve room for the full envelope even on nearly cubic inputs.
    const scale=Math.min(Math.cbrt(1120000*g.h**3/volume),Math.cbrt(2260000/g.cells.length));
    const resFine=Math.min(240,Math.floor(scale*Math.max(...g.dims)));
    const bores=features.filter(f=>f.on&&f.type==="bore"&&f.through);
    // Compare every branch on the lattice of the first checked solid.
    // A custom radius in this gallery must still pass that same test.
    const base=step.wrap||step.relief?run.items.find(i=>i.id===step.reference):run.paint?run.anchor:["gallery","frontier"].includes(b.goal)?(run.anchor||run.items.find(i=>i.checked)):
      step.reference?run.items.find(i=>i.id===step.reference):null;
    const previous=base?await read(base.id,true):null;
    const frame=base?.verification.frame;
    const legacy=base&&(!previous.keys||!previous.localKeys)
      ?{bytes:previous.bytes,res:frame?240:Math.round(Math.max(...base.span)/base.verification.pitch)}:null;
    const {verification:v,fields,keys}=await solve({s,g,bytes,verify:true,res:resFine,overlay:true,mill,bores,
      frame,keys:previous?.keys,legacy,site:staged?.site},signal,progress);
    if(s.surfacePaint){
      v.painted=true;
      v.locks=[];
      const locks=m.edits.filter(e=>e.pin);
      if(locks.length){
        progress("Comparing the locked surface with its original vertices…");
        const mesh=readStl(bytes);
        for(const lock of locks){
          const prior=await read(lock.source,true);
          const audit=patchCheck(readStl(prior.bytes),mesh,lock.pin.area);
          if(!audit.vertices||audit.missing||audit.added)throw Error("Locked surface changed. No edit saved. Move your stroke farther from the lock.");
          v.locks.push(audit);
        }
      }
    }
    if(base){
      v.contactReference=base.id;
      v.areaDrift=Math.max(...v.areaRatios.map((a,i)=>Math.abs(a/base.verification.areaRatios[i]-1)));
    }
    Object.assign(item,{engine:v.engine,checks:v.checks,span:v.span,hidden:v.hidden,
      verification:v,checked:true,unmapped:fields.misses});
    if(v.missing)throw Error(v.missing+" protected cell centres missing. Keep the voxel design or refine the mesh.");
    payload={bytes,fields,keys,localKeys:true};
  }else throw Error("Generative studies require solid geometry.");
  signal.throwIfAborted();
  item.peak=Math.max(...item.checks.map(c=>c.peak));
  item.move=Math.max(...item.checks.map(c=>c.maxMove));
  item.reasons=score(b,run.baseline,item);
  item.seconds=(performance.now()-start)/1000;
  return {item,payload};
}

import {read} from "./projects.mjs";
import {unpack} from "./mesh-review.js";
import {paired} from "./patch-metrics.mjs?v=36";

const blend=r=>+r.relief.radius.toFixed(3)+" mm relief";
const label=r=>r.relief?blend(r):r.cageStep?"Cage step "+r.cageStep.depth:
  r.wrap?"Starting wrap":r.recipe?.name||"Solid · "+r.keep+"%";
const ready=r=>r.independent?.meshKey&&r.independent.convergence?.levels?.length;
const key=r=>r.independent.meshKey;
function entry(row,name,rejected=false,dir){
  return {row,name,rejected,dir,id:key(row),levels:row.independent.convergence.levels};
}

export function projectEntries(run,source){
  if(!source||!ready(source))throw Error("Select an independently refined design in Studio.");
  const entries=[];
  function add(row,name,rejected){
    if(ready(row)&&paired(source,row)&&!entries.some(t=>t.id===key(row)))
      entries.push(entry(row,name,rejected));
  }
  for(const [i,row] of run.items.entries()){
    if(!row.checked)continue;
    const name="R"+(i+1)+" · "+label(row);
    add(row,name);
    if(row.search){
      add(row.search.base,name+" · source");
      for(const t of row.search.rows)if(t.independent)
        add(t,name+" · "+(t.generation?"G"+t.generation+" "+t.name:t.family),!!t.verdict?.length);
    }
    for(const [k,prior] of (row.priorChecks??[]).entries())
      add({...row,independent:prior},name+" · check "+(k+1));
    for(const s of row.repairs??[]){
      if(!entries.some(t=>t.id===s.key&&t.row.independent.hash===s.plan.hash))continue;
      for(const t of s.trials)if(!t.error)add(t,"R"+(i+1)+" · "+blend(t),!!t.reasons.length);
    }
  }
  return entries;
}

async function fetchFile(url){
  const res=await fetch(url);
  if(!res.ok)throw Error("Could not read the recorded study.");
  return res;
}

export async function dataset(params){
  const project=params.get("project");
  if(project){
    const p=(await read()).find(p=>p.id===project);
    const run=p?.runs.find(r=>r.id===params.get("run"));
    const row=run?.items.find(i=>i.id===params.get("item"));
    if(!row)throw Error("Open this project in the browser profile where it was created.");
    const entries=projectEntries(run,row);
    const study=row.repairs?.find(t=>t.key===key(row));
    const trial=study?.trials.findLast(t=>ready(t)&&entries.some(e=>e.id===key(t)));
    const root=entries.find(t=>t.row.id===row.reference);
    const other=entries.find(t=>t.id!==key(row));
    return {entries,source:p.name,project,a:trial?key(row):root?.id??other?.id??key(row),b:trial?key(trial):key(row)};
  }
  if(params.get("study")==="solutions"){
    const {recording,folder}=await import("./solution-study.mjs?v=36");
    const {title,generation}=await import("./breeding.mjs");
    const study=await recording();
    const entries=[entry(study.base,"Evolved arm",false,"convergence-arm/")];
    for(const t of study.rows)if(t.independent)
      entries.push(entry(t,"G"+generation(t)+" · "+title(t),!!t.verdict.length,folder(t)));
    return {entries,a:entries[0].id,b:entries[1].id};
  }
  const [start,final]=await (await fetchFile("convergence-arm/results.json")).json();
  const {plan,trials}=await (await fetchFile("relief-arm/results.json")).json();
  if(plan.hash!==final.independent.hash)throw Error("The trial source does not match the evolved model.");
  const entries=[entry(start,"Starting wrap",false,"convergence-arm/"),entry(final,"Evolved arm",false,"convergence-arm/"),
    ...trials.map(t=>entry(t,blend(t),!!t.reasons.length,"relief-arm/"))];
  return {entries,a:key(final),b:key(trials.at(-1))};
}

export async function loadLayers(entry){
  const {dir,levels,id,row}=entry;
  const raw=dir?null:await read(id,true);
  if(!dir&&raw?.length!==levels.length)throw Error("Stored mesh history is incomplete. Refine the part again.");
  const layers=[];
  for(const [i,l] of levels.entries()){
    const data=dir?await (await fetchFile(dir+id+i+".bin")).arrayBuffer():raw[i];
    const layer=await unpack(data,row.checks.length);
    for(let k=0;k<layer.nf;k++)for(let j=0;j<row.checks.length;j++)
      if(layer.fields[j*layer.nf+k]>l.checks[j].peak*1.00001)throw Error("Mesh colours do not match the stress report.");
    layers.push(layer);
  }
  return layers;
}

export function exportTable(pair,lc,point,r,measured,threshold){
  const data=[["side","stl_sha256","state","mesh_level","cells","load_case","force_N","direction","x_mm","y_mm","z_mm","radius_mm",
    "area_mm2","faces","mean_MPa","area_p95_MPa","surface_max_MPa","volume_peak_MPa","max_motion_mm","refinement",
    "threshold_MPa","area_above_mm2"]];
  for(const [i,e] of pair.entries()){
    const hash=e.row.independent.hash,series=e.row.independent.convergence;
    if(!/^[a-f0-9]{64}$/i.test(hash))throw Error("Invalid source hash.");
    for(const [j,l] of e.levels.entries()){
      const c=l.checks[lc],a=measured[i][j];
      const values=[l.cells,lc+1,c.force,c.direction,...point,r,a.area,a.faces,a.mean,a.p95,a.max,c.peak,c.maxMove];
      if(!values.every(v=>v==null||Number.isFinite(v)))throw Error("Invalid measurement.");
      data.push([i?"B":"A",hash,e.rejected?"rejected":"study",j?"R"+j:"P2",...values,
        series.status==="stable"?"stable":"unresolved",threshold,a.above]);
    }
  }
  return data.map(row=>row.join(",")).join("\r\n")+"\r\n";
}

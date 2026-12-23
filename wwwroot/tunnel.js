import {fairing} from "./bodies.mjs";
import {fieldDisplay,solidDisplay,dragPlot} from "./tunnel-view.js";

const $=id=>document.getElementById(id);
const query=new URLSearchParams(location.search);
const valid=id=>/^[0-9a-f]{32}$/.test(id);
const shapes=["Centred · 50%","Forward · 33%","Aft · 67%"];
const grids=[128,192,256];
const key="dx3d-tunnel-v6";
const hint="Move over the slice to sample the final field.";
const draw=fieldDisplay($("flow"),message=>$("probe").textContent=message||hint);
const solid=solidDisplay($("solid"));
let records=[],pick=0,mode="speed",zoom=true,custom,controller,installed=false,stage="",timer;
const name=r=>shapes[r.shape]??((r.input.geometry==="cad"?"Rebuilt":"Source")+" R"+r.mask.revision);
const signed=x=>(x>0?"+":"")+x.toFixed(2)+"%";
const link=(id,file="report.json")=>"/tunnel/"+id+"/"+file;
const bodyIds=new Map();

function message(text,error=false){
  $("feedback").textContent=text;
  $("feedback").classList.toggle("alert",error);
}

async function request(path,body,signal){
  const init={signal};
  if(body!==undefined){
    const raw=body instanceof ArrayBuffer;
    init.method="POST";
    init.headers={"X-Design-Run":"1","Content-Type":raw?"application/octet-stream":"application/json"};
    init.body=raw?body:JSON.stringify(body);
  }
  const res=await fetch(path,init);
  if(!res.ok){
    if(res.status===404)throw Error("This saved result is unavailable locally.");
    if(res.status===408)throw Error("Solver time limit reached. Try a smaller grid or shorter run.");
    const detail=await res.text();
    let error;
    try{error=JSON.parse(detail);}catch{}
    throw Error((typeof error==="string"?error:error?.error)||"Request failed ("+res.status+").");
  }
  return path.endsWith(".bin")?res.arrayBuffer():res.json();
}

function controls(){
  const n=+$("width").value;
  $("refineLabel").hidden=n===256;
  if(n===256)$("refine").checked=false;
  const fine=$("refine").checked?grids[grids.indexOf(n)+1]:null;
  const sweep=$("body").value==="sweep";
  const count=(sweep?3:1)*(fine?2:1);
  const bytes=2*(fine||n)**3*105;
  $("estimate").textContent=count+" run"+(count>1?"s":"")+" · "+[n,fine].filter(Boolean)
    .map(x=>(x*32*+$("cycles").value).toLocaleString("en")).join(" / ")+" steps · ~"+Math.round(bytes/2**20)+" MiB buffers";
  $("run").textContent=records[pick]?.input?.road?"Run in free air":count>1?"Run comparison":"Run simulation";
  if(!records.length){
    $("part").textContent=$("body").value==="sweep"?"Centred · 50%":$("body").selectedOptions[0].textContent;
    $("start").hidden=false;
    $("empty").hidden=$("body").value==="custom";
    render();
  }
  return fine?[n,fine]:[n];
}

let pollNumber=0;
async function poll(){
  clearTimeout(timer);
  const seq=++pollNumber;
  try{
    const info=await request("/tunnel/status");
    if(seq!==pollNumber)return;
    const w=info.worker;
    installed=info.installed;
    const busy=w.phase!=="Ready"&&w.phase!=="Idle";
    $("guide").hidden=installed;
    $("device").textContent=w.device||"OpenCL";
    $("status").textContent=!installed?"Local worker is missing. Saved results are still available.":
      busy?w.phase+" · "+w.progress+"%":
      w.memory?w.memory+" MiB in solver buffers · releases after 5 min idle":"Ready to launch · GPU released";
    $("release").hidden=!!controller||!w.memory||busy;
    $("settings").disabled=!!controller||!installed||busy;
    if(controller){
      $("stage").textContent=stage+(busy?" · "+w.phase:"");
      if(w.phase==="Solving")$("bar").value=w.progress;
      else $("bar").removeAttribute("value");
    }
  }catch{
    if(seq!==pollNumber)return;
    $("status").textContent="Cannot reach the local server.";
    $("settings").disabled=true;
  }finally{
    if(seq===pollNumber)timer=setTimeout(poll,controller?600:5000);
  }
}

let previewId=0;
async function preview(r,job){
  const axis=r?.input.axis||$("axis").value;
  const path=r?$("mesh").href:$("body").value==="custom"?"/geometry/"+custom.id+"/"+
    (custom.geometry==="cad"?"recovered.stl":"preview.stl"):null;
  try{
    $("solid").style.visibility="hidden";
    let bytes;
    if(path){
      const response=await fetch(path);
      if(!response.ok)throw Error("Mesh unavailable for this saved revision.");
      bytes=await response.arrayBuffer();
    }else bytes=fairing([0,-.34,.34][$("body").value]||0);
    if(job!==previewId)return;
    solid(bytes,axis);
    $("solid").style.visibility="visible";
  }catch(e){if(job===previewId)message(e.message,true);}
}

function render(){
  const r=records[pick];
  const body=!r||mode==="mesh";
  previewId++;
  for(const btn of document.querySelectorAll("[data-field]")){
    btn.disabled=!r&&btn.dataset.field!=="mesh";
    btn.setAttribute("aria-pressed",btn.dataset.field===(body?"mesh":mode));
  }
  $("plane").disabled=$("zoom").disabled=$("paths").disabled=body;
  $("solid").hidden=!body;
  $("flow").hidden=body;
  if(body){
    document.querySelector(".scale").hidden=true;
    $("probe").textContent="Drag to orbit · Scroll to zoom · Double-click to reset";
    if(!r)$("freestream").textContent="Flow +"+$("axis").value+" →";
    preview(r,previewId);
    return;
  }
  const legend=draw(r,r?.fields,mode,+$("plane").value,zoom,$("paths").checked);
  document.querySelector(".scale").hidden=false;
  $("probe").textContent=hint;
  $("min").textContent=legend.low;
  $("max").textContent=legend.high;
  document.querySelector(".scale i").style.background=legend.gradient;
}

function advice(){
  const notes=[];
  const selected=records[pick], n=selected.input.width;
  const group=records.filter(r=>r.input.width===n).sort((a,b)=>a.drag-b.drag);
  const [a,b]=group;
  if(group.some(r=>r.drift>5))notes.push("Force drift exceeds 5%. Extend the run before comparing drag.");
  if(b&&a.drag>0){
    const gap=100*(b.drag-a.drag)/a.drag;
    if(gap<=Math.max(a.drift,b.drift))
      notes.push("The two lowest drag values differ by "+gap.toFixed(2)+"%, within the observed drift. Treat them as tied.");
  }
  const pair=records.find(r=>r.parent===selected.parent&&r.input.width!==n);
  if(pair){
    const [coarse,fine]=[pair,selected].sort((a,b)=>a.input.width-b.input.width);
    const change=100*(fine.drag-coarse.drag)/Math.max(1e-12,Math.abs(coarse.drag));
    notes.push("Finer grid · "+name(selected)+" drag changes by "+signed(change)+".");
    const others=records.filter(r=>r.input.width===pair.input.width).sort((a,b)=>a.drag-b.drag);
    if(others.length===group.length&&others[0].parent!==a.parent)
      notes.push("The lowest-drag shape changes with grid size. No reliable winner.");
    else if(Math.abs(change)>5)notes.push("Drag is sensitive to grid size.");
  }
  $("advice").classList.toggle("alert",!!notes.length);
  $("advice").textContent=notes.join(" ")||"Select a row to inspect its flow. Check drift and repeat on a finer grid before choosing a shape.";
}

function select(index){
  pick=index;
  const r=records[index],i=r.input;
  $("results").hidden=false;
  $("start").hidden=$("empty").hidden=true;
  $("part").textContent=name(r);
  $("freestream").textContent=i.speed+" m/s · +"+i.axis+" → · "+i.width+(i.road?" · moving road":"");
  $("drag").textContent=Number(r.drag.toPrecision(4));
  $("cd").textContent=r.cd.toFixed(4);
  $("drift").textContent=r.drift.toFixed(2)+"%";
  $("model").href="import.html?id="+r.parent+"&view="+i.geometry;
  $("studyNote").hidden=!i.study;
  $("mesh").href="/geometry/"+r.parent+"/"+r.mask.meshFile;
  $("flow").hidden=!["preview.stl","recovered.stl"].includes(r.mask.meshFile);
  $("flow").href="flow/?geometry="+r.parent+(r.mask.meshFile==="recovered.stl"?"&mesh=cad":"");
  $("json").href=link(r.id);
  $("bin").href=link(r.id,"planes.bin");
  $("facts").replaceChildren();
  for(const [label,value] of [
    ["Solver",r.engine],["Compute device",r.device],
    ["Grid",2*i.width+" × "+i.width+" × "+i.width+" · "+r.mask.pitch.toFixed(3)+" mm"],
    ["Area · blockage",r.frontalMm2.toFixed(1)+" mm² · "+r.blockagePct.toFixed(2)+"%"],
    ["Reynolds number",Math.round(r.reynolds).toLocaleString("en")],
    ["Simulated time",r.steps+" steps · "+(r.time*1000).toFixed(1)+" ms"],
    ["Session",r.session+" · "+r.memory+" MiB"]
  ]){
    const line=document.createElement("div"),b=document.createElement("b");
    line.className="line";b.textContent=value;line.append(label,b);$("facts").append(line);
  }
  [...$("rows").rows].forEach((row,k)=>{
    row.classList.toggle("current",index===k);
    row.querySelector("button").setAttribute("aria-pressed",index===k);
  });
  render();advice();dragPlot($("chart"),r,$("fullTrace").checked);
  const url="?runs="+records.map(item=>item.id).join(",")+"&pick="+pick+
    (r.shape!=null?"&shapes="+records.map(item=>item.shape).join(","):"");
  history.replaceState(null,"",url);
  localStorage.setItem(key,url);
}

function show(recordsToShow,index){
  records=recordsToShow;
  $("rows").replaceChildren();
  records.forEach((r,k)=>{
    const row=$("rows").insertRow(),btn=document.createElement("button");
    btn.textContent=name(r);
    row.insertCell().append(btn);
    for(const value of [2*r.input.width+" × "+r.input.width+"²",Number(r.drag.toPrecision(5)),
        r.cd.toFixed(4),r.drift.toFixed(2)+"%",signed(r.mask.volumeChange),r.seconds.toFixed(1)+" s",
        r.reused?"Reused":"New"])row.insertCell().textContent=value;
    row.onclick=()=>select(k);
  });
  select(index);
}

async function result(r,shape,signal){
  const fields=new Float32Array(await request(link(r.id,"planes.bin"),undefined,signal));
  if(fields.length!==16*r.input.width**2)throw Error("Saved flow planes are incomplete.");
  return {...r,shape,fields};
}

function addCustom(id,geometry){
  if(!valid(id)||!["source","cad"].includes(geometry))throw Error("Invalid geometry link.");
  custom={id,geometry};
  $("body").add(new Option((geometry==="cad"?"Rebuilt":"Source")+" · "+id.slice(0,8),"custom"));
  $("body").value="custom";
}

async function restore(){
  const q=location.search?query:new URLSearchParams(localStorage.getItem(key)||"");
  if(q.has("id"))return addCustom(q.get("id"),q.get("geometry")||"source");
  const list=q.get("runs")||q.get("run");
  if(!list)return;
  const ids=list.split(","),labels=q.get("shapes")?.split(",");
  if(ids.length>6||!ids.every(valid)||labels&&(labels.length!==ids.length||!labels.every(s=>/^[012]$/.test(s))))
    throw Error("Invalid saved study link.");
  const saved=await Promise.all(ids.map(async(id,k)=>result(await request(link(id)),labels?.[k])));
  const r=saved[0];
  const differs=s=>["speed","axis","cycles","geometry","road"].some(key=>s.input[key]!==r.input[key]);
  if(saved.some(s=>differs(s)||(!labels&&s.parent!==r.parent)))
    throw Error("The linked runs have different inputs.");
  if(!labels)addCustom(r.parent,r.input.geometry);
  else{
    for(const s of saved){
      if(s.input.geometry!=="source"||bodyIds.has(s.shape)&&bodyIds.get(s.shape)!==s.parent)
        throw Error("Inconsistent fairing study.");
      bodyIds.set(s.shape,s.parent);
    }
    $("body").value=bodyIds.size===1?r.shape:"sweep";
  }
  for(const key of ["width","cycles","speed","axis"])$(key).value=r.input[key];
  $("refine").checked=saved.some(s=>s.input.width!==r.input.width);
  const index=Number(q.get("pick"));
  show(saved,Number.isInteger(index)&&saved[index]?index:0);
}

async function simulate(){
  const runs=[],widths=controls(),body=$("body").value;
  const variants=body==="sweep"?["0","1","2"]:[body];
  controller=new AbortController();
  const {signal}=controller;
  $("settings").disabled=true;
  $("cancel").hidden=$("progress").hidden=false;
  $("release").hidden=true;
  mode="speed";
  message("");
  try{
    for(const width of widths)for(const variant of variants){
      stage="Run "+(runs.length+1)+" of "+widths.length*variants.length+" · "+(shapes[variant]||"Saved model");
      $("stage").textContent=stage;
      $("bar").removeAttribute("value");
      poll();
      let spec=custom;
      if(variant!=="custom"){
        if(!bodyIds.has(variant)){
          const mesh=fairing([0,-.34,.34][variant]);
          const data=await request("/geometry/inspect?format=stl&tolerance=.08",mesh,signal);
          bodyIds.set(variant,data.id);
        }
        spec={id:bodyIds.get(variant),geometry:"source"};
      }
      const input={width,geometry:spec.geometry,cycles:+$("cycles").value,speed:+$("speed").value,axis:$("axis").value};
      const r=await request("/tunnel/"+spec.id,input,signal);
      runs.push(await result(r,variant==="custom"?null:variant,signal));
      show(runs.slice(),runs.length-1);
    }
    select(runs.length-variants.length);
  }catch(e){
    message((signal.aborted?"Simulation stopped.":e.message)+(runs.length?" Completed runs are saved.":""),true);
  }finally{
    controller=null;
    $("progress").hidden=$("cancel").hidden=true;
    poll();
  }
}

document.querySelector("form").onsubmit=e=>{e.preventDefault();if(!controller&&installed)simulate();};
$("settings").oninput=controls;
$("cancel").onclick=()=>controller?.abort();
$("release").onclick=async()=>{
  try{await request("/tunnel/release",{});await poll();}
  catch(e){message(e.message,true);}
};
$("plane").onchange=$("paths").onchange=render;
$("fullTrace").onchange=()=>dragPlot($("chart"),records[pick],$("fullTrace").checked);
$("zoom").onclick=()=>{$("zoom").setAttribute("aria-pressed",zoom=!zoom);render();};
for(const btn of document.querySelectorAll("[data-field]"))btn.onclick=()=>{
  mode=btn.dataset.field;
  render();
};

restore().catch(e=>message(e.message,true)).finally(()=>{controls();poll();});

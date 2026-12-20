import {viewport} from "./cage-view.js";
import {evaluate} from "./surface.mjs";

const $=id=>document.getElementById(id);
const query=new URLSearchParams(location.search);
const geo=(id,file="report.json")=>{
  if(!/^[a-f0-9]{32}$/.test(id))throw Error("Choose a completed study in Shape search.");
  return "/geometry/"+id+"/"+file;
};
const controls=Array.from($("settings").querySelectorAll("input,select"));
const names={allowance:"Space",wall:"Wall",mass:"Mass",stress:"Stress",deflection:"Motion",lift:"Lift",machine:"Travel"};
const title=i=>i?"D"+i:"Original";
const fmt=(x,n=3)=>x.toFixed(n);
const signed=x=>(x>=0?"+":"")+fmt(x,2);
const buttons=Array.from(document.querySelectorAll("[data-view]"));
let state, report, viewer, active, original, working=false, dirty=false, mode="deflection";
const panels=new Map();

async function request(path,data){
  const res=await fetch(path,data?{method:"POST",headers:{"X-Design-Run":"1","Content-Type":"application/json"},
    body:JSON.stringify(data)}:{});
  if(!res.ok){
    const detail=await res.json().catch(()=>null);
    throw Error(typeof detail==="string"?detail:"Study or geometry unavailable locally ("+res.status+").");
  }
  return res.json();
}

function settings(){
  return Object.fromEntries(controls.map(c=>[c.name,c.type==="number"?c.valueAsNumber:c.value]));
}

function updateForm(){
  $("settings").disabled=$("defaults").disabled=$("run").disabled=working;
  $("prepare").disabled=working||dirty;
  $("tradeoffs").hidden=!report||dirty||working;
  const cfg=settings();
  $("inputs").textContent=cfg.young+" MPa · ν "+cfg.poisson+" · "+cfg.density+" g/cm³ · "+cfg.machine;
  $("run").textContent=working?"Checking…":dirty?"Apply limits":"Recheck designs";
  $("feedback").textContent=working?"Working on the saved shapes…":dirty?
    "Results still show the previous limits. Apply to update them.":"Example inputs are editable. Each check saves a new report and reuses the CFD measurements.";
  $("feedback").classList.toggle("alert",dirty);
}

function edit(){
  dirty=true;
  $("prepareNote").textContent="";
  updateForm();
}

function zone(doc,r){
  const c=report.settings;
  function axis(lo,hi){
    const samples=(a,b,n)=>Array.from({length:n},(_,i)=>(a+(b-a)*i/n)/100);
    return [...(lo?samples(0,lo,36):[]),...samples(lo,hi,64),hi/100,...(hi<100?samples(hi,100,36).slice(1).concat(1):[])];
  }
  const u=axis(c.u0,c.u1),v=axis(c.v0,c.v1);
  const grid=evaluate(doc,u.length,v.length,u,v), base=evaluate(original,u.length,v.length,u,v);
  const deltas=grid.points.map((p,i)=>{
    const x=u[i%u.length],y=v[Math.floor(i/u.length)];
    if(x<c.u0/100||x>c.u1/100||y<c.v0/100||y>c.v1/100)return -1;
    const distance=p.reduce((sum,z,k)=>sum+(base.points[i][k]-z)*doc.direction[k],0);
    return Math.max(0,Math.min(1.5,distance/Math.max(1e-9,c.allowance)));
  });
  $("low").textContent="0";
  $("high").textContent=c.allowance+" mm · red above";
  $("scale").querySelector("i").style.background="linear-gradient(90deg,#03a6ac,#60b978,#ffcc31 84%,#f94318 85%)";
  $("hint").textContent="Underside movement along the extrusion. Maximum at U "+fmt(r.u,1)+"%, V "+fmt(r.v,1)+"% in the coloured region.";
  return {grid,deltas,max:1,solid:true};
}

function paint(){
  const r=active, doc=panels.get(r.geometry);
  let metric, view=mode;
  for(const btn of buttons)btn.setAttribute("aria-pressed",btn.dataset.view===mode);
  $("scale").hidden=mode==="cage";
  $("wire").hidden=!["stress","deflection"].includes(mode);
  if(mode==="zone")metric=zone(doc,r);
  else if(mode==="cage")$("hint").textContent="Pinned controls and the perimeter stay fixed. Open Freeform to edit a separate revision.";
  else{
    const [nx,ny]=r.meshes[1].mesh;
    const max=Math.max(...report.cases.map(item=>item[mode]));
    view="error";
    metric={grid:evaluate(doc,nx+1,ny+1),deltas:r.field[mode],max,solid:true,
      mesh:$("wire").getAttribute("aria-pressed")==="true"};
    const stress=mode==="stress";
    $("low").textContent="0";
    $("high").textContent=fmt(max,stress?3:5)+(stress?" MPa":" mm");
    $("scale").querySelector("i").style.background="linear-gradient(90deg,#0e408a,#17c9b0,#ffd652,#ef3b17)";
    $("hint").textContent=stress?
      "Von Mises stress · thickness peaks averaged at adjacent nodes. The table shows unsmoothed peaks.":
      "Top-face displacement · undeformed shape. Drag to orbit and scroll to zoom.";
  }
  viewer.update(doc,view,null,metric);
}

function select(index){
  const r=report.cases.find(x=>x.index===index);
  active=r;
  const c=report.settings;
  $("candidate").textContent=title(index)+" · "+(index?state.rows[index].name:"Reference");
  $("status").textContent=r.failed.length?"Outside limits":r.index===report.leader?"Selected":"Within limits";
  $("status").classList.toggle("bad",!!r.failed.length);
  $("drag").textContent=fmt(r.drag,4);
  $("motion").textContent=fmt(r.deflection,5);
  $("space").textContent=signed(c.allowance-r.inward);
  $("space").classList.toggle("bad",r.failed.includes("allowance"));
  $("edit").href="cage.html?id="+r.geometry;
  $("step").href=geo(r.geometry,"source.step");
  $("inspect").href="import.html?id="+r.geometry;
  $("tunnel").href="tunnel.html?run="+r.run;
  $("travel").textContent="Hull "+r.size.map(x=>fmt(x,1)).join(" × ")+" mm"+(r.travel?" · Travel "+r.travel.join(" × ")+" mm":"");
  $("reason").textContent=title(index)+" · "+(r.failed.length?"Exceeded "+r.failed.map(k=>names[k].toLowerCase()).join(", "):"Within all limits")+
    " · "+signed(c.allowance-r.inward)+" mm clearance margin";
  $("reason").classList.toggle("bad",!!r.failed.length);
  const [a,b]=r.meshes;
  const delta=k=>signed(100*(b[k]/a[k]-1))+"%";
  $("mesh").textContent=title(index)+" · "+a.mesh.join(" × ")+" → "+b.mesh.join(" × ")+" bricks. Peak motion changed "+
    delta("deflection")+" and peak stress changed "+delta("stress")+". Limits use the higher peak on either mesh. Refine before relying on these values.";
  document.querySelectorAll("[data-case]").forEach(node=>{
    node.setAttribute(node.tagName==="BUTTON"?"aria-pressed":"aria-selected",+node.dataset.case===index);
  });
  history.replaceState(null,"","?check="+report.id+"&case="+index+"&view="+mode);
  paint();
}

function render(index){
  const {leader,passing,cases,saving_pct}=report;
  const failed=leader===null;
  $("outcome").classList.toggle("empty",failed);
  $("passing").textContent=passing+" / "+cases.length+" pass";
  $("decision").textContent=failed?"No fine case meets all limits":leader===0?"Original ranks first within limits":
    title(leader)+" ranks first · "+fmt(Math.abs(saving_pct),2)+"% "+(saving_pct>=0?"less":"more")+" drag";
  const first=cases.find(r=>r.index===state.verdict.leader);
  $("why").textContent=failed?"Select a design below to see which limits conflict. All locks remain in place.":
    first.failed.length?title(first.index)+" led before checks. "+(first.failed.includes("allowance")?
      "It needs "+fmt(first.inward-report.settings.allowance,2)+" mm more inward travel.":"It exceeds the "+first.failed.map(k=>names[k].toLowerCase()).join(", ")+" limits."):
    "The highest-ranked design also passes the engineering checks.";
  $("report").href=geo(report.id);
  $("tradeoffs").href="pareto.html?check="+report.id;
  $("report").hidden=false;
  $("choices").replaceChildren();
  $("rows").replaceChildren();
  for(const r of [...cases].sort((a,b)=>a.score_n-b.score_n)){
    const label=title(r.index);
    const btn=document.createElement("button");
    btn.dataset.case=r.index;
    btn.textContent=label+" · "+fmt(r.drag)+" N";
    btn.className=r.failed.length?"outside":"inside";
    btn.onclick=()=>select(r.index);
    $("choices").append(btn);
    const row=$("rows").insertRow();
    row.onclick=btn.onclick;
    row.dataset.case=r.index;
    const open=document.createElement("button");
    open.textContent=label;
    row.insertCell().append(open);
    const result=row.insertCell();
    result.textContent=r.failed.length?r.failed.map(k=>names[k]).join(" + "):r.index===leader?"Selected":"Pass";
    result.className=r.failed.length?"bad":"good";
    for(const [key,n] of [["drag",4],["lift",4],["inward",2],["deflection",5],["stress",3],["wall",2],["mass",1]]){
      const cell=row.insertCell();
      cell.textContent=fmt(r[key],n);
      if(r.failed.includes(key==="inward"?"allowance":key))cell.className="bad";
    }
  }
  $("objective").textContent="Sorted by "+(state.config.penalty?"drag + "+state.config.penalty+"% shape penalty":"drag")+" · lift along "+(state.config.axis==="Z"?"−X":"+Z");
  $("warning").textContent=state.verdict.warnings.join(" ")||"Check force drift and grid sensitivity before making a design decision.";
  const [a,b]=cases.filter(r=>!r.failed.length).sort((a,b)=>a.score_n-b.score_n);
  const drift=r=>state.fine.find(f=>f.run===r.run).drift*r.drag/100;
  $("caution").hidden=!b||b.score_n-a.score_n>Math.max(drift(a),drift(b));
  if(!$("caution").hidden)$("caution").textContent=title(a.index)+" and "+title(b.index)+
    " are closer than the observed force drift. Confirm their order with longer runs.";
  $("next").hidden=state.config.rounds>=4;
  $("results").hidden=document.querySelector(".bench").hidden=false;
  $("loading").hidden=true;
  dirty=false;
  select(cases.some(r=>r.index===index)?index:leader??first.index);
}

async function apply(){
  if(working)return;
  working=true;
  updateForm();
  $("prepareNote").textContent="";
  let error;
  try{
    report=await request(geo(state.id,"edit"),{mode:"engineering",settings:settings()});
    render();
  }catch(e){error=e.message;}
  finally{
    working=false;
    updateForm();
    if(error){
      $("feedback").textContent=error;
      $("feedback").classList.add("alert");
      if(!report){
        document.querySelector(".bench").hidden=false;
        $("loading").textContent=error;
      }
    }
  }
}

$("prepare").onclick=async()=>{
  if(working||dirty)return;
  working=true;
  updateForm();
  $("prepareNote").textContent="Checking ranked shapes and rebuilding the first passing proposal…";
  try{
    const next=await request(geo(state.parent,"edit"),{mode:"evolve",previous:state.id,extend:true,check:report.id});
    location.assign("search.html?study="+next.id+"&level=2");
  }catch(e){
    $("prepareNote").textContent=e.message;
    working=false; updateForm();
  }
};

async function load(){
  for(const c of controls){
    c.required=true;
    if(c.type==="number")c.step="any";
    c.oninput=edit;
    c.oninvalid=()=>{const details=c.closest("details");if(details)details.open=true;};
  }
  if(query.has("check")){
    report=await request(geo(query.get("check")));
    if(report.status!=="engineering"||report.id!==query.get("check"))throw Error("Select an engineering report.");
  }
  const id=report?.parent??query.get("study");
  state=await request(geo(id));
  if(state.status!=="evolution"||!state.verdict||state.id!==id)throw Error("Finish the study in Shape search first.");
  $("search").href=$("origin").href="search.html?study="+state.id;
  $("subtitle").textContent=state.fine.length+" fine-grid cases · "+state.config.speed+" m/s along +"+state.config.axis+
    " · "+state.pins.length+" pinned · fixed perimeter · "+fmt(state.volume/1000,1)+" cm³";
  viewer=viewport($("surface"),$("overlay"),{readOnly:true});
  await Promise.all(state.fine.map(async r=>panels.set(r.geometry,await request(geo(r.geometry,"panel.json")))));
  original=panels.get(state.parent);
  $("home").onclick=viewer.reset;
  $("wire").onclick=()=>{
    $("wire").setAttribute("aria-pressed",$("wire").getAttribute("aria-pressed")!=="true");
    if(active)paint();
  };
  for(const btn of buttons)btn.onclick=()=>{if(active){mode=btn.dataset.view;select(active.index);}};
  const reset=()=>{
    document.querySelector("form").reset();
    $("settings").elements.machine.value=state.config.machine;
  };
  reset();
  $("defaults").onclick=()=>{reset();edit();};
  document.querySelector("form").onsubmit=e=>{e.preventDefault();apply();};
  const cfg=report?.settings??state.screen?.settings;
  if(cfg)for(const c of controls)c.value=cfg[c.name];
  if(report){
    if(buttons.some(b=>b.dataset.view===query.get("view")))mode=query.get("view");
    render(query.has("case")?+query.get("case"):undefined);
    updateForm();
  }else{
    $("loading").textContent="Checking saved CFD forces and solving two structural meshes per design…";
    await apply();
  }
}
load().catch(e=>{$("loading").textContent=e.message;});

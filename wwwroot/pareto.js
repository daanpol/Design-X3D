import {viewport} from "./cage-view.js";
import {evaluate} from "./surface.mjs";
import {metrics,compare,compatible} from "./pareto.mjs";
import {draw} from "./pareto-plot.js";

const $=id=>document.getElementById(id);
const query=new URLSearchParams(location.search);
const geo=(id,file="report.json")=>{
  if(!/^[a-f0-9]{32}$/.test(id))throw Error("Open a saved engineering review first.");
  return "/geometry/"+id+"/"+file;
};
const name=r=>r.index?"D"+r.index:"Original";
const inputs=[],buttons=[...document.querySelectorAll("[data-view]")],cache=new Map();
let state,viewer,active,results,locks={},busy=false,pause=false,serial=0,mode="surface",mesh=false;
let pendingRun;
const weights=()=>inputs.map(i=>+i.value);
const step=(id,action,options={})=>request(geo(id,"edit"),{mode:"pareto",action,...options});

async function request(path,data){
  const res=await fetch(path,data?{method:"POST",headers:{"X-Design-Run":"1","Content-Type":"application/json"},
    body:JSON.stringify(data)}:{});
  if(!res.ok){
    const detail=await res.json().catch(()=>null);
    throw Error(typeof detail==="string"?detail:"Could not load the saved job ("+res.status+").");
  }
  return res.json();
}

function note(message,error=false){
  $("feedback").textContent=message;
  $("feedback").classList.toggle("bad",error);
}

function saveLink(){
  const url=new URLSearchParams({study:state.id,case:active.index,weights:weights().join(","),view:mode,
    axes:$("x").value+$("y").value});
  history.replaceState(null,"","?"+url);
}

function describe(r){
  if(r===state.next)return "Awaiting CFD";
  if(!compatible(r,locks))return "Lock conflict";
  if(r.failed.length)return r.failed.map(k=>({allowance:"Space",deflection:"Motion",machine:"Travel"})[k]||k).join(", ");
  return results.front.includes(r)?"Frontier":"Dominated";
}

function controls(){
  const next=state.next,remaining=state.maximum-state.trials;
  const budget=+$("budget").value;
  $("branch").textContent=next?"Pending "+name(next):"Explore from "+name(active);
  $("previous").hidden=state.previous===state.review;
  $("previous").href="?study="+state.previous;
  const added=Object.keys(locks).length;
  $("locks").textContent="Perimeter fixed · "+(state.pins.length+Object.keys(state.locks).length)+
    " pinned"+(added?" · "+added+" staged for the next branch":"")+".";
  $("sliders").disabled=$("balance").disabled=busy;
  $("plan").disabled=busy||!remaining;
  $("floor").disabled=!!next;
  const pct=+$("floor").value;
  $("depthNote").textContent=pct===100?"Keep "+state.depth+" mm depth and the original mass.":
    "Allow "+(state.depth*pct/100).toFixed(2)+"–"+state.depth+" mm. Thinning moves the underside towards the top.";
  $("run").disabled=busy||!remaining||(next&&!budget)||
    ((!next||budget>1)&&!weights().some(Boolean))||(!next&&!compatible(active,locks));
  $("run").hidden=!remaining||busy;
  $("pending").hidden=!next||active===next;
  $("stop").hidden=!busy;
  $("stop").disabled=pause;
  $("stop").textContent=pause?"Pausing…":"Pause after this step";
  const count=Math.min(remaining,budget);
  $("run").textContent=next&&!budget?"Choose a GPU budget":budget?"Run up to "+count+
    (count===1?" case":" cases"):"Prepare a design";
  if(!remaining)note("Branch complete. Reopen an earlier checkpoint for another search.");
}

function lockPoint(i){
  if(busy||state.next)return;
  const doc=cache.get(active.geometry);
  const x=i%doc.cols,y=Math.floor(i/doc.cols);
  if(!x||!y||x===doc.cols-1||y===doc.rows-1||state.pins.includes(i)||i in state.locks){
    note("The perimeter and inherited pins stay fixed.");return;
  }
  if(i in locks)delete locks[i];
  else if(compatible(active,locks))locks[i]=active.shift[i];
  else{note("Select a shape compatible with the staged locks first.",true);return;}
  note("New locks take effect on the next branch. Click a staged point again to remove it.");
  refresh(active);
}

async function paint(){
  const token=++serial,r=active;
  try{
    if(!cache.has(r.geometry))cache.set(r.geometry,await request(geo(r.geometry,"panel.json")));
    if(token!==serial)return;
    const doc=cache.get(r.geometry);
    let metric,view=mode,model=doc;
    $("wire").hidden=$("scale").hidden=!["stress","deflection"].includes(mode);
    $("wire").setAttribute("aria-pressed",mesh);
    buttons.forEach(b=>b.setAttribute("aria-pressed",mode===b.dataset.view));
    if(mode==="cage"){
      const pins=new Set([...doc.pins,...Object.keys(state.locks).map(Number),...Object.keys(locks).map(Number)]);
      for(let i=0;i<doc.points.length;i++){
        const x=i%doc.cols,y=Math.floor(i/doc.cols);
        if(!x||!y||x===doc.cols-1||y===doc.rows-1)pins.add(i);
      }
      model={...doc,pins:[...pins]};
      $("hint").textContent=state.next?"Locks are fixed for the prepared design.":
        "Select a round control to lock its position. Square controls stay fixed. Drag empty space to orbit.";
    }else if(view!=="surface"){
      const [x,y]=r.meshes[1].mesh;
      const max=Math.max(r[mode],...state.cases.map(c=>c[mode]));
      metric={grid:evaluate(doc,x+1,y+1),deltas:r.field[mode],max,solid:true,mesh};
      view="error";
      $("high").textContent=mode==="stress"?max.toFixed(3)+" MPa":max.toFixed(5)+" mm";
      $("hint").textContent=mode==="stress"?"Von Mises stress · thickness peaks averaged for display. Table values are unsmoothed.":
        "Displacement on the undeformed top face · same force and scale for all designs.";
    }else $("hint").textContent="Drag to orbit · scroll to zoom · "+r.depth.toFixed(2)+" mm extrusion · "+r.stress.toFixed(3)+" MPa peak stress";
    viewer.update(model,view,null,metric);
  }catch(e){if(token===serial)note(e.message,true);}
}

function select(row){
  active=row;
  const preview=active===state.next;
  $("candidate").textContent=name(row)+" · "+row.name;
  $("status").textContent=describe(row);
  $("status").classList.toggle("bad",!preview&&!results.valid.includes(row));
  $("numbers").replaceChildren();
  for(const m of metrics){
    const cell=document.createElement("div"),value=document.createElement("strong");
    value.textContent=row[m.key]==null?"—":row[m.key].toFixed(m.digits);
    cell.append(m.label+" · "+m.unit,value);
    $("numbers").append(cell);
  }
  $("step").href=geo(row.geometry,"source.step");
  $("edit").href="cage.html?id="+row.geometry;
  $("inspect").href="import.html?id="+row.geometry;
  $("tunnel").hidden=preview;
  if(!preview)$("tunnel").href="tunnel.html?run="+row.run;
  $("show").hidden=!results.best||row===results.best;
  document.querySelectorAll("#rows tr").forEach(tr=>tr.setAttribute("aria-selected",+tr.dataset.index===row.index));
  draw(state.cases,results,row,select,name);
  saveLink();controls();paint();
}

function refresh(preferred=null){
  results=compare(state.cases,weights(),locks);
  const {front,best,valid}=results;
  $("subtitle").textContent=state.cases.length+" fine-grid designs · "+valid.length+" pass · "+front.length+" on the frontier";
  $("pick").textContent=best?name(best):front.length?"Goals tied":"No eligible design";
  const original=state.cases[0];
  const change=k=>{
    const pct=100*(best[k]/original[k]-1);
    return (pct>0?"+":"")+pct.toFixed(1)+"%";
  };
  $("why").textContent=best?best===original?"The reference design leads under these weights.":
    change("mass")+" mass · "+change("drag")+" drag · "+change("deflection")+" motion vs. original.":front.length?
    "Increase a weight on a goal that varies.":"Inspect a conflict below. No limit has been relaxed.";
  for(const [i,input] of inputs.entries()){
    input.nextElementSibling.textContent=input.value;
    input.closest(".criterion").querySelector("small").textContent=
      results.ranges[i].width<=1e-12&&front.length>1?"Fixed on frontier":"";
  }
  $("rows").replaceChildren();
  for(const r of state.cases){
    const tr=$("rows").insertRow(),btn=document.createElement("button");
    tr.dataset.index=r.index;tr.onclick=()=>select(r);
    btn.textContent=name(r);tr.insertCell().append(btn);
    const status=tr.insertCell();
    status.textContent=describe(r);
    status.className=front.includes(r)?"good":valid.includes(r)?"":"bad";
    for(const [k,n] of [["depth",2],["drag",4],["mass",1],["deflection",5],["wall",2],["stress",3],["lift",4],["drift",2]]){
      tr.insertCell().textContent=r[k].toFixed(n)+(k==="drift"?"%":"");
    }
  }
  $("report").hidden=false;
  $("report").href=geo(state.id);
  $("conditions").textContent=state.config.speed+" m/s · +"+state.config.axis+" · "+state.settings.load+" N · "+state.settings.machine;
  const close=front.some(r=>front.some(t=>t!==r&&Math.abs(t.drag-r.drag)<=r.drag*r.drift/100));
  $("warnings").textContent=(close?"Some frontier drag differences fall within observed force drift. ":"")+
    "These are screening estimates. Check CFD resolution, structural convergence and physical clearance before fabrication.";
  select(preferred||best||valid[0]||state.cases[0]);
}

function priorities(w){
  inputs.forEach((s,i)=>s.value=w[i]);
  refresh();
}

function initControls(){
  metrics.forEach((m,i)=>{
    const div=document.createElement("div"),line=document.createElement("div"),btn=document.createElement("button");
    div.className="criterion";line.className="line";
    btn.textContent=m.title;
    btn.onclick=()=>priorities(metrics.map((_,j)=>i===j?100:0));
    line.append(btn,document.createElement("small"));
    const slider=document.createElement("input"),bar=document.createElement("div");
    slider.type="range";slider.min=0;slider.max=100;slider.step=1;
    slider.setAttribute("aria-label",m.title);slider.oninput=()=>refresh();
    inputs.push(slider);bar.className="line";bar.append(slider,document.createElement("output"));
    div.append(line,bar);$("sliders").append(div);
    for(const axis of ["x","y"])$(axis).add(new Option(m.label,i));
  });
  const different=state.cases.some(r=>r.mass!==state.cases[0].mass);
  const axes=/^[0123]{2}$/.test(query.get("axes"))?query.get("axes"):different?"12":"02";
  $("x").value=axes[0];$("y").value=axes[1]===axes[0]?String((+axes[0]+1)%4):axes[1];
  for(const axis of ["x","y"])$(axis).onchange=()=>{
    if($("x").value===$("y").value)$(axis==="x"?"y":"x").value=String((+$(axis).value+1)%4);
    select(active);
  };
  $("balance").onclick=()=>priorities([50,50,50,50]);
  $("show").onclick=()=>select(results.best);
  $("wire").onclick=()=>{mesh=!mesh;paint();};
  $("floor").onchange=$("budget").onchange=controls;
  $("home").onclick=()=>viewer.reset();
  for(const btn of buttons)btn.onclick=()=>{mode=btn.dataset.view;saveLink();paint();};
  $("run").onclick=run;
  $("pending").onclick=()=>select(state.next);
  $("stop").onclick=()=>{pause=true;controls();};
}

function previewNote(){
  const t=state.next;
  note(name(t)+" ready · "+t.forecast.passed+" of "+t.forecast.screened+
    " structural checks passed. Estimated drag "+t.forecast.drag.toFixed(4)+" N. Run CFD to measure it and check lift.");
}

async function run(){
  if(busy||$("run").disabled)return;
  const count=+$("budget").value,priorities=weights(),floor=+$("floor").value;
  let seed=state.next?.anchor??active.index;
  busy=true;pause=false;controls();
  try{
    for(let i=0;i<Math.max(1,count)&&state.trials<state.maximum;i++){
      if(!state.next){
        note("Testing geometry and two structural meshes, then rebuilding the selected STEP…");
        state=await step(state.id,"propose",{anchor:seed,weights:priorities,floor,locks:Object.keys(locks).map(Number)});
        locks={};
        refresh(state.next);
        if(!count||pause){previewNote();break;}
      }
      const t=state.next;
      note("Running fine-grid CFD for "+name(t)+"…");
      pendingRun??=await request("/tunnel/"+t.geometry,t.flow);
      note("Verifying the solver output and updating the frontier…");
      state=await step(state.id,"record",{run:pendingRun.id});
      pendingRun=null;
      refresh();
      const last=state.cases.at(-1);
      seed=results.best?.index??last.index;
      note(name(last)+" measured · "+(last.failed.length?"excluded by "+last.failed.join(", "):"all limits passed")+".");
      if(pause)break;
    }
  }catch(e){note(e.message,true);}
  finally{busy=false;controls();}
}

async function load(){
  const saved=query.get("study");
  state=saved?await request(geo(saved)):await step(query.get("check"),"open");
  if(state.status!=="pareto"||(saved&&state.id!==saved))throw Error("Select a trade-off checkpoint.");
  $("origin").textContent="← Engineering limits";
  $("origin").href="engineering.html?check="+state.review;
  $("workspace").hidden=false;$("loading").hidden=true;
  viewer=viewport($("surface"),$("overlay"),{pinOnly:true,choose:lockPoint});
  initControls();
  if(buttons.some(b=>b.dataset.view===query.get("view")))mode=query.get("view");
  const w=(query.get("weights")||"").split(",").map(Number);
  const initial=w.length===4&&w.every(x=>Number.isInteger(x)&&x>=0&&x<=100)?w:state.weights;
  inputs.forEach((s,i)=>s.value=initial[i]);
  $("floor").value=state.floor;
  const wanted=query.has("case")?+query.get("case"):-1;
  refresh(state.next||state.cases.find(r=>r.index===wanted));
  if(state.next)previewNote();
}
load().catch(e=>{$("loading").hidden=false;$("loading").textContent=e.message;});

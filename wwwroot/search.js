import {searchExample,evaluate} from "./surface.mjs";
import {viewport} from "./cage-view.js";
import {fieldDisplay} from "./tunnel-view.js";
import {review,describeMethod} from "./search-review.js";

const $=id=>document.getElementById(id);
const query=new URLSearchParams(location.search);
const storeKey="dx3d-search-v7";
const valid=id=>/^[a-f0-9]{32}$/.test(id);
const geo=(id,file="report.json")=>"/geometry/"+id+"/"+file;
const modes=[...document.querySelectorAll("[data-view]")];
const options=["axis","speed","limit","machine","cycles","rounds","method","penalty"];
const signed=x=>(x>0?"+":"")+x.toFixed(2)+"%";
const trialName=r=>r?.index?"R"+r.generation+" · "+r.name:"Original";
const flowHint="Move over the slice to sample the final field.";
const flow=fieldDisplay($("flow"),text=>$("hint").textContent=text||flowHint);
let viewer,original,reference,base,state,selected=0,mode="cage",compare=false,paintId=0;
let working=false,controller,pause=false,installed=false,waitingRun;
const cache=new Map();
const cases=()=>state?[...state.rows,...state.fine]:[];
const reduction=r=>100*(1-r.drag/(r.flow.width===128?state.rows:state.fine)[0].drag);
const count=()=>state?.extension?state.extension.inherited+3:4+2*Number($("rounds").value);
const displayIndex=()=>compare?(cases()[selected]?.flow.width===192?state.rows.length:0):selected;
const analysis=review(choose,trialName);

function note(text="",error=false){
  $("feedback").textContent=text;
  $("feedback").classList.toggle("alert",error);
}

async function request(path,data,signal){
  const init={signal};
  if(data!==undefined){
    init.method="POST";
    init.headers={"X-Design-Run":"1","Content-Type":"application/json"};
    init.body=JSON.stringify(data);
  }
  const res=await fetch(path,init);
  if(!res.ok){
    if(res.status===408)throw Error("Time limit reached. Try a shorter run.");
    if(res.status===404)throw Error("This study or panel is unavailable locally.");
    const detail=await res.json().catch(()=>null);
    throw Error(typeof detail==="string"?detail:"Could not finish this case ("+res.status+").");
  }
  return path.endsWith(".bin")?new Float32Array(await res.arrayBuffer()):res.json();
}

async function saved(path){
  if(!cache.has(path)){
    const promise=request(path).catch(e=>{cache.delete(path);throw e;});
    cache.set(path,promise);
  }
  return cache.get(path);
}

function locationForStudy(){
  if(!state)return;
  const url="?study="+state.id+"&case="+selected+"&level="+$("level").value;
  history.replaceState(null,"",url);
  localStorage.setItem(storeKey,url);
}

function controls(){
  describeMethod();
  const level=+$("level").value;
  const done=!!state?.verdict;
  const n=cases().length;
  $("auto").textContent=["One case","One round","Automatic"][level];
  $("description").textContent=[
    "Pause after each solve so you can inspect the next step.",
    "Pause after each pair of shapes and after the final grid check.",
    "Run every round and the finer grid check. Keep the original unchanged."
  ][level];
  $("run").textContent=done?"Search complete":level===0?"Run one case":level===1?"Run next round":
    state?"Resume search":"Start search";
  $("settings").disabled=!!state||working||!original;
  $("level").disabled=working||done;
  $("run").disabled=working||done||!installed||!original;
  $("run").hidden=working;
  $("working").hidden=!working;
  $("pause").disabled=pause;
  $("pause").textContent=pause?"Pausing…":"Pause after case";
  $("restart").hidden=!state||working;
  $("restart").href=state?"?restart="+state.id+"&level="+level:"?id="+base;
  $("guide").hidden=installed;
  $("prior").hidden=!state?.extension;
  if(state?.extension)$("prior").href="?study="+state.extension.parent;
  $("more").hidden=!done||state.config.rounds>=4;
  $("check").hidden=!done;
  if(done){
    $("check").href="engineering.html?"+(state.engineering?"check="+state.engineering.id:"study="+state.id);
    $("check").textContent=state.engineering?"Open engineering results →":"Check engineering limits →";
  }
  $("screenNote").hidden=!state?.screen;
  if(state?.screen){
    const skipped=[...state.rows,state.next].reduce((n,r)=>n+(r?.forecast?.rejected||0),0);
    $("screenNote").textContent="Engineering limits active · "+skipped+" proposals skipped. "+
      (done?state.engineering.passing+" fine cases passed.":"Lift is measured after CFD.");
  }
  $("extend").disabled=working;
  $("count").textContent=n+" / "+count();
  $("progress").max=count();
  $("progress").value=n;
  if(!working)$("stage").textContent=done?"Grid check complete":state?"Paused · "+trialName(state.next)+" next":"Planned GPU cases";
}

function intro(){
  const {cols,rows,points,pins,depth,source}=original;
  const free=points.filter((_,k)=>k%cols>0&&k%cols<cols-1&&k>=cols&&k<(rows-1)*cols&&!pins.includes(k)).length;
  const volume=state?" · "+(state.volume/1000).toFixed(2)+" cm³":"";
  $("fixed").textContent=source.name+" · "+depth+" mm straight extrusion"+volume+
    ". Only interior controls can move along the extrusion direction. Machine limits check travel only.";
  $("pins").textContent=pins.length+" pinned · "+free+" free";
  $("origin").href=base?"cage.html?id="+base:"cage.html?example=search";
  $("origin").textContent=base?"Original cage ↗":"Edit demo in Freeform ↗";
}

function changeMap(doc){
  const grid=evaluate(doc,83,55);
  const amounts=grid.points.map((p,i)=>p.reduce((s,x,k)=>s+(x-reference.points[i][k])*doc.direction[k],0));
  // Use one colour range for the whole study, including the original.
  const limit=Math.max(.1,...state.rows.map(row=>{
    if(!row.index)return 0;
    if(!cache.has(row)){
      const points=row.shift.map(z=>[0,0,z]);
      const sample=evaluate({...original,points},83,55);
      cache.set(row,Math.max(...sample.points.map(p=>Math.abs(p[2]))));
    }
    return Math.ceil(cache.get(row)*10)/10;
  }));
  return {grid,deltas:amounts.map(x=>.5+.5*x/limit),max:1,limit,peak:Math.max(...amounts.map(Math.abs))};
}

async function paint(){
  const job=++paintId;
  const trial=cases()[displayIndex()];
  const geometry=trial?.geometry||base;
  analysis.select(trial);
  const fluid=mode==="pressure"||mode==="speed";
  $("compare").disabled=!cases()[selected]?.index;
  $("compare").setAttribute("aria-pressed",compare);
  $("compare").textContent=compare?"Show candidate":"Show original";
  $("candidate").textContent=(trial?.index?"D"+trial.index+" · ":"")+trialName(trial);
  $("grid").textContent=trial?trial.flow.width===192?"Fine · 14.2M":"Coarse · 4.2M":original.source.name;
  $("drag").textContent=trial?Number(trial.drag.toPrecision(4)):"—";
  $("saving").textContent=trial?signed(reduction(trial)):"—";
  $("saving").classList.toggle("loss",!!trial&&reduction(trial)<0);
  $("drift").textContent=trial?trial.drift.toFixed(2)+"%":"—";
  $("exports").hidden=!geometry;
  $("edit").href="cage.html?id="+geometry;
  $("step").href=geo(geometry,"source.step");
  $("inspect").href="import.html?id="+geometry;
  $("tunnel").hidden=!trial;
  if(trial)$("tunnel").href="tunnel.html?run="+trial.run;
  $("plane").hidden=$("flow").hidden=!fluid;
  $("overlay").hidden=$("surface").hidden=$("home").hidden=fluid;
  $("scale").hidden=true;
  for(const btn of modes){
    btn.setAttribute("aria-pressed",btn.dataset.view===mode);
    btn.disabled=!trial&&["speed","pressure","change"].includes(btn.dataset.view);
  }
  [...$("rows").rows].forEach((row,k)=>{
    row.classList.toggle("current",k===displayIndex());
    row.querySelector("button").setAttribute("aria-pressed",k===displayIndex());
  });
  try{
    if(fluid){
      $("flow").style.visibility="hidden";
      const [report,data]=await Promise.all(["report.json","planes.bin"].map(file=>saved("/tunnel/"+trial.run+"/"+file)));
      if(job!==paintId)return;
      if(report.parent!==geometry||report.input.study!==state.study||data.length!==16*report.input.width**2)
        throw Error("Flow does not match the selected shape.");
      const scale=flow(report,data,mode,+$("plane").value,true,true);
      $("flow").style.visibility="visible";
      legend(scale.low,scale.high,scale.gradient);
      $("hint").textContent=flowHint;
    }else{
      $("overlay").style.visibility=$("surface").style.visibility="hidden";
      const doc=trial?.index?await saved(geo(geometry,"panel.json")):original;
      if(job!==paintId)return;
      let metric;
      if(mode==="change"){
        metric=changeMap(doc);
        const limit=metric.limit;
        legend("−"+limit+" mm","+"+limit+" mm","linear-gradient(to right,#173b8c,#f5f7f0,#ef4a13)");
      }
      const net=mode==="cage"?{...doc,pins:doc.points.map((_,k)=>k).filter(k=>
        k%doc.cols===0||k%doc.cols===doc.cols-1||k<doc.cols||k>=doc.points.length-doc.cols||doc.pins.includes(k))}:doc;
      viewer.update(net,mode,null,metric);
      $("overlay").style.visibility=$("surface").style.visibility="visible";
      $("hint").textContent=mode==="change"?"Peak movement "+metric.peak.toFixed(2)+" mm · Blue inward, orange outward":
        mode==="cage"?"Squares stay fixed · Circles can move · Drag to orbit":"Verified panel shape · Drag to orbit · Scroll to zoom";
      if(!geometry&&mode==="surface")$("hint").textContent="Preview · Drag to orbit · Scroll to zoom";
    }
  }catch(e){if(job===paintId)note(e.message,true);}
}

function legend(lo,hi,gradient){
  $("scale").hidden=false;
  $("low").textContent=lo;
  $("high").textContent=hi;
  document.querySelector("#scale i").style.background=gradient;
}

function choose(index){
  selected=index;compare=false;
  locationForStudy();
  paint();
}

function comparison(){
  const rows=cases();
  $("results").hidden=!rows.length;
  $("report").href=geo(state?.id);
  $("rows").replaceChildren();
  const max=Math.max(...rows.map(r=>r.drag));
  rows.forEach((r,index)=>{
    const row=$("rows").insertRow(),btn=document.createElement("button");
    const fine=r.flow.width===192;
    row.classList.toggle("fine",fine);
    row.classList.toggle("gridBreak",index===state.rows.length);
    btn.textContent=trialName(r);
    row.insertCell().append(btn);
    row.insertCell().textContent=r.origin==null?(state.rows[r.index]?.forecast?"Model":"—"):trialName(state.rows[r.origin]);
    row.insertCell().textContent=fine?"Fine":"Coarse";
    const cell=row.insertCell(),bar=document.createElement("span"),fill=document.createElement("i");
    bar.className="bar";fill.style.width=100*r.drag/max+"%";bar.append(fill);
    cell.append(bar,r.drag.toFixed(4));
    const delta=row.insertCell();
    delta.textContent=r.index?signed(reduction(r)):"—";
    if(reduction(r)>0)delta.className="good";
    for(const text of [r.movement_mm?.toFixed(2)??"—",r.drift.toFixed(2)+"%",signed(r.volume_error),r.seconds.toFixed(1)+" s"])
      row.insertCell().textContent=text;
    row.onclick=()=>choose(index);
  });
  const result=state?.verdict;
  $("summary").hidden=!result;
  if(result){
    const who="D"+result.leader+" · "+trialName(state.rows[result.leader]);
    $("summary").classList.toggle("review",!!result.warnings.length);
    $("decision").textContent=result.leader?who+" · "+result.saving_pct.toFixed(2)+"% less drag on the finer grid":
      "The original ranks first on the finer grid";
    $("warning").textContent=result.warnings.join(" ")||"The same design leads on both grids. Confirm with independent simulation or testing.";
    if(state.engineering){
      const {leader,saving_pct}=state.engineering;
      $("leader").hidden=leader==null;
      $("decision").textContent=leader==null?"No fine case passed all engineering checks":
        (leader?"D"+leader:"Original")+" meets the limits · "+Math.abs(saving_pct).toFixed(2)+"% "+
        (saving_pct>=0?"less":"more")+" drag on the finer grid";
      $("warning").textContent="Review the structural mesh and force sensitivity. "+$("warning").textContent;
    }
  }
}

function leaderIndex(){
  const index=state.engineering?state.engineering.leader??0:state.verdict.leader;
  return cases().findIndex(r=>r.flow.width===192&&r.index===index);
}

function configure(cfg){
  const config={method:"pattern",penalty:0,...cfg};
  for(const id of options)$(id).value=config[id];
}

function refresh(index){
  if(state)configure(state.config);
  intro();controls();comparison();analysis.update(state,original);choose(index);
}

function setStage(text,fraction=0){
  $("stage").textContent=text;
  $("progress").value=cases().length+fraction;
}

async function solve(t,signal){
  const title=(t.flow.width===192?"Fine":"Coarse")+" · "+trialName(t);
  setStage(title);
  let live=true;
  async function poll(){
    try{
      const {worker}=await request("/tunnel/status");
      if(live)setStage(title+" · "+worker.progress+"%",worker.progress/100);
    }catch{}
    if(live)setTimeout(()=>{if(live)poll();},700);
  }
  poll();
  try{return await request("/tunnel/"+t.geometry,t.flow,signal);}
  finally{live=false;}
}

async function run(){
  working=true;pause=false;controller=new AbortController();
  const {signal}=controller;
  const level=+$("level").value;
  const advance=opts=>request(geo(base,"edit"),{mode:"evolve",...opts},signal);
  controls();note();
  try{
    if(!base){
      setStage("Verifying original STEP…");
      const g=await request("/geometry/panel",original,signal);
      base=g.id;
      history.replaceState(null,"","?id="+base);
      intro();
    }
    if(!state){
      setStage("Checking geometry and limits…");
      const config=Object.fromEntries(options.map(id=>[id,["axis","machine","method"].includes(id)?$(id).value:+$(id).value]));
      state=await advance({config});
      refresh(0);
    }
    while(state.next){
      const task=state.next;
      waitingRun??=await solve(task,signal);
      setStage("Saving case and checking STEP…",.99);
      state=await advance({previous:state.id,run:waitingRun.id});
      waitingRun=null;
      refresh(state.verdict?leaderIndex():task.flow.width===128?task.index:cases().length-1);
      const boundary=task.flow.width===128&&task.index>0&&task.index%2===0;
      if(pause||level===0||level===1&&boundary)break;
    }
  }catch(e){
    note(signal.aborted?"Stopped. You can resume from the last saved case.":e.message,true);
  }finally{
    working=false;controller=null;pause=false;
    controls();
  }
}

async function extend(){
  if(working||!state?.verdict)return;
  working=true;
  controls();note("Checking the next proposal in FreeCAD…");
  try{
    state=await request(geo(base,"edit"),{mode:"evolve",previous:state.id,extend:true});
    note("The next panel is ready. Choose an autonomy level to continue.");
    refresh(0);
  }catch(e){note(e.message,true);}
  finally{working=false;controls();}
}

$("extend").onclick=extend;
document.querySelector("form").onsubmit=e=>{e.preventDefault();if(!working&&installed&&!state?.verdict)run();};
$("level").oninput=()=>{controls();locationForStudy();};
$("rounds").onchange=$("method").onchange=$("penalty").onchange=controls;
$("pause").onclick=()=>{pause=true;controls();};
$("cancel").onclick=()=>controller?.abort();
$("compare").onclick=()=>{compare=!compare;paint();};
$("home").onclick=()=>viewer.reset();
$("leader").onclick=()=>choose(leaderIndex());
$("plane").onchange=paint;
for(const btn of modes)btn.onclick=()=>{mode=btn.dataset.view;paint();};

async function load(){
  const q=location.search?query:new URLSearchParams(localStorage.getItem(storeKey)||"");
  viewer=viewport($("surface"),$("overlay"),{readOnly:true});
  installed=(await request("/tunnel/status")).installed;
  if(q.has("study")||q.has("restart")){
    const id=q.get("study")??q.get("restart");
    if(!valid(id))throw Error("Invalid study ID.");
    const previous=await saved(geo(id));
    if(previous.status!=="evolution"||previous.id!==id)throw Error("Choose a saved shape search.");
    base=previous.parent;
    if(q.has("study"))state=previous;
    else configure(previous.config);
  }else if(q.has("id"))base=q.get("id");
  if(base!=null){
    if(!valid(base))throw Error("Invalid panel revision.");
    original=await saved(geo(base,"panel.json"));
  }else{
    original=searchExample();
    $("machine").value="H2D-single";
  }
  reference=evaluate(original,83,55);
  if(/^[012]$/.test(q.get("level")))$("level").value=q.get("level");
  const index=q.has("case")?Number(q.get("case")):-1;
  refresh(Number.isInteger(index)&&cases()[index]?index:state?.verdict?leaderIndex():0);
}
load().catch(e=>{note(e.message,true);$("stage").textContent="Unable to load";});

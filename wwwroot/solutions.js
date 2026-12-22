import {structureView} from "./structure-view.js";
import {quadMesh} from "./wrap.mjs";
import {signedMotion} from "./cage-search.mjs";
import {signedColour} from "./cage-panel.js";
import {meshReview,unpack,triangles} from "./mesh-review.js";
import {families} from "./alternatives.mjs";
import {shortlist} from "./solution-search.mjs";
import {openStudy,nextAction} from "./solution-study.mjs";

const $=id=>document.getElementById(id);
const set=(id,s)=>$(id).textContent=s;
const el=(tag,s)=>{const a=document.createElement(tag);a.textContent=s;return a;};
const fmt=(x,n=2)=>Number.isFinite(x)?x.toFixed(n):"—";
const delta=(x,y)=>x>0&&y>0?(y>x?"+":"")+fmt(100*(y/x-1),2)+"%":"—";
const params=new URLSearchParams(location.search);
const names=new Map([["source",["Source","The original finished cage and its saved stress field."]],...families.map(([id,...a])=>[id,a])]);
const name=id=>names.get(id)[0];
const inspect=meshReview($("meshPanel"));
const geometry=new Map(),previews=new Map();
let app,view,photo,current,mode="map",wire=false,controller,play=0,token=0,sequence=0;
let lc=0,pass=0,renderId=0;
const cached=new Map();
const study=()=>app.study;
const find=id=>id==="source"?study().base:study().rows.find(t=>t.family===id);
const leaders=()=>shortlist(study().rows);
const status=(text,warn=false)=>{set("status",text);$("status").classList.toggle("warn",warn);};
const failed=e=>status(e.message,true);
const scale=()=>Math.max(.001,...study().rows.map(t=>t.audit?.max||0));
function state(t){
  if(t===study().base)return "Reference";
  if(!t)return "Pending";
  if(t.failed||t.reasons.length)return "Screen failed";
  if(t.verdict)return t.verdict.length?"On hold":t.retained?"Retained":"Ready to review";
  if(study().rows.length<families.length)return "Screened";
  return leaders().includes(t.family)?"Shortlisted":"Screen only";
}

// Compact neighbourhood interpolation for a display layer only. The cage
// and STL have different topology, particularly at the machined bores.
function project(g){
  const {points,pitch}=g.cage,p=g.mesh.positions;
  const bins=new Map(),h=1.6*pitch,key=(x,y,z)=>x+2048*y+4194304*z;
  const bin=x=>Math.floor(x/h);
  for(const [j,v] of points.entries()){
    const b=key(...v.map(bin));
    if(!bins.has(b))bins.set(b,[]);
    bins.get(b).push(j);
  }
  const field=new Float32Array(p.length/3);
  for(let i=0;i<p.length;i+=3){
    const q=key(bin(p[i]),bin(p[i+1]),bin(p[i+2]));
    let sum=0,w=0;
    for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++){
      const list=bins.get(q+key(x,y,z));
      if(!list)continue;
      for(const j of list){
        const v=points[j],r2=((p[i]-v[0])**2+(p[i+1]-v[1])**2+(p[i+2]-v[2])**2)/(h*h);
        if(r2>=1)continue;
        const weight=(1-r2)**2;
        sum+=g.shifts[j]*weight;w+=weight;
      }
    }
    field[i/3]=w?sum/w:0;
  }
  return field;
}

async function load(id){
  if(!geometry.has(id)){
    const g=await app.geometry(find(id));
    const base=geometry.get("source")??g;
    g.shifts=signedMotion(base.cage,g.cage);
    g.map=project(g);
    geometry.set(id,g);
  }
  return geometry.get(id);
}

async function showP2(t,ticket){
  const series=t.independent.convergence.levels,key=t.independent.meshKey;
  pass=Math.min(pass,series.length-1);
  const id=pass;
  const lbl=i=>i?"R"+i:"P2";
  $("loadChoice").value=String(lc);
  $("levels").replaceChildren(...series.map((_,i)=>{
    const b=el("button",lbl(i));b.setAttribute("aria-pressed",i===id);
    b.onclick=()=>{stopReplay();pass=i;draw();};return b;
  }));
  set("caption","Loading mesh…");
  if(!cached.has(key))cached.set(key,app.layers(key));
  const layer=await unpack((await cached.get(key))[id],t.checks.length);
  if(ticket!==renderId)return;
  const {mesh,field}=triangles(layer,lc,false),high=Math.max(...series.map(l=>l.checks[lc].peak));
  view.surface(study().scene,mesh,false,field,high);
  $("scale").replaceChildren("0",el("i",""),fmt(high)+" MPa");
  set("caption",lbl(id)+" · "+series[id].cells.toLocaleString("en-US")+" tets · "+fmt(series[id].checks[lc].peak)+" MPa peak");
}

function draw(fraction=1){
  const ticket=++renderId;
  const g=geometry.get(current);
  if(!g)return;
  const t=find(current);
  if(mode==="p2"&&!t.independent)mode="stress";
  document.querySelector('[data-mode="p2"]').disabled=!t.independent;
  $("refinement").hidden=mode!=="p2";
  const {cage,mesh,stress,shifts}=g,scene=study().scene;
  const change=mode==="change",limit=scale();
  $("morph").hidden=!change||current==="source";
  $("edges").hidden=!change;
  $("scale").hidden=mode==="solid";
  $("scale").classList.toggle("stress",mode==="stress"||mode==="p2");
  $("amount").value=Math.round(fraction*100);set("percent",$("amount").value+"%");
  for(const b of document.querySelectorAll("[data-mode]"))b.setAttribute("aria-pressed",b.dataset.mode===mode);
  if(mode==="p2")return showP2(t,ticket).catch(failed);
  if(change||mode==="map"){
    const from=geometry.get("source").cage.points;
    const points=fraction===1?cage.points:cage.points.map((p,i)=>p.map((x,k)=>from[i][k]+fraction*(x-from[i][k])));
    if(change)view.surface(scene,quadMesh({...cage,points}),false,shifts.map(v=>v*fraction),limit,null,false,wire?cage.faces:null,signedColour);
    else view.surface(scene,mesh,false,g.map,limit,null,false,null,signedColour);
    $("scale").replaceChildren("−"+fmt(limit),el("i",""),"+"+fmt(limit)+" mm");
    set("caption",change?"Control cage · before bore cuts":"Cage motion · Blue trims · Orange adds");
  }else{
    const high=Math.max(study().base.peak,...study().rows.map(t=>t.peak||0));
    view.surface(scene,mesh,false,mode==="stress"?stress:null,high);
    $("scale").replaceChildren("0",el("i",""),fmt(high)+" MPa");
    set("caption",(mode==="stress"?"H8 envelope":"Finished solid")+(app.recorded?" · reduced preview":" · full STL"));
  }
}

function solver(t){
  const base=study().base,table=$("solver").querySelector("tbody");
  table.replaceChildren();
  set("selected",name(current)+" · load checks");
  function append(label,before,after){
    for(const [i,c] of before.entries()){
      const d=after[i],tr=table.insertRow();
      for(const value of ["LC"+(i+1)+" · "+c.force+" N",label,fmt(c.peak,3)+" → "+fmt(d.peak,3),
        delta(c.peak,d.peak),fmt(c.maxMove,5)+" → "+fmt(d.maxMove,5),delta(c.maxMove,d.maxMove)])tr.insertCell().textContent=value;
      if(d.peak>c.peak)tr.cells[3].className="warn";
      if(d.maxMove>c.maxMove)tr.cells[5].className="warn";
    }
  }
  append("WebGPU H8",base.checks,t.checks);
  if(t.shifted)append("H8 · shifted",t.shifted.before.checks,t.shifted.after.checks);
  if(t.independent)append("NGSolve P2 · last pass",base.independent.checks,t.independent.checks);
  const issues=t.verdict??t.reasons??[];
  set("issues",issues.length?issues.join(" · "):t===base?"Reference only.":t.independent?"All checks passed for review.":"No independent solve for this shape yet.");
  $("issues").classList.toggle("warn",issues.length>0);
  set("hash","SHA-256 · "+t.hash+" · "+t.faces.toLocaleString("en-US")+" triangles · "+
    (t.bores?.length??0)+" bores"+(t.contacts?" · "+t.contacts.reduce((s,c)=>s+c.added+c.removed,0)+" changed fixture faces":"")+
    (t.independent?.hash===t.hash?" · P2 input matched":""));
  $("probe").hidden=!t.independent;
  if(t.independent){
    const url=new URLSearchParams(app.recorded?"study=solutions":location.search);
    url.set("a",base.independent.meshKey);url.set("b",t.independent.meshKey);
    $("probe").href="probe.html?"+url;
  }
  inspect(t.independent?t:null,app.layers);
}

function describe(t){
  const base=study().base;
  set("name",name(current));
  set("how",names.get(current)[1]);
  const a=t.audit;
  set("audit",a?a.grow+" outward · "+a.trim+" inward · "+a.frozen+" frozen · max "+fmt(a.max,3)+" mm":
    geometry.get("source").cage.faces.length.toLocaleString("en-US")+" control quads");
  set("state",state(t));
  $("state").classList.toggle("warn",!!t.verdict?.length||!!t.reasons?.length);
  const i=leaders().indexOf(current);
  set("rank",i>=0&&study().rows.length===5?"Finalist "+(i+1):"");
  set("explain",t===base?"All five alternatives start from this same cage.":t.verdict?.length?
    "The finished STL was checked by both solvers. Open the load results to see what blocked retention.":
    t.verdict?"The two solvers and interface checks passed.":t.reasons.length?t.reasons.join(" · "):
    t.shifted?"Shifted grid complete.":"Ranked on the original H8 grid. Only the top two eligible shapes advance.");
  $("summary").replaceChildren();
  for(const [label,value] of [["Mass",fmt(t.mass)+" g"],["Mass change",delta(base.mass,t.mass)],["H8 peak",fmt(t.peak)+" MPa"],
     ["Motion",fmt(Math.max(...t.checks.map(c=>c.maxMove)),5)+" mm"],["Score",fmt(t.score??1,4)]]){
    const line=el("div","");line.className="row";line.append(el("span",label),el("b",value));$("summary").append(line);
  }
  set("safety",t.independent?"P2 · "+t.independent.convergence.status+" · "+t.independent.cells.toLocaleString("en-US")+" tetrahedra":
    "H8 screen only. Independent verification is required before retention.");
  $("retain").hidden=app.recorded||!app.active||!!controller||!t.verdict||!!t.verdict.length||t.retained;
  solver(t);
}

async function choose(id){
  const ticket=++token;
  cancelAnimationFrame(play);
  const t=find(id);
  if(!t||t.failed)return;
  await load(id);
  if(ticket!==token)return;
  current=id;
  pass=(t.independent?.convergence.levels.length??1)-1;
  for(const b of document.querySelectorAll("[data-family]")){
    b.setAttribute("aria-pressed",b.dataset.family===id);
    b.closest("tr")?.classList.toggle("active",b.dataset.family===id);
  }
  draw();describe(t);
}

function cards(){
  const {base,rows,scene}=study(),valid=rows.filter(t=>!t.failed),leadersNow=leaders();
  set("built",valid.length+" / 5");
  set("tested",valid.length);
  set("finalists",rows.length===5?leadersNow.length:0);
  set("checked",valid.filter(t=>t.independent).length);
  set("engine",base.engine);
  const list=$("cards"),table=$("screen").querySelector("tbody");
  list.replaceChildren();table.replaceChildren();
  for(const [id] of names){
    const t=find(id),g=geometry.get(id);
    const b=el("button",""),label=el("div","");
    b.disabled=!t||t.failed;b.dataset.family=id;
    if(g){
      if(!previews.has(id)){
        photo.surface(scene,g.mesh,false,g.map,Math.max(.001,...g.shifts.map(Math.abs)),null,false,null,signedColour);
        previews.set(id,photo.preview());
      }
      const img=el("img","");img.alt="";img.src=previews.get(id);b.append(img);
    }
    label.append(el("b",name(id)),el("span",t?.failed?t.reasons[0]:state(t)));
    b.append(label);
    b.onclick=()=>{stopReplay();choose(id).catch(failed);};
    list.append(b);
  }
  const ranked=valid.slice().sort((a,b)=>a.score-b.score);
  for(const t of [base,...ranked]){
    const tr=table.insertRow(),b=el("button",name(t.family));
    b.dataset.family=t.family;tr.insertCell().append(b);
    tr.onclick=()=>{stopReplay();choose(t.family).catch(failed);$("lab").scrollIntoView();};
    for(const v of [fmt(t.mass),fmt(t.peak,3),fmt(Math.max(...t.checks.map(c=>c.maxMove)),5),fmt(t.score??1,4),state(t)])tr.insertCell().textContent=v;
    if(t.verdict?.length)tr.cells[5].className="warn";
  }
}
function overview(on){
  $("compareAll").setAttribute("aria-pressed",on);
  set("compareAll",on?"Inspect one":"Compare all");
  $("wall").hidden=!on;
  $("detail").hidden=on;
  if(!on)return;
  stopReplay();
  const {base,rows,scene}=study();
  const list=$("wall"),best=leaders(),max=scale();
  list.replaceChildren(el("p","Cage movement projected onto the finished shapes. Blue trims material and orange adds it. Shared scale ±"+fmt(max)+" mm."));
  for(const t of [base,...rows.filter(t=>!t.failed)]){
    const b=el("button",""),title=el("div",""),stats=el("div",""),g=geometry.get(t.family);
    const rank=best.indexOf(t.family);
    title.className=stats.className="row";
    if(rank>=0)b.className="shortlisted";
    title.append(el("b",name(t.family)),el("small",rank<0?state(t):"Finalist "+(rank+1)+" · "+state(t)));
    photo.surface(scene,g.mesh,false,g.map,max,null,false,null,signedColour);
    const img=el("img","");img.alt="";img.src=photo.preview();
    stats.append(el("span",fmt(t.mass)+" g"),el("span",fmt(t.peak)+" MPa"),el("span",fmt(Math.max(...t.checks.map(c=>c.maxMove)),5)+" mm"));
    b.append(title,img,stats);
    b.onclick=()=>{overview(false);mode="map";choose(t.family).catch(failed);};
    list.append(b);
  }
}

function controls(){
  const todo=nextAction(study()),busy=!!controller;
  $("compareAll").hidden=!!todo||busy;
  $("replay").hidden=busy||!!todo;
  $("stop").hidden=!busy;
  $("step").hidden=$("go").hidden=busy||!todo||!app.active;
  $("retain").disabled=busy;
  if(!todo&&!busy){
    const held=study().rows.filter(t=>t.verdict?.length).length;
    status((app.recorded?"Recorded study":"Search complete")+" · "+leaders().length+" finalists · "+held+" on hold. The source remains selected in Studio.");
  }
  if(todo&&!busy){
    set("step",todo.type==="reference"?"Verify source":(todo.type==="screen"?"Generate ":"Verify ")+name(todo.family));
    status(app.active?"Step through the search or run all remaining checks. Each completed step is saved locally.":"Older brief or locks. Select a current cage to run a new search.");
  }
}

async function run(all){
  if(controller||!app.active)return;
  controller=new AbortController();const {signal}=controller;
  controls();let failure;
  try{
    do{
      const action=nextAction(study());if(!action)break;
      const label=name(action.family??"source");
      await app.step(signal,msg=>status(label+" · "+msg));
      const t=find(action.family??"source");
      if(!t.failed)await load(t.family);
      cards();
      await choose(t.failed?"source":t.family);
      signal.throwIfAborted();
    }while(all&&nextAction(study()));
  }catch(e){failure=signal.aborted?"Stopped. You can resume from the last saved step.":e.message;}
  finally{
    controller=null;controls();
    if(current)describe(find(current));
    if(failure)status(failure,true);
  }
}

function stopReplay(){
  const active=$("replay").textContent.startsWith("Pause");
  sequence++;
  cancelAnimationFrame(play);
  set("replay","▶ Replay search");
  if(active)controls();
}
function animate(done){
  cancelAnimationFrame(play);
  mode="change";
  const start=performance.now();
  function frame(now){
    const t=Math.max(0,Math.min(1,(now-start)/1050));
    draw(t*t*(3-2*t));
    if(t<1)play=requestAnimationFrame(frame);else done?.();
  }
  play=requestAnimationFrame(frame);
}

async function replay(){
  overview(false);
  if($("replay").textContent.startsWith("Pause")){stopReplay();controls();return;}
  const run=++sequence;
  set("replay","Pause replay");
  const queue=[...study().rows.filter(t=>!t.failed).map(t=>[t.family,"change"]),...leaders().map(id=>[id,"stress"])];
  async function next(i){
    if(run!==sequence)return;
    if(i===queue.length){stopReplay();controls();return;}
    const [id,field]=queue[i];mode=field;
    await choose(id);
    if(run!==sequence)return;
    const advance=()=>setTimeout(()=>next(i+1).catch(failed),field==="change"?1250:3200);
    if(field==="change"){
      status("Replay · "+(i+1)+" / 5 · "+name(id)+" · "+names.get(id)[1]);
      animate(()=>{mode="map";draw();advance();});
    }else{
      const t=find(id);
      status("Finalist · "+name(id)+" · H8 recheck "+fmt(Math.max(...t.shifted.after.checks.map(c=>c.peak)))+
        " MPa · P2 "+fmt(Math.max(...t.independent.checks.map(c=>c.peak)))+" MPa · "+state(t));
      const levels=t.independent.convergence.levels;
      lc=t.independent.checks.reduce((best,c,j,a)=>c.peak>a[best].peak?j:best,0);
      function refine(j){
        if(run!==sequence)return;
        if(j>=levels.length){next(i+1).catch(failed);return;}
        pass=j;mode="p2";draw();
        setTimeout(()=>refine(j+1),j===levels.length-1?1800:800);
      }
      setTimeout(()=>refine(0),1600);
    }
  }
  await next(0);
}

async function start(){
  app=await openStudy(params);
  const {base,rows}=study();
  $("loadChoice").replaceChildren(...base.checks.map((c,i)=>new Option("LC"+(i+1)+" · "+c.force+" N "+
    ["−X","+X","−Y","+Y","−Z","+Z"][c.direction],String(i))));
  $("loadChoice").onchange=()=>{stopReplay();lc=+$("loadChoice").value;draw();};
  set("source",app.recorded?"Recorded study / Three-bore arm":"Studio / Saved cage");
  if(!app.recorded)$("studio").href="studio.html?project="+encodeURIComponent(params.get("project"));
  $("editable").hidden=!app.recorded;
  set("displayNote",app.recorded?"The recording uses reduced surface previews with stress from the nearest original vertex. Solvers used the full finished STLs. Thumbnail colours are scaled per shape. The main view shares one range.":"Solid mode uses each saved STL. Thumbnail colours are scaled per shape. The main view shares one range.");
  view=structureView($("modelCanvas"));photo=structureView($("photograph"));
  view.along([-.29,1,-.28],1.06);
  await load("source");
  for(const t of rows)if(!t.failed)await load(t.family);
  $("ready").hidden=false;
  cards();controls();
  await choose(leaders()[0]??base.family);
  $("step").onclick=()=>run(false);
  $("compareAll").onclick=()=>overview($("wall").hidden);
  $("go").onclick=()=>run(true);
  $("stop").onclick=()=>controller?.abort();
  $("retain").onclick=async()=>{
    $("retain").disabled=true;
    try{await app.retain(find(current));cards();await choose(current);status("A new revision was saved. The original remains selected.");}
    catch(e){failed(e);}finally{$("retain").disabled=false;}
  };
  $("edges").onclick=()=>{wire=!wire;$("edges").setAttribute("aria-pressed",wire);draw(+$("amount").value/100);};
  $("amount").oninput=()=>{stopReplay();draw(+$("amount").value/100);};
  $("play").onclick=()=>{stopReplay();animate();};
  for(const b of document.querySelectorAll("[data-mode]"))b.onclick=()=>{stopReplay();mode=b.dataset.mode;draw();};
  $("replay").onclick=()=>replay().catch(failed);
}
start().catch(failed);

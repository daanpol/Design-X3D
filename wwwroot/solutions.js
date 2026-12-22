import {structureView} from "./structure-view.js";
import {quadMesh} from "./wrap.mjs";
import {signedMotion} from "./cage-search.mjs";
import {signedColour} from "./cage-panel.js";
import {meshReview,unpack,triangles} from "./mesh-review.js";
import {families} from "./alternatives.mjs";
import {shortlist} from "./solution-search.mjs?v=36";
import {openStudy,nextAction} from "./solution-study.mjs?v=36";
import {breed,cohort,count,plans,title} from "./breeding.mjs";
import {lineage} from "./lineage.js";
import {corrections} from "./feedback.mjs?v=36";
import {scanPanel} from "./sensitivity-panel.js";
import {targetPanel,projectTarget} from "./feedback-panel.js?v=36";

const $=id=>document.getElementById(id);
const set=(id,s)=>$(id).textContent=s;
const el=(tag,s)=>{const a=document.createElement(tag);a.textContent=s;return a;};
const fmt=(x,n=2)=>Number.isFinite(x)?x.toFixed(n):"—";
const delta=(x,y)=>x>0&&y>0?(y>x?"+":"")+fmt(100*(y/x-1),x!==y&&Math.abs(y/x-1)<.0001?4:2)+"%":"—";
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
let round=1,switching=false;
let comparison=null,comparisonId=0;
let setTarget,aimed;
const population=()=>cohort(study(),round);
const expected=()=>plans(study(),round).length;
const leaders=()=>shortlist(population());
function register(){
  for(let n=2;n<=count(study());n++)for(const p of plans(study(),n)){
    const parents=p.parents.map(id=>title(find(id))).join(" × ");
    if(p.response){
      names.set(p.family,[p.name,"G"+(n-1)+" · "+parents+". "+p.response.moves.map(m=>
        (m.amount<0?"Trim ":"Grow ")+m.label).join(" · ")+". The marker shows the leading edit."]);
      continue;
    }
    if(p.feedback){
      names.set(p.family,[p.name,"G"+(n-1)+" · "+parents+". P2 feedback · "+p.feedback.sites.map(s=>"LC"+(s.lc+1)).join(", ")+
        ". Reinforcement spreads over "+p.feedback.width+" cage pitches from the nearest editable region."]);
      continue;
    }
    const detail=p.bias?" with local weights adjusted by stress":"";
    names.set(p.family,[p.name,"G"+(n-1)+" · "+parents+". Base mix "+Math.round(100*p.weight)+"/"+
      Math.round(100*(1-p.weight))+detail+". Mutation · "+name(p.mutation).toLowerCase()+"."]);
  }
}
const status=(text,warn=false)=>{set("status",text);$("status").classList.toggle("warn",warn);};
const failed=e=>status(e.message,true);
const scale=()=>Math.max(.001,...study().rows.map(t=>t.audit?.max||0));
function state(t){
  if(t===study().base)return "Reference";
  if(!t)return "Pending";
  if(t.failed||t.reasons.length)return "Screen failed";
  if(t.verdict)return t.verdict.length?"On hold":t.retained?"Retained":"Ready to review";
  if(population().length<expected())return "Screened";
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

function resetComparison(t){
  comparison=null;
  comparisonId++;
  $("baseline").replaceChildren(new Option("Source","source"),...(t.parents??[]).map(id=>
    new Option("G"+(round-1)+" · "+name(id),id)));
  set("from","Source");
  set("difference","Blue trims · Orange adds");
}

async function compareParent(automatic=false){
  if(!automatic)stopReplay();
  const id=$("baseline").value,t=find(current);
  if(id==="source"){resetComparison(t);draw();return;}
  const ticket=++comparisonId;
  set("difference","Loading parent…");
  try{
    const parent=find(id),{cage}=await app.geometry(parent);
    if(ticket!==comparisonId)return;
    const g=geometry.get(current),shifts=signedMotion(cage,g.cage);
    comparison={cage,shifts,map:project({...g,shifts}),limit:Math.max(.001,...shifts.map(Math.abs))};
    set("from",name(id));
    set("difference","Mass "+delta(parent.mass,t.mass)+" · H8 motion "+delta(parent.move,t.move));
    if(!automatic)draw();
  }catch(e){
    if(ticket===comparisonId){resetComparison(t);draw();failed(e);}
  }
}

function draw(fraction=1){
  const ticket=++renderId;
  const g=geometry.get(current);
  if(!g)return;
  const t=find(current);
  if(mode==="p2"&&!t.independent)mode="stress";
  $("pins").hidden=!t.feedback||mode==="p2"&&!t.feedback.sites.some(s=>s.lc===lc);
  if($("pins").hidden)$("route").setAttribute("visibility","hidden");
  document.querySelector('[data-mode="p2"]').disabled=!t.independent;
  $("refinement").hidden=mode!=="p2";
  const {cage,mesh,stress}=g,scene=study().scene,{shifts,map}=comparison??g;
  const change=mode==="change",limit=comparison?.limit??scale();
  $("comparison").hidden=!t.parents||(!change&&mode!=="map");
  $("morph").hidden=!change||current==="source";
  $("edges").hidden=!change;
  $("scale").hidden=mode==="solid";
  $("scale").classList.toggle("stress",mode==="stress"||mode==="p2");
  $("amount").value=Math.round(fraction*100);set("percent",$("amount").value+"%");
  for(const b of document.querySelectorAll("[data-mode]"))b.setAttribute("aria-pressed",b.dataset.mode===mode);
  if(mode==="p2")return showP2(t,ticket).catch(failed);
  if(change||mode==="map"){
    const from=(comparison??geometry.get("source")).cage.points;
    const points=fraction===1?cage.points:cage.points.map((p,i)=>p.map((x,k)=>from[i][k]+fraction*(x-from[i][k])));
    if(change)view.surface(scene,quadMesh({...cage,points}),false,shifts.map(v=>v*fraction),limit,null,false,wire?cage.faces:null,signedColour);
    else view.surface(scene,mesh,false,map,limit,null,false,null,signedColour);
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
  set("audit",t.response?a.adjusted+" controls moved · "+a.frozen+" frozen · "+a.routes.map(r=>r.label+" at "+fmt(r.gap,1)+" mm").join(" · "):
    t.feedback?"From parent · "+a.adjusted+" controls moved · "+a.frozen+" frozen · "+a.routes.map(r=>"LC"+(r.lc+1)+" gap "+fmt(r.gap)+" mm").join(" · "):
    a?"From source · "+a.grow+" outward · "+a.trim+" inward · "+a.frozen+" frozen · max "+fmt(a.max,3)+" mm":
    geometry.get("source").cage.faces.length.toLocaleString("en-US")+" control quads");
  set("state",state(t));
  $("state").classList.toggle("warn",!!t.verdict?.length||!!t.reasons?.length);
  const i=leaders().indexOf(current);
  set("rank",i>=0&&population().length===expected()?"Finalist "+(i+1):"");
  set("explain",t===base?"All generations use this locked source and load definition.":t.verdict?.length?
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
  resetComparison(t);
  pass=(t.independent?.convergence.levels.length??1)-1;
  const parent=t.feedback&&find(t.parents[0]);
  setTarget=targetPanel(t,parent&&{...parent,name:name(parent.family)},app.recorded,
    load=>{stopReplay();lc=load;draw();},()=>draw(+$("amount").value/100));
  if(parent){
    lc=t.feedback.sites[0].lc;
    $("baseline").value=parent.family;
    await compareParent(true);
    if(ticket!==token)return;
  }
  for(const b of document.querySelectorAll("[data-family]")){
    b.setAttribute("aria-pressed",b.dataset.family===id);
    b.closest("tr")?.classList.toggle("active",b.dataset.family===id);
  }
  draw();describe(t);plot();
  updateScan(t);
  if(parent&&aimed!==round){aimAtEdit();aimed=round;}
  const url=new URL(location.href);
  url.searchParams.set("generation",round);url.searchParams.set("shape",id);
  history.replaceState(null,"",url);
}

function plot(){
  lineage(study(),round,current,(n,id)=>switchRound(n,id).catch(failed),!!controller);
}
function updateScan(t){
  const pending=study().pendingScan;
  const scan=round===count(study())&&pending?pending:study().scans?.[round];
  scanPanel(scan,app,scan===pending?null:t,scan&&name(scan.parent),id=>{
    if(!controller){stopReplay();overview(false);choose(id).catch(failed);}
  }).catch(failed);
}

// Face the local outward move. A fixed camera can hide small changes
// entirely when the reinforcement lands on the far side of the part.
function aimAtEdit(){
  const route=find(current).audit.routes[+$("site").value];
  const point=geometry.get(current).cage.points[route.seed];
  const sign=find(current).response?.moves[0].amount<0?-1:1;
  const axis=route.anchor.map((v,k)=>sign*(v-point[k])),length=Math.hypot(...axis);
  if(length>1e-8)view.along(axis.map(v=>v/length),1.06);
}

async function switchRound(n,id){
  if(switching||controller)return;
  switching=true;
  stopReplay();overview(false);
  const prior=round;
  try{
    const rows=cohort(study(),n);
    for(const t of rows)if(!t.failed)await load(t.family);
    round=n;
    for(const key of geometry.keys())if(key!=="source"&&!rows.some(t=>t.family===key))geometry.delete(key);
    cached.clear();
    mode="map";
    cards();controls();
    await choose(id??leaders()[0]??"source");
  }catch(e){round=prior;throw e;}
  finally{switching=false;}
}

function cards(){
  const {base,scene}=study(),rows=population(),valid=rows.filter(t=>!t.failed),leadersNow=leaders();
  set("built",valid.length+" / "+expected());
  set("tested",valid.length);
  set("finalists",rows.length===expected()?leadersNow.length:0);
  set("checked",valid.filter(t=>t.independent).length);
  set("engine",base.engine);
  const list=$("cards"),table=$("screen").querySelector("tbody");
  list.replaceChildren();table.replaceChildren();
  list.classList.toggle("children",round>1);
  list.classList.toggle("compact",expected()===2);
  for(const id of ["source",...plans(study(),round).map(t=>t.family)]){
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
  const scan=study().scans?.[round];
  const mean=t=>t.checks[scan.site.lc].probe?.mean;
  const ranked=valid.slice().sort((a,b)=>scan?mean(a)-mean(b)||a.score-b.score:a.score-b.score);
  const header=$("screen").querySelector("thead tr");
  if(header.cells.length>6)header.deleteCell(5);
  if(scan)header.insertBefore(el("th","Probe · MPa ↓"),header.cells[5]);
  header.cells[4].textContent=scan?"Score":"Score ↓";
  set("ranking",scan?"The two lowest eligible H8 probe means advance. The score still compares each shape with the locked source. The probe baseline is the immediate parent.":
    "Lower scores rank first. Source = 1. The two best distinct designs within the brief advance to a shifted WebGPU grid and independent NGSolve refinement.");
  for(const t of [base,...ranked]){
    const tr=table.insertRow(),b=el("button",name(t.family));
    b.dataset.family=t.family;tr.insertCell().append(b);
    tr.onclick=()=>{stopReplay();choose(t.family).catch(failed);$("lab").scrollIntoView();};
    for(const v of [fmt(t.mass),fmt(t.peak,3),fmt(Math.max(...t.checks.map(c=>c.maxMove)),5),fmt(t.score??1,4),state(t)])tr.insertCell().textContent=v;
    if(scan)tr.insertCell(5).textContent=t===base?"—":fmt(mean(t),5);
    if(t.verdict?.length)tr.lastElementChild.className="warn";
  }
}
function overview(on){
  $("compareAll").setAttribute("aria-pressed",on);
  set("compareAll",on?"Inspect one":"Compare all");
  $("wall").hidden=!on;
  $("detail").hidden=on;
  $("feedbackPanel").hidden=on||!find(current)?.feedback;
  if(!on)return;
  stopReplay();
  const {base,scene}=study(),rows=population();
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

function method(){
  set("breed",({sensitivity:"Scan regions",feedback:"Apply feedback",blend:"Breed next generation"})[$("method").value]);
}

function controls(){
  const latest=count(study())===round,todo=latest&&nextAction(study()),busy=!!controller;
  const canPlan=!busy&&latest&&app.active&&!todo;
  const feedback=canPlan&&corrections(study()).length>0,blend=canPlan&&breed(study()).length>0;
  $("breed").hidden=$("rounds").hidden=$("method").hidden=!feedback&&!blend;
  if(canPlan){
    $("method").options[0].disabled=!feedback;
    $("method").options[1].disabled=!blend;
    $("method").options[2].disabled=!feedback;
    if($("method").dataset.round!==String(round)||$("method").selectedOptions[0].disabled){
      $("method").value=feedback?"sensitivity":"blend";
      $("method").dataset.round=String(round);
    }
    method();
  }
  $("compareAll").hidden=!!todo||busy;
  $("replay").hidden=busy||!!todo;
  $("stop").hidden=!busy;
  $("step").hidden=$("go").hidden=busy||!todo||!app.active;
  $("retain").disabled=busy;
  if(!todo&&!busy){
    const held=population().filter(t=>t.verdict?.length).length;
    status((latest&&study().pendingScan?.stop)||(app.recorded?"Recorded study":"Search complete")+" · G"+round+" · "+leaders().length+" finalists · "+held+" on hold. The source stays unchanged.");
  }
  if(todo&&!busy){
    if(todo.type==="scan"){
      const s=study().pendingScan;
      set("step",s.reference?"Test "+s.zones[Math.floor(todo.index/2)].label+(todo.index%2?" outward":" inward"):"Measure parent");
      status("Sensitivity scan · Each completed pair is saved. The original source stays locked.");
      return;
    }
    set("step",todo.type==="reference"?"Verify source":(todo.type==="screen"?"Generate ":"Verify ")+name(todo.family));
    status(app.active?"Step through the search or run all remaining checks. Each completed step is saved locally.":"Older brief or locks. Select a current cage to run a new search.");
  }
}

async function run(all,more=null,guided=false){
  if(controller||switching||!app.active||round!==count(study()))return;
  stopReplay();overview(false);
  controller=new AbortController();const {signal}=controller;
  controls();plot();let failure;
  try{
    while(true){
      signal.throwIfAborted();
      const action=nextAction(study());
      if(!action){
        if(study().pendingScan?.stop&&more===null)break;
        if(more===null)break;
        if(!(guided?corrections(study()):breed(study())).length){
          failure=guided?"Stopped. No repeatable P2 peak above the source remains in the current finalists.":"Stopped. Fewer than two distinct eligible parents remain.";
          break;
        }
        await app.extend(guided);
        if(guided==="sensitivity"){
          await choose(study().pendingScan.parent);
        }else{
          round=count(study());register();
          for(const id of geometry.keys())if(id!=="source")geometry.delete(id);
          cached.clear();mode="map";cards();await choose("source");
        }
        if(!more)break;
        if(--more===0)more=null;
        continue;
      }
      const label=action.type==="scan"?"Sensitivity · "+(action.index+1):name(action.family??"source");
      await app.step(signal,msg=>status(label+" · "+msg));
      if(action.type==="scan"){
        if(count(study())!==round){
          round=count(study());register();
          for(const id of geometry.keys())if(id!=="source")geometry.delete(id);
          cached.clear();mode="map";cards();await choose("source");
        }else updateScan(find(current));
        if(!all||study().pendingScan?.stop)break;
        continue;
      }
      const t=find(action.family??"source");
      if(!t.failed)await load(t.family);
      cards();
      await choose(t.failed?"source":t.family);
      signal.throwIfAborted();
      if(!all)break;
    }
  }catch(e){failure=signal.aborted?"Stopped. You can resume from the last saved step.":e.message;}
  finally{
    controller=null;controls();
    if(current){describe(find(current));plot();}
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
  if(!$("lineage").hidden&&!$("plots").hidden&&$("modelCanvas").getBoundingClientRect().bottom>innerHeight)
    $("toggleTree").click();
  set("replay","Pause replay");
  const queue=[...population().filter(t=>!t.failed).map(t=>[t.family,"change"]),...leaders().map(id=>[id,"stress"])];
  async function next(i){
    if(run!==sequence)return;
    if(i===queue.length){stopReplay();controls();return;}
    const [id,field]=queue[i];mode=field;
    await choose(id);
    if(run!==sequence)return;
    const advance=()=>setTimeout(()=>next(i+1).catch(failed),field==="change"?1250:3200);
    if(field==="change"){
      status("Replay · G"+round+" · "+(i+1)+" / "+expected()+" · "+name(id)+" · "+names.get(id)[1]);
      animate(()=>{mode="map";draw();advance();});
    }else{
      const t=find(id);
      status("Finalist · "+name(id)+" · H8 recheck "+fmt(Math.max(...t.shifted.after.checks.map(c=>c.peak)))+
        " MPa · P2 "+fmt(Math.max(...t.independent.checks.map(c=>c.peak)))+" MPa · "+state(t));
      const levels=t.independent.convergence.levels;
      lc=t.independent.checks.reduce((best,c,j,a)=>c.peak>a[best].peak?j:best,0);
      setTarget?.(lc);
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
  const {base}=study();
  register();
  $("rounds").value=app.auto?"1":"0";
  $("loadChoice").replaceChildren(...base.checks.map((c,i)=>new Option("LC"+(i+1)+" · "+c.force+" N "+
    ["−X","+X","−Y","+Y","−Z","+Z"][c.direction],String(i))));
  $("loadChoice").onchange=()=>{stopReplay();lc=+$("loadChoice").value;setTarget?.(lc);draw();};
  set("source",app.recorded?"Recorded study / Three-bore arm":"Studio / Saved cage");
  if(!app.recorded)$("studio").href="studio.html?project="+encodeURIComponent(params.get("project"));
  $("editable").hidden=!app.recorded;
  set("displayNote",(app.recorded?"The recording uses reduced surface previews with stress from the nearest original vertex. Solvers used the full finished STLs.":"Solid mode uses each saved STL.")+" Thumbnails and parent comparisons use individual scales. Source comparisons share one range. Target markers show the last P2 pass.");
  view=structureView($("modelCanvas"),null,projectTarget);photo=structureView($("photograph"));
  view.along([-.29,1,-.28],1.06);
  await load("source");
  const requested=Number(params.get("generation"));
  const n=Number.isInteger(requested)&&requested>=1&&requested<=count(study())?requested:app.recorded?1:count(study());
  const id=params.get("shape");
  $("ready").hidden=false;
  await switchRound(n,id==="source"||cohort(study(),n).some(t=>t.family===id&&!t.failed)?id:undefined);
  $("method").onchange=method;
  $("breed").onclick=()=>run(true,+$("rounds").value,$("method").value==="sensitivity"?"sensitivity":$("method").value==="feedback");
  $("baseline").onchange=()=>compareParent();
  $("aim").onclick=aimAtEdit;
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

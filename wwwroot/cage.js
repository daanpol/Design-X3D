import {checkGrid, example, fit, flightWing, searchExample, errors, refit, subdivide, evaluate, parseObj, toObj} from "./surface.mjs";
import {viewport} from "./cage-view.js";

const $=id=>document.getElementById(id);
const coords=["x","y","z"].map($), views=document.querySelectorAll("[data-view]");
let doc, selected, saved, baseline, viewer, busy=false, mode="cage", past=[], future=[];
const dirty=()=>!!doc && doc!==baseline;
const label=i=>String.fromCharCode(65+i%doc.cols)+(1+Math.floor(i/doc.cols));
const url=(id,file)=>"/geometry/"+id+"/"+file;
const validId=id=>/^[\da-f]{32}$/.test(id);
function message(text="",warn=false){
  $("feedback").textContent=text;
  $("feedback").classList.toggle("alert",warn);
}
function inspector(){
  if($("point").options.length!==doc.points.length || $("point").dataset.cols!==String(doc.cols)){
    $("point").replaceChildren(...doc.points.map((_,i)=>new Option(label(i),i)));
    $("point").dataset.cols=doc.cols;
  }
  $("point").value=selected;
  $("pin").checked=doc.pins.includes(selected);
  $("state").textContent=doc.pins.length+" pinned";
  coords.forEach((element,k)=>element.value=+doc.points[selected][k].toFixed(5));
  $("depth").value=doc.depth;
  $("amount").textContent=$("smooth").value=doc.fairness;
  $("split").disabled=Math.max(doc.cols,doc.rows)>11;
  $("fit").disabled=doc.points.length===doc.pins.length;
}
function paint(home=false){
  const stats=errors(doc);
  viewer.update(doc,mode,selected,stats,home);
  inspector();
  views.forEach(b=>b.setAttribute("aria-pressed",b.dataset.view===mode));
  $("scale").hidden=mode!=="error";
  $("sourceName").textContent=doc.source.name+" · "+doc.source.points.length.toLocaleString("en-US")+" vertices";
  $("count").textContent=doc.points.length+" ("+doc.cols+" × "+doc.rows+")";
  $("rms").textContent=stats.rms.toFixed(3);
  $("maximum").textContent=stats.max.toFixed(3);
  $("peak").textContent=stats.max.toFixed(3)+" mm";
  $("caption").textContent={
    cage:"Drag a point to shape the panel · Drag the background to orbit · Scroll to zoom",
    surface:"Bicubic surface · "+doc.depth+" mm straight extrusion · Scroll to zoom",
    source:"Original quad mesh · This reference stays unchanged as you edit",
    error:"Distance to the source at matching grid positions · Red marks the largest difference",
    zebra:"Reflected stripes · Orbit to inspect ripples and abrupt changes in slope"
  }[mode];
  $("undo").disabled=busy||!past.length;
  $("redo").disabled=busy||!future.length;
  const clean=saved&&!dirty();
  $("saved").hidden=!clean;
  $("run").disabled=!!clean;
  $("run").textContent=clean?"Verified · R"+saved.panel.revision:saved?"Save R"+(saved.panel.revision+1)+" & verify STEP":"Save & verify STEP";
  $("parent").hidden=!saved?.panel.parent;
  $("study").hidden=!saved?.aero;
  if(saved?.aero)$("study").href="aero.html?study="+saved.aero.study+"&pick="+saved.aero.index;
  if(saved?.panel.parent){
    $("parent").href="?id="+saved.panel.parent;
    $("parent").textContent="Open previous cage · R"+(saved.panel.revision-1)+" ↗";
  }
  if(clean){
    $("step").href=url(saved.id,"source.step");
    $("stl").href=url(saved.id,"preview.stl");
    $("inspect").href="import.html?id="+saved.id;
    $("flight").href="aero.html?id="+saved.id;
    $("optimise").href="search.html?id="+saved.id;
    message("Closed solid · "+(saved.panel.volume_mm3/1000).toFixed(3)+" cm³ · "+saved.panel.faces+" faces");
  }else if(!busy)message(saved?"Unsaved changes to R"+saved.panel.revision:"");
}
function replace(data,report=null){
  doc=data;saved=report;baseline=doc;
  $("example").value="";
  selected=Math.floor(doc.rows/2)*doc.cols+Math.floor(doc.cols/2);
  past=[];future=[];mode="cage";
  history.replaceState(null,"",report?"?id="+report.id:location.pathname);
  paint(true);
}
function change(next,key=selected,record=true){
  if(busy)return;
  if(record){
    past.push({doc,selected});
    if(past.length>80)past.shift();
    future=[];
  }
  doc=next;selected=key;paint();
}
function travel(from,to){
  if(!from.length||busy)return;
  to.push({doc,selected});
  ({doc,selected}=from.pop());
  paint();
}
function move(i,point,first){
  const points=doc.points.slice();
  points[i]=point;
  const pins=doc.pins.includes(i)?doc.pins:[...doc.pins,i];
  change({...doc,points,pins},i,first);
}
function attempt(fn){
  try{fn();}catch(e){message(e.message,true);}
}
function check(data){
  checkGrid(data,19);checkGrid(data.source);
  if(data.schema!=="dx-panel-1"||typeof data.source.name!=="string"||!data.source.name.length||data.source.name.length>256||
     !Array.isArray(data.pins)||data.pins.some(i=>!Number.isInteger(i)||i<0||i>=data.points.length)||
     new Set(data.pins).size!==data.pins.length||!Number.isInteger(data.fairness)||data.fairness<0||data.fairness>100||
     !Number.isFinite(data.depth)||data.depth<.1||data.depth>1000||!Array.isArray(data.direction)||
     data.direction.length!==3||!data.direction.every(Number.isFinite)||Math.abs(Math.hypot(...data.direction)-1)>=1e-8)
    throw Error("Invalid Design X3D panel document.");
  return data;
}
async function request(path,options){
  const response=await fetch(path,options);
  const payload=await response.json().catch(()=>null);
  if(!response.ok||!payload)throw Error(typeof payload==="string"?payload:"Could not read the panel. Check the local server and revision.");
  return payload;
}
async function job(note,fn){
  if(busy)return;
  busy=true;
  const lock=()=>{
    for(const id of ["editor","example","choose"])$(id).disabled=busy;
    $("overlay").style.pointerEvents=busy?"none":"auto";
  };
  lock();message(note);
  let failure;
  try{await fn();}catch(e){failure=e;}
  finally{
    busy=false;lock();
    if(doc)paint();
    else $("editor").disabled=true;
    if(failure)message(failure.message,true);
  }
}
document.querySelector("form").onsubmit=e=>{
  e.preventDefault();
  if(!doc||saved&&!dirty())return;
  job("Building and checking the STEP solid…",async()=>{
    const result=await request("/geometry/panel"+(saved?"?parent="+saved.id:""),{
      method:"POST",headers:{"Content-Type":"application/json","X-Design-Run":"1"},body:JSON.stringify(check(doc))
    });
    saved=result;baseline=doc;
    history.replaceState(null,"","?id="+saved.id);
  });
};
views.forEach(b=>b.onclick=()=>{if(doc){mode=b.dataset.view;paint();}});
$("home").onclick=()=>viewer?.reset();
$("undo").onclick=()=>travel(past,future);
$("redo").onclick=()=>travel(future,past);
$("point").onchange=()=>{selected=+$("point").value;mode="cage";paint();};
$("pin").onchange=()=>change({...doc,pins:$("pin").checked?[...doc.pins,selected]:doc.pins.filter(i=>i!==selected)});
coords.forEach((el,k)=>el.onchange=()=>{
  if(!el.reportValidity()||Math.abs(el.valueAsNumber)>100000){
    inspector();message("Enter a coordinate between −100,000 and 100,000 mm.",true);return;
  }
  const point=doc.points[selected].slice();point[k]=el.valueAsNumber;
  mode="cage";move(selected,point,true);
});
$("depth").onchange=()=>{
  if($("depth").reportValidity())change({...doc,depth:$("depth").valueAsNumber});
  else inspector();
};
$("smooth").oninput=()=>$("amount").textContent=$("smooth").value;
$("smooth").onchange=()=>change({...doc,fairness:$("smooth").valueAsNumber});
$("split").onclick=()=>attempt(()=>{
  const next=subdivide(doc);
  const x=Math.round((selected%doc.cols)*(next.cols-1)/(doc.cols-1));
  const y=Math.round(Math.floor(selected/doc.cols)*(next.rows-1)/(doc.rows-1));
  change(next,y*next.cols+x);
});
$("fit").onclick=()=>attempt(()=>change(refit(doc)));
const discard=()=>!dirty()||confirm("Discard unsaved cage edits? You can download editable JSON first.");
$("example").onchange=()=>{
  const kind=$("example").value;$("example").value="";
  if(discard())attempt(()=>{replace(kind==="foil"?flightWing():fit(example(kind)));$("editor").disabled=false;});
};
$("choose").onclick=()=>$("file").click();
$("file").onchange=()=>{
  const file=$("file").files[0];$("file").value="";
  if(file&&discard())job("Reading the mesh…",async()=>{
    if(file.size>4194304)throw Error("Choose a file up to 4 MiB.");
    const raw=await file.text();
    replace(/\.json$/i.test(file.name)?check(JSON.parse(raw)):fit(parseObj(raw,file.name)));
  });
};
function download(name,content){
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([content],{type:"application/octet-stream"}));
  a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000);
}
$("json").onclick=()=>doc&&download("panel.json",JSON.stringify(doc));
$("cageObj").onclick=()=>doc&&download("cage.obj",toObj(doc));
$("skin").onclick=()=>doc&&download("surface.obj",toObj(evaluate(doc,81,49)));
$("sourceObj").onclick=()=>doc&&download("source.obj",toObj(doc.source));
window.addEventListener("beforeunload",e=>{if(dirty()){e.preventDefault();e.returnValue=true;}});

job("Loading the surface…",async()=>{
  viewer=viewport($("surface"),$("overlay"),{
    choose(i){if(!busy){selected=i;inspector();}},
    axis:()=>+$("axis").value, move
  });
  const id=new URLSearchParams(location.search).get("id");
  if(id===null){
    const kind=new URLSearchParams(location.search).get("example");
    if(kind==="search")return replace(searchExample());
    return replace(kind==="foil"?flightWing():fit(example(["wing","saddle"].includes(kind)?kind:"fairing")));
  }
  if(!validId(id))throw Error("Invalid cage revision. Choose an example to start a new panel.");
  const [report,data]=await Promise.all([request(url(id,"report.json")),request(url(id,"panel.json"))]);
  if(!report.panel||report.id!==id)throw Error("This revision has no editable cage.");
  replace(check(data),report);
});

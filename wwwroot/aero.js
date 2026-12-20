import {evaluate,flightWing} from "./surface.mjs";
import {viewport} from "./cage-view.js";

const $=id=>document.getElementById(id);
const tabs=document.querySelectorAll("[data-view]");
const name=i=>i?"Wing "+String.fromCharCode(64+i):"Base";
const fmt=(n,d=2)=>Number(n.toFixed(d))===0?(0).toFixed(d):n.toFixed(d);
const valid=id=>/^[a-f0-9]{32}$/.test(id);
let base, panelId, study, viewer, selected=0, mode="surface", busy=false;
let pressureRange, baselineGrid;
const path=(id,file="report.json")=>"/geometry/"+id+"/"+file;
const settings=()=>({speed:$("speed").valueAsNumber,target:$("target").valueAsNumber,
  travel:$("travel").valueAsNumber,backend:$("backend").value});
const stale=()=>study&&Object.entries(settings()).some(([k,v])=>v!==study.settings[k]);
const candidate=()=>study.cases[selected];
const design=()=>!study?base:{...base,points:base.points.map(([x,y],i)=>[x,y,candidate().z[i]])};

async function read(url,body){
  const res=await fetch(url,body?{method:"POST",headers:{"X-Design-Run":"1","Content-Type":"application/json"},
    body:JSON.stringify(body)}:{});
  const data=await res.json().catch(()=>null);
  if(!res.ok||!data)throw Error(typeof data==="string"?data:"Revision unavailable. Choose New example or open a saved wing.");
  return data;
}
function notice(text,error=false){
  $("feedback").textContent=text;
  $("feedback").classList.toggle("alert",error);
}
function controls(){
  $("settings").disabled=busy||!base;
  $("loading").hidden=!busy;
  $("run").textContent=study?"Run new study":"Run study";
  $("adopt").disabled=busy||!study||!selected||!!candidate().flags.length||stale();
  for(const button of $("cases").children)button.disabled=busy;
  for(const tab of tabs)tab.disabled=busy||!base||(!study&&tab.dataset.view!=="surface");
  $("home").disabled=busy||!base;
}
async function job(note,action){
  if(busy)return;
  busy=true;$("loading").textContent=note;notice("");controls();
  try{await action();}
  catch(e){notice(e.message,true);}
  finally{busy=false;controls();}
}
function baseLink(){
  if(panelId)$("edit").href="cage.html?id="+panelId;
  $("wing").textContent=base.source.name+" · "+base.points.length+" controls";
}
function map(doc){
  const u=study.u,v=study.v;
  const grid=evaluate(doc,u.length,v.length,u,v);
  const change=mode==="change";
  const values=candidate().pressure_pa;
  const raw=grid.points.map((point,i)=>{
    if(change)return point[2]-baselineGrid.points[i][2];
    // Average adjacent panel pressures only for the smooth colour display.
    const x=i%grid.cols,y=Math.floor(i/grid.cols);
    const near=[values[y]?.[x],values[y-1]?.[x],values[y]?.[x-1],values[y-1]?.[x-1]].filter(Number.isFinite);
    return near.reduce((a,b)=>a+b,0)/near.length;
  });
  const extent=Math.max(.001,...raw.map(Math.abs));
  const [lo,hi]=change?[-extent,extent]:pressureRange;
  const units=change?" mm":" Pa";
  $("low").textContent=fmt(lo,change?2:0)+units;
  $("high").textContent=fmt(hi,change?2:0)+units;
  $("key").classList.toggle("change",change);
  return {grid,deltas:raw.map(value=>(value-lo)/(hi-lo)),max:1};
}
function draw(home=false){
  const doc=design();
  const colors=mode==="surface"?null:map(doc);
  viewer.update(doc,mode,0,colors,home);
  $("key").hidden=!colors;
  $("tag").textContent=study?name(selected)+" · "+fmt(candidate().alpha_deg,2)+"° trim":"Base";
  $("caption").textContent={
    pressure:"Lower minus upper pressure · Same scale for every wing",
    change:"Vertical displacement from base · Blue down, orange up",
    surface:"Drag to orbit · Scroll to zoom · Flow uses the camber sheet"
  }[mode];
  for(const tab of tabs)tab.setAttribute("aria-pressed",tab.dataset.view===mode);
}
function plot(id,series,axis,limits){
  const svg=$(id);
  svg.replaceChildren();
  svg.setAttribute("viewBox","0 0 510 170");
  function add(tag,attrs,text){
    const el=document.createElementNS("http://www.w3.org/2000/svg",tag);
    for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);
    if(text!=null)el.textContent=text;
    svg.append(el);
  }
  const values=series.flat();
  const lo=Math.min(0,...values),hi=Math.max(.001,...values);
  const x=i=>43+448*axis[i],y=v=>140-122*(v-lo)/(hi-lo);
  const font={fill:"#56656a","font-size":12,"font-family":"Consolas, monospace"};
  for(let i=0;i<5;i++){
    const v=lo+(hi-lo)*i/4;
    add("line",{x1:43,x2:491,y1:y(v),y2:y(v),stroke:"#e3e8e5"});
    add("text",{...font,x:36,y:y(v)+4,"text-anchor":"end"},fmt(v,1));
  }
  limits.forEach((v,i)=>add("text",{...font,x:43+224*i,y:161,"text-anchor":["start","middle","end"][i]},v));
  series.forEach((s,j)=>add("polyline",{points:s.map((v,i)=>x(i)+","+y(v)).join(" "),
    fill:"none",stroke:j?"#007d74":"#75828a","stroke-width":j?2.8:2,
    "stroke-linejoin":"round","stroke-dasharray":j?"none":"6 4"}));
}
function section(){
  if(!study)return;
  const x=$("station").valueAsNumber/100;
  const stations=study.stations_mm;
  let i=1;
  const coordinate=stations[0]+x*study.span_mm;
  while(i<stations.length-1&&stations[i]<coordinate)i++;
  const fraction=(coordinate-stations[i-1])/(stations[i]-stations[i-1]);
  if($("quantity").value==="pressure"){
    const lines=[study.cases[0],candidate()].map(c=>c.pressure_pa.map(row=>row[i-1]));
    const v=study.v.slice(1).map((value,k)=>(value+study.v[k])/2);
    const section=evaluate(base,1,v.length,[(study.u[i]+study.u[i-1])/2],v).points;
    const ends=evaluate(base,1,2,[(study.u[i]+study.u[i-1])/2]).points;
    const chord=section.map(p=>(p[1]-ends[0][1])/(ends[1][1]-ends[0][1]));
    $("unit").textContent="Pressure in Pa";
    plot("sectionPlot",lines,chord,["Leading edge","50% chord","Trailing edge"]);
    $("stationLabel").textContent=fmt((stations[i-1]+stations[i])/2,1)+" mm";
    return;
  }
  $("unit").textContent="Height in mm";
  const u=study.u[i-1]+fraction*(study.u[i]-study.u[i-1]);
  const grids=[base,design()].map(d=>evaluate(d,1,81,[u]).points);
  const chord=grids[0].map(p=>(p[1]-grids[0][0][1])/(grids[0].at(-1)[1]-grids[0][0][1]));
  plot("sectionPlot",grids.map(g=>g.map(p=>p[2])),chord,["Leading edge","50% chord","Trailing edge"]);
  $("stationLabel").textContent=fmt(coordinate,1)+" mm";
}
function comparison(){
  const c=candidate(),stations=study.stations_mm;
  const axis=stations.slice(1).map((s,i)=>((s+stations[i])/2-stations[0])/study.span_mm);
  plot("loadPlot",[study.cases[0].load_n_m,c.load_n_m],axis,["Left tip","Midspan","Right tip"]);
  section();
  document.querySelector(".legend .active").textContent=name(selected);
  $("grid").replaceChildren(...study.cases.map(item=>{
    const row=document.createElement("tr");
    row.classList.toggle("selected",selected===item.index);
    for(const value of [name(item.index),fmt(item.alpha_deg)+"°",fmt(item.cl,3),
      ...study.checks.map(check=>fmt(check.cdi[item.index],6)),fmt(item.drift_pct)+"%"]){
      const cell=document.createElement("td");
      cell.textContent=value;row.append(cell);
    }
    return row;
  }));
}
function choose(index){
  selected=index;
  history.replaceState(null,"","?study="+study.id+"&pick="+index);
  const c=candidate();
  $("lift").textContent=fmt(study.lift_n);
  $("drag").textContent=fmt(c.drag_n,4);
  $("saving").textContent=fmt(c.saving_pct)+"%";
  $("saving").style.color=c.saving_pct<0?"#a44018":"";
  const verdict=$("verdict");
  verdict.classList.toggle("alert",!!c.flags.length);
  verdict.textContent=c.flags.length?c.flags.join(" · "):
    !study.free.length?"All movable points are pinned. Edit the base to release a point.":
    (!index?"Original wing · Both edges and your pins stay fixed.":
    "Max travel "+fmt(c.travel_mm)+" mm · Grid drift "+fmt(c.drift_pct)+"%");
  if(index===study.pick&&study.pick!==study.best)
    verdict.textContent+=" · Smallest edit within the grid drift of "+name(study.best)+".";
  if(index===study.best&&index>0)verdict.textContent+=" · Lowest checked drag.";
  $("adopt").textContent=index?"Save "+name(index)+" as a new revision":"Base already saved";
  [...$("cases").children].forEach((btn,i)=>btn.setAttribute("aria-pressed",i===index));
  draw();comparison();controls();
}
function results(data,index){
  if(data.status!=="aero"||data.parent!==panelId)throw Error("The study does not match the saved wing.");
  study=data;mode="pressure";
  const all=study.cases.flatMap(c=>c.pressure_pa.flat());
  pressureRange=[Math.min(0,Math.floor(Math.min(...all))),Math.max(1,Math.ceil(Math.max(...all)))];
  baselineGrid=evaluate(base,study.u.length,study.v.length,study.u,study.v);
  for(const [k,v] of Object.entries(study.settings))$(k).value=v;
  $("guide").hidden=true;
  $("options").hidden=$("report").hidden=false;
  $("fixed").textContent=study.pins.length+" pinned · "+study.free.length+" free";
  $("state").textContent=study.engine.startsWith("CUDA")?"CUDA":"CPU";
  $("source").textContent=study.engine+" · "+fmt(study.seconds)+" s · Base R"+study.revision;
  $("checks").textContent=study.checks.map(g=>g.grid.join(" × ")).join(" → ")+
    " panels. Drift compares the last two induced drag coefficients. Shapes above 2% drift, ±8° trim or 0.28 chord slope are held for review.";
  $("download").href=path(study.id);
  $("cases").replaceChildren(...study.cases.map(c=>{
    const btn=document.createElement("button");
    btn.type="button";btn.onclick=()=>choose(c.index);
    for(const [tag,value] of [["strong",name(c.index)],["span",fmt(c.drag_n,4)+" N"],
      ["b",c.flags.length?"Review":study.pick===c.index?"Pick":study.best===c.index?"Lowest":c.index?fmt(c.travel_mm,1)+" mm":"Original"]]){
      const el=document.createElement(tag);el.textContent=value;btn.append(el);
    }
    return btn;
  }));
  choose(index!==null&&Number.isInteger(Number(index))&&study.cases[Number(index)]?Number(index):study.pick??study.best??0);
  try{localStorage.setItem("dx3d-aero",study.id);}catch{}
}
$("settings").oninput=()=>{
  if(study)notice(stale()?"Settings changed. Run again to update the displayed study.":"");
  controls();
};
$("station").oninput=section;
$("quantity").onchange=section;
$("home").onclick=()=>viewer?.reset();
tabs.forEach(tab=>tab.onclick=()=>{mode=tab.dataset.view;draw();});
document.querySelector("form").onsubmit=e=>{
  e.preventDefault();
  job("Solving the wing and checking three grids…",async()=>{
    if(!panelId){
      const result=await read("/geometry/panel",base);
      panelId=result.id;baseLink();
      history.replaceState(null,"","?id="+panelId);
    }
    const result=await read(path(panelId,"edit"),{mode:"aero",...settings()});
    results(result);
  });
};
$("adopt").onclick=()=>job("Reopening and checking the new STEP solid…",async()=>{
  const saved=await read(path(panelId,"edit"),{mode:"adopt",study:study.id,index:selected});
  if(saved.panel?.parent!==panelId)throw Error("Unexpected parent revision.");
  location.assign("cage.html?id="+saved.id);
});

job("Opening the wing…",async()=>{
  viewer=viewport($("surface"),$("overlay"),{aero:true});
  const query=new URLSearchParams(location.search);
  let key=query.get("study"),data;
  if(!query.size){
    try{key=localStorage.getItem("dx3d-aero");}catch{}
  }
  if(key){
    if(!valid(key))throw Error("Invalid study ID.");
    data=await read(path(key));
    if(data.status!=="aero")throw Error("Choose a saved wing study.");
  }
  panelId=data?.parent||query.get("id");
  if(panelId&&!valid(panelId))throw Error("Invalid wing ID.");
  base=panelId?await read(path(panelId,"panel.json")):flightWing();
  baseLink();draw(true);
  if(data)results(data,query.get("pick"));
});

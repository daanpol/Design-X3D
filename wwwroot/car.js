import {carView} from "./car-view.js";
import {fieldDisplay} from "./tunnel-view.js";

const $=id=>document.getElementById(id);
const query=new URLSearchParams(location.search);
const study=query.get("study")||localStorage.getItem("dx3d-car-study");
const valid=id=>/^[a-f0-9]{32}$/.test(id);
const fmt=(x,n=2)=>x.toFixed(n);
const name=r=>r.index?"D"+r.index:"Original";
const meshPath=r=>"/geometry/"+r.geometry+"/preview.stl";
const cache=new Map();
function read(path){
  if(!cache.has(path)){
    const promise=fetch(path).then(r=>{
      if(!r.ok)throw Error("Saved data unavailable locally.");
      return path.endsWith(".json")?r.json():r.arrayBuffer();
    }).catch(e=>{cache.delete(path);throw e;});
    cache.set(path,promise);
  }
  return cache.get(path);
}
const text=(tag,content)=>{const el=document.createElement(tag);el.textContent=content;return el;};
let data,rows,base,selected,best,steps,grid,viewer,thumb,flow,before,after,mode="body",plane=0;
let job=0,sequence=0,side=false,styled=true,compare=false,timer,all=false;
let repeat;
const run=r=>r.runs[grid];
const delta=r=>100*(1-run(r).drag/run(base).drag);
const allowed=(r,w)=>r.volume>=base.volume&&r.runs[w].frontalMm2>=base.runs[w].frontalMm2-1e-5;
const eligible=r=>allowed(r,grid);
const reduction=r=>r.index?(delta(r)>=0?"−":"+")+fmt(Math.abs(delta(r)),1)+"%":"Base";
const flowHint="Move the pointer over the slice for a local velocity or pressure reading.";
const legend="Centreline air speed · blue is slower, yellow is faster. Both slices share one scale.";
const widths=[128,192,256];
const size=n=>({128:"4.2M",192:"14.2M",256:"33.6M"})[n];

function timeline(){
  // Record breakers in evaluation order. Each card is an actual CFD geometry.
  steps=[base];
  for(const r of rows.slice(1)){
    if(eligible(r)&&run(r).drag<run(steps.at(-1)).drag)steps.push(r);
  }
  if(steps.length>6)steps=steps.filter((_,i)=>[0,1,2,steps.length-3,steps.length-2,steps.length-1].includes(i));
  const group=$("steps");
  group.replaceChildren();
  for(const [i,r] of steps.entries()){
    const btn=document.createElement("button"),canvas=document.createElement("canvas");
    const top=text("div",""),bottom=text("div","");
    top.className=bottom.className="line";
    top.append(text("strong",i===0?"Original":"Step "+i),text("small",r.index?"D"+r.index:"Base"));
    bottom.append(text("b",fmt(run(r).drag,1)+" N"),text("span",reduction(r)));
    bottom.lastChild.className="good";
    btn.append(top,canvas,bottom);
    btn.dataset.index=r.index;
    btn.onclick=()=>{stop();choose(r);};
    group.append(btn);
    read(meshPath(r)).then(bytes=>thumb.thumbnail(bytes,canvas)).catch(showError);
  }
  for(const k of ["play","prev","next"])$(k).disabled=steps.length<2;
}

function advance(sign){
  const i=steps.indexOf(selected);
  choose(steps[i<0?0:(i+sign+steps.length)%steps.length]);
  const active=$("steps").querySelector('[aria-pressed="true"]');
  if(active)$("steps").scrollLeft=active.offsetLeft-$("steps").offsetLeft;
}
function stop(){
  clearInterval(timer);timer=null;$("play").textContent="Play steps";
}

function profile(bytes){
  const data=new DataView(bytes),roof=Array(173).fill(-Infinity),floor=Array(173).fill(Infinity);
  // Intersect triangles with the centre plane. Coplanar floor triangles can span
  // several stations after the wheel booleans. Interpolate the complete section.
  for(let t=96;t<data.byteLength;t+=50){
    const cuts=[];
    for(let k=0;k<3;k++){
      const a=t+12*k,b=t+12*((k+1)%3);
      const y=data.getFloat32(a+4,true),v=data.getFloat32(b+4,true);
      if(y===0)cuts.push([data.getFloat32(a,true),data.getFloat32(a+8,true)]);
      if(y*v<0)cuts.push([0,8].map(j=>(data.getFloat32(a+j,true)*v-data.getFloat32(b+j,true)*y)/(v-y)));
    }
    if(cuts.length<2)continue;
    const [[a,h],[b,k]]=cuts.sort((p,q)=>p[0]-q[0]);
    if(b-a<1e-6)continue;
    for(let i=Math.ceil(a/25);i<=b/25;i++){
      const z=h+(k-h)*(i*25-a)/(b-a);
      roof[i]=Math.max(roof[i],z);
      floor[i]=Math.min(floor[i],z);
    }
  }
  return {roof,floor};
}
function outlines(reference,selected){
  const svg=$("profile");
  svg.replaceChildren();
  function add(tag,attrs){
    const node=document.createElementNS("http://www.w3.org/2000/svg",tag);
    for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v);
    svg.append(node);
  }
  function path({roof,floor}){
    const coords=(z,i)=>(10+2.5*i)+","+(160-.1*z);
    return "M"+roof.map(coords).join(" L")+" L"+floor.map(coords).reverse().join(" L")+"Z";
  }
  add("path",{d:path(selected),fill:"#e3f2ef",stroke:"#007b73","stroke-width":3});
  add("rect",{x:160,y:38,width:150,height:96,fill:"#b7c8d8",opacity:.78});
  add("path",{d:path(reference),fill:"none",stroke:"#d75916","stroke-width":2.5,"stroke-dasharray":"7 4"});
  for(const x of [92.5,357.5])add("circle",{cx:x,cy:127.8,r:32.2,fill:"#31424c"});
  if(data.road)add("path",{d:"M4,162 H446 l-9,-5 M446,162 l-9,5",fill:"none",stroke:"#596e84","stroke-width":3});
}
function changes(r,old,now){
  if(!r.index)return "Original hatchback. Select a step to compare the actual simulated solids, or play them in sequence.";
  const diff=now.roof.map((v,i)=>v-old.roof[i]);
  const move=x=>Math.abs(x)<1?"unchanged":Math.round(Math.abs(x))+" mm "+(x<0?"lower":"higher");
  return name(r)+" vs. original · nose "+move(diff[0])+" · roof at the windscreen "+move(diff[48])+
    " · tail "+move(diff.at(-1))+" · enclosed volume +"+fmt(100*(r.volume/base.volume-1),2)+"%.";
}

function table(){
  $("tableTitle").textContent=all?"All tested bodies · best available grid":"Comparison · "+size(grid)+" cells";
  $("all").textContent=all?"Current grid only":"Show every design";
  $("all").hidden=widths.filter(w=>data.rows.some(r=>r.runs[w])).length<2;
  $("rows").replaceChildren();
  const group=all?data.rows.filter(r=>widths.some(w=>r.runs[w])):rows.slice().sort((a,b)=>run(a).drag-run(b).drag);
  for(const r of group){
    const w=all?widths.filter(x=>r.runs[x]).at(-1):grid;
    const a=r.runs[w],b=base.runs[w];
    const tr=$("rows").insertRow(),button=text("button",name(r)+(all?" · "+size(w):""));
    tr.dataset.index=r.index;
    tr.insertCell().append(button);
    const saving=100*(1-a.drag/b.drag);
    for(const v of [!allowed(r,w)?"Excluded · smaller mask":r.broad?"Broader roof":r.smooth?"Continuous screen":r.index?"Hatchback":"Reference",fmt(r.volume/1e9,3),
      fmt(a.frontalMm2/1e6,4),fmt(a.drag),fmt(saving)+"%",fmt(a.cd,4),fmt(a.drift)+"%"])tr.insertCell().textContent=v;
    if(!allowed(r,w))tr.cells[1].style.color="#a44018";
    else if(saving>0)tr.cells[5].className="good";
    tr.onclick=()=>{stop();setGrid(w,r);$("timeline").scrollIntoView({block:"start"});};
  }
}
function setGrid(n,row){
  stop();grid=n;
  rows=data.rows.filter(r=>run(r));
  best=rows.filter(eligible).sort((a,b)=>run(a).drag-run(b).drag)[0];
  for(const b of document.querySelectorAll("[data-width]")){
    b.disabled=data.rows.filter(r=>r.runs[b.dataset.width]).length<2;
    b.setAttribute("aria-pressed",+b.dataset.width===grid);
  }
  timeline();table();choose(row&&run(row)?row:best);
}
function choose(row){
  selected=row;compare=false;
  history.replaceState(null,"","?study="+study+"&grid="+grid+"&case="+row.index+"&view="+mode+(repeat?"&repeat="+repeat.id:""));
  const other=data.road?data.freeAir:localStorage.getItem("dx3d-road-"+study);
  if(valid(other)){
    $("otherStudy").hidden=false;
    $("otherStudy").textContent=data.road?"Free air ↗":"Moving road ↗";
    $("otherStudy").href="?study="+other+"&grid="+grid+"&case="+row.index+"&view="+mode;
  }
  const a=run(base),b=run(row);
  const relevant=rows.filter(eligible).sort((x,y)=>run(x).drag-run(y).drag);
  $("decision").textContent=best===base?"Original · no eligible improvement on this grid":
    name(best)+" · "+fmt(delta(best))+"% less simulated drag on this grid";
  const measured=widths.filter(w=>row.runs[w]&&base.runs[w]);
  $("sensitivity").textContent=row===base?"":name(row)+" drag vs. original · "+measured.map(w=>{
    const change=100*(row.runs[w].drag/base.runs[w].drag-1);
    return size(w)+" cells "+(change>0?"+":"−")+fmt(Math.abs(change),1)+"%"+(allowed(row,w)?"":" (excluded)");
  }).join("  /  ");
  const close=relevant.length>1&&run(relevant[1]).drag-run(best).drag<=Math.max(...relevant.slice(0,2).map(r=>run(r).drag*run(r).drift/100));
  const excluded=rows.filter(r=>!eligible(r));
  $("warning").textContent=(close?"The top two are within observed force drift. ":"")+
    (excluded.length?excluded.map(name).join(", ")+" excluded because projected mask area decreased. ":"")+
    (data.road?"Moving road at 12 m/s · fixed wheels with stationary contact patches.":"Free air · stationary wheels and no road.");
  $("summary").classList.toggle("review",close||b.drift>5);
  if(data.road){
    const other=repeat?.rows.find(r=>r.geometry===row.geometry)?.runs[grid];
    const rejected=Object.keys(data.rejectedGrids||repeat?.rejectedGrids||{}).map(size);
    $("quality").hidden=false;
    $("quality").textContent=(rejected.length?"Rejected grids with oscillating forces · "+rejected.join(" / ")+". ":"")+
      "Averaged "+b.sampling.samples.toLocaleString("en")+" consecutive steps. Force drift "+fmt(b.drift)+"%.";
    $("repeat").hidden=!other;
    if(other){
      $("repeat").textContent=(repeat.long?"Longer run":"Shorter run")+" · "+fmt(other.drag)+" N · "+
        fmt(100*(1-other.drag/repeat.rows[0].runs[grid].drag))+"% reduction ↗";
      $("repeat").href="?study="+repeat.id+"&repeat="+study+"&grid="+grid+"&case="+row.index+"&view="+mode;
    }
  }
  for(const button of $("steps").children)button.setAttribute("aria-pressed",+button.dataset.index===row.index);
  for(const tr of $("rows").children)tr.setAttribute("aria-selected",+tr.dataset.index===row.index);
  $("checks").replaceChildren();
  for(const [label,value] of [["Length","4,300 mm"],["Width","1,800 mm"],["Height","1,450 mm"],
    ["Wheelbase","2,650 mm"],["Frontal area",fmt(b.frontalMm2/1e6,4)+" m²"],
    ["Enclosed volume",fmt(row.volume/1e9,3)+" m³"],["Volume vs. original","+"+fmt(100*(row.volume/base.volume-1))+"%"]]){
    const line=text("div","");line.className="line";line.append(text("span",label),text("b",value));$("checks").append(line);
  }
  const token=++sequence;
  Promise.all([read(meshPath(base)),read(meshPath(row))]).then(([original,model])=>{
    if(token!==sequence)return;
    const old=profile(original),now=profile(model);
    outlines(old,now);$("change").textContent=changes(row,old,now);
  }).catch(showError);
  $("afterName").textContent=name(row)+" · "+fmt(b.drag,1)+" N";
  Promise.all([fields(a),fields(b)]).then(([first,last])=>{
    if(token!==sequence)return;
    before(...first,"speed",0,true,true);after(...last,"speed",0,true,true);
  }).catch(showError);
  paint();
}
async function fields(r){
  const path="/tunnel/"+r.id+"/";
  const [report,bytes]=await Promise.all([read(path+"report.json"),read(path+"planes.bin")]);
  return [report,new Float32Array(bytes)];
}
async function paint(){
  const token=++job,row=compare?base:selected,a=run(row);
  const body=mode==="body";
  for(const btn of document.querySelectorAll("[data-view]"))btn.setAttribute("aria-pressed",mode===btn.dataset.view);
  $("surface").hidden=$("style").hidden=$("home").hidden=!body;
  $("flow").hidden=$("plane").hidden=$("scale").hidden=body;
  $("viewport").classList.toggle("field",!body);
  $("compare").disabled=selected===base;
  $("compare").textContent=compare?"Show "+name(selected):"Show original";
  $("compare").setAttribute("aria-pressed",compare);
  $("candidate").textContent=name(row)+" · "+fmt(a.drag,1)+" N";
  $("grid").textContent=size(grid)+" cells";
  $("drag").textContent=fmt(a.drag);
  $("saving").textContent=fmt(delta(row))+"%";
  $("saving").classList.toggle("loss",delta(row)<0);
  $("cd").textContent=fmt(a.cd,4);
  $("stl").href=meshPath(row);
  $("inspect").href="import.html?id="+row.geometry;
  $("tunnel").href="tunnel.html?run="+a.id;
  try{
    if(body){
      $("hint").textContent="Drag to orbit · scroll to zoom · double-click to reset. Trim colours are illustrative.";
      const bytes=await read(meshPath(row));
      if(token===job)viewer.display(bytes);
    }else{
      $("hint").textContent=flowHint;
      const pair=await fields(a);
      if(token!==job)return;
      const bar=flow(...pair,mode,plane,true,true);
      $("low").textContent=bar.low;$("high").textContent=bar.high;
      $("scale").querySelector("i").style.background=bar.gradient;
    }
  }catch(e){if(token===job)showError(e);}
}
function showError(e){$("loading").hidden=false;$("loading").textContent=e.message;}
async function load(){
  if(!valid(study))throw Error("Run python tools/car_study.py from the repository and open its local link. See the setup guide below.");
  data=await read("/geometry/"+study+"/report.json");
  if(data.status!=="car"||data.id!==study)throw Error("Choose a car study.");
  if(data.road){
    if(!valid(data.freeAir))throw Error("Missing free-air reference.");
    const pair=query.get("repeat")||localStorage.getItem("dx3d-repeat-"+study);
    if(valid(pair)){
      const other=await read("/geometry/"+pair+"/report.json");
      if(other.id!==pair||!other.road||other.freeAir!==data.freeAir||
        Boolean(other.long)===Boolean(data.long)||!other.complete)throw Error("Incompatible duration check.");
      repeat=other;
      localStorage.setItem("dx3d-repeat-"+study,pair);
      localStorage.setItem("dx3d-repeat-"+pair,study);
    }
    localStorage.setItem("dx3d-road-"+data.freeAir,study);
    $("limits").textContent="The road moves at the inlet speed except at the fixed tyre contacts. Cell size limits ground clearance accuracy. Wheel rotation, cooling and mirrors are omitted. The free-air runs also use different startup and force sampling.";
  }
  localStorage.setItem("dx3d-car-study",study);
  for(const r of data.rows){
    if(!valid(r.geometry)||Object.values(r.runs).some(v=>!valid(v.id)))throw Error("Invalid geometry or run.");
    if(r.runs[256]?.sampling?.method!=="rest-paired-v1")delete r.runs[256];
    for(const [w,a] of Object.entries(r.runs)){
      if(Boolean(data.road)!==Boolean(a.road)||(data.road&&
        (a.road.speed!==data.speed||a.sampling?.belt_inlet_ratio!==1||a.sampling?.road_face!==a.road.face||
         a.sampling?.samples!==Number(w)*(data.long?32:Number(w)===128?8:16))))throw Error("Inconsistent road setup or sampling.");
    }
  }
  base=data.rows[0];
  const options=widths.filter(n=>data.rows.filter(r=>r.runs[n]).length>1);
  if(!options.length)throw Error("Waiting for the first two CFD runs. Reload when ready.");
  $("workspace").hidden=false;$("loading").hidden=true;
  $("report").href="/geometry/"+study+"/report.json";$("report").hidden=false;
  const count=data.rows.filter(r=>Object.keys(r.runs).length).length;
  $("subtitle").textContent=(data.road?"Moving road"+(data.long?" · extended run":""):"Free air")+" · "+count+" simulated shapes · 12 m/s along +X · fixed size and minimum volume";
  viewer=carView($("surface"));thumb=carView(document.createElement("canvas"));
  flow=fieldDisplay($("flow"),v=>$("hint").textContent=v||flowHint);
  const hint=v=>$("legend").textContent=v||legend;
  before=fieldDisplay($("before"),hint);after=fieldDisplay($("after"),hint);
  for(const b of document.querySelectorAll("[data-view]"))b.onclick=()=>{
    stop();mode=b.dataset.view;choose(selected);
  };
  if(["body","speed","pressure"].includes(query.get("view")))mode=query.get("view");
  for(const b of document.querySelectorAll("[data-width]"))b.onclick=()=>{all=false;setGrid(+b.dataset.width,selected);};
  $("compare").onclick=()=>{stop();compare=!compare;paint();};
  $("style").onclick=()=>{styled=!styled;viewer.style(styled);$("style").textContent=styled?"Raw mesh":"Show trim";};
  $("home").onclick=()=>{side=!side;viewer.reset(side);$("home").textContent=side?"3D view":"Side view";};
  $("plane").onclick=()=>{plane=1-plane;$("plane").textContent=plane?"Side slice":"Top slice";paint();};
  $("leader").onclick=()=>{stop();choose(best);};
  $("all").onclick=()=>{all=!all;table();choose(selected);};
  $("prev").onclick=()=>{stop();advance(-1);};
  $("next").onclick=()=>{stop();advance(1);};
  $("play").onclick=()=>{
    if(timer){stop();return;}
    choose(base);$("play").textContent="Pause";
    timer=setInterval(()=>{advance(1);if(selected===steps.at(-1))stop();},2200);
  };
  setGrid(options.includes(+query.get("grid"))?+query.get("grid"):options.at(-1),
          query.has("case")?data.rows.find(r=>r.index===+query.get("case")):null);
}
load().catch(showError);

import {structureView} from "./structure-view.js";
import {triangles,sightline} from "./mesh-review.js";
import {measure,peakSites,paired,change,rankSites} from "./patch-metrics.mjs?v=36";
import {dataset,loadLayers,exportTable} from "./probe-data.mjs?v=36";

const $=id=>document.getElementById(id);
const set=(id,s)=>$(id).textContent=s;
const fmt=(x,n=2)=>Number.isFinite(x)?x.toFixed(n):"—";
const pct=x=>x==null?"—":(x>0?"+":"")+fmt(x,1)+"%";
const level=j=>j?"R"+j:"P2";
import {samplingNote} from "./patch-metrics.mjs?v=36";
const params=new URLSearchParams(location.search);
const button=(id,on)=>$(id).setAttribute("aria-pressed",on);
const error=e=>{set("status",e.message);$("status").classList.add("warn");};
const sides=["A","B"];
let pair,layers,siteList,point,r,h,lc=0,passes,views,panes,analysis,parts,selected;
let wire=false,focus=false,loading=false,scanKey,threshold;
const initial=[-.29,1,-.28];

function marker(i,project){
  if(!point)return;
  const [x,y]=project(point);
  const px=Math.hypot(...[0,1,2].map(j=>{
    const v=point.slice();v[j]+=r;
    return project(v)[0]-x;
  }));
  const el=panes[i].querySelector(".target");
  Object.assign(el.style,{left:x+"px",top:y+"px",width:2*px+"px",height:2*px+"px"});
}
function makePane(i){
  const el=$("pane").content.firstElementChild.cloneNode(true),side=sides[i];
  $("pair").append(el);
  el.querySelector("b").textContent=side;
  el.querySelector("canvas").setAttribute("aria-label","Inspect surface "+side);
  for(const name of ["shape","pass"])el.querySelector("."+name).setAttribute("aria-label",side+" "+name);
  el.querySelector(".pass").onchange=e=>{passes[i]=+e.target.value;draw();};
  el.querySelector(".shape").onchange=()=>openPair().catch(error);
  return el;
}
function pick(p){
  if(loading||!parts)return;
  point=p;
  rebuildSites();
  if(focus)paint();else sample();
}

function rebuildSites(){
  siteList=peakSites(pair.map(e=>e.row),lc,h);
  $("site").replaceChildren(...siteList.map(({name},j)=>new Option(name,String(j))));
  const pin=new Option("Pinned point","custom");pin.disabled=true;$("site").add(pin);
  if(!point)point=siteList[0].p;
  const i=siteList.findIndex(s=>s.p.every((x,j)=>Math.abs(x-point[j])<1e-6));
  $("site").value=i<0?"custom":String(i);
}
async function openPair(first=false){
  if(loading)return;
  loading=true;
  const controls=[...$("lab").querySelectorAll("button,input,select")];
  controls.forEach(c=>c.disabled=true);
  $("status").classList.remove("warn");
  set("status","Reading stored mesh layers…");
  try{
    const next=panes.map(el=>selected.get(el.querySelector(".shape").value));
    if(!paired(next[0].row,next[1].row))throw Error("Select results from the same study with matching load cases.");
    const cache=new Map(pair?.map((e,i)=>[e.id,layers[i]]));
    for(const entry of next)if(!cache.has(entry.id))cache.set(entry.id,await loadLayers(entry));
    const same=next[0]===next[1];
    passes=next.map((e,i)=>same&&!i?0:e.levels.length-1);
    pair=next;layers=pair.map(e=>cache.get(e.id));
    h=pair[0].row.independent.convergence.limits.shift;
    r=h*+$("radius").value;
    if(first){
      const loads=pair[0].row.independent.checks;
      $("load").replaceChildren(...loads.map((c,i)=>new Option("LC"+(i+1)+" · "+c.force+" N "+
        ["−X","+X","−Y","+Y","−Z","+Z"][c.direction],String(i))));
      if(loads[+params.get("lc")])lc=+params.get("lc");
      threshold=params.has("project")?+(loads[lc].peak/2).toPrecision(4):20;
      const limit=params.get("mpa");
      if(limit&&Number.isFinite(+limit)&&+limit>=0)threshold=+limit;
      $("threshold").value=threshold;
      $("load").value=String(lc);
      const xyz=params.get("at")?.split(",").map(Number);
      if(xyz?.length===3&&xyz.every(x=>Number.isFinite(x)&&Math.abs(x)<1e8))point=xyz;
      for(const i of [0,1]){
        const v=params.get("pass"+i);
        if(v!=null&&pair[i].levels[+v])passes[i]=+v;
      }
    }
    for(const [i,e] of pair.entries()){
      const pane=panes[i],select=pane.querySelector(".pass");
      select.replaceChildren(...e.levels.map((_,j)=>new Option(level(j),String(j))));
      pane.querySelector(".mass").textContent=fmt(e.row.mass)+" g";
      const outcome=pane.querySelector(".outcome");
      const resolved=e.row.independent.convergence.status==="stable";
      outcome.textContent=e.rejected?"Rejected":resolved?"P2 stable":"P2 unresolved";
      outcome.classList.toggle("warn",e.rejected||!resolved);
    }
    set("hashes",pair.map((e,i)=>sides[i]+" · STL "+e.row.independent.hash).join("\n"));
    rebuildSites();
    $("ready").hidden=false;
    set("status","Click a surface to pin the same location on both parts. Drag to orbit and scroll to zoom.");
    draw(first||focus);
  }catch(e){
    if(pair)panes.forEach((pane,i)=>pane.querySelector(".shape").value=pair[i].id);
    throw e;
  }finally{
    loading=false;
    controls.forEach(c=>c.disabled=false);
  }
}

function draw(orient=false){
  parts=layers.map((l,i)=>triangles(l[passes[i]],lc,wire));
  paint(orient);
}
function paint(orient=false){
  const all=pair.flatMap(e=>e.levels.map(l=>l.checks[lc]));
  const peak=Math.max(...all.map(c=>c.peak));
  const high=$("range").value==="local"?Math.min(peak,2*Math.max(...all.map(c=>c.p95)))||peak:peak;
  set("high",fmt(high,1)+(high<peak?"+":"")+" MPa");
  const lo=[0,1,2].map(j=>Math.min(...parts.map(p=>p.box.origin[j])));
  const dims=lo.map((x,j)=>Math.max(...parts.map(p=>p.box.origin[j]+p.box.dims[j]))-x);
  const scene={origin:focus?point.map((x,j)=>x-dims[j]/2):lo,dims,h:1};
  let direction;
  if(orient)direction=focus?sightline(parts[0].mesh,point):initial;
  for(const [i,view] of views.entries()){
    if(orient)view.along(direction,focus?Math.max(1.05,Math.max(...dims)/(4.6*r)):1.06);
    const {mesh,field,wire:edges}=parts[i];
    view.surface(scene,mesh,false,field,high,null,false,edges);
    panes[i].querySelector(".pass").value=String(passes[i]);
  }
  sample();
}

function sample(){
  analysis=layers.map(arr=>arr.map(l=>measure(l,lc,point,r,threshold)));
  for(const view of views)view.probe(point,r);
  set("xyz","XYZ  "+point.map(x=>fmt(x)).join("  /  ")+" mm");
  set("mm",fmt(r)+" mm");
  const rows=analysis.map((metrics,i)=>({...metrics[passes[i]],...globalValues(i,passes[i])}));
  const tbody=$("readings").tBodies[0];tbody.replaceChildren();
  for(const [label,k,n] of [["Mean · MPa","mean"],["Area P95 · MPa","p95"],["Local max · MPa","max"],
    ["Area · mm²","area"],["Above "+threshold+" MPa · mm²","above",3],
    ["Whole-part peak · MPa","peak"],["Max motion · mm","move",5]]){
    const tr=tbody.insertRow(),[a,b]=rows.map(e=>e[k]);
    for(const text of [label,fmt(a,n),fmt(b,n),pct(change(a,b))])tr.insertCell().textContent=text;
  }
  const [a,b]=rows;
  const issue=pair.some(e=>e.rejected||e.row.independent.convergence.status!=="stable");
  set("statusTag",issue?"Review required":"Inspection only");
  $("statusTag").classList.toggle("warn",issue);
  const mean=change(a.mean,b.mean),max=change(a.max,b.max),area=change(a.area,b.area);
  const empty=!a.area||!b.area;
  set("finding",empty?"The sphere misses at least one surface. Choose a different point or increase the radius.":
    "B versus A · mean "+pct(mean)+" and local maximum "+pct(max)+"."+
    (mean*max<0?" The average and the highest sample moved in opposite directions.":""));
  const note=samplingNote(a,b);
  $("coverage").classList.toggle("warn",!!note);
  set("coverage",empty?"":(note||a.faces.toLocaleString("en-US")+" and "+b.faces.toLocaleString("en-US")+
    " intersected triangles. Each surface is weighted by its area inside the sphere.")+
    (Math.abs(area)>10?" The sampled areas differ by over 10%. Inspect which walls are included.":""));
  plot();scan();
  const url=new URL(location.href);
  for(const [k,v] of Object.entries({a:pair[0].id,b:pair[1].id,pass0:passes[0],pass1:passes[1],lc,
    at:point.join(","),scale:$("radius").value,mpa:threshold}))url.searchParams.set(k,v);
  history.replaceState(null,"",url);
}
function globalValues(i,j){
  const c=pair[i].levels[j].checks[lc];
  return {peak:c.peak,move:c.maxMove};
}

function scan(){
  const key=JSON.stringify([pair.map(e=>e.id),passes,lc,r]);
  const body=$("scan").querySelector("tbody");
  if(scanKey!==key){
    const data=rankSites(layers.map((a,i)=>a[passes[i]]),lc,siteList,r);
    set("scanCaption","LC"+(lc+1)+" · "+fmt(r)+" mm radius · "+passes.map(level).join(" / "));
    body.replaceChildren();
    for(const {a,b,index,site,gain} of data){
      const tr=body.insertRow(),jump=document.createElement("button");
      tr.dataset.index=index;
      jump.textContent=site.name;
      tr.insertCell().append(jump);
      tr.onclick=()=>{
        $("site").value=String(index);
        $("site").onchange();
        $("lab").scrollIntoView({block:"start"});
      };
      for(const value of [site.p.map(x=>fmt(x)).join(", "),fmt(a.mean)+" → "+fmt(b.mean),
        fmt(a.max)+" → "+fmt(b.max),(gain>0?"+":"")+fmt(gain),pct(change(a.area,b.area))])
        tr.insertCell().textContent=value;
      if(gain>0)tr.cells[4].classList.add("warn");
    }
    scanKey=key;
  }
  for(const tr of body.rows){
    const active=tr.dataset.index===$("site").value;
    tr.classList.toggle("selected",active);
    tr.querySelector("button").setAttribute("aria-current",String(active));
  }
}

function plot(){
  const svg=$("trend");svg.replaceChildren();
  const key=$("metric").value;
  const unit=key==="above"?" mm²":" MPa";
  svg.setAttribute("aria-label",$("metric").selectedOptions[0].textContent+" by refinement in"+unit);
  const values=analysis.map((rows,i)=>rows.map((row,j)=>key==="peak"?globalValues(i,j).peak:row[key]));
  const n=Math.max(...values.map(a=>a.length)),top=Math.max(...values.flat())*1.14||1;
  const x=i=>58+370*i/Math.max(1,n-1),y=v=>112-100*v/top;
  function shape(tag,attrs,label){
    const el=document.createElementNS(svg.namespaceURI,tag);
    for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);
    if(label!=null)el.textContent=label;
    svg.append(el);return el;
  }
  for(const v of [0,top/2,top]){
    shape("line",{x1:55,x2:432,y1:y(v),y2:y(v),stroke:"#dce4e6"});
    shape("text",{x:45,y:y(v)+4,"text-anchor":"end"},fmt(v,1));
  }
  const both=$("passes");both.replaceChildren();
  for(let j=0;j<n;j++){
    shape("text",{x:x(j),y:135,"text-anchor":"middle"},level(j));
    const b=document.createElement("button");
    b.textContent="Both · "+level(j);
    b.disabled=values.some(a=>j>=a.length);
    b.setAttribute("aria-pressed",passes.every(p=>j===p));
    b.onclick=()=>{passes=[j,j];draw();};
    both.append(b);
  }
  for(const [i,series] of values.entries()){
    const color=i?"#6349bf":"#00786b";
    for(const [j,v] of series.entries()){
      if(v==null)continue;
      if(j&&series[j-1]!=null)shape("line",{x1:x(j-1),y1:y(series[j-1]),x2:x(j),y2:y(v),stroke:color,"stroke-width":2.5});
      const dot=shape("circle",{cx:x(j),cy:y(v),r:passes[i]===j?6:4,fill:color,stroke:"white","stroke-width":1.5});
      const title=document.createElementNS(svg.namespaceURI,"title");
      title.textContent=sides[i]+" "+level(j)+" · "+fmt(v)+unit;dot.append(title);
    }
  }
  set("trendText",values.map((a,i)=>sides[i]+" "+a.map(v=>fmt(v,key==="above"?3:2)).join(" → ")).join("   /   ")+unit);
}

async function start(){
  const data=await dataset(params);
  if(data.project){
    set("source","Workspace / "+data.source);
    $("studio").href="studio.html?project="+encodeURIComponent(data.project);
  }
  selected=new Map(data.entries.map(e=>[e.id,e]));
  if(!selected.size)throw Error("No saved refinements are available for this study.");
  panes=sides.map((_,i)=>makePane(i));
  for(const [i,pane] of panes.entries()){
    const select=pane.querySelector(".shape"),k=i?"b":"a";
    select.replaceChildren(...data.entries.map(e=>new Option(e.name,e.id)));
    select.value=selected.has(params.get(k))?params.get(k):data[k];
  }
  views=panes.map((el,i)=>structureView(el.querySelector("canvas"),null,p=>marker(i,p),{
    camera:v=>views[1-i].follow(v),pick
  }));
  if(params.has("scale")&&Number.isFinite(+params.get("scale")))$("radius").value=params.get("scale");
  await openPair(true);
  $("load").onchange=()=>{lc=+$("load").value;rebuildSites();draw();};
  $("site").onchange=()=>{point=siteList[+$("site").value].p;if(focus)paint(true);else sample();};
  let frame;
  $("radius").oninput=()=>{
    cancelAnimationFrame(frame);
    frame=requestAnimationFrame(()=>{r=h*+$("radius").value;sample();});
  };
  $("metric").onchange=plot;
  $("threshold").onchange=()=>{
    if(!$("threshold").checkValidity()){$("threshold").value=threshold;return;}
    threshold=+$("threshold").value;
    sample();
  };
  $("range").onchange=()=>paint();
  $("wire").onclick=()=>{wire=!wire;button("wire",wire);draw();};
  $("zoom").onclick=()=>{focus=!focus;button("zoom",focus);paint(true);};
  $("fit").onclick=()=>{focus=false;button("zoom",false);paint(true);};
  $("csv").onclick=()=>{
    const csv=exportTable(pair,lc,point,r,analysis,threshold);
    const a=document.createElement("a");
    a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));
    a.download="design-x3d-probe-LC"+(lc+1)+".csv";a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  };
}
start().catch(error);

import {samplingNote} from "./patch-metrics.mjs?v=36";
const $=id=>document.getElementById(id);
const fmt=(x,n=2)=>Number.isFinite(x)?x.toFixed(n):"—";
const pair=(a,b)=>fmt(a,3)+" → "+fmt(b,3);
const change=(a,b)=>a>0&&b>0?(b>a?"+":"")+fmt(100*(b/a-1))+"%":"—";
let selected;

export function projectTarget(project){
  if(!selected||$("pins").hidden||$("pinsToggle").getAttribute("aria-pressed")!=="true"){
    $("route").setAttribute("visibility","hidden");
    return;
  }
  const {site,route,peak}=selected;
  const a=project(site.at),b=project(route.anchor);
  $("route").setAttribute("visibility","visible");
  $("peakPin").setAttribute("transform","translate("+a+")");
  $("editPin").setAttribute("transform","translate("+b+")");
  $("childPin").style.display=peak?"":"none";
  if(peak)$("childPin").setAttribute("transform","translate("+project(peak)+")");
  for(const path of $("route").querySelectorAll(":scope > path"))path.setAttribute("d","M"+a+"L"+b);
}

export function targetPanel(t,parent,recorded,onLoad,redraw){
  selected=null;
  $("feedbackPanel").hidden=$("pins").hidden=!t.feedback;
  $("route").setAttribute("visibility","hidden");
  if(!t.feedback)return;
  const {sites}=t.feedback,{routes,adjusted}=t.audit;
  $("targetLabel").textContent=t.response?"Fixed probe":"Parent P2 peak";
  $("seedLabel").textContent=t.response?"Leading edit · "+routes[0].label:"Editable control";
  const rows=$("feedbackPanel").querySelector("tbody");
  rows.replaceChildren();
  $("parentLabel").textContent="G"+(t.generation-1)+" "+parent.name+" → G"+t.generation+" "+t.name;
  $("site").replaceChildren(...sites.map((s,i)=>new Option("LC"+(s.lc+1)+" target",i)));
  $("site").disabled=sites.length===1;
  for(const [i,s] of sites.entries()){
    const k=s.lc,row=rows.insertRow(),a=parent.checks[k],b=t.checks[k],c=t.independent?.checks[k];
    const region=t.regions?.[i],before=region?.before.at(-1),after=region?.after.at(-1);
    row.insertCell().textContent="LC"+(k+1)+" · "+a.force+" N";
    row.insertCell().textContent=pair(a.peak,b.peak);
    row.insertCell().textContent=c?pair(s.peak,c.peak):fmt(s.peak,3)+" → —";
    row.insertCell().textContent=region?pair(before.mean,after.mean):"Screen only";
    row.insertCell().textContent=change(before?.mean,after?.mean);
    if(b.peak>a.peak)row.cells[1].className="warn";
    if(c?.peak>s.peak)row.cells[2].className="warn";
    if(region&&after.mean>=before.mean)row.cells[4].className="warn";
    const cell=row.insertCell();
    if(region){
      const params=new URLSearchParams(recorded?"study=solutions":location.search);
      for(const [key,value] of Object.entries({a:parent.independent.meshKey,b:t.independent.meshKey,
        at:s.at.join(","),scale:1,lc:k}))params.set(key,value);
      const link=document.createElement("a");
      link.href="probe.html?"+params;
      link.textContent="Inspect LC"+(k+1)+" ↗";
      cell.append(link);
    }
  }
  function select(index){
    const site=sites[index],route=routes[index],region=t.regions?.[index];
    const peak=t.independent?.checks[site.lc].peakAt;
    selected={site,route,peak};
    $("childLabel").hidden=!peak;
    $("site").value=String(index);
    for(const [j,row] of [...rows.rows].entries())row.classList.toggle("active",j===index);
    const shift=Math.hypot(...site.at.map((x,k)=>x-site.prior[k]));
    $("strategy").textContent="LC"+(site.lc+1)+" · The parent peak shifted "+fmt(shift)+" mm on the last refinement and exceeded the source by "+
      fmt(site.peak-site.reference)+" MPa. The first editable control is "+fmt(route.gap)+" mm from that peak. "+
      "The correction reaches "+fmt(route.radius)+" mm along cage edges. "+adjusted+" controls moved across all targets.";
    const note="Fixed probe radius "+fmt(site.radius)+" mm · ";
    const warning=region&&samplingNote(region.before.at(-1),region.after.at(-1));
    $("meshWarning").hidden=!warning;
    $("meshWarning").textContent=warning??"";
    if(t.response)$("strategy").textContent="LC"+(site.lc+1)+" · "+adjusted+
      " controls changed. This check compares the actual P2 surface stress at the same fixed probe on both parts. The H8 scan above uses a volume average.";
    const shiftPeak=peak&&Math.hypot(...parent.independent.checks[site.lc].peakAt.map((x,k)=>x-peak[k]));
    $("regionNote").textContent=note+(region?"Previous pass mean "+pair(region.before[0].mean,region.after[0].mean)+
      " MPa · Final local maximum "+pair(region.before.at(-1).max,region.after.at(-1).max)+
      " MPa. The global P2 peak moved "+fmt(shiftPeak)+" mm.":"The local mean requires an independent solve. Only the two highest ranked eligible shapes advance.");
  }
  select(0);
  $("site").onchange=()=>{
    select(+$("site").value);
    onLoad(selected.site.lc);
  };
  $("pinsToggle").onclick=()=>{
    const active=$("pinsToggle").getAttribute("aria-pressed")!=="true";
    $("pinsToggle").setAttribute("aria-pressed",active);
    $("pinsToggle").textContent=active?"Hide markers":"Show markers";
    redraw();
  };
  return load=>{
    const i=sites.findIndex(s=>s.lc===load);
    if(i>=0)select(i);
  };
}

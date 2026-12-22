import {structureView} from "./structure-view.js";
import {sensitivities} from "./sensitivity.mjs";
import {cohort} from "./breeding.mjs";

const $=id=>document.getElementById(id);
const fmt=(x,n=5)=>Number.isFinite(x)?x.toFixed(n):"—";
const signed=x=>Number.isFinite(x)?(x>0?"+":"")+fmt(x):"—";
let view,pins=[],request=0,sceneKey;

function overlay(project){
  for(const {point,el} of pins){
    const [x,y]=project(point);
    el.style.left=x+"px";
    el.style.top=y+"px";
  }
}

function emphasize(label){
  for(const el of document.querySelectorAll("#sweep [data-zone]"))
    el.classList.toggle("highlight",el.dataset.zone===label);
}

function predictions(scan,study,selected,pick){
  const host=$("predictions");
  host.replaceChildren();
  const rows=cohort(study,scan.generation).filter(t=>t.response&&!t.failed);
  if(!rows.length)return;
  const part=(type,text)=>{
    const el=document.createElement(type);
    el.textContent=text;
    return el;
  };
  host.append(part("h2","Predicted and measured H8 mean · MPa"));
  const cards=part("div","");
  host.append(cards);
  for(const t of rows){
    const b=part("button",""),value=t.checks[scan.site.lc].probe.mean;
    b.setAttribute("aria-pressed",selected?.family===t.family);
    b.dataset.result=t.family;
    const delta=100*(value/scan.reference.mean-1);
    const d=part("strong",Number.isFinite(delta)?(delta>0?"+":"")+fmt(delta,3)+"%":"—");
    d.className=t.reasons.length||delta>=0?"warn":"";
    b.append(part("b",t.name),d,part("span","Predicted "+fmt(t.response.estimate)),part("span","Measured "+fmt(value)));
    if(t.reasons.length)b.append(part("small","Excluded"));
    b.onclick=()=>pick(t.family);
    cards.append(b);
  }
}

export async function scanPanel(scan,app,selected,parentName,pick){
  const ticket=++request;
  $("sweep").hidden=!scan?.reference;
  if(!scan?.reference)return;
  const {reference,site,tests,zones}=scan;
  predictions(scan,app.study,selected,pick);
  const moves=selected?.response?.moves??[];
  const table=$("responses").tBodies[0];
  const title="G"+(scan.generation-1)+" · "+parentName+" · LC"+(site.lc+1);
  $("scanTitle").textContent=title;
  $("scanProgress").textContent=tests.length+" / "+(2*zones.length)+" trials";
  $("experiment").textContent=fmt(reference.mean)+" MPa parent mean · "+reference.cells+" fixed H8 cells · "+fmt(site.radius,2)+" mm radius · ±"+fmt(scan.step*scan.pitch,3)+" mm nominal step";
  table.replaceChildren();
  $("anchors").replaceChildren();
  pins=[];
  const pin=(point,label)=>{
    const el=document.createElement("button");
    el.textContent=label??"◎";
    el.setAttribute("aria-label",label?"Region "+label:"Fixed stress probe");
    if(label){
      el.dataset.zone=label;
      el.onclick=()=>emphasize(label);
      el.onfocus=()=>emphasize(label);
    }else{el.className="fixed";el.tabIndex=-1;}
    $("anchors").append(el);
    pins.push({point,el});
  };
  pin(site.at);
  const rows=sensitivities(scan);
  const maximum=Math.max(1e-10,...tests.map(t=>t.probe?.mean?Math.abs(t.probe.mean-reference.mean):0));
  for(const [i,z] of rows.entries()){
    pin(z.anchor,z.label);
    const tr=table.insertRow();
    tr.dataset.zone=z.label;
    tr.onmouseenter=tr.onclick=()=>emphasize(z.label);
    tr.insertCell().textContent=z.label;
    for(const trial of tests.slice(2*i,2*i+2)){
      const td=tr.insertCell();
      if(trial.reasons.length){
        td.textContent="Excluded";td.title=trial.reasons.join(" · ");continue;
      }
      const d=trial.probe.mean-reference.mean;
      td.textContent=signed(d);
      td.style.setProperty("--extent",Math.abs(d)/maximum*100+"%");
      td.className=d<0?"better":"worse";
    }
    while(tr.cells.length<3)tr.insertCell().textContent="…";
    tr.insertCell().textContent=signed(z.slope);
    const move=moves.find(m=>m.label===z.label);
    tr.insertCell().textContent=move?(move.amount<0?"In ":"Out ")+fmt(Math.abs(move.amount*scan.pitch),3):"—";
  }
  $("responseNote").textContent=scan.stop??(selected?.response?
    selected.name+" · Predicted "+fmt(selected.response.estimate)+" MPa · Solved "+
    fmt(selected.checks[site.lc].probe.mean)+" MPa · Change "+signed(selected.checks[site.lc].probe.mean-reference.mean)+" MPa":
    "Negative values indicate a lower mean at the fixed probe. Select a child to compare the estimate with its finished shape.");
  if(!view){
    view=structureView($("zoneCanvas"),null,overlay);
    $("resetZones").onclick=()=>view.along([-.19,1,-.28],1.02);
  }
  const parent=app.study.rows.find(t=>t.family===scan.parent);
  const g=await app.geometry(parent);
  if(ticket!==request)return;
  if(sceneKey!==parent.hash)view.along([-.19,1,-.28],1.02);
  sceneKey=parent.hash;
  view.surface(app.study.scene,g.mesh,false,null,1);
  emphasize(moves[0]?.label??rows[0].label);
}

import {evaluate,subdivide} from "./surface.mjs";
import {wingView} from "./wing-view.js";

const $=id=>document.getElementById(id);
const query=new URLSearchParams(location.search);
const id=query.get("study")||localStorage.getItem("dx3d-wing-cage");
const valid=x=>/^[a-f0-9]{32}$/.test(x);
const fmt=(x,n=1)=>Number(x).toFixed(n);
const sign=(x,n=1)=>(x>0?"+":"")+fmt(x,n);
const el=(tag,label)=>{const a=document.createElement(tag);a.textContent=label;return a;};
const path=r=>"/geometry/"+r.geometry+"/preview.stl";
const get=async url=>{
  const r=await fetch(url);
  if(!r.ok)throw Error("Saved geometry is unavailable on this installation.");
  return url.endsWith("json")?r.json():r.arrayBuffer();
};
let rows,index=0,viewer,rail=6,doc,split=false,mode="cage",timer,edits,energy;
const gain=r=>100*(r.repeat/rows[0].repeat-1);
const key="dx3d-rails-"+id;
const angles={front:[Math.PI/2,0],iso:[1.36,.62],top:[Math.PI/2,Math.PI/2]};

function overlay(project){
  if(mode!=="cage"||!doc)return;
  const canvas=$("rails"),ctx=canvas.getContext("2d"),scale=Math.min(devicePixelRatio,2);
  canvas.width=canvas.clientWidth*scale;canvas.height=canvas.clientHeight*scale;
  ctx.scale(scale,scale);
  const c=split?subdivide(doc):doc;
  const locks=new Set(c.pins);
  for(const s of [-1,1]){
    const xy=c.points.map(([x,y,z])=>project([x,s*y,z]));
    ctx.lineWidth=1.25;ctx.strokeStyle="#074f58a8";
    ctx.beginPath();
    for(const [i,p] of xy.entries()){
      if(i%c.cols){ctx.moveTo(...p);ctx.lineTo(...xy[i-1]);}
      if(i>=c.cols){ctx.moveTo(...p);ctx.lineTo(...xy[i-c.cols]);}
    }
    ctx.stroke();
    for(const [i,p] of xy.entries()){
      const chosen=!split&&i%c.cols===rail;
      ctx.beginPath();ctx.arc(...p,chosen?5:split?2.1:3.7,0,Math.PI*2);
      ctx.fillStyle=chosen?"#fc5709":locks.has(i)?"#273541":"#007b73";ctx.fill();
      ctx.strokeStyle="#fff";ctx.lineWidth=1.1;ctx.stroke();
    }
  }
}

function adapt(row,delta){
  doc=structuredClone(row.cage);
  for(const [i,p] of doc.points.entries())p[2]+=delta[i%7];
  if(!delta.some(Boolean))return row.bytes;
  // The actual vertical deformation is the difference of two cubic splines,
  // common to every point on a section. Preserve the airfoil and pod.
  const table=new Map(),copy=row.bytes.slice(0),d=new DataView(copy);
  const lattice={...doc,points:doc.points.map((_,i)=>[0,0,delta[i%7]])};
  for(let f=96;f<d.byteLength;f+=50)for(let k=f;k<f+36;k+=12){
    const y=Math.abs(d.getFloat32(k+4,true));
    if(y<=120)continue;
    if(!table.has(y))table.set(y,evaluate(lattice,1,1,[(y-120)/630],[0]).points[0][2]);
    d.setFloat32(k+8,d.getFloat32(k+8,true)+table.get(y),true);
  }
  return copy;
}

function view(){
  const r=rows[index],delta=edits[index],dirty=delta.some(Boolean);
  history.replaceState(null,"","?study="+id+"&step="+index);
  $("rails").hidden=mode!=="cage";
  for(const b of document.querySelectorAll("[data-view]"))b.setAttribute("aria-pressed",b.dataset.view===mode);
  for(const [i,b] of [...$("steps").children].entries()){
    b.setAttribute("aria-pressed",index===i);
    $("rows").children[i].setAttribute("aria-selected",!dirty&&index===i);
  }
  $("candidate").textContent=r.title+(dirty?" · preview":"");
  $("distance").textContent=dirty?"—":fmt(r.repeat,2);
  $("energy").textContent=dirty?"—":fmt(energy/r.repeat,3);
  $("saving").textContent=dirty?"—":sign(gain(r),2)+"%";
  $("change").textContent=dirty?"Edited preview · the saved range values apply only to the tested shapes.":
    r.title+" · "+fmt(r.repeat,2)+" km modelled · "+fmt(r.mass*1000,0)+" g · "+fmt(r.sm*100)+"% static margin at 600 panels";
  $("stl").hidden=$("inspect").hidden=dirty;
  $("stl").href=path(r);$("inspect").href="import.html?id="+r.geometry;
  $("editNote").textContent=dirty?"Your local edits are saved for this model. Save the cage to reanalyse the change.":"These controls shift whole sections vertically. The span, pod and motor stay fixed.";
  $("size").textContent=split?"11 × 5":"7 × 4";
  $("split").textContent=split?"Base cage":"Show subdivision";
  $("reset").disabled=!dirty;
  const bytes=adapt(r,delta);
  const q=i=>.75*doc.points[i][2]+.25*doc.points[i+21][2];
  const centre=r.centre-delta[6];
  $("bend").textContent=Math.abs(centre)<.05?"Level centre and tips":"Centre "+fmt(Math.abs(centre))+" mm "+(centre<0?"below":"above")+" tips";
  for(const [j,l] of [...$("sliders").children].entries()){
    l.querySelector("output").textContent=sign(q(j+2))+" mm";
    l.querySelector("input").value=delta[j+2];
  }
  viewer.display(bytes,r);
  viewer.style(mode==="cage"?4:mode==="body"?1:2);
}
function stop(){clearInterval(timer);timer=null;$("play").textContent="Play steps";}
function select(i){
  index=(i+rows.length)%rows.length;
  view();
  const g=$("steps");
  if(g.scrollWidth>g.clientWidth)g.scrollLeft=g.children[index].offsetLeft-g.children[0].offsetLeft;
}
function persist(){localStorage.setItem(key,JSON.stringify(edits));view();}

async function start(){
  if(!valid(id))throw Error("Run the wing cage study and open its saved link. See the method below.");
  const report="/geometry/"+id+"/report.json",d=await get(report);
  if(d.status!=="wing-cage"||d.id!==id||d.rows.some(r=>!valid(r.geometry)||!r.repeat))throw Error("Choose a checked cage study.");
  rows=d.rows;energy=11.1*2.2*.8;
  await Promise.all(rows.map(async r=>{r.bytes=await get(path(r));}));
  localStorage.setItem("dx3d-wing-cage",id);
  const original=query.get("parent");
  if(valid(original)){
    localStorage.setItem("dx3d-wing-study",original);
    $("origin").href="wing.html?study="+original;
  }
  $("subtitle").textContent=d.tested+" cage trials · 1.5 m span · one pusher · 3S 2200 mAh";
  $("workspace").hidden=false;$("loading").hidden=true;
  $("report").href=report;$("report").hidden=false;
  edits=JSON.parse(localStorage.getItem(key)||"null")||rows.map(()=>Array(7).fill(0));
  viewer=wingView($("surface"));viewer.overlay(overlay);
  const thumb=wingView(document.createElement("canvas"));
  rows.forEach((r,i)=>{
    const card=el("button",""),canvas=el("canvas",""),top=el("div",""),bottom=el("div","");
    top.className=bottom.className="line";
    top.append(el("strong",r.title),el("small","0"+i));
    bottom.append(el("b",fmt(r.repeat,2)+" km"),el("span",i?sign(gain(r),2)+"%":"Base"));
    bottom.lastChild.className=gain(r)<0?"worse":"good";
    card.append(top,canvas,bottom);
    $("steps").append(card);thumb.thumbnail(r.bytes,canvas,r);
    const tr=$("rows").insertRow();
    tr.insertCell().append(el("button",r.title));
    for(const value of [sign(r.centre),fmt(r.area,3),fmt(r.ld,2),fmt(r.v,2),fmt(r.power,2),fmt(r.coarse,2),fmt(r.km,2),fmt(r.repeat,2)])tr.insertCell().textContent=value;
    card.onclick=()=>{stop();select(i);};
    tr.onclick=()=>{card.click();$("timeline").scrollIntoView();};
  });
  const last=rows.at(-1),flat=rows.at(-2);
  $("decision").textContent="Adapted 3D vs. original flat wing · "+sign(gain(last),2)+"% modelled range";
  $("cross").textContent="Holding the adapted planform and twist fixed, the bend changes range by "+
    sign(100*(last.repeat/flat.repeat-1),2)+"%. This is a small numerical difference. Test both shapes before choosing the more complex build.";
  for(let i=2;i<7;i++){
    const label=el("label",["Inner","Midspan","Outer","Shoulder","Tip"][i-2]);
    const input=el("input","");input.type="range";input.min=-80;input.max=80;input.step=1;
    label.append(el("output",""),input);$("sliders").append(label);
    input.onfocus=()=>{rail=i;view();};
    input.oninput=()=>{stop();rail=i;edits[index][i]=+input.value;persist();};
  }
  for(const b of document.querySelectorAll("[data-view]"))b.onclick=()=>{mode=b.dataset.view;view();};
  for(const b of document.querySelectorAll("[data-angle]"))b.onclick=()=>viewer.camera(...angles[b.dataset.angle]);
  $("surface").ondblclick=()=>viewer.camera(...angles.iso);
  $("split").onclick=()=>{split=!split;mode="cage";view();};
  $("reset").onclick=()=>{stop();edits[index].fill(0);persist();};
  $("export").onclick=()=>{
    const a=el("a","");
    a.download="wing-cage-"+index+".json";
    a.href=URL.createObjectURL(new Blob([JSON.stringify({study:id,index,offsetMm:edits[index],cage:doc})],{type:"application/json"}));
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
  };
  $("prev").onclick=()=>{stop();select(index-1);};
  $("next").onclick=()=>{stop();select(index+1);};
  $("play").onclick=()=>{
    if(timer){stop();return;}
    select(0);$("play").textContent="Pause";
    timer=setInterval(()=>{select(index+1);if(index===rows.length-1)stop();},2200);
  };
  select(query.has("step")&&rows[query.get("step")]?+query.get("step"):rows.length-1);
  viewer.camera(...angles.iso);
}
start().catch(e=>{$("loading").hidden=false;$("loading").textContent=e.message;});

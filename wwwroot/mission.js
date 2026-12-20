import {wingView} from "./wing-view.js";
import {readStl} from "./mesh.js";
import {evaluate} from "./surface.mjs";
import {mission,breakEven,checkStudy,transition,modes,keys} from "./mission.mjs";

const $=id=>document.getElementById(id);
const query=new URLSearchParams(location.search);
const id=query.get("study")||localStorage.getItem("dx3d-mission");
const titles=["Adaptive","Trim only · equal mass","Light · trim only"];
const goals=["Climb power","Cruise power","Root bending moment","Glide ratio","Approach sink rate"];
const conditions=["6° climb","Level flight","35° bank","Power off","Power off"];
const angles={front:[Math.PI/2,0],iso:[1.36,.62],top:[Math.PI/2,Math.PI/2]};
const fmt=(x,n=1)=>Number(x).toFixed(n);
const delta=(x,n=1)=>(x>0?"+":"")+fmt(x,n);
const put=(key,text)=>$(key).textContent=text;
const path=r=>"/geometry/"+r.geometry+"/preview.stl";
const get=async url=>{
  const r=await fetch(url);
  if(!r.ok)throw Error("Flight data unavailable on this installation.");
  return url.endsWith("json")?r.json():r.arrayBuffer();
};
const meshes=new Map();
let viewer,study,current,timer,frame,index=keys.indexOf(query.get("phase")),model="active",style=5;
if(index<0)index=2;

function overlay(project){
  if($("rails").hidden)return;
  const canvas=$("rails"),ctx=canvas.getContext("2d"),scale=Math.min(devicePixelRatio,2);
  canvas.width=canvas.clientWidth*scale;canvas.height=canvas.clientHeight*scale;
  ctx.scale(scale,scale);
  const c=current.cage;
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
      const chosen=i%c.cols===6;
      ctx.beginPath();ctx.arc(...p,chosen?5:3.7,0,Math.PI*2);
      ctx.fillStyle=chosen?"#fc5709":locks.has(i)?"#273541":"#007b73";ctx.fill();
      ctx.strokeStyle="#fff";ctx.lineWidth=1.1;ctx.stroke();
    }
  }
}

function plot(id,values,unit){
  const traces=values.map(half=>half.slice().reverse().map(([x,y])=>[-x,y]).concat(half));
  const ys=traces.flat().map(p=>p[1]),min=Math.floor(Math.min(0,...ys)),max=Math.ceil(Math.max(1,...ys));
  const line=points=>points.map(([x,y])=>[50+550*(x+750)/1500,128-96*(y-min)/(max-min)].join(",")).join(" ");
  $(id).innerHTML='<g font-size="12" fill="#627175"><text x="50" y="13">Selected</text><text x="435" y="13">Equal mass · trim only</text>'+
    '<path d="M50 32H600M50 80H600M50 128H600M325 32V128" stroke="#dee6e4"/>'+
    '<text x="3" y="37">'+max+'</text><text x="3" y="130">'+min+'</text><text x="2" y="82">'+unit+'</text>'+
    '<text x="50" y="150">−750 mm</text><text x="325" y="150" text-anchor="middle">Centre</text><text x="600" y="150" text-anchor="end">750 mm</text></g>'+
    '<g fill="none" stroke-width="3"><path d="M112 9h30" stroke="#007b73"/><polyline stroke="#007b73" points="'+line(traces[0])+'"/>'+
    '<g stroke="#d55816" stroke-dasharray="6 4" stroke-width="2"><path d="M400 9h28"/><polyline points="'+line(traces[1])+'"/></g></g>';
}
function budget(){
  const s={height:+$("height").value,turnMinutes:+$("turnMinutes").value,watts:+$("watts").value};
  put("heightText",s.height+" m");put("turnMinutesText",s.turnMinutes+" min");put("wattsText",fmt(s.watts,3)+" W");
  const results=modes.map(m=>mission(study,m,s)),a=results[0];
  const max=Math.max(...results.map(m=>m?.km||0));
  $("bars").innerHTML=results.map((r,i)=>'<div class="line"><span>'+titles[i]+'</span><b>'+
    (r?fmt(r.km,3)+" km":"Over budget")+'</b></div><i class="'+modes[i]+'" style="width:'+(r?100*r.km/max:0)+'%"></i>').join("");
  const threshold=breakEven(study,s,"reference"),light=breakEven(study,s,"light");
  put("threshold",(threshold===null?"No gain even at zero draw.":"Break-even against equal mass is "+fmt(1000*threshold,2)+" mW.")+
    (light===null?" The light wing still leads at zero draw.":" Break-even against light is "+fmt(light*1000,2)+" mW."));
  put("headline",a&&results[2]?"Adaptive vs light   "+delta(a.km-results[2].km,3)+" km":"Flight exceeds energy budget");
  put("interpret",a&&results[1]?fmt(a.minutes,1)+" minutes of adaptive flight · "+delta(1000*(a.km-results[1].km),0)+" m compared with trim only at equal mass. Distances are estimates.":"Reduce the climb or time in turns.");
  $("rows").replaceChildren();
  a?.phases.forEach((v,i)=>{
    const row=$("rows").insertRow(),p=study.rows[i],r=p.active;
    const b=document.createElement("button");b.textContent=p.name;
    b.onclick=()=>{$("steps").children[i].click();$("timeline").scrollIntoView();};
    row.insertCell().append(b);
    row.setAttribute("aria-selected",index===i);
    for(const n of [fmt(v.seconds/60,2)+" min",fmt(r.power+s.watts,3),fmt(v.wh,3),fmt(v.km,3),fmt(r.lift,2),fmt(r.drag,3),fmt(r.ld,2),fmt(r.trim,2),fmt(100*r.sm)+"%"])row.insertCell().textContent=n;
  });
}
function display(){
  const p=study.rows[index],r=current;
  $("workspace").classList.remove("moving");
  put("candidate",p.name+" · "+titles[modes.indexOf(model)]);
  put("grid",r.panelCount+" panels");
  $("rails").hidden=style!==4;$("legendBar").hidden=style!==5;
  viewer.style(style);viewer.displayMesh(meshes.get(r.geometry),r);
  put("hint",["Drag to orbit · scroll to zoom · double-click to reset","Teal controls shape the surface · dark controls stay fixed · orange marks the tip","Lift in N/m · colour follows the projected span, including across the pod"][style===4?1:style===5?2:0]);
}

function select(i){
  cancelAnimationFrame(frame);
  const old=current;
  index=(i+keys.length)%keys.length;
  const p=study.rows[index],r=current=p[model],ref=p.reference;
  history.replaceState(null,"","?study="+id+"&phase="+p.key);
  [...$("steps").children].forEach((b,j)=>{
    b.setAttribute("aria-pressed",j===index);
    $("rows").children[j]?.setAttribute("aria-selected",j===index);
  });
  document.querySelectorAll("[data-model]").forEach(b=>b.setAttribute("aria-pressed",b.dataset.model===model));
  document.querySelectorAll("[data-view]").forEach(b=>b.setAttribute("aria-pressed",+b.dataset.view===style));
  put("speed",fmt(r.v,2)+" m/s");put("tip",fmt(r.tip)+" mm");put("moment",fmt(r.moment,3)+" N·m");
  put("goal",goals[index]);put("condition",conditions[index]+" · "+fmt(r.path,2)+"° path · "+fmt(r.vertical,3)+" m/s vertical");
  const value=q=>[q.power,q.power,q.moment,q.ld,-q.vertical][index],unit=[" W"," W"," N·m",""," m/s"][index];
  put("effect",fmt(value(r),4)+unit+"   ·   "+(model==="reference"?"Equal-mass baseline":delta(100*(value(r)/value(ref)-1),3)+"% vs equal-mass trim"));
  $("checks").innerHTML=[["Mass",fmt(1000*r.mass)+" g"],["Lift / drag",fmt(r.ld,3)],["Power before actuation",fmt(r.power,3)+" W"],
    ["Tip trim",delta(r.trim,2)+"°"],["Static margin",fmt(100*r.sm,2)+"%"],["Angle of attack",fmt(r.alpha,2)+"°"]]
    .map(([k,v])=>'<div class="line"><span>'+k+'</span><b>'+v+'</b></div>').join("");
  put("explain",["Lowest power at fixed climb angle.","Power at the same airspeed.","Minimise bending in a steady turn within a 2.5% power penalty.","Maximise distance per metre of height lost.","Steeper descent at a fixed approach speed."][index]+
    (model==="active"?" "+p.trials.length+" proposals, four panel grids.":model==="light"?" Trim without added hardware.":" Trim with equivalent ballast."));
  $("stl").href=path(r);$("stl").download=p.key+"-"+model+".stl";$("inspect").href="import.html?id="+r.geometry;
  plot("spanPlot",[r,ref].map(q=>q.y.map((y,j)=>[y*1000,q.load[j]])),"N/m");
  plot("profilePlot",[r,ref].map(q=>evaluate(q.cage,81,1,null,[.25]).points.map(([,y,z])=>[y,z])),"mm");
  put("arc",delta(r.arcChange,2)+" mm change in developed half-span from the base. Vertical exaggeration. Mechanical feasibility unverified.");
  if(!old||old===r||matchMedia("(prefers-reduced-motion: reduce)").matches)return display();
  const move=transition(meshes.get(old.geometry),old.cage,r.cage),start=performance.now();
  $("workspace").classList.add("moving");$("rails").hidden=$("legendBar").hidden=true;
  put("candidate","Transition preview");put("grid","Target values shown");viewer.style(1);
  function step(now){
    const t=Math.max(0,(now-start)/650);
    if(t>=1)return display();
    viewer.displayMesh(move(t*t*(3-2*t)),r);
    frame=requestAnimationFrame(step);
  }
  frame=requestAnimationFrame(step);
}

function stop(){clearInterval(timer);timer=null;put("play","Play flight");}
async function start(){
  if(!/^[a-f0-9]{32}$/.test(id))throw Error("Run tools/wing_mission.py and open the flight study link it prints.");
  const report="/geometry/"+id+"/report.json";
  study=await get(report);checkStudy(study);
  if(study.id!==id)throw Error("Invalid flight study identifier.");
  const thumb=wingView(document.createElement("canvas"));
  const bytes=new Map();
  await Promise.all(study.rows.flatMap(p=>modes.map(async mode=>{
    const r=p[mode],data=await get(path(r));
    meshes.set(r.geometry,readStl(data));
    if(mode==="active")bytes.set(r.geometry,data);
  })));
  $("workspace").hidden=false;
  viewer=wingView($("surface"));viewer.overlay(overlay);viewer.camera(...angles.iso);
  study.rows.forEach((p,i)=>{
    const b=document.createElement("button"),r=p.active;
    b.innerHTML='<div class="line"><strong>'+["Climb","Cruise","Turn","Glide","Approach"][i]+'</strong><small>0'+(i+1)+'</small></div><canvas></canvas>'+
      '<div class="line"><b>'+fmt(r.v,2)+' m/s</b><span>'+conditions[i]+'</span></div>';
    $("steps").append(b);thumb.thumbnail(bytes.get(r.geometry),b.querySelector("canvas"),r);
    b.onclick=()=>{stop();select(i);};
  });
  $("prev").onclick=()=>{stop();select(index-1);};
  $("next").onclick=()=>{stop();select(index+1);};
  $("play").onclick=()=>{
    if(timer)return stop();
    put("play","Pause");select(0);
    timer=setInterval(()=>index===4?stop():select(index+1),2600);
  };
  document.querySelectorAll("[data-model]").forEach(b=>b.onclick=()=>{stop();model=b.dataset.model;select(index);});
  document.querySelectorAll("[data-view]").forEach(b=>b.onclick=()=>{style=+b.dataset.view;select(index);});
  document.querySelectorAll("[data-angle]").forEach(b=>b.onclick=()=>viewer.camera(...angles[b.dataset.angle]));
  $("surface").ondblclick=()=>viewer.camera(...angles.iso);
  $("cage").onclick=()=>{
    const a=document.createElement("a");
    a.href=URL.createObjectURL(new Blob([JSON.stringify(current.cage)],{type:"application/json"}));
    a.download=keys[index]+"-"+model+"-cage.json";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  };
  const sliders=[...document.querySelectorAll("input[type=range]")];
  sliders.forEach(s=>s.oninput=budget);
  $("reset").onclick=()=>{sliders.forEach(s=>s.value=s.defaultValue);budget();};
  put("subtitle","1.5 m flying wing   /   One fixed battery   /   "+study.budget*5+" shape proposals");
  put("fixed","CG at "+fmt(study.base.cg*1000)+" mm and battery at "+fmt(study.base.pack*1000)+" mm. The adaptive wing carries "+fmt(study.hardwareKg*1000,0)+" g of assumed hardware at the CG. All configurations use twist to trim.");
  budget();select(index);localStorage.setItem("dx3d-mission",id);
  $("loading").hidden=true;$("report").href=report;$("report").hidden=false;
}
start().catch(e=>{put("loading",e.message);$("workspace").hidden=true;});

import {wingView} from "./wing-view.js";

const $=id=>document.getElementById(id);
const query=new URLSearchParams(location.search);
const study=query.get("study")||localStorage.getItem("dx3d-wing-study");
const valid=id=>/^[a-f0-9]{32}$/.test(id);
const fmt=(x,n=1)=>Number(x).toFixed(n);
const mm=v=>fmt(v*1000,0);
const percent=v=>fmt(100*v)+"%";
const element=(tag,label)=>{const a=document.createElement(tag);a.textContent=label;return a;};
const mesh=r=>"/geometry/"+r.geometry+"/preview.stl";
const get=async path=>{
  const response=await fetch(path);
  if(!response.ok)throw Error("This study or mesh is missing from this installation.");
  return path.endsWith("json")?response.json():response.arrayBuffer();
};
const chord=r=>mm(r.params[0])+" / "+mm(r.params[0]*r.params[1]);
let rows,initial,viewer,selected=0,compare=false,mode=1,timer,topView=false;
const gain=r=>percent(r.km/initial.km-1);

function chart(r){
  $("forces").replaceChildren();
  for(const [key,title] of [["profile","Wing profile"],["induced","Lift induced"],["body","Centre pod"],["other","Fins & seams"]]){
    const bar=element("div",""),group=element("div","");
    for(const entry of [initial,r]){
      const mark=element("i","");
      mark.style.width=100*entry[key]/Math.max(initial.profile,initial.induced,r.profile,r.induced)+"%";
      group.append(mark);
    }
    bar.append(element("span",title),group,element("b",fmt(r[key],3)+" N"));
    $("forces").append(bar);
  }
  const svg=$("load");
  svg.replaceChildren();
  function path(points,color,dash=""){
    const node=document.createElementNS(svg.namespaceURI,"polyline");
    for(const [key,val] of Object.entries({points:points.join(" "),stroke:color,fill:"none",
      "stroke-width":2.5,"stroke-dasharray":dash}))node.setAttribute(key,val);
    svg.append(node);
  }
  path(["5,108","495,108"],"#dee4e6");
  path(["250,0","250,108"],"#dee4e6","5 3");
  for(const d of [initial,r]){
    const points=sign=>d.y.map((y,i)=>(250+sign*y*325)+","+(108-9*.6125*d.v**2*d.load[i]));
    path(["6,108",...points(-1),...points(1).reverse(),"494,108"],d===r?"#007b73":"#91a0ad",d===r?"":"6 3");
  }
}

function show(){
  const index=compare?0:selected;
  const r=rows[index],a=r.params;
  history.replaceState(null,"","?study="+study+"&step="+selected+"&mode="+mode);
  $("candidate").textContent=(index?"0"+index+" · ":"")+r.title;
  $("home").textContent=topView?"3D view":"Top view";
  $("change").textContent=r.title+" · root / tip "+chord(r)+" mm · "+fmt(a[2])+"° sweep · "+fmt(a[3])+"° washout · centre pod "+mm(a[6])+" × "+mm(a[7])+" mm";
  $("saving").textContent=(index?"+":"")+gain(r);
  $("distance").textContent=fmt(r.km);
  $("energy").textContent=fmt(r.power/(3.6*r.v),3);
  $("compare").disabled=!selected;
  $("compare").textContent=compare?"Show selected":"Show original";
  $("compare").setAttribute("aria-pressed",compare);
  $("hint").textContent=mode===3?"Orange line · estimated centre of gravity at the cruise trim point.":"Drag to orbit · scroll to zoom · double-click to reset. The display propeller locates the disc.";
  $("inspect").href="import.html?id="+r.geometry;
  $("stl").href=mesh(r);
  for(const b of document.querySelectorAll("[data-view]"))b.setAttribute("aria-pressed",+b.dataset.view===mode);
  for(const [i,b] of [...$("steps").children].entries()){
    b.setAttribute("aria-pressed",i===index);
    $("rows").children[i].setAttribute("aria-selected",i===index);
  }
  $("checks").replaceChildren();
  for(const [title,value] of [
    ["Airspeed",fmt(r.v,2)+" m/s"],["Electrical power",fmt(r.power,2)+" W"],["Propeller",fmt(r.rpm,0)+" rpm"],
    ["Lift / drag",fmt(r.ld,2)],["Mass estimate",mm(r.mass)+" g"],["Wing area",fmt(r.area,3)+" m²"],
    ["Aspect ratio",fmt(r.ar,2)],["Angle of attack",fmt(r.alpha,2)+"°"],["Static margin",percent(r.sm)],
    ["Cruise time",fmt(r.minutes)+" min"]]){
    const line=element("div","");line.className="line";line.append(element("span",title),element("b",value));$("checks").append(line);
  }
  $("cross").textContent="Increasing the lifting-line resolution from 18 to 26 stations per half gives "+fmt(r.repeat)+" km. A vortex lattice check estimates "+fmt(r.vlm.alpha)+"° angle of attack and "+percent(r.vlm.sm)+" static margin at its own trim point. Verify balance and control authority before flight.";
  $("sensitivity").textContent="At the original mass · "+fmt(r.equalMass)+" km. With earlier transition and 15% extra drag · "+fmt(r.rough)+" km.";
  chart(r);
  viewer.display(r.bytes,r);
  viewer.style(mode);
}

function stop(){clearInterval(timer);timer=null;$("play").textContent="Play steps";}
function select(i){
  selected=(i+rows.length)%rows.length;compare=false;show();
  const group=$("steps"),card=group.children[selected];
  if(group.scrollWidth>group.clientWidth)group.scrollLeft=card.offsetLeft-group.children[0].offsetLeft;
}
async function load(){
  if(!valid(study))throw Error("Use tools/wing_search.py followed by tools/wing_model.py and open the printed study link.");
  const path="/geometry/"+study+"/report.json",d=await get(path);
  if(d.status!=="wing"||d.id!==study||!d.rows.length||d.rows.some(r=>!valid(r.geometry)))throw Error("Choose a saved flying wing study.");
  rows=d.rows;initial=rows[0];
  await Promise.all(rows.map(async r=>{r.bytes=await get(mesh(r));}));
  $("workspace").hidden=false;
  $("loading").hidden=true;
  $("report").href=path;$("report").hidden=false;
  $("subtitle").textContent=d.tested.toLocaleString("en")+" shapes · one 950 Kv pusher · 3S 2200 mAh · still-air cruise";
  viewer=wingView($("surface"));
  const thumb=wingView(document.createElement("canvas"));
  rows.forEach((r,i)=>{
    const card=element("button",""),canvas=element("canvas",""),top=element("div",""),bottom=element("div","");
    top.className=bottom.className="line";
    top.append(element("strong",r.title),element("small","0"+i));
    bottom.append(element("b",fmt(r.km)+" km"),element("span",i?"+"+gain(r):"Base"));
    bottom.lastChild.className="good";
    card.append(top,canvas,bottom);
    $("steps").append(card);
    thumb.thumbnail(r.bytes,canvas,r);
    const tr=$("rows").insertRow();
    tr.insertCell().append(element("button",r.title));
    for(const value of [chord(r),fmt(r.params[2])+"°",fmt(r.params[3])+"°",mm(r.mass),fmt(r.ld),fmt(r.power,2),
      fmt(r.km),fmt(r.equalMass),fmt(r.rough)])tr.insertCell().textContent=value;
    card.onclick=()=>{stop();select(i);};
    tr.onclick=()=>{card.click();$("timeline").scrollIntoView();};
  });
  for(const b of document.querySelectorAll("[data-view]"))b.onclick=()=>{mode=+b.dataset.view;show();};
  $("compare").onclick=()=>{stop();compare=!compare;show();};
  $("home").onclick=()=>{topView=!topView;viewer.reset(topView);show();};
  $("surface").ondblclick=()=>{topView=false;viewer.reset();show();};
  $("prev").onclick=()=>{stop();select(selected-1);};
  $("next").onclick=()=>{stop();select(selected+1);};
  $("play").onclick=()=>{
    if(timer){stop();return;}
    select(0);$("play").textContent="Pause";
    timer=setInterval(()=>{select(selected+1);if(selected===rows.length-1)stop();},2200);
  };
  if([1,2,3].includes(+query.get("mode")))mode=+query.get("mode");
  select(query.has("step")&&rows[query.get("step")]?+query.get("step"):rows.length-1);
  localStorage.setItem("dx3d-wing-study",study);
}
load().catch(e=>{$("loading").hidden=false;$("loading").textContent=e.message;});

import {structureView} from "./structure-view.js";
import {normalField} from "./tet-view.mjs";
import {heat} from "./surface-field.mjs";
import {readStl} from "./mesh.js";
import {replay,digest,displacements,wallAtLoad} from "./seat-record.mjs";
import {quadMesh,cageObj} from "./wrap.mjs";
import {cutSurface} from "./bores.mjs";
import {shadeWalls,axialView} from "./bore-inspection.mjs";

const $=id=>document.getElementById(id);
const fmt=(x,n=2)=>x.toFixed(n),num=n=>n.toLocaleString("en-US");
const pct=(x,y)=>(x>y?"+":"")+fmt(100*(x/y-1),1)+"%";
const params=new URLSearchParams(location.search);
const modes=["growth","solid","stress","section","slice"];
let mode=modes.includes(params.get("view"))?params.get("view"):"growth";
let level=params.get("solver")==="gpu"?"gpu":"refine",load=params.get("case")==="axial"?1:0;
let view,arm,report,source,pair,trial,marked,full=false,running=false,token=0;
const json=async name=>(await fetch("examples/"+name+".json")).json();
const getCheck=(i,key=level,k=load)=>pair[i].record[key].checks[k];
const change=(v)=>[fmt(v[0]),fmt(v[1]),pct(v[1],v[0])];

function table(id,head,rows){
  const node=$(id);
  node.replaceChildren();
  const header=node.createTHead().insertRow();
  for(const name of head){
    const c=document.createElement("th");c.scope="col";c.textContent=name;header.append(c);
  }
  const body=node.createTBody();
  for(const row of rows){
    const tr=body.insertRow();
    for(const text of row)tr.insertCell().textContent=text;
  }
  return body;
}

// Put the old radial peak directly below the bore, then cut through that plane.
function section(surface){
  const b=report.plan[2],p=report.hot.xyz;
  const [x,y,z]=b.center,a=p[0]-x,c=p[2]-z,r=Math.hypot(a,c);
  function rotate(q,X,Z){
    const result=q.slice();
    for(let i=0;i<q.length;i+=3){
      result[i]=X+(-c*(q[i]-X)+a*(q[i+2]-Z))/r;
      result[i+2]=Z+(-a*(q[i]-X)-c*(q[i+2]-Z))/r;
    }
    return result;
  }
  const oriented={...surface,positions:rotate(surface.positions,x,z),normals:rotate(surface.normals,0,0)};
  return {...axialView(oriented,b,arm.g),wall:wallAtLoad(oriented,b,false,p[1])};
}

async function resolve(record,i){
  const item=report.candidates[record.id],cage=replay(source,item).cage;
  const [cut,buf]=await Promise.all([cutSurface(cage,report.plan),
    fetch("examples/repair-"+(i?"after":"before")+".bin").then(r=>r.arrayBuffer())]);
  const display=record.display;
  if(await digest(cut.bytes)!==item.summary.hash||record.refine.hash!==item.summary.hash||
     record.gpu.hash!==item.summary.hash||await digest(buf)!==display.sha256||!cut.checks.every(v=>v.ok))
    throw Error("The finished part and its verification fields no longer match.");
  const mesh=readStl(cut.bytes),solid=shadeWalls(mesh,cut.faceTools);
  let offset=0;
  function floats(n){
    const v=new Float32Array(buf,offset,n);
    offset+=v.byteLength;return v;
  }
  const count=mesh.positions.length/3,m=display.vertices,n=report.common;
  const gpu=[floats(count),floats(count)],positions=floats(m*3),refine=[floats(m),floats(m)];
  const xyz=floats(n*3),values={gpu:[floats(n),floats(n)],refine:[floats(n),floats(n)]};
  const ringCount=report.rings.length*report.angles;
  const rings=[floats(ringCount),floats(ringCount)],indices=new Uint32Array(buf,offset);
  if(indices.length!==3*display.faces)throw Error("Incomplete mesh");
  const tet={positions,indices,normals:normalField(positions,indices)};
  return {record,item,cut,mesh,cage,solid,gpu,refine,xyz,values,rings,tet,section:section(solid)};
}

const growth=t=>{
  const ramp=[[.65,.80,.80],[1,.94,.69],[1,.62,.22],[.94,.21,.08]];
  const u=Math.min(2.999,Math.max(0,t*3)),k=Math.floor(u);
  return ramp[k].map((x,i)=>x+(ramp[k+1][i]-x)*(u-k));
};
const limit=()=>load?(mode==="slice"?5:22):mode==="slice"?27:22;
function key(id,left,right="",color=""){
  const el=$(id);
  el.replaceChildren(left);
  if(right){
    const bar=document.createElement("i");bar.className=color;el.append(bar,right);
  }
}
function controls(){
  for(const [id,val] of [["views",mode],["progress",mode],["cases",level],["loads",load]])
    for(const b of $(id).children)b.setAttribute("aria-pressed",b.value===String(val));
  $("part").hidden=$("inspect").hidden=mode==="slice";
  $("points").hidden=$("depth").hidden=mode!=="slice";
  $("full").hidden=mode==="section";
  $("full").textContent=full?"Bearing":"Full arm";
  $("play").textContent=running?"Ⅱ Stop replay":"▶ Replay correction";
}
function reset(){
  view.along(mode==="section"?[0,1,0]:full?[.21,1,-.18]:[-.24,1,.25]);
}
function paint(fraction=1){
  const [old,now]=pair,b=report.plan[2],dims=[55,36,55];
  const grid=full?arm.g:{dims,h:1,origin:b.center.map((v,k)=>v-dims[k]/2)};
  const scale=limit()+(mode==="slice"?"":"+")+" MPa";
  const label=level==="refine"?"P2":"H8";
  $("leftLabel").textContent="BEFORE · "+label;
  $("rightLabel").textContent="AFTER · "+label;
  key("key1","0",scale);key("key2","0",scale);
  if(mode==="slice"){slice();return;}
  view.cut(0);
  const stress=s=>({mesh:level==="refine"?s.tet:s.mesh,field:s[level][load],palette:heat,peak:limit()});
  if(mode==="growth"){
    const {cage,item}=trial;
    const points=source.points.map((p,i)=>p.map((x,k)=>x+fraction*(cage.points[i][k]-x)));
    const shape={...source,points};
    view.surface(grid,quadMesh(shape),false,displacements(source,shape),2.5,stress(old),false,shape.faces,growth);
    $("rightLabel").textContent=(trial===now?"SELECTED":"TRIAL")+" · "+item.name.toUpperCase();
    key("key2","0","2.5 mm","growth");
    $("hint").textContent=(fraction<1?"Interpolating cage · "+Math.round(fraction*100)+"%":"Cage before cutting")+
      "   /   "+num(item.summary.moved)+" points moved   /   Up to "+fmt(item.summary.travel)+" mm   /   "+fmt(item.summary.mass)+" g finished";
  }else if(mode==="stress"){
    const s=stress(now);
    view.surface(grid,s.mesh,false,s.field,limit(),stress(old));
    $("hint").textContent="Projected surface stress · Shared scale · Use Probes for direct interior values";
  }else{
    const cut=mode==="section";
    const a=cut?old.section.mesh:old.solid,b=cut?now.section.mesh:now.solid;
    const metal=tag=>tag?[.85,.89,.92]:[.16,.71,.67];
    view.surface(cut?now.section.grid:grid,b,false,b.tags,1,{mesh:a,field:a.tags,palette:metal},false,null,metal);
    if(cut)view.cut(.5);
    $("leftLabel").textContent="BEFORE";$("rightLabel").textContent="AFTER";
    for(const [i,s] of pair.entries())key("key"+(i+1),cut?"Wall "+fmt(s.section.wall)+" mm":fmt(s.item.summary.mass)+" g");
    $("hint").textContent=cut?"Section through the original radial peak · Wall thickness measured at 6.87 mm depth":
      "Recut mesh · Silver surfaces are machined · Ø24 × 7 mm seat and Ø18 pilot retained";
  }
}

function slice(e){
  if(mode!=="slice"||!pair)return;
  const {xyz,depths,layers}=pair[0],Y=depths[+$("plane").value],list=layers.get(Y);
  const canvas=$("points"),box=canvas.getBoundingClientRect(),px=Math.min(2,devicePixelRatio);
  const w=Math.round(box.width*px),h=Math.round(box.height*px);
  if(!w||!h)return;
  canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext("2d"),unit=Math.min(w/2-14*px,h-78*px)/68;
  $("mm").textContent=fmt(Y)+" mm";
  const X=(j,k)=>w*(.25+.5*k)+(xyz[j*3]-100)*2*unit;
  const Z=j=>h/2-(xyz[j*3+2]-32.5)*2*unit;
  if(e){
    let best=Infinity;
    for(const j of list){
      const d=Math.hypot(X(j,e.clientX-box.left>box.width/2?1:0)-(e.clientX-box.left)*px,Z(j)-(e.clientY-box.top)*px);
      if(d<best){best=d;marked=j;}
    }
  }
  const v=pair.map(s=>s.values[level][load]);
  for(let k=0;k<2;k++){
    for(const j of list){
      ctx.fillStyle="rgb("+heat(v[k][j]/limit()).map(x=>Math.round(x*255)).join(",")+")";
      ctx.fillRect(X(j,k)-unit/2,Z(j)-unit/2,unit+.35,unit+.35);
    }
    if(marked>=0){
      ctx.beginPath();ctx.arc(X(marked,k),Z(marked),5.4*px,0,2*Math.PI);
      ctx.strokeStyle="#102733";ctx.lineWidth=4.5*px;ctx.stroke();
      ctx.strokeStyle="white";ctx.lineWidth=2*px;ctx.stroke();
    }
  }
  const atPeak=k=>marked>=0&&Math.abs(v[k][marked]-getCheck(k).matched.seatPeak)<.00001;
  $("hint").textContent=marked<0?num(list.length)+" matched points · Hover to compare":(atPeak(0)?"Original peak":atPeak(1)?"New peak":"Probe")+
    "   /   X "+fmt(xyz[3*marked])+"   Z "+fmt(xyz[3*marked+2])+" mm   /   "+fmt(v[0][marked])+" → "+fmt(v[1][marked])+" MPa";
}

function profile(){
  const ring=pair.map(s=>s.rings[load].subarray(0,report.angles));
  const top=Math.ceil(Math.max(...ring[0],...ring[1]));
  const path=v=>Array.from(v,(s,j)=>(26+306*j/(v.length-1)).toFixed(2)+","+(88-78*s/top).toFixed(2)).join(" ");
  $("profile").innerHTML='<path fill="none" stroke="#d3dfdc" d="M26 10 V88 H332 M26 49 H332 M179 10 V88"/>'+
    '<text x="0" y="13">'+top+'</text><text x="10" y="90">0</text><text x="26" y="105">0°</text>'+
    '<text x="179" y="105" text-anchor="middle">180°</text><text x="332" y="105" text-anchor="end">359°</text>'+
    ring.map((v,k)=>'<polyline fill="none" stroke="'+(k?"#007569":"#e36a23")+'" stroke-width="1.8" points="'+path(v)+'"/>').join("");
  $("profileText").textContent="P2 · 360 points at 12.12 mm radius and 6.85 mm depth. Orange before, teal after.";
}
function numbers(){
  const a=getCheck(0),b=getCheck(1),[old,now]=pair;
  $("headline").textContent=fmt(b.matched.seatPeak);
  $("delta").textContent=pct(b.matched.seatPeak,a.matched.seatPeak);
  table("metrics",["Metric","Before","After","Change"],[
    ["Peak · MPa",...change([a.matched.seatPeak,b.matched.seatPeak])],
    ["P95 · MPa",...change([a.matched.p95,b.matched.p95])],
    ["Max travel · mm",fmt(a.move,5),fmt(b.move,5),pct(b.move,a.move)],
    ["Mass · g",...change([old.item.summary.mass,now.item.summary.mass])]
  ]);
  $("probes").textContent="At the original radial hotspot, "+fmt(a.atSource)+" → "+fmt(b.atSource)+" MPa under this load. "+
    "The new peak in the seat is at ["+b.peakPoint.map(x=>fmt(x)).join(", ")+"] mm.";
  const rows=[];
  for(const [name,cases] of [["H8 · 0.65 mm",report.holdout],["H8 · 0.5 mm",report.pair.map(s=>s.gpu)],
      ["P2 · Fine",report.pair.map(s=>s.fine)],["P2 · Refined",report.pair.map(s=>s.refine)]]){
    const [x,y]=cases.map(s=>s.checks[load]),peak=q=>q.matched?.seatPeak??q.seatPeak;
    rows.push([name,num(cases[1].cells),...change([peak(x),peak(y)]),fmt(x.move,5),fmt(y.move,5),
      fmt(x.peak)+" → "+fmt(y.peak),y.relative.toExponential(1)]);
  }
  table("grids",["Solver","After elements","Peak before","Peak after","Change","Travel before","Travel after","Arm centres","Residual"],rows);
  const rx=getCheck(0,"refine"),ry=getCheck(1,"refine");
  $("notes").textContent="Stresses in MPa · Travel in mm · The main comparison uses "+num(report.common)+
    " common probes. The 0.65 mm row uses its own paired points. Arm centres gives the maximum across all element centres, separate from the seat samples. "+
    "The maximum on 1,800 extra shoulder probes changed from "+fmt(rx.ringPeak)+" to "+fmt(ry.ringPeak)+" MPa.";
  profile();
}

function trials(){
  const rows=report.ranking.filter(t=>t.id);
  const tbody=table("trials",["Support","Mass · g","Points moved","Travel · mm","Peak A · MPa","Peak B · MPa","Decision","Inspect"],
    rows.map(t=>{
      const c=report.candidates[t.id],s=c.summary;
      return [c.name,fmt(s.mass),num(s.moved),fmt(s.travel),...t.screens.map(g=>fmt(g.seatPeak)),
        t.id===report.selected?"Selected":t.issues.length||report.attempts.some(r=>r.id===t.id)?"Rejected":"Lower rank",""];
    }));
  for(const [j,t] of rows.entries()){
    if(t.id===report.selected)tbody.rows[j].className="selected";
    const c=report.candidates[t.id],btn=document.createElement("button");
    btn.textContent="View cage";btn.onclick=()=>{
      cancel();
      trial=t.id===report.selected?pair[1]:{...replay(source,c),item:c};
      show("growth");$("workspace").scrollIntoView({block:"start"});
    };
    tbody.rows[j].cells[7].append(btn);
  }
  $("decision").textContent="The original peak was "+fmt(report.hot.distance)+" mm from the shoulder. An internal radius would enter the square-corner bearing envelope. The search grew the outside of the cage and ranked supports by the higher peak on two offset 0.8 mm voxel grids.";
  $("detail").textContent=pair[1].item.name+" selected · "+fmt(pair[1].item.summary.mass)+" / "+report.settings.budget+" g";
  $("fit").textContent="Each trial is recut and checked for closed geometry, bore clearance and "+report.settings.wall+" mm of stock around the loaded bands. Previewing a trial changes only the cage view. Verification and exports always refer to the selected part.";
  const s=pair[1].item.summary;
  $("audit").textContent="Final STL SHA-256 "+s.hash+" · "+num(s.shell.faces)+" triangles · "+s.shell.shells+" shell · "+s.shell.boundaryEdges+
    " open edges. Maximum radius error across all machined features "+fmt(Math.max(...s.bores.map(v=>v.error)),6)+" mm.";
}

function selectPeak(which=0){
  const field=pair[which].values[level][load];
  marked=field.indexOf(Math.max(...field));
  $("plane").value=pair[0].depths.indexOf(pair[0].xyz[3*marked+1]);
}
function show(m){
  mode=m;if(mode==="slice")selectPeak();
  controls();paint();if(mode!=="slice")reset();
}
function cancel(){
  token++;running=false;controls();
}
async function replayFix(){
  if(running){cancel();paint();return;}
  const id=++token;
  running=true;load=0;level="refine";full=false;trial=pair[1];numbers();show("slice");
  const hold=t=>new Promise(resolve=>setTimeout(resolve,t));
  await hold(1650);
  if(id!==token)return;
  mode="growth";controls();reset();
  let start;
  while(id===token){
    const t=await new Promise(requestAnimationFrame);
    if(id!==token)return;
    start??=t;
    const f=Math.min(1,(t-start)/3100);
    paint(f*f*(3-2*f));
    if(f===1)break;
  }
  await hold(1200);
  if(id!==token)return;
  show("section");await hold(2100);
  if(id!==token)return;
  running=false;show("stress");
}
function save(name,bytes,type){
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([bytes],{type}));a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),10000);
}
async function init(){
  view=structureView($("part"));
  let run;
  [report,arm,run]=await Promise.all(["repair","arm-cage","balance-run"].map(json));
  source=replay(arm.cage,run.steps.at(-1)).cage;
  if(report.source!==run.steps.at(-1).summary.hash||JSON.stringify(run.plan)!==JSON.stringify(report.plan))
    throw Error("Different source part or cutters");
  pair=await Promise.all(report.pair.map(resolve));trial=pair[1];
  const {xyz}=pair[0],layers=new Map();
  let d=Infinity;
  for(let i=0;i<report.common;i++){
    const y=xyz[3*i+1];
    if(!layers.has(y))layers.set(y,[]);
    layers.get(y).push(i);
    const dist=Math.hypot(...report.hot.xyz.map((x,j)=>x-xyz[3*i+j]));
    d=Math.min(d,dist);
  }
  if(d>.0001||!xyz.every((v,i)=>v===pair[1].xyz[i]))throw Error("Probe registration failed");
  const depths=[...layers.keys()].sort((a,b)=>a-b);
  Object.assign(pair[0],{layers,depths});
  $("plane").min=0;$("plane").max=depths.length-1;
  for(const id of ["views","progress","cases","loads"]){
    for(const btn of $(id).children)btn.onclick=()=>{
      cancel();trial=pair[1];
      if(id==="loads"||id==="cases"){
        if(id==="loads")load=+btn.value;else level=btn.value;
        if(mode==="slice")selectPeak();
        numbers();controls();paint();
      }else show(btn.value);
    };
  }
  $("plane").oninput=()=>{cancel();marked=-1;slice();};
  $("prior").onclick=()=>{cancel();selectPeak(0);slice();};
  $("nextPeak").onclick=()=>{cancel();selectPeak(1);slice();};
  $("points").onpointerdown=$("points").onpointermove=e=>{if(!running)slice(e);};
  new ResizeObserver(()=>slice()).observe($("stage"));
  $("play").onclick=replayFix;
  $("full").onclick=()=>{cancel();full=!full;show(mode);};
  $("reset").onclick=()=>{cancel();show(mode);};
  $("source").onclick=()=>save("before.stl",pair[0].cut.bytes,"model/stl");
  $("stl").onclick=()=>save("corrected.stl",pair[1].cut.bytes,"model/stl");
  $("obj").onclick=()=>save("corrected.obj",cageObj(pair[1].cage,report.plan),"text/plain");
  $("csv").onclick=()=>{
    const rows=["x_mm,y_mm,z_mm,radial_before_H8,radial_before_P2,radial_after_H8,radial_after_P2,axial_before_H8,axial_before_P2,axial_after_H8,axial_after_P2"];
    for(let j=0;j<report.common;j++)
      rows.push([...xyz.subarray(3*j,3*j+3),...[0,1].flatMap(k=>pair.flatMap(s=>[s.values.gpu[k][j],s.values.refine[k][j]]))].join(","));
    save("seat-check.csv",rows.join("\n"),"text/csv");
  };
  numbers();trials();show(mode);
  $("loading").hidden=true;
  for(const id of ["play","stl","obj"])$(id).disabled=false;
  if(params.has("replay"))replayFix();
}
init().catch(e=>{$("loading").hidden=false;$("loading").textContent=e.message;});

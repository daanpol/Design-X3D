import {structureView} from "./structure-view.js";
import {heat} from "./surface-field.mjs";
import {digest,replay} from "./seat-record.mjs";
import {readStl} from "./mesh.js";
import {cutSurface} from "./bores.mjs";

const $=id=>document.getElementById(id);
const fmt=(x,n=2)=>x.toFixed(n);
const num=n=>n.toLocaleString("en-US");
const pct=x=>(x>0?"+":"")+fmt(x)+"%";
const params=new URLSearchParams(location.search);
let selected=["0","1","2"].includes(params.get("part"))?Number(params.get("part")):2;
let load=params.get("case")==="axial"?1:0;
let level=selected===2&&params.get("meshLevel")!=="fine"?"local":"fine";
let mode=["arm","seat","slice"].includes(params.get("view"))?params.get("view"):"arm";
let wire=params.has("mesh"),view,report,arm,data,active,request=0,probe=-1;
const cache=new Map();
const peak=()=>load?(mode==="slice"||mode==="seat"?4:22):mode==="slice"?38:24;
const file=async name=>{
  const result=await fetch("examples/"+name);
  if(!result.ok)throw Error("Missing "+name);
  return result;
};
const json=async name=>(await file(name+".json")).json();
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
}
function normalField(p,t){
  const normals=new Float32Array(p.length);
  for(let i=0;i<t.length;i+=3){
    const a=3*t[i],b=3*t[i+1],c=3*t[i+2];
    for(let k=0;k<3;k++){
      const u=(k+1)%3,v=(k+2)%3;
      const n=(p[b+u]-p[a+u])*(p[c+v]-p[a+v])-(p[b+v]-p[a+v])*(p[c+u]-p[a+u]);
      normals[a+k]+=n;normals[b+k]+=n;normals[c+k]+=n;
    }
  }
  return normals;
}
async function prepare(i,which){
  const rec=report.parts[i];
  const display=which==="local"?rec.localDisplay:rec.display;
  const name=which==="local"?"local":i;
  const [run,buf]=await Promise.all([json(i===1?"seat-run":"balance-run"),file("compare-"+name+".bin").then(r=>r.arrayBuffer())]);
  const step=i===0?run.steps[0]:run.steps.at(-1);
  const cut=await cutSurface(replay(arm.cage,step).cage,run.plan);
  if(await digest(cut.bytes)!==rec.hash||await digest(buf)!==display.sha256||!cut.checks.every(c=>c.ok))
    throw Error("The geometry and recorded comparison no longer match.");
  const source=readStl(cut.bytes),n=source.positions.length/3,m=display.vertices;
  let offset=0;
  function take(length){
    const values=new Float32Array(buf,offset,length);offset+=values.byteLength;return values;
  }
  const gpu=[take(n),take(n)],positions=take(m*3),tet=[take(m),take(m)];
  const xyz=take(report.common*3),voxels=[take(report.common),take(report.common)],samples=[take(report.common),take(report.common)];
  const indices=new Uint32Array(buf,offset);
  if(indices.length!==3*display.faces)throw Error("Wrong surface length.");
  const normals=normalField(positions,indices);
  const triangles=Array.from({length:indices.length/3},(_,j)=>indices.subarray(3*j,3*j+3));
  const slices=new Map();
  for(let j=0;j<report.common;j++){
    const y=xyz[3*j+1];
    if(!slices.has(y))slices.set(y,[]);
    slices.get(y).push(j);
  }
  const depths=[...slices.keys()].sort((a,b)=>a-b);
  return {bytes:cut.bytes,source,gpu,tet,mesh:{positions,indices,normals},triangles,xyz,voxels,samples,slices,depths};
}

function numbers(){
  const [a,b,c]=[active.gpu,level==="local"?active.fine:active.coarse,active[level]].map(g=>g.checks[load]);
  $("mass").textContent=fmt(active.mass)+" g";
  $("headline").textContent=fmt(c.matched.p95);
  $("delta").textContent=pct(c.gapPercent.p95);
  $("force").textContent=load?"Axial force on the bearing shoulder, +Y. Both mounting pilots are fixed.":"Downward force on the lower bearing wall, −Z. Both mounting pilots are fixed.";
  table("metrics",["Metric","H8","P2","Gap"],[
    ["Seat P95 · MPa",fmt(a.matched.p95),fmt(c.matched.p95),pct(c.gapPercent.p95)],
    ["Seat peak · MPa",fmt(a.matched.seatPeak),fmt(c.matched.seatPeak),pct(c.gapPercent.seatPeak)],
    ["Max travel · mm",fmt(a.move,5),fmt(c.move,5),pct(c.gapPercent.move)],
    ["Work · N mm",fmt(a.work),fmt(c.work),pct(c.gapPercent.work)]
  ]);
  $("probes").textContent=num(report.common)+" shared points · RMS difference "+fmt(c.rmsMPa,3)+" MPa · Correlation "+fmt(c.correlation,3);
  $("detail").textContent=active.label+" · "+(load?"280 N axial":"500 N radial");
  table("grids",["Solver","Grid / target edge","Elements","P95 · MPa","Seat peak · MPa","Max travel · mm","Relative residual"],
    [active.gpu,active.coarse,active.fine,active.local].filter(Boolean).map((g,j)=>{
      const r=g.checks[load];
      return [["WebGPU · H8","NGSolve · P2","NGSolve · P2","NGSolve · P2"][j],j===3?"Seat refined":(j?g.h:g.frame.h)+" mm",num(g.cells),
        fmt(r.matched.p95,3),fmt(r.matched.seatPeak),fmt(r.move,5),r.relative.toExponential(2)];
    }));
  $("grids").tBodies[0].rows[level==="local"?3:2].className="selected";
  const change=(x,y)=>pct(100*(x/y-1));
  $("sensitivity").textContent="Refining the tetrahedral mesh changed seat P95 by "+change(c.matched.p95,b.matched.p95)+
    " and the sampled peak by "+change(c.matched.seatPeak,b.matched.seatPeak)+". These two checks do not establish mesh convergence.";
  const fixed=active[level];
  $("audit").textContent="STL SHA-256 "+active.hash+" · NGSolve "+fixed.ngsolve+" · "+num(fixed.dofs)+" degrees of freedom · Volume change "+
    change(fixed.volume,fixed.sourceVolume)+" · Integrated load area "+fmt(c.area)+" mm² · Reaction ["+c.reaction.map(x=>fmt(x,1)).join(", ")+"] N. "+
    num(report.total-report.common)+" of "+num(report.total)+" original probes fell outside at least one mesh and were excluded from every row.";
  const original=report.parts[0].fine.checks[load];
  const same=active.fine.checks[load];
  $("finding").textContent=selected?"On comparable fine meshes, seat P95 changed by "+change(same.matched.p95,original.matched.p95)+
    " and maximum travel by "+change(same.move,original.move)+" vs the original.":"Select either redesign to compare it with this original arm.";
  $("warning").hidden=!active.local;
  if(active.local){
    const r=active.local.checks[load];
    $("warning").textContent="Peak still sensitive to mesh size. Refining only the seat raises the sampled peak from "+
      fmt(same.matched.seatPeak)+" to "+fmt(r.matched.seatPeak)+" MPa.";
  }
}

function reset(){
  view.along(mode==="arm"?[.21,1,-.22]:[-.27,1,.18]);
}
function controls(){
  $("levels").hidden=selected!==2;
  document.querySelector(".panes span:last-child").textContent="NGSolve · P2"+(level==="local"?" · Refined":"");
  for(const [id,value] of [["designs",selected],["cases",load],["views",mode],["levels",level]])
    for(const b of $(id).children)b.setAttribute("aria-pressed",b.value===String(value));
  $("wire").setAttribute("aria-pressed",wire);
  const slice=mode==="slice";
  $("part").hidden=$("inspect").hidden=slice;
  $("points").hidden=$("depth").hidden=!slice;
  $("limit").textContent=peak()+(mode==="slice"?"":"+")+" MPa";
}
function draw(reframe=false){
  if(!data)return;
  controls();numbers();
  if(mode==="slice"){slice();return;}
  const grid=mode==="arm"?arm.g:{h:1,dims:[52,36,52],origin:[74,-3,6.5]};
  $("hint").textContent="Projected surface stress · Drag to orbit · Scroll to zoom";
  view.surface(grid,data.mesh,false,data.tet[load],peak(),{mesh:data.source,field:data.gpu[load]},false,wire?data.triangles:null);
  if(reframe)reset();
}
function slice(pointer){
  if(!data||mode!=="slice")return;
  const canvas=$("points"),box=canvas.getBoundingClientRect();
  const scale=Math.min(2,devicePixelRatio);
  const w=Math.round(box.width*scale),h=Math.round(box.height*scale);
  if(!w||!h)return;
  if(w!==canvas.width||h!==canvas.height){canvas.width=w;canvas.height=h;}
  const ctx=canvas.getContext("2d"),y=data.depths[+$("plane").value],list=data.slices.get(y);
  $("mm").textContent=fmt(y)+" mm";
  ctx.clearRect(0,0,w,h);
  const unit=Math.min(w/2-14*scale,h-65*scale)/68;
  const X=(j,k)=>w*(.25+.5*k)+(data.xyz[j*3]-100)*2*unit;
  const Y=j=>h/2+8*scale-(data.xyz[j*3+2]-32.5)*2*unit;
  if(pointer){
    let best=Infinity;
    for(const j of list){
      const dist=Math.hypot(X(j,pointer.clientX-box.left>box.width/2?1:0)-(pointer.clientX-box.left)*scale,
        Y(j)-(pointer.clientY-box.top)*scale);
      if(dist<best){best=dist;probe=j;}
    }
  }
  for(const k of [0,1]){
    const f=k?data.samples[load]:data.voxels[load];
    for(const j of list){
      ctx.fillStyle="rgb("+heat(f[j]/peak()).map(v=>Math.round(v*255)).join(",")+")";
      ctx.fillRect(X(j,k)-unit/2,Y(j)-unit/2,unit+.35,unit+.35);
    }
    if(probe>=0){
      ctx.beginPath();ctx.arc(X(probe,k),Y(probe),5*scale,0,Math.PI*2);
      ctx.strokeStyle="#102733";ctx.lineWidth=4*scale;ctx.stroke();
      ctx.strokeStyle="#fff";ctx.lineWidth=1.8*scale;ctx.stroke();
    }
  }
  $("hint").textContent=probe<0?num(list.length)+" matched probes · Hover or tap to inspect":pointText(probe);
}
function pointText(j){
  const a=data.voxels[load][j],b=data.samples[load][j];
  return "X "+fmt(data.xyz[3*j])+" · Z "+fmt(data.xyz[3*j+2])+" mm     H8 "+fmt(a)+" · P2 "+fmt(b)+" · Δ "+fmt(b-a)+" MPa";
}
function locate(maximum){
  mode="slice";probe=0;
  const diff=j=>maximum?data.samples[load][j]:Math.abs(data.voxels[load][j]-data.samples[load][j]);
  for(let j=1;j<report.common;j++)if(diff(j)>diff(probe))probe=j;
  $("plane").value=data.depths.indexOf(data.xyz[3*probe+1]);
  draw();
}
function save(name,bytes,type){
  const a=document.createElement("a");
  a.download=name;a.href=URL.createObjectURL(new Blob([bytes],{type}));a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),10000);
}
function selectGroup(id,fn){
  for(const button of $(id).children)button.onclick=()=>fn(button.value);
}
function busy(value){
  $("loading").hidden=!value;
  document.querySelectorAll("main button,main input").forEach(b=>b.disabled=value);
}
async function select(i,which=i===2?"local":"fine"){
  const ticket=++request;
  busy(true);$("loading").textContent="Checking finished STL and solver fields…";
  try{
    const key=i+which;
    if(!cache.has(key))cache.set(key,await prepare(i,which));
    if(request!==ticket)return;
    data=cache.get(key);level=which;active=report.parts[i];selected=i;probe=-1;
    $("plane").min=0;$("plane").max=data.depths.length-1;
    $("plane").value=data.depths.findIndex(y=>y>=4.7);
    draw(true);busy(false);
  }catch(e){fail(e);}
}
function fail(e){
  busy(true);$("loading").textContent=e.message;
  for(const b of $("designs").children)b.disabled=!report;
}
async function init(){
  busy(true);
  view=structureView($("part"));
  [arm,report]=await Promise.all([json("arm-cage"),json("compare")]);
  selectGroup("designs",i=>select(+i));
  selectGroup("levels",l=>select(selected,l));
  selectGroup("cases",i=>{load=+i;probe=-1;draw();});
  selectGroup("views",m=>{mode=m;probe=-1;draw(true);});
  $("plane").oninput=()=>{probe=-1;slice();};
  $("points").onpointermove=$("points").onpointerdown=slice;
  new ResizeObserver(()=>slice()).observe($("stage"));
  $("wire").onclick=()=>{wire=!wire;draw();};
  $("reset").onclick=reset;
  $("locate").onclick=()=>locate(false);
  $("maximum").onclick=()=>locate(true);
  $("stl").onclick=()=>save("arm-"+active.label+".stl",data.bytes,"model/stl");
  $("csv").onclick=()=>{
    const rows=["x_mm,y_mm,z_mm,radial_H8_MPa,radial_P2_MPa,axial_H8_MPa,axial_P2_MPa"];
    for(let j=0;j<report.common;j++)
      rows.push([...data.xyz.subarray(j*3,j*3+3),data.voxels[0][j],data.samples[0][j],data.voxels[1][j],data.samples[1][j]].join(","));
    save("probes-"+active.label+"-"+level+".csv",rows.join("\n"),"text/csv");
  };
  await select(selected,level);
  if(data&&params.has("peak"))locate(true);
}
init().catch(fail);

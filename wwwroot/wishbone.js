import {structureView} from "./structure-view.js";
import {normalField} from "./tet-view.mjs";
import {readStl} from "./mesh.js";
import {digest} from "./seat-record.mjs";
const $=id=>document.getElementById(id);
const assets="examples/mx5/",params=new URLSearchParams(location.search);
const fmt=(n,d=2)=>n.toFixed(d),num=n=>n.toLocaleString("en-US");
const names={front:"Front pivot",rear:"Rear pivot",ball:"Ball joint",spring:"Coilover",bar:"Anti-roll link"};
const colors={front:"#556478",rear:"#556478",ball:"#007769",spring:"#dc521d",bar:"#5856a4"};
const cases=["Stationary, evenly shared left to right.","Three times static vertical force at both front wheels.","1.0 g stop with 71% of braking on the front axle.","Right turn at 1.0 g. Left wheel is loaded.","0.60 g braking with a 0.65 g right turn.","Left turn at 0.90 g. Left wheel is unloaded.","2.5 times static force with 700 N extra link reaction."];
const grid={dims:[424,404,92],origin:[-352,-28,-46],h:1};
let report,view,pair,options,choice=1,trial,mode="loads",load=1;
const caseRow=()=>report.cases[load];
function table(id,head,rows){
  const node=$(id);node.replaceChildren();
  const header=node.createTHead().insertRow();
  for(const text of head){const th=document.createElement("th");th.textContent=text;header.append(th);}
  const body=node.createTBody();
  for(const values of rows){
    const tr=body.insertRow();
    for(const text of values)tr.insertCell().textContent=text;
  }
  return body;
}
function save(name,bytes,type){
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([bytes],{type}));a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),10000);
}
function downloadCSV(){
  const rows=["event,body,point,x_mm,y_mm,z_mm,Fx_N,Fy_N,Fz_N,resultant_N"];
  for(const c of report.cases)for(const [k,f] of Object.entries(c.forces)){
    rows.push([c.name,names[k]?"lower arm":"upright + wheel",k,...report.points[k],...f,Math.hypot(...f)].join(","));
  }
  save("mx5-loads.csv",rows.join("\n"),"text/csv");
}
// Separate the cylindrical wall normals from the flat ends. Positions and
// stresses on both sides of each display seam still come from the same STL.
function shadeBores(mesh,fields){
  const {positions:p,indices:t}=mesh;
  const sources=Array.from({length:p.length/3},(_,j)=>j),copies=new Map();
  const wall=new Int8Array(sources.length).fill(-1);
  const axes=Object.entries(report.ports).map(([key,[axis,r]],k)=>{
    const b=report.points[key],u=(axis+1)%3,v=(axis+2)%3;
    for(let i=0;i<wall.length;i++){
      const d=Math.hypot(p[3*i+u]-b[u],p[3*i+v]-b[v]);
      if(Math.abs(d-r)<.008&&Math.abs(p[3*i+axis]-b[axis])<40)wall[i]=k;
    }
    return {u,v,b};
  });
  for(let i=0;i<t.length;i+=3){
    const k=wall[t[i]];
    if(k<0||wall[t[i+1]]!==k||wall[t[i+2]]!==k)continue;
    for(let j=i;j<i+3;j++){
      const v=t[j];
      if(!copies.has(v))copies.set(v,sources.push(v)-1);
      t[j]=copies.get(v);
    }
  }
  mesh.positions=Float32Array.from({length:3*sources.length},(_,i)=>p[3*sources[Math.floor(i/3)]+i%3]);
  const n=mesh.normals=normalField(mesh.positions,t);
  for(const [i,j] of copies){
    const {u,v,b}=axes[wall[i]];
    n.fill(0,3*j,3*j+3);
    for(const a of [u,v])n[3*j+a]=b[a]-p[3*i+a];
  }
  for(const key of Object.keys(fields))fields[key]=fields[key].map(f=>Float32Array.from(sources,i=>f[i]));
}
async function resolve(s,i){
  const res=await fetch(assets+"arm-"+["start","end","relief"][i]+".bin");
  const data=await res.arrayBuffer(),bytes=data.slice(0,s.bytes);
  const hash=await digest(bytes);
  if(await digest(data)!==s.sha||[s.part,s.gpu,s.p2].some(q=>q.hash!==hash))throw Error("Geometry and solver data differ");
  const mesh=readStl(bytes),n=mesh.positions.length/3;
  const fields={};
  if(n!==s.part.vertices||s.bytes+4*n*14!==data.byteLength)throw Error("Incomplete surface fields");
  let offset=0;
  for(const k of ["p2","gpu"])fields[k]=report.cases.map(()=>new Float32Array(data,s.bytes+4*n*offset++,n));
  shadeBores(mesh,fields);
  return {...s,fields,mesh,bytes};
}
function preview(r){
  const [offset,n,t]=r.preview;
  const positions=new Float32Array(options,offset,3*n);
  const indices=new Uint32Array(options,offset+12*n,3*t);
  return {positions,indices,normals:normalField(positions,indices)};
}
const line=([x,y],[a,b],col,w=2)=>'<path d="M'+x+' '+y+' L'+a+' '+b+'" stroke="'+col+'" stroke-width="'+w+'" stroke-linecap="round"/>';
const dot=([x,y],col,r=5)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+col+'" stroke="white" stroke-width="2"/>';
const label=([x,y],s,anchor="middle")=>'<text x="'+x+'" y="'+y+'" text-anchor="'+anchor+'">'+s+'</text>';
function vector(start,end,color){
  const dx=end[0]-start[0],dy=end[1]-start[1],a=Math.atan2(dy,dx);
  if(Math.hypot(dx,dy)<6)return "";
  return line(start,end,"white",6)+line(start,end,color,3.8)+
    '<path d="M2 0 L-12 -6 L-12 6 Z" fill="'+color+'" transform="translate('+end.join(" ")+') rotate('+a*180/Math.PI+')"/>';
}
function overlay(project){
  const node=$("arrows");
  const {width:w,height:h}=node.getBoundingClientRect();
  if(mode==="stress"||mode==="relief"){
    const s=pair[choice];
    const records=mode==="stress"?[s.gpu,s.p2]:[pair[1].p2,pair[2].p2];
    node.innerHTML=records.map((record,i)=>{
      const check=record.checks[load];
      const [x,y]=project(check.peakAt);
      if(x<0||x>w/2||y<0||y>h)return "";
      const anchor=[x+w*i/2,y];
      const text=[Math.max(33,Math.min(w/2-33,x-42))+w*i/2,Math.max(52,y-50)];
      return line(anchor,text,"#ad3c15",1.3)+dot(anchor,"#e84b18",4)+label(text,fmt(check.peak,1)+" MPa");
    }).join("");
    return;
  }
  if(mode!=="loads"){node.replaceChildren();return;}
  const offsets={front:[40,30],rear:[-30,31],ball:[54,-18],bar:[52,0],spring:[-48,-32]};
  const forces=caseRow().forces;
  let svg="";
  for(const [key,name] of Object.entries(names)){
    const color=colors[key],p=report.points[key],start=project(p);
    const end=project(p.map((x,j)=>x+forces[key][j]*.009));
    const off=offsets[key];
    const x=Math.max(47,Math.min(w-47,start[0]+off[0]*(w<500?.64:1)));
    const y=Math.max(48,Math.min(h-22,start[1]+off[1]));
    if(start[0]<0||start[0]>w||start[1]<0||start[1]>h)continue;
    svg+=line(start,[x,y],color,1)+vector(start,end,color)+dot(start,color)+
      label([x,y],name)+label([x,y+14],fmt(Math.hypot(...forces[key])/1000,1)+" kN");
  }
  node.innerHTML=svg;
}
function diagram(){
  const Y=key=>{const [,y,z]=report.points[key];return [47+.86*y,189-.42*z];};
  const f=caseRow().forces;
  let s='<rect x="289" y="42" width="160" height="222" rx="31" fill="#d9e3e3" stroke="#b2c4c6"/>'+
    '<rect x="299" y="79" width="140" height="148" rx="8" fill="#eff3f2" stroke="#b2c4c6"/>';
  s+=line([18,264],[473,264],"#859797")+line(Y("front"),Y("upperFront"),"#99aaa9",6);
  for(const [a,b,col,w] of [["front","ball","#00776b",9],["upper","upperFront","#70828b",6],["ball","upper","#263d48",8],["wheel","ball","#263d48",6],["tower","spring","#de591e",7],["bar","front","#00776b",9]]){
    s+=line(Y(a),Y(b),col,w);
  }
  for(const key of ["front","ball","upper","upperFront","spring","bar","tower","wheel"])s+=dot(Y(key),colors[key]||"#253942",5);
  for(const k of ["tyre","ball","spring","bar"]){
    const [x,y]=Y(k);
    s+=vector([x,y],[x+f[k][1]*.007,y-f[k][2]*.007],colors[k]||"#11678a");
  }
  $("suspension").innerHTML=s+label([219,22],"Coilover")+label([118,80],"Upper arm")+
    label([98,219],"Lower arm")+label([400,31],"Tyre")+label([400,143],"Upright")+
    label([367,281],"Road force")+label([54,23],"Inboard");
  $("balance").textContent="Schematic at fixed ride height. Blue shows the road force and the other arrows act on the lower arm. Longitudinal forces point out of this view. The wheel, brake and upright are balanced together before solving the lower arm.";
}
function metrics(){
  const s=pair[choice],c=caseRow(),f=c.forces,keys=Object.keys(names);
  $("caseNo").textContent="0"+(load+1)+" / 07";
  $("scenario").textContent=cases[load];
  $("road").textContent="Tyre  ["+f.tyre.map(v=>fmt(v/1000)).join(", ")+"] kN";
  const tb=table("forces",["Joint","Fx","Fy","Fz","Total"],keys.map(k=>[names[k],...f[k].map(v=>fmt(v/1000)),fmt(Math.hypot(...f[k])/1000)]));
  keys.forEach((key,i)=>tb.rows[i].style.setProperty("--band",colors[key]));
  table("points",["Joint","X","Y","Z"],Object.entries(report.points).map(([k,p])=>[names[k]||k,...p]));
  table("ranges",["Force · kN","Low","Central","High"],Object.entries(c.sensitivity).map(([k,v])=>[names[k],fmt(v[0]/1000),fmt(Math.hypot(...f[k])/1000),fmt(v[1]/1000)]));
  const pct=100*(1-s.part.mass/pair[0].part.mass);
  $("mass").innerHTML=fmt(s.part.mass,3)+' kg<b>'+(choice?fmt(pct,1)+'% lighter':'Starting model')+'</b>';
  const labels={p2:"NGSolve P2",gpu:"WebGPU H8"};
  table("results",["Solver","Max mm","P95 MPa","Peak MPa"],["p2","gpu"].map(k=>{
    const v=s[k].checks[load];
    return [labels[k],fmt(v.move,3),fmt(v.p95,1),fmt(v.peak,1)];
  }));
  const rows=table("all",["Road event","Ball kN","Spring kN","H8 mm","P2 mm","H8 P95","P2 P95","H8 peak","P2 peak"],
    report.cases.map((event,k)=>{
      const a=s.gpu.checks[k],b=s.p2.checks[k];
      return [event.name,...["ball","spring"].map(j=>fmt(Math.hypot(...event.forces[j])/1000)),
        fmt(a.move,3),fmt(b.move,3),...[a.p95,b.p95,a.peak,b.peak].map(v=>fmt(v,2))];
    }));
  rows.rows[load].className="active";
  $("grid").textContent=s.part.name+" · "+num(s.gpu.cells)+" H8 voxels at 2.45 mm · "+num(s.p2.cells)+" quadratic tetrahedra · independent load transfer on the same STL. Stresses in MPa.";
  $("limits").textContent="The five nominal bores were cut after shaping. Maximum sampled radial deviation on this file was "+fmt(Math.max(...Object.values(s.gauges)),4)+" mm. STL SHA-256 "+s.part.hash+".";
  diagram();
}
function render(){
  const s=pair[choice],t=trial||s;
  for(const [id,val] of [["modes",mode],["which",choice]])for(const b of $(id).children)b.setAttribute("aria-pressed",b.value===String(val));
  const solid=mesh=>({mesh,field:new Float32Array(mesh.positions.length/3),palette:()=>[.34,.73,.72],peak:1});
  let caption,tip;
  $("scale").hidden=mode!=="stress"&&mode!=="relief";
  $("download").disabled=!!trial;
  $("download").textContent=["Starting","Light","Final"][choice]+" STL ↓";
  if(mode==="relief"){
    const peak=Math.max(5,Math.ceil(Math.max(pair[1].p2.checks[load].peak,pair[2].p2.checks[load].peak)*.12)*5);
    $("scale").querySelector("span").textContent=peak+"+ MPa";
    const detail={dims:[138,156,112],origin:report.points.spring.map((v,i)=>v-[69,78,56][i]),h:1};
    view.surface(detail,pair[2].mesh,false,pair[2].fields.p2[load],peak,
      {mesh:pair[1].mesh,field:pair[1].fields.p2[load],peak});
    caption=["Light · P2","Final · P2"];
    tip="Coilover pocket · "+caseRow().name+" · Shared P2 scale. Dots mark whole-arm peaks when in view. Scroll out for the full arm.";
  }else if(mode==="stress"){
    const peak=Math.max(5,Math.ceil(Math.max(...pair.flatMap(m=>[m.gpu.checks[load].p95,m.p2.checks[load].p95]))*2/5)*5);
    $("scale").querySelector("span").textContent=peak+"+ MPa";
    view.surface(grid,s.mesh,false,s.fields.p2[load],peak,{mesh:s.mesh,field:s.fields.gpu[load],peak});
    caption=["WebGPU · H8","NGSolve · P2"];
    tip=s.part.name+" · "+caseRow().name+" · Dots mark projected element peaks. Colours saturate at "+peak+" MPa on both sides.";
  }else if(mode==="shape"){
    view.surface(grid,pair.at(-1).mesh,false,null,1,{mesh:pair[0].mesh});
    caption=[pair[0],pair.at(-1)].map(p=>p.part.name+" · "+fmt(p.part.mass,3)+" kg");
    tip="Starting concept and selected shape · Identical joint centres and cutters · Rotate to see the deeper ribs.";
  }else{
    const sh=solid(t.mesh);
    view.surface(grid,sh.mesh,false,sh.field,1,null,false,null,sh.palette);
    caption=[trial?"Screen only · "+t.part.name:t.part.name+" · "+["Start","Light","Final"][choice]];
    tip=trial?"Simplified trial preview. Results and downloads apply only to the finished models.":mode==="loads"?"Arrows show projected joint forces. The pivots show ideal hinge reactions. Drag to orbit and scroll to zoom.":"Five machined interfaces · Double-shear damper clevis · Spherical cartridge concept at the upright.";
  }
  $("caption").innerHTML=caption.map(c=>"<span>"+c+"</span>").join("");
  $("note").textContent=tip;
  metrics();
}
function ranking(){
  const lim=report.limits;
  $("rule").textContent="Minimise arm mass across ten designs. Keep displacement below "+lim.move+" mm and volume P95 below "+lim.p95+" MPa for five screening events.";
  const body=table("rank",["Inspect","kg","Max mm","P95 MPa","Screen"],report.rows.map(r=>[
    "",fmt(r.mass,3),fmt(Math.max(...r.checks.map(q=>q.move)),3),fmt(Math.max(...r.checks.map(q=>q.p95)),1),
    r.id===report.selected?"Selected":!r.id?"Start":r.eligible?"Eligible":"Over limit"]));
  report.rows.forEach((r,j)=>{
    if(r.id===report.selected)body.rows[j].className="active";
    const btn=document.createElement("button");
    btn.textContent=r.name;
    btn.onclick=()=>{
      trial=r.preview?{part:r,mesh:preview(r)}:null;
      if(!trial)choice=+(r.id===report.selected);
      mode="part";render();$("stage").closest("section").scrollIntoView({block:"start"});
    };
    body.rows[j].cells[0].append(btn);
  });
}
async function init(){
  report=await (await fetch(assets+"study.json")).json();
  pair=await Promise.all(report.pair.map(resolve));
  choice=pair.length-1;
  if(report.relief){
    const r=report.relief,k=r.trigger;
    $("refinement").hidden=false;
    $("modes").lastElementChild.hidden=false;
    $("which").lastElementChild.hidden=false;
    $("reason").textContent="The two peak locations on the light arm were "+fmt(r.distance)+" mm apart in the "+report.cases[k].name.toLowerCase()+" case. The search softened the pocket corners and tested extra support. The final design had to stay under 4 kg and cut the worst peak by at least 5% in both solvers.";
    const max=s=>fmt(Math.max(...s.checks.map(q=>q.peak)),1);
    const tb=table("trials",["Clevis","Mass · kg","H8 peak · MPa","P2 peak · MPa"],
      [["Light arm",fmt(pair[1].part.mass,3),max(pair[1].gpu),max(pair[1].p2)],...r.trials.map(t=>[t.part.name,fmt(t.part.mass,3),fmt(t.peak,1),t.p2Peak?fmt(t.p2Peak,1):"—"])]);
    tb.rows[1+r.trials.findIndex(t=>t.id===r.selected)].className="active";
    $("hot").onclick=()=>{mode="relief";trial=null;choice=2;load=k;$("cases").value=k;render();$("reset").click();$("stage").closest("section").scrollIntoView();};
  }
  if(params.get("arm")==="light")choice=1;
  if(params.get("arm")==="start")choice=0;
  options=await (await fetch(assets+"options.bin")).arrayBuffer();
  if(await digest(options)!==report.previews)throw Error("Trial data mismatch");
  view=structureView($("model"),null,overlay);
  if(["loads","part","shape","stress"].includes(params.get("view")))mode=params.get("view");
  if(report.relief&&params.get("view")==="relief")mode="relief";
  if(params.has("case")&&report.cases[params.get("case")])load=+params.get("case");
  for(const [k,c] of report.cases.entries())$("cases").add(new Option(c.name,k));
  $("cases").value=load;
  $("cases").onchange=()=>{load=+$("cases").value;trial=null;render();};
  for(const id of ["modes","which"])for(const btn of $(id).children)btn.onclick=()=>{
    if(id==="modes"){
      mode=btn.value;
      if(["shape","relief"].includes(mode))choice=pair.length-1;
    }else{choice=+btn.value;if(["shape","relief"].includes(mode))mode="part";}
    trial=null;render();
  };
  $("reset").onclick=()=>view.along([-.32,1,-.77]);
  $("plan").onclick=()=>view.along([0,1,-.99999]);
  $("model").ondblclick=$("reset").onclick;
  $("csv").onclick=downloadCSV;
  $("download").onclick=()=>save("MX5-"+pair[choice].part.name+"-concept.stl",pair[choice].bytes,"model/stl");
  ranking();render();$("reset").click();$("busy").hidden=true;
}
init().catch(e=>{$("busy").hidden=false;$("busy").textContent=e.message;console.error(e);});

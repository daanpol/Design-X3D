import {structureView} from "./structure-view.js";
import {heat,ply} from "./surface-field.mjs";
import {readStl} from "./mesh.js";
import {quadMesh,cageObj} from "./wrap.mjs";
import {machine} from "./machining.mjs";
import {cutSurface,borePlan} from "./bores.mjs";
import {axialView,shadeWalls} from "./bore-inspection.mjs";
import {replay,displacements,digest,wallAtLoad} from "./seat-record.mjs";

const $=id=>document.getElementById(id);
const fmt=(x,n=2)=>x.toFixed(n);
const pct=(x,y)=>(x>y?"+":"")+fmt(100*(x/y-1),1)+"%";
const params=new URL(location.href).searchParams;
const balance=params.get("balance")==="1",stem=balance?"balance":"seat";
let pins=[],lockKey,transfer=null;
let proofWorker,recordedProof;
const proofs=new Map();
const modes=[...document.querySelectorAll("[data-mode]")];
let mode=modes.find(b=>b.dataset.mode===params.get("view")&&(balance||b.dataset.mode!=="pins"))?.dataset.mode||(balance?"growth":"drive");
let start,g,plan,steps=[],log=[],worker,view,index=0,full=balance&&["pins","growth"].includes(mode),live=false,up=false,playing=false,serial=0;
const cap=()=>.85*start.pitch;
const peak=()=>Math.ceil(steps[0].summary.grids[0].seatPeak/5)*5;
function status(msg,warn=false){
  $("feedback").textContent=msg;$("feedback").classList.toggle("warn",warn);
}
function warn(e){status(e.message||String(e),true);$("loading").hidden=true;}
function download(name,data,type){
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([data],{type}));a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),10000);
}
function growth(v){
  const ramp=balance?[[.09,.29,.66],[.22,.62,.86],[.79,.85,.86],[.96,.61,.29],[.87,.24,.075]]:
    [[.74,.82,.82],[.32,.78,.74],[.98,.77,.27],[1,.44,.16],[.84,.18,.07]];
  const u=Math.max(0,Math.min(3.9999,balance?2+v*2:v*4)),k=Math.floor(u);
  return ramp[k].map((x,i)=>x+(ramp[k+1][i]-x)*(u-k));
}
function field(quad,reference){
  const p=reference.positions,n=reference.normals,q=quad.positions;
  const values=new Float32Array(p.length/3);
  for(let i=0;i<p.length;i+=3){
    const x=q[i]-p[i],y=q[i+1]-p[i+1],z=q[i+2]-p[i+2];
    values[i/3]=balance?x*n[i]+y*n[i+1]+z*n[i+2]:Math.hypot(x,y,z);
  }
  return values;
}
function pendingLocks(){
  return balance&&JSON.stringify(pins)!==JSON.stringify(transfer?.pins||[]);
}
function showPins(){
  $("pinCount").textContent=pins.length+" / 80 patches · 5 mm radius";
  $("clearPins").disabled=$("popPin").disabled=!!worker||!pins.length;
  view.brushMode({
    marks:pins.map(pin=>({p:pin.center,r:pin.radius,color:[.35,.2,.96]})),
    begin(){},
    dab:worker?null:center=>{
      if(pins.length>=80||pins.some(p=>Math.hypot(...center.map((x,k)=>x-p.center[k]))<2))return;
      editPins([...pins,{center,radius:5}]);
    }
  });
}
function editPins(next){
  if(worker)return;
  try{
    localStorage.setItem(lockKey,JSON.stringify(next));pins=next;
    status(pendingLocks()?"Lock changes stored locally. Run again to check the new constraints.":"Locks match the current study.");
    showPins();updateButtons();
  }catch(e){warn(e);}
}
function updateButtons(){
  const blocked=!steps.length||playing||pendingLocks()||mode==="pins";
  $("stop").disabled=!worker&&!proofWorker;
  $("run").disabled=$("inputs").disabled=!!worker||playing||!!proofWorker;
  $("play").disabled=!!worker||steps.length<2||mode==="pins"||!!proofWorker;
  $("verify").disabled=blocked||!!worker||!!proofWorker||!index||!steps[index]?.mesh;
  $("pinBar").hidden=mode!=="pins";
  $("pinsMode").textContent="Lock patches"+(pins.length?" ("+pins.length+")":"");
  $("account").hidden=!balance||!steps.length||mode==="pins";
  $("stl").disabled=$("ply").disabled=blocked||!steps[index]?.mesh;
  $("json").disabled=$("obj").disabled=blocked;
  for(const btn of modes){
    btn.setAttribute("aria-pressed",btn.dataset.mode===mode);
    btn.disabled=!steps.length||(btn.dataset.mode==="pins"&&(!!worker||!!proofWorker));
  }
  $("focus").setAttribute("aria-pressed",!full);
  $("whole").setAttribute("aria-pressed",full);
  $("whole").disabled=mode==="section";
  $("saved").textContent=worker?"WebGPU · Solving":live?"WebGPU · Local run":"WebGPU · Recorded run";
  $("play").textContent=playing?"■ Pause":"▶ Replay";
}
function reset(){
  if(!view||!plan)return;
  const s=plan[2].feature.side==="high"?-1:1;
  view.along(mode==="section"?[0,1,0]:full?[.19,s,-.15]:[-.27,s,.18]);
}
function band(label,limit,unit,type=""){
  const el=document.createElement("span");
  el.className=type;
  el.append(type==="signed"?label:label+"  0",document.createElement("i"),limit+" "+unit);
  return el;
}
function draw(interpolation=null){
  if(!steps.length)return;
  const s=steps[index],base=steps[0],source=interpolation?s:steps[Math.max(0,index-1)];
  const b=plan[2],pair=mode!=="growth"&&mode!=="pins";
  view.brushMode(null);
  let grid=g;
  if(!full){
    const dims=[54,36,55];
    grid={h:1,dims,origin:b.center.map((v,k)=>v-dims[k]/2)};
  }
  let left="",right="",bars=[];
  const heatBar=()=>band("Stress",peak(),"MPa");
  const motionBar=()=>balance?band("Trim −"+fmt(cap())+" mm","+"+fmt(cap()),"mm · Add","signed"):
    band("Travel",fmt(cap()),"mm","motion");
  const step=index?"PASS "+index:"ORIGINAL";
  view.cut(mode==="section" ? .5 : 0);
  if(mode==="pins"){
    if(!base.mesh)return;
    view.surface(grid,base.mesh,false);
    showPins();
    right="ORIGINAL · LOCK PATCHES";
    $("caption").textContent="Paint on the original arm to freeze a patch · Shift-drag to rotate · Purple patches stay locked on future runs";
  }else if(mode==="drive"||mode==="growth"){
    const reference=pair?{mesh:source.mesh,field:source.stress,peak:peak(),palette:heat}:null;
    if(pair&&!source.mesh)return;
    let quad=s.quad,travel=s.travel;
    if(interpolation){
      const after=steps[index+1].quad,t=interpolation.t;
      const positions=quad.positions.map((x,k)=>x+t*(after.positions[k]-x));
      const normals=quad.normals.map((x,k)=>x+t*(after.normals[k]-x));
      quad={positions,normals,indices:quad.indices};
      travel=field(quad,base.quad);
    }
    view.surface(grid,quad,false,travel,cap(),reference,false,s.cage.faces,growth);
    left=(source.summary.i?"PASS "+source.summary.i:"ORIGINAL")+" · STRESS";
    right=interpolation?"MOVING TO PASS "+(index+1):step+(balance?" · CAGE MOVEMENT":" · CAGE GROWTH");
    bars=pair?[heatBar(),motionBar()]:[motionBar()];
    $("caption").textContent=interpolation?"Interpolating control points · Measurements stay at the last solved pass":
      "Control cage before cutting · "+s.moved.toLocaleString("en-US")+" points moved · Maximum travel "+fmt(s.max,3)+" mm from original";
  }else{
    if(!base.mesh||!s.mesh)return;
    const stress=mode==="stress",section=mode==="section";
    const machined=row=>row.solid??=shadeWalls(row.mesh,row.faceTools);
    const original=section?axialView(machined(base),b,g):{mesh:stress?base.mesh:machined(base)};
    const current=section?axialView(machined(s),b,g):{grid,mesh:stress?s.mesh:machined(s)};
    const teal=[.14,.68,.67],metal=[.76,.83,.88];
    view.surface(current.grid,current.mesh,false,stress?s.stress:current.mesh.tags,stress?peak():1,
      {mesh:original.mesh,field:stress?base.stress:original.mesh.tags,same:true},false,null,stress?heat:tag=>tag?metal:teal);
    left="ORIGINAL";right=step;
    if(stress)bars=[heatBar(),heatBar()];
    if(section){
      for(const row of [base,s]){
        const label=document.createElement("span");
        label.textContent=(up?"Upper":"Lower")+" wall · "+(row.wall==null?"—":fmt(row.wall)+" mm");
        bars.push(label);
      }
    }
    $("caption").textContent=stress?"Von Mises envelope · Same colour scale · Primary grid · Stress projected onto the finished STLs":
      section?"Orange marks sectioned material · Wall measured from the STL at half seat depth, along the radial load":
      "Finished, machined surfaces · "+s.summary.shell.faces.toLocaleString("en-US")+" triangles · "+s.summary.shell.boundaryEdges+" open edges";
  }
  $("labels").classList.toggle("single",!pair);
  $("leftLabel").hidden=!pair;$("leftLabel").textContent=left;$("rightLabel").textContent=right;
  $("bars").replaceChildren(...bars);
}
function chart(){
  const values=steps.map(s=>s.summary.grids[0].p95),max=values[0],min=Math.min(...values);
  const pts=values.map((v,i)=>[18+i*250/Math.max(1,values.length-1),22+45*(max-v)/(max-min||1)]);
  const line=pts.map(p=>p.join(",")).join(" ");
  // Coordinates and text below are numbers calculated from the verified solves.
  $("trend").innerHTML='<svg viewBox="0 0 286 94" role="img" aria-label="Seat P95 in MPa per pass">'+
    '<path d="M18 72H268 M18 46H268 M18 20H268" stroke="#e0e9e9" stroke-dasharray="3 3"/>'+
    '<polyline points="'+line+'" fill="none" stroke="#007569" stroke-width="2.3"/>'+
    pts.map(([x,y],i)=>'<g text-anchor="middle" fill="#466469" font-family="Consolas,monospace" font-size="11"><circle r="'+(i===index?5:3.5)+'" cx="'+x+'" cy="'+y+'" fill="'+(i===index?"#eb642b":"#007569")+'"/><text x="'+x+'" y="'+(y-10)+'">'+fmt(values[i],1)+'</text><text x="'+x+'" y="90">'+(i?"P"+i:"Start")+'</text></g>').join("")+'</svg>';
}
function proofKey(){
  return steps[index]?.summary.hash+"-"+up+"-"+!!transfer?.reverse;
}
function showProof(){
  if(!balance||!steps.length||proofWorker)return;
  const report=proofs.get(proofKey())||(!live&&index===steps.length-1?recordedProof:null);
  $("proof").replaceChildren();$("saveProof").disabled=!report;
  $("proofStatus").textContent=report?"Fresh STL comparisons on two grids excluded from the search. Identical load and support patches within each group.":
    index?"Rebuild the original and selected STL grids and solve each load again.":"Select a reinforced pass to compare with the original.";
  if(!report)return;
  $("saveProof").onclick=()=>download("stl-verification-pass-"+index+".json",JSON.stringify(report,null,2),"application/json");
  const table=document.createElement("table"),tr=table.createTHead().insertRow();
  for(const name of ["Grid","Part","Elements","Seat P95","Seat peak","Axial peak","Radial mm","Axial mm",...(transfer?.reverse?["Reverse peak","Reverse mm"]:[])]){
    const th=document.createElement("th");th.textContent=name;tr.append(th);
  }
  const body=table.createTBody();
  for(const group of report.grids)group.forEach((v,i)=>{
    const row=body.insertRow(),[radial,axial,reverse]=v.checks;
    if(!i)row.classList.add("group");
    if(i===group.length-1)row.classList.add("current");
    for(const val of [v.frame.h+" mm",report.parts[i].label,v.cells.toLocaleString("en-US"),fmt(v.p95),fmt(v.seatPeak),
      fmt(axial.peak),fmt(radial.move,5),fmt(axial.move,5),...(reverse?[fmt(reverse.peak),fmt(reverse.move,5)]:[])]){
      row.insertCell().textContent=val;
    }
  });
  const note=document.createElement("p");
  note.textContent="Stresses in MPa. Axial peak is the highest stress anywhere in the arm under 280 N. Motion is the maximum for each load. These grids test sensitivity to sampling.";
  $("proof").append(table,note);
}
function verify(){
  if($("verify").disabled)return;
  const selected=index,key=proofKey();
  const parts=[steps[0],steps[selected]].map(({bytes,summary},i)=>({bytes,hash:summary.hash,label:i?"Pass "+selected:"Original"}));
  proofWorker=new Worker("./verify-seat.mjs",{type:"module"});
  $("proof").replaceChildren();$("saveProof").disabled=true;
  $("proofStatus").textContent="Checking STL geometry…";updateButtons();numbers();
  proofWorker.onmessage=({data})=>{
    if(data.progress)$("proofStatus").textContent=data.progress+"…";
    if(data.error)stopProof(data.error);
    if(data.report){proofs.set(key,data.report);stopProof();}
  };
  proofWorker.onerror=e=>stopProof(e.message);
  proofWorker.postMessage({parts,plan,up,reverse:transfer.reverse});
}
function stopProof(message){
  proofWorker?.terminate();proofWorker=null;
  updateButtons();numbers();
  if(message)$("proofStatus").textContent=message;
}
function numbers(){
  const a=steps[0].summary,s=steps[index].summary,b=a.grids[0],g=s.grids[0];
  const title=index?"Pass "+index:"Original";
  $("position").textContent=title+" / "+(steps.length-1)+" passes";
  $("pass").textContent=title;
  $("stress").textContent=fmt(g.p95);
  $("change").textContent=pct(g.p95,b.p95);
  $("values").replaceChildren();
  const row=(...values)=>{
    const div=document.createElement("div");
    for(const text of values){
      const el=document.createElement("span");el.textContent=text;div.append(el);
    }
    $("values").append(div);
  };
  row("Measure","Start",title);
  row("Seat peak · MPa",fmt(b.seatPeak),fmt(g.seatPeak));
  const wall=s=>s.wall==null?"—":fmt(s.wall);
  row((up?"Upper":"Lower")+" wall · mm",wall(steps[0]),wall(steps[index]));
  row("Radial case · mm",fmt(b.checks[0].move,5),fmt(g.checks[0].move,5));
  row("Axial case · mm",fmt(b.checks[1].move,5),fmt(g.checks[1].move,5));
  if(g.checks[2])row("Reverse · mm",fmt(b.checks[2].move,5),fmt(g.checks[2].move,5));
  row("Mass · g",fmt(a.mass),fmt(s.mass));
  if(balance){
    const sum=key=>steps.slice(1,index+1).reduce((v,x)=>v+x.summary.balance[key],0);
    const stock=s.inspection.stock.every(Boolean);
    row("Collars · "+transfer.wall+" mm",a.inspection.stock.every(Boolean)?"Pass":"Thin",stock?"Pass":"Thin");
    $("account").replaceChildren();
    for(const [label,value] of [["Removed",fmt(sum("removed"))+" g"],["Reallocated",fmt(sum("added"))+" g"],
      ["Net saving",fmt(a.mass-s.mass)+" g"],["Mass cap",fmt(transfer.budget)+" g"]]){
      const el=document.createElement("div"),amount=document.createElement("strong");
      el.textContent=label;amount.textContent=value;el.append(amount);$("account").append(el);
    }
  }
  chart();
  showProof();
  const table=document.createElement("table"),tr=table.createTHead().insertRow();
  for(const label of ["Grid","Elements","Case","Seat P95","Peak MPa","Max mm","Work N·mm","Relative residual"]){
    const th=document.createElement("th");th.textContent=label;tr.append(th);
  }
  const body=table.createTBody();
  for(const grid of s.grids)for(const [k,q] of grid.checks.entries()){
    const r=body.insertRow();
    for(const text of [grid.frame.name+" "+grid.frame.h+" mm",grid.cells.toLocaleString("en-US"),["Radial","Axial","Reverse"][k],fmt(q.p95),fmt(q.peak),fmt(q.move,5),fmt(q.work,3),q.relative.toExponential(2)])r.insertCell().textContent=text;
  }
  $("audit").replaceChildren(table);
  $("method").textContent=g.engine+" · "+g.points+" reference points · Envelope P95 by grid in MPa — "+s.grids.map(x=>x.frame.name+" "+fmt(x.p95)).join(", ")+". Maximum motion is over the entire arm for each load. Mass limit "+fmt(transfer?.budget??216.06)+" g. Motion limit 0.1 mm.";
  if(balance)$("method").textContent+=" Powder bed · "+s.inspection.span.map(v=>fmt(v,1)).join(" × ")+" mm. "+s.inspection.locked+" locked STL vertices. Collar checks cover the seat from 2.5 mm to the shoulder and the middle 14 mm of the pilots.";
  $("history").textContent=log.length?log.map(t=>"Pass "+t.i+" rejected — "+t.reason).join(" / "):"No rejected trials.";
  $("steps").replaceChildren();
  steps.forEach(({summary:v},j)=>{
    const btn=document.createElement("button"),strong=document.createElement("strong");
    strong.textContent=balance?fmt(v.mass)+" g":fmt(v.grids[0].p95)+" MPa";
    btn.append(j?"Pass "+j:"Original",strong);btn.setAttribute("aria-pressed",j===index);
    btn.disabled=!!proofWorker;
    btn.onclick=()=>{pause();select(j);};$("steps").append(btn);
  });
}
function prepare(item){
  item.quad=quadMesh(item.cage);
  item.travel=displacements(start,item.cage);
  item.moved=item.travel.filter(x=>x>1e-8).length;
  item.max=Math.max(...item.travel);
  if(balance)item.travel=field(item.quad,referenceQuad);
  return item;
}
async function resolveMesh(item){
  if(item.mesh)return;
  if(!item.build)item.build=(async()=>{
    if(!item.bytes){
      const [cut,res]=await Promise.all([cutSurface(item.cage,plan),fetch("examples/"+stem+"-"+item.summary.i+".bin")]);
      if(!res.ok||!cut.checks.every(c=>c.ok))throw Error("Could not verify the saved cut.");
      item.bytes=cut.bytes;item.faceTools=cut.faceTools;item.stress=new Float32Array(await res.arrayBuffer());
    }
    const mesh=readStl(item.bytes);
    if(item.stress.length*3!==mesh.positions.length||await digest(item.bytes)!==item.summary.hash||
      await digest(item.stress.buffer)!==item.summary.fieldHash){
      item.bytes=null;
      throw Error("The saved field and mesh do not match. Run a fresh study.");
    }
    item.wall=wallAtLoad(mesh,plan[2],up);
    item.mesh=mesh;
  })();
  return item.build;
}
async function select(i){
  if(!steps[i])return;
  index=i;
  const n=++serial;
  numbers();updateButtons();
  const needed=[...new Set([steps[i],steps[0],steps[Math.max(0,i-1)]])];
  $("loading").hidden=needed.every(s=>s.mesh);
  if(mode==="growth")draw();
  try{
    await Promise.all(needed.map(resolveMesh));
    if(n===serial){numbers();$("loading").hidden=true;draw();updateButtons();}
  }catch(e){if(n===serial)warn(e);}
}
let playback=0;
function pause(){
  const active=playing;
  playing=false;playback++;updateButtons();
  if(active)draw();
}
async function play(){
  if(playing){pause();return;}
  const token=++playback;
  playing=true;updateButtons();
  for(let i=0;i<steps.length;i++){
    await select(i);
    if(token!==playback)return;
    const animate=(mode==="drive"||mode==="growth")&&!matchMedia("(prefers-reduced-motion: reduce)").matches;
    if(i===steps.length-1)break;
    await new Promise(resolve=>setTimeout(resolve,animate?650:1500));
    if(token!==playback)return;
    if(animate){
      const start=performance.now();
      while(true){
        const now=await new Promise(requestAnimationFrame);
        if(token!==playback)return;
        const t=Math.min(1,(now-start)/1050);
        draw({t:t*t*(3-2*t)});
        if(t===1)break;
      }
    }
  }
  pause();
}
function describe(){
  const f=plan[2].feature;
  $("lock").textContent="Locked Ø"+f.diameter+" × "+f.depth+" mm · "+(f.side==="high"?"High":"Low")+" end";
  $("loadInfo").textContent="Separate 280 N axial load on the shoulder. Both mounting pilots fixed."+(balance?" Aluminium powder bed. Collar checks cover the loaded bands only.":"");
}
function end(msg,error=false){
  if(!steps.length)$("loading").textContent=msg;
  worker?.terminate();worker=null;updateButtons();status(msg,error);
}
function run(newPlan=plan){
  if(worker)return;
  if(balance&&(!$("budget").reportValidity()||!$("wall").reportValidity()))return;
  if(mode==="pins"){mode="growth";full=true;reset();draw();}
  const reverse=$("direction").value==="up",limit=+$("passes").value;
  const options=balance?{budget:+$("budget").value,wall:+$("wall").value,pins:structuredClone(pins),reverse:$("direction").value==="both"}:null;
  let begun=false;
  worker=new Worker("./seat-worker.mjs",{type:"module"});
  updateButtons();status("Starting the GPU study…");
  worker.onerror=e=>end(e.message,true);
  worker.onmessage=({data})=>{
    if(data.error){end(data.error+(steps.length?" Last completed results retained.":""),true);return;}
    if(data.progress)status(data.progress+"…");
    if(data.rejected)log.push(data.rejected);
    if(data.step){
      if(!begun){
        steps=[];log=[];plan=newPlan;live=true;up=reverse;transfer=options;begun=true;describe();reset();
      }
      steps.push(prepare(data.step));select(steps.length-1);
    }
    if(data.done){
      numbers();end(data.reason?"Stopped at the last accepted pass. "+data.reason:"Completed "+(steps.length-1)+" passes · 500 N toward "+(transfer?.reverse?"±Z":up?"+Z":"−Z")+" and 280 N axial · Three grids · Contacts unchanged",!!data.reason);
    }
  };
  worker.postMessage({cage:start,plan:newPlan,up:reverse,limit,transfer:options});
}
let referenceQuad;
async function init(){
  const [arm,ref]=await Promise.all(["arm-cage",stem+"-run"].map(async n=>(await fetch("examples/"+n+".json")).json()));
  start=arm.cage;g=arm.g;plan=ref.plan;log=ref.rejected;up=ref.up;
  $(balance?"balanceLink":"seatLink").setAttribute("aria-current","page");
  if(balance){
    referenceQuad=quadMesh(start);transfer=ref.transfer;
    $("verification").hidden=false;
    $("verify").onclick=verify;
    if(!params.has("cuts")){
      const report=await (await fetch("examples/balance-verification.json")).json();
      if(report.parts[0].hash===ref.steps[0].summary.hash&&report.parts.at(-1).hash===ref.steps.at(-1).summary.hash)
        recordedProof=report;
    }
    document.title="Material redistribution · Design X3D";
    document.body.classList.add("balance");
    document.querySelector("h1").textContent="Material redistribution";
    document.querySelector("[data-mode=growth]").textContent="Material";
    $("pinsMode").hidden=$("limits").hidden=false;
    $("direction").add(new Option("500 N ±Z","both"));
    $("restore").href="bearing.html?balance=1";
    $("guideLink").href=$("guideLink").href.replace("seat-study","redistribution");
    $("popPin").onclick=()=>editPins(pins.slice(0,-1));
    $("clearPins").onclick=()=>editPins([]);
  }
  view=structureView($("part"),()=>{});
  if(params.has("cuts")){
    const edits=JSON.parse(params.get("cuts"));
    if(edits?.length!==3||edits[2]?.kind!=="seat")throw Error("Select a bearing seat on bore 3.");
    plan=borePlan(arm.features,start.pitch).map((b,i)=>machine(b,edits[i]));
    live=true;log=[];
  }
  if(balance){
    lockKey="dx3d.arm.pins.v1/"+await digest(new TextEncoder().encode(JSON.stringify(plan)));
    pins=JSON.parse(localStorage.getItem(lockKey)||"[]");
  }
  if(!live)steps=ref.steps.map(s=>prepare(replay(start,s)));
  describe();reset();
  for(const btn of modes)btn.onclick=()=>{
    pause();const section=mode==="section";mode=btn.dataset.mode;
    if(mode==="section")full=false;
    if(balance&&["drive","growth","pins"].includes(mode))full=mode!=="drive";
    if(section||mode==="section")reset();
    updateButtons();select(index);
  };
  $("focus").onclick=()=>{full=false;reset();draw();updateButtons();};
  $("whole").onclick=()=>{full=true;reset();draw();updateButtons();};
  $("part").ondblclick=$("reset").onclick=reset;
  $("play").onclick=play;
  $("run").onclick=()=>run();
  $("stop").onclick=()=>proofWorker?stopProof("Independent check stopped."):end("Stopped. Completed passes are available for inspection.");
  const name=ext=>(balance?"redistribution":"bearing")+"-pass-"+index+"."+ext;
  $("stl").onclick=()=>download(name("stl"),steps[index].bytes,"model/stl");
  $("obj").onclick=()=>download(name("obj"),cageObj(steps[index].cage,plan),"text/plain");
  $("ply").onclick=()=>download(name("ply"),ply(steps[index].mesh,steps[index],"stress",peak()),"application/octet-stream");
  $("json").onclick=()=>download(name("json"),JSON.stringify({version:"0.23",selected:index,plan,up,transfer,
    steps:steps.map(s=>s.summary),rejected:log},null,2),"application/json");
  if(live){run();return;}
  status(pendingLocks()?"Stored locks are ready for a new run. Recorded results shown until you run again.":
    "Recorded WebGPU study · 500 N toward −Z and 280 N axial · Three grids checked per pass");
  const step=Number(params.get("step")??steps.length-1);
  await select(steps[step]?step:steps.length-1);
  if(balance&&params.has("verify")){
    $("verification").open=true;
    $("verification").scrollIntoView({block:"center"});
  }
  for(const row of steps)await resolveMesh(row);
}
init().catch(warn);

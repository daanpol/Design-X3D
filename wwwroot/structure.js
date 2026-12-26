import {sample,stl,regions} from "./volume.mjs";
import {structureView} from "./structure-view.js";
import {protection,recognised,armFeatures} from "./interfaces.mjs";
import {finishBody} from "./structure-finish.mjs";
import {readStl} from "./mesh.js";
import {create} from "./projects.mjs";
import {structuralSource,reviewedFeatures} from "./scan/structural-source.mjs";
import {endLocks} from "./scan/end-locks.mjs";
import {materials} from "./studio.mjs";
const $=id=>document.getElementById(id);
const put=(id,t)=>$(id).textContent=t;
const fmt=(x,n=1)=>Number(x).toFixed(n);
const num=x=>x.toLocaleString("en-US");
const count=v=>v.reduce((a,b)=>a+(b?1:0),0);
const url=new URL(location.href);
for(const id of ["fixed","loaded","direction"]){
  const el=$(id);
  ["−X","+X","−Y","+Y","−Z","+Z"].forEach((label,i)=>el.add(new Option(label,i)));
  if(id!=="direction")el.add(new Option("Brush only",-1));
}
$("loaded").value=1;$("direction").value=4;
let features=[],lockedCells,recovery=[],finished,finishing=false;
let scan=null, contactsReady=false, loadingScan=false;
function showScan(next){
  scan=next;
  $("scanSource").hidden=$("reviewScan").hidden=!scan;
  $("scanConfirmed").checked=false;
  contactsReady=false;
  $("padDepth").value=0;
  $("endPads").hidden=$("padDepth").disabled=!scan?.stock || scan.stock.holes.length>0;
  if(!scan)return;
  if(!$("endPads").hidden)$("padDepth").max=Math.max(...scan.stock.size)/2;
  $("scanReturn").href=scan.url;
  put("scanReturn","← Scan to CAD · "+scan.revision.slice(0,8));
  put("scanPart",scan.name);
  put("scanRevision",(scan.part?"Part "+scan.part+" of "+scan.parts:"Single body")+" · "+num(scan.triangles)+" CAD triangles");
  put("scanDims",scan.bounds.size.map(x=>fmt(x,2)).join(" × ")+" mm");
  put("scanVolume",fmt(scan.volume/1000,3)+" cm³ · verified STEP volume");
  put("scanNote","Review detected contacts. The scan does not establish loads or material.");
}
function reviewContacts(r){
  if(!scan)return;
  const overlap=r.zones.some(x=>(x&3)===3);
  const issue=!r.supports.length?"Pick a fixed face or paint a support using Fix.":
    !r.loads.length?"Pick a loaded face or paint a load using Load.":
    r.cases.some(c=>!c.faces.length)?"Check the empty secondary load patch.":
    overlap?"Separate the fixed and loaded regions.":"Loads and directions use scanner axes. Check the highlighted regions.";
  contactsReady=!!r.supports.length && !!r.loads.length && !overlap && r.cases.every(c=>c.faces.length);
  $("scanConfirmed").disabled=!contactsReady;
  if(!contactsReady)$("scanConfirmed").checked=false;
  put("scanPrompt",issue);
  put("scanState",!contactsReady?"Define supports and loads":$("scanConfirmed").checked?"Inputs reviewed":"Review before solving");
  const locked=features.filter(f=>f.manual).length;
  put("scanNote",locked+" CAD lock"+(locked===1?"":"s")+" · "+(features.length-locked)+
    " inferred candidates. "+(scan.lineage.some(l=>l.kind==="merge")?"Review the joined interface manually.":"Confirm material and load assumptions."));
}
const pendingReview=()=>scan && (!contactsReady||!$("scanConfirmed").checked);
const extraCases=()=>Array.from($("cases").children,row=>({
  force:+row.querySelector(".amount").value,weight:+row.querySelector(".priority").value,
  direction:+row.querySelector(".vector").value,face:+row.querySelector(".patch").value
}));
function addCase(){
  const row=document.createElement("div");
  row.innerHTML='<div class="line"><strong>Extra case</strong><select class="patch" aria-label="Loaded patch"></select><button type="button" aria-label="Remove case">×</button></div>'+
    '<div class="line"><label>Force N<input class="amount" type="number" step="any" min=".01" max="1000000" value="280" required></label>'+
    '<label>Direction<select class="vector"></select></label><label>Weight<input class="priority" type="number" min=".01" step="any" max="100" required value="1"></label></div>';
  for(const name of ["patch","vector"])row.querySelector("."+name).innerHTML=$("direction").innerHTML;
  const face=row.querySelector(".patch");
  face.add(new Option("Same patch",-1));face.value=-1;
  row.querySelector(".vector").value=[3,0,2][$("cases").children.length];
  row.querySelector("button").onclick=()=>{row.remove();caseChange();};
  $("cases").append(row);caseChange();
}
function caseChange(){
  $("scanConfirmed").checked=false;
  $("addCase").disabled=$("cases").children.length>=3;
  clear();info();redraw();
}
function syncPads(){
  features=features.filter(f=>!f.padDepth);
  if(scan && !$("endPads").hidden){
    const d=$("padDepth").valueAsNumber;
    if($("padDepth").checkValidity() && d>0){
      const pads=endLocks(scan.stock,d);
      features.push(...pads);
      put("padInfo","Both full pads require "+(100*pads[0].pairFraction).toFixed(2)+"% of the original CAD volume.");
    }else put("padInfo","Enter the full pad depth along the longest fitted edge. Zero leaves the ends unchanged.");
  }
  showFeatures();
}
function showFeatures(){
  $("featureList").replaceChildren();
  for(const f of features){
    const line=document.createElement("label"),box=document.createElement("input");
    box.type="checkbox";box.checked=f.on;box.disabled=!!f.manual;
    box.oninput=()=>{f.on=box.checked;lockedCells=protection(g,features);};
    line.title="Centre ("+f.center.map(x=>fmt(x)).join(", ")+") mm · axis ("+f.axis.map(x=>fmt(x,2)).join(", ")+")";
    line.append(box,document.createTextNode(" "+($("featureList").children.length+1)+" · "+f.name+(f.manual?" · locked":"")+(f.radius?" · Ø "+fmt(f.radius*2)+" mm":f.area?" · "+fmt(f.area,0)+" mm²":"")));
    $("featureList").append(line);
  }
  lockedCells=protection(g,features);
}
function settings(){
  const pre=$("precondition").value;
  const s={marks,material:$("material").value,engine:$("engine").value,extra:extraCases(),protected:lockedCells,
    multigrid:pre==="auto"?undefined:pre==="mg"};
  const pad=features.find(f=>f.padDepth);
  if(pad)s.endPads={depth:pad.padDepth,fraction:pad.pairFraction};
  for(const key of ["fixed","loaded","direction","force","steps","res"])s[key]=+$(key).value;
  return {...s,...materials[s.material],fraction:+$("fraction").value/100};
}
let view,g,original,result,worker,source=null,sourceName="Example arm",zones,mode="original";
let frames=[],marks=[],brush=0,timer,platform="",elapsed=0,startTime,warning="";
let compareFirst=url.searchParams.get("view")==="compare";
let demoFinish=!url.searchParams.has("id")&&url.searchParams.get("demo")==="1"?url.searchParams.get("finish"):null;
const tell=(message,error=false)=>{
  put("feedback",message);
  $("feedback").classList.toggle("alert",error);
};
function clear(){
  pause();result=original=null;frames=[];mode="original";
  finished=null;$("surfacePanel").hidden=$("finishBar").hidden=true;
  $("finishStatus").classList.remove("alert");
  put("finishStatus","Smooth the topology while keeping all retained members fully dense.");
  $("comparison").hidden=$("progress").hidden=true;
  $("frame").max=$("frame").value=1;
  $("display").value="zones";brush=0;
}
function buttons(){
  for(const b of document.querySelectorAll("[data-mark]")){
    b.setAttribute("aria-pressed",+b.dataset.mark===brush);
    b.disabled=!!worker;
  }
  for(const b of document.querySelectorAll("[data-model]")){
    b.setAttribute("aria-pressed",b.dataset.model===mode);
    b.disabled=b.dataset.model==="density"?!frames.length:b.dataset.model==="original"?!g:!result;
  }
  $("inputs").disabled=!!worker;
  $("res").disabled=!!marks.length;
  $("undo").disabled=!!worker||!marks.length;
  $("sample").disabled=$("upload").disabled=!!worker||!!marks.length;
  $("run").hidden=!!worker;$("stop").hidden=!worker;
  $("run").disabled=!g||!!pendingReview();
  $("workspace").disabled=!g||!!worker||finishing||!!pendingReview();
  if(loadingScan)$("sample").disabled=$("upload").disabled=$("inputs").disabled=true;
  $("play").disabled=!!worker;$("frame").disabled=!!worker;
  $("display").disabled=mode==="density"||mode==="surface";
  for(const option of $("display").options)if(["stress","motion"].includes(option.value))option.disabled=!original;
  $("part").style.cursor=brush?"crosshair":"grab";
  $("smooth").disabled=finishing||!!worker;
  $("verify").disabled=finishing||!!worker;
  if(finishing)$("inputs").disabled=$("upload").disabled=$("run").disabled=$("sample").disabled=true;
  if(finishing||worker?.checking){
    for(const b of document.querySelectorAll("[data-mark],[data-model],#undo,#play,#frame,.surfaceInputs input"))b.disabled=true;
  }else for(const b of document.querySelectorAll(".surfaceInputs input"))b.disabled=false;
}
function info(){
  put("percent",$("fraction").value+"%");
  if(!g)return;
  const r=regions(g,settings());zones=r.zones;
  reviewContacts(r);
  put("featureCount",features.filter(f=>f.on).length+" / "+features.length+" interface candidates protected");
  put("locked",fmt(count(zones)*100/zones.length,1)+"% locked");
  put("name",sourceName);
  put("size",num(g.xyz.length)+" cells · "+fmt(g.h,2)+" mm");
  put("subtitle",(scan?"Voxel grid · ":"")+g.dims.map(v=>fmt(v*g.h,1)).join(" × ")+" mm   /   "+r.supports.length+" fixed faces   /   "+(1+r.cases.length)+" load case"+(r.cases.length?"s":"")+(g.removed?"   /   "+g.removed+" ambiguous cells removed at import":""));
  put("tip",brush?"Click a surface to mark a "+["","fixed","loaded","","protected"][brush]+" patch. Drag to rotate. Undo marks to unlock the grid.":
    "Drag to rotate · scroll to zoom · pick a tool and click a surface. "+marks.length+" manual marks.");
}
function plot(){
  const i=+$("frame").value-1,n=frames.length;
  if(!n)return;
  const values=frames.map(v=>v.work),hi=Math.max(...values),lo=Math.min(...values);
  const x=k=>5+1090*k/Math.max(1,n-1),y=k=>85-76*(values[k]-lo)/(hi-lo||1);
  const points=values.map((v,k)=>x(k)+","+y(k)).join(" ");
  $("trend").innerHTML='<polygon points="5,91 '+points+' '+x(n-1)+',91" fill="#e1f3ed"/>'+
    '<polyline points="'+points+'" fill="none" stroke="#007b73" stroke-width="3"/><circle r="6" fill="#ec5019" cx="'+x(i)+'" cy="'+y(i)+'"/>';
  put("iteration",(i+1)+" / "+n);
  put("trendNote","Relaxed compliance   "+fmt(values[i],3)+" N·mm   ·   "+fmt(values[0],3)+" → "+fmt(values.at(-1),3)+
    " N·mm. Lower is stiffer. Preview shows cells at ≥ 50% density. Only the final solid is exported.");
}
function redraw(){
  buttons();
  $("finishBar").hidden=true;
  if(!g)return;
  const pair=mode==="pair",optimised=mode==="final"||pair;
  const r=optimised?result.final:original;
  const evolution=mode==="density",field=$("display").value;
  const f=evolution?frames[+$("frame").value-1].rho:null;
  const mask=f?Uint8Array.from(f,x=>x>=.5?1:0):r?.mask||new Uint8Array(g.xyz.length).fill(1);
  // A low uniform initial density would hide everything during the first frame.
  const uniform=f&&!f.some((x,i)=>!zones[i]&&x>=.5);
  if(uniform)mask.fill(1);
  const values=f||r?.[field];
  const peak=f?1:field==="stress"?Math.max(original?.peak,result?.final.peak||0):Math.max(original?.maxMove,result?.final.maxMove||0);
  const paintZones=!evolution&&field==="zones";
  $("pairLabels").hidden=!pair;
  view.show(g,mask,paintZones?zones:[],values,peak,optimised,pair?{mask:original.mask,field:original[field]}:null);
  if(pair)put("tip","Both models use the same scale. Drag to rotate together. The figures below describe the optimised solid.");
  $("key").hidden=!paintZones;$("scale").hidden=!values;
  if(values)put("peak",f?"100% density":field==="stress"?fmt(peak,2)+" MPa":fmt(peak,4)+" mm");
  put("mass",fmt(r?.mass??g.xyz.length*g.h**3*settings().density/1000)+" g");
  put("stiffness",r?fmt(100*original.work/r.work)+"%":"—");
  put("motion",r?fmt(r.maxMove,4)+" mm":"—");
  if(evolution){
    put("mass",fmt(original.mass*settings().fraction)+" g");
    put("stiffness","Preview");put("motion","—");
  }
  plot();
  if(uniform)put("trendNote",$("trendNote").textContent+" Showing the full initial field.");
}
function comparison(){
  const f=result.final,rows=$("results");
  $("surfacePanel").hidden=false;
  $("caseReview").replaceChildren();
  f.checks.forEach((c,i)=>{
    const base=original.checks[i],line=document.createElement("div");line.className="line";
    const dir=["−X","+X","−Y","+Y","−Z","+Z"][c.direction];
    for(const text of ["Case "+(i+1)+" · "+c.force+" N "+dir+" · "+c.faces+" faces · weight "+c.weight,
        fmt(100*base.work/c.work)+"% stiffness",fmt(c.maxMove,4)+" mm",fmt(c.peak,2)+" MPa"]){
      const el=document.createElement("span");el.textContent=text;line.append(el);
    }
    $("caseReview").append(line);
  });
  rows.replaceChildren();
  for(const [i,r] of [original,f].entries()){
    const row=rows.insertRow(),b=document.createElement("button");
    b.textContent=i?"Optimised":"Original";
    b.onclick=()=>{setModel(i?"final":"original");$("viewport").scrollIntoView({block:"center"});};
    row.insertCell().append(b);
    for(const text of [num(count(r.mask)),fmt(r.mass)+" g",fmt(r.work,3)+" N·mm",fmt(r.maxMove,5)+" mm",fmt(r.peak,2)+" MPa",r.relative.toExponential(2)])
      row.insertCell().textContent=text;
  }
  $("comparison").hidden=false;
  const weak=original.work/f.work<.25||f.maxMove>g.h*.25;
  $("verdict").classList.toggle("risk",weak);
  put("verdict",fmt(100*(1-f.mass/original.mass))+"% lighter · "+fmt(100*original.work/f.work)+
    "% stiffness by weighted compliance. Stress and displacement show maxima across cases. "+(weak?"Large flexibility change. Check constraints, increase material and refine the grid before using this shape.":"Both results use the same voxel grid. Verify the proposed part independently."));
}
function pause(){clearInterval(timer);timer=null;put("play","Replay");}
function setModel(key){
  pause();brush=0;mode=key;info();redraw();
}
function mark(i,face){
  if(!brush||!g||!g.xyz[i]||worker)return;
  const radius=+$("radius").value;
  if(!(radius>0&&Number.isFinite(radius)))return tell("Choose a positive radius.",true);
  const kind=brush;
  $("scanConfirmed").checked=false;
  marks.push({kind,face,radius,at:g.xyz[i].map((x,k)=>g.origin[k]+g.h*(x+.5))});
  clear();brush=kind;info();redraw();tell("Region locked. Generate to check this revision.");
}
function finish(){
  worker?.terminate();worker=null;buttons();
}
function failed(reason){
  finish();tell(reason,true);
}
function launch(){
  worker=new Worker("structural-worker.js",{type:"module"});
  worker.onerror=e=>failed(e.message);
  buttons();
}
function generate(){
  if(!g||worker||pendingReview())return;
  const s=settings();
  clear();info();redraw();
  warning="";platform="";startTime=performance.now();
  tell("Preparing the solid reference…");
  launch();
  worker.onmessage=({data:m})=>{
    if(m.error)return failed(m.error);
    if(m.warning)warning=m.warning;
    if(m.engine){platform=m.engine;put("device",platform);tell("Solving the reference · "+platform);}
    if(m.original){original=m.original;redraw();}
    if(m.step){
      frames.push(m);mode="density";$("progress").hidden=false;
      $("frame").max=m.step;$("frame").value=m.step;
      // Do not block a fast GPU run on rebuilding every intermediate mesh.
      if(g.xyz.length>150000)plot();
      else if(m.step===1||m.step%4===0)redraw();
      tell(m.step===s.steps?"Checking the exported topology…":"Redistributing material · "+m.step+" / "+s.steps);
    }
    if(m.result){
      elapsed=(performance.now()-startTime)/1000;
      result=m.result;original=result.original;
      finish();comparison();
      $("display").value=compareFirst?"stress":"plain";
      setModel(compareFirst?"pair":"final");compareFirst=false;
      put("device",platform+" · "+fmt(elapsed,2)+" s");
      const risk=$("verdict").classList.contains("risk");
      tell((warning?warning+" ":"")+platform+" · "+fmt(elapsed,2)+" s · "+(risk?"High flexibility. Review the solid comparison.":s.steps+" steps · "+(s.extra.length+1)*(s.steps+2)+" FEA solves."),risk);
      if(demoFinish){
        demoFinish=null;
        makeSurface().then(()=>{
          if(!finished||mode!=="surface")return;
          verify();
        });
      }
    }
  };
  worker.postMessage({s,g});
}
function accept(grid,bytes,label,detected=[]){
  const same=g&&bytes===source;
  g=grid;source=bytes;sourceName=label;
  if(!same||!bytes){
    const previous=features;
    features=scan?reviewedFeatures(scan,detected):bytes?[...(recovery.length?recovery:detected.filter(f=>f.type!=="plane")),...detected.filter(f=>f.type==="plane")]:armFeatures(g);
    if(same)features.forEach((f,i)=>f.on=previous[i]?.on??f.on);
  }
  $("scanConfirmed").checked=false;
  syncPads();
  $("pitch").value=Math.floor(100*Math.min(g.h/2,.36))/100;
  clear();finish();info();redraw();view.reset();
  $("radius").value=+fmt(g.h*3,3);
  tell(scan?"Define the load case in scanner coordinates. No loads were inferred.":"Check the dimensions and highlighted faces before solving.");
}
function load(bytes,label,localFile=false){
  if(worker||marks.length)return;
  if(!bytes)return accept(sample(+$("res").value),null,label);
  if(bytes.byteLength<84||bytes.byteLength>50000084||new DataView(bytes).getUint32(80,true)>1000000)
    return failed("Use a closed binary STL with up to 1 million triangles.");
  launch();tell("Checking scan edges and filling the grid…");
  worker.onmessage=({data:m})=>{
    if(m.error){
      if(g)$("res").value=Math.max(...g.dims);
      else if(!localFile || !scan){source=bytes;sourceName=label;}
      return failed(m.error);
    }
    if(localFile){
      if(scan){
        showScan(null);
        $("fixed").value=0;
        $("loaded").value=1;
      }
      recovery=[];
      history.replaceState(null,"","structure.html");
    }
    accept(m.grid,bytes,label,m.features);
  };
  worker.postMessage({bytes,res:+$("res").value});
}
function download(name,blob){
  const a=document.createElement("a");
  a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
function report(){
  const {dims,origin,h,xyz}=g;
  const solid=r=>({...r,mask:Array.from(r.mask),stress:Array.from(r.stress),motion:Array.from(r.motion)});
  const d={version:2,sourceName,scan,dims,origin,h,xyz,features,removed:g.removed||0,finish:finished?.summary,
    settings:{...settings(),protected:undefined},zones:Array.from(zones),platform,elapsed,
    original:solid(original),final:solid(result.final),complianceHistory:result.history};
  download("structure.json",new Blob([JSON.stringify(d)],{type:"application/json"}));
}
async function makeSurface(){
  if(finishing||worker||!result)return;
  const baseline=result,options={mode:"smooth",pitch:+$("pitch").value};
  const status=$("finishStatus");
  status.classList.remove("alert");
  pause();finishing=true;buttons();
  put("finishStatus","Sampling the implicit field in PicoGK…");
  try{
    const body=finishBody(g,zones,baseline.final,options,features);
    const response=await fetch("/structure/finish",{method:"POST",headers:{"X-Design-Run":"1","Content-Type":"application/json"},body});
    if(!response.ok)throw Error(await response.json().catch(()=>"PicoGK unavailable. Check the local server."));
    const bytes=await response.arrayBuffer();
    if(result!==baseline)return;
    const mesh=readStl(bytes);
    const summary={...options,
      volume:+response.headers.get("X-Volume-Cm3"),fragments:+response.headers.get("X-Fragments-Mm3"),
      faces:+response.headers.get("X-Faces")};
    finished={bytes,summary};pause();brush=0;mode="surface";
    $("key").hidden=$("scale").hidden=$("pairLabels").hidden=true;$("finishBar").hidden=false;
    $("display").value="plain";
    $("cut").value=0;$("cut").oninput();
    view.surface(g,mesh,false);
    const name="Smooth solid";
    put("name",name);put("finishName",name+" · "+num(summary.faces)+" triangles");
    put("size",options.pitch+" mm · PicoGK");
    put("mass",fmt(summary.volume*settings().density)+" g");put("stiffness","Unsolved");put("motion","Unsolved");
    put("finishedNote","New geometry. The FEA below applies to the voxel solid only. The cutaway does not affect the STL.");
    put("verification","");
    put("tip","Rotate to inspect · choose a load tool to return to the original grid.");
    put("finishStatus",name+" · "+fmt(summary.volume,2)+" cm³"+
      " · "+fmt(summary.fragments,3)+" mm³ of detached fragments removed. Check hole dimensions and drainage.");
    $("viewport").scrollIntoView({block:"center"});
  }catch(e){if(result===baseline){status.classList.add("alert");put("finishStatus",e.message);}}
  finally{finishing=false;buttons();if(mode==="surface")$("display").disabled=true;}
}
function verify(){
  if(!finished||worker||finishing)return;
  const s=settings(),job=finished;
  const extent=Math.max(...g.dims);
  let res=240;
  while(res>64&&g.dims.reduce((v,n)=>v*(Math.ceil(res*n/extent)+5),1)>2500000)res-=8;
  put("verification","Revoxelising the exported STL and checking all loads on a "+res+"-cell grid…");
  launch();
  worker.checking=true;buttons();
  $("display").disabled=true;
  worker.onmessage=({data:m})=>{
    finish();
    $("display").disabled=mode==="surface";
    if(m.error)return put("verification",m.error);
    const v=job.summary.verification=m.verification;
    const note=" Check mesh convergence.";
    const movement=Math.max(...v.checks.map(c=>c.maxMove));
    const work=v.checks.reduce((sum,c,i)=>sum+c.work*result.final.checks[i].weight,0)/
      result.final.checks.reduce((sum,c)=>sum+c.weight,0);
    if(mode==="surface"){
      put("motion",fmt(movement,4)+" mm");put("stiffness",fmt(100*original.work/work)+"%*");
      put("finishedNote","*Fine-grid recheck vs original coarse grid. The table below describes the two original voxel solves.");
    }
    put("verification",num(v.cells)+" cells · "+fmt(v.pitch,3)+" mm · "+
      v.checks.map((r,i)=>"Case "+(i+1)+"   "+fmt(r.maxMove,4)+" mm / "+fmt(r.peak,2)+" MPa").join("  ·  ")+
      (v.isolated?" · "+v.isolated+" isolated regrid samples omitted.":"")+note);
  };
  worker.postMessage({s,g,bytes:job.bytes,verify:true,res});
}
async function start(){
  view=structureView($("part"),mark);
  $("verify").onclick=verify;
  $("addCase").onclick=addCase;
  $("smooth").onclick=makeSurface;
  $("saveFinish").onclick=()=>download(finished.summary.mode+".stl",new Blob([finished.bytes],{type:"model/stl"}));
  $("cut").oninput=()=>{view.cut(+$("cut").value/100);put("cutLabel",$("cut").value+"%");};
  $("setup").onsubmit=e=>{e.preventDefault();generate();};
  $("fit").onclick=()=>view.reset();
  $("workspace").onclick=async()=>{
    if(pendingReview()||!$("setup").reportValidity())return;
    $("workspace").disabled=true;
    try{
      const s=settings();
      delete s.protected;
      const p=await create({g,s,features,sourceName,scan,sourceUrl:location.pathname+location.search,source});
      location.assign("studio.html?project="+p.id);
    }catch(e){tell(e.message,true);buttons();}
  };
  $("undo").onclick=()=>{$("scanConfirmed").checked=false;marks.pop();clear();info();redraw();tell("Mark removed. Generate to check the revision.");};
  $("stop").onclick=()=>{
    if(worker?.checking){
      finish();$("display").disabled=mode==="surface";
      put("verification","Recheck stopped. The saved design has not changed.");
      return;
    }
    if(g)$("res").value=Math.max(...g.dims);
    finish();clear();info();redraw();tell("Stopped. The original and protected regions are intact.");
  };
  // Switching away from a scan starts a clean input. A failed file import
  // must never detach the current grid from its revision or locked features.
  $("sample").onclick=()=>{
    if(scan || url.searchParams.has("scan"))return location.assign("structure.html");
    recovery=[];history.replaceState(null,"","structure.html");load(null,"Example arm");
  };
  $("upload").onclick=()=>$("file").click();
  $("file").onchange=async()=>{
    const file=$("file").files[0];$("file").value="";
    if(!file)return;
    if(file.size>50000084)return tell("Choose a binary STL under 50 MB.",true);
    $("run").hidden=true;
    try{load(await file.arrayBuffer(),file.name,true);}
    catch(e){failed(e.message);}
  };
  $("inputs").oninput=e=>{
    if(e.target.id==="scanConfirmed"){info();buttons();return;}
    if(e.target.id==="padDepth" && g)syncPads();
    $("scanConfirmed").checked=false;
    if(e.target.id==="res")return;
    clear();info();redraw();tell("Inputs changed. Generate to recalculate.");
  };
  $("res").onchange=()=>{if(g||source)load(source,sourceName);};
  $("display").onchange=redraw;
  document.querySelectorAll("[data-model]").forEach(b=>b.onclick=()=>setModel(b.dataset.model));
  document.querySelectorAll("[data-mark]").forEach(b=>b.onclick=()=>{
    pause();brush=+b.dataset.mark;
    if(brush||mode==="surface"){mode="original";$("display").value="zones";}
    info();redraw();
  });
  $("frame").oninput=()=>setModel("density");
  $("play").onclick=()=>{
    if(timer)return pause();
    $("frame").value=1;setModel("density");put("play","Pause");
    timer=setInterval(()=>{
      if(+$("frame").value===frames.length){pause();if(result)setModel("final");return;}
      $("frame").valueAsNumber++;redraw();
    },230);
  };
  $("export").onclick=()=>download("optimised.stl",new Blob([stl(g,result.final.mask)],{type:"model/stl"}));
  $("report").onclick=report;
  const id=url.searchParams.get("id"),kind=url.searchParams.get("geometry");
  for(const key of ["res","steps","precondition"])if(Array.from($(key).options).some(o=>o.value===url.searchParams.get(key)))$(key).value=url.searchParams.get(key);
  if(url.searchParams.get("multi")==="1"){addCase();$("fraction").value=50;}
  const force=Number(url.searchParams.get("force"));
  const keep=Number(url.searchParams.get("keep"));
  if(Number.isInteger(keep)&&keep>=20&&keep<=90)$("fraction").value=keep;
  if(id&&force>=.01&&force<=1000000)$("force").value=force;
  info();buttons();
  if(url.searchParams.has("scan")){
    loadingScan=true;
    buttons();
    try{
      const data=await structuralSource(url.searchParams);
      showScan(data.scan);
      $("fixed").value=$("loaded").value=-1;
      $("interfaces").open=true;
      load(data.bytes,data.scan.name);
    }finally{
      loadingScan=false;
      buttons();
    }
  }else if(id){
    if(!/^[a-f0-9]{32}$/.test(id))throw Error("Invalid source revision.");
    const file=kind==="cad"?"recovered.stl":kind==="field"?"field.stl":"preview.stl";
    const r=await fetch("/geometry/"+id+"/"+file);
    if(!r.ok)throw Error("Source mesh unavailable. Choose a completed geometry revision.");
    if(kind!=="field"){
      const meta=await fetch("/geometry/"+id+"/report.json");
      if(meta.ok)recovery=recognised((await meta.json()).model);
    }
    load(await r.arrayBuffer(),id.slice(0,8)+" · "+file);
  }else{
    load(null,"Example arm");
    if(url.searchParams.get("demo")==="1")generate();
  }
}
start().catch(e=>failed(e.message));

import {sample,stl,regions} from "./volume.mjs";
import {structureView} from "./structure-view.js";
const $=id=>document.getElementById(id);
const put=(id,t)=>$(id).textContent=t;
const fmt=(x,n=1)=>Number(x).toFixed(n);
const num=x=>x.toLocaleString("en-US");
const count=v=>v.reduce((a,b)=>a+(b?1:0),0);
const url=new URL(location.href);
const materials={
  al:{E:69000,nu:.33,density:2.7},
  steel:{E:200000,nu:.30,density:7.85},
  pla:{E:3200,nu:.35,density:1.24}
};
for(const id of ["fixed","loaded","direction"]){
  const el=$(id);
  ["−X","+X","−Y","+Y","−Z","+Z"].forEach((label,i)=>el.add(new Option(label,i)));
  if(id!=="direction")el.add(new Option("Brush only",-1));
}
$("loaded").value=1;$("direction").value=4;
function settings(){
  const s={marks,material:$("material").value,engine:$("engine").value};
  for(const key of ["fixed","loaded","direction","force","steps","res"])s[key]=+$(key).value;
  return {...s,...materials[s.material],fraction:+$("fraction").value/100};
}
let view,g,original,result,worker,source=null,sourceName="Example arm",zones,mode="original";
let frames=[],marks=[],brush=0,timer,platform="",elapsed=0,startTime,warning="";
let compareFirst=url.searchParams.get("view")==="compare";
const tell=(message,error=false)=>{
  put("feedback",message);
  $("feedback").classList.toggle("alert",error);
};
function clear(){
  pause();result=original=null;frames=[];mode="original";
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
  $("run").disabled=!g;
  $("play").disabled=!!worker;$("frame").disabled=!!worker;
  $("display").disabled=mode==="density";
  for(const option of $("display").options)if(["stress","motion"].includes(option.value))option.disabled=!original;
  $("part").style.cursor=brush?"crosshair":"grab";
}
function info(){
  put("percent",$("fraction").value+"%");
  if(!g)return;
  const r=regions(g,settings());zones=r.zones;
  put("locked",fmt(count(zones)*100/zones.length,1)+"% locked");
  put("name",sourceName);
  put("size",num(g.xyz.length)+" cells · "+fmt(g.h,2)+" mm");
  put("subtitle",g.dims.map(v=>fmt(v*g.h,1)).join(" × ")+" mm   /   "+r.supports.length+" fixed faces   /   "+r.loads.length+" loaded faces");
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
    "% of the original stiffness under this load. "+(weak?"Large flexibility change. Check constraints, increase material and refine the grid before using this shape.":"Both results use the same voxel grid. Verify the proposed part independently."));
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
  if(!g||worker)return;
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
      if(m.step===1||m.step%4===0)redraw();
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
      tell((warning?warning+" ":"")+platform+" · "+fmt(elapsed,2)+" s · "+(risk?"High flexibility. Review the solid comparison.":s.steps+" iterations and two solid checks."),risk);
    }
  };
  worker.postMessage({s,g});
}
function accept(grid,bytes,label){
  g=grid;source=bytes;sourceName=label;
  clear();finish();info();redraw();view.reset();
  $("radius").value=+fmt(g.h*3,3);
  tell("Check the dimensions and highlighted faces before solving.");
}
function load(bytes,label){
  if(worker||marks.length)return;
  if(!bytes)return accept(sample(+$("res").value),null,label);
  if(bytes.byteLength<84||bytes.byteLength>50000084||new DataView(bytes).getUint32(80,true)>1000000)
    return failed("Use a closed binary STL with up to 1 million triangles.");
  launch();tell("Checking scan edges and filling the grid…");
  worker.onmessage=({data:m})=>{
    if(m.error){
      if(g)$("res").value=Math.max(...g.dims);
      else {source=bytes;sourceName=label;}
      return failed(m.error);
    }
    accept(m.grid,bytes,label);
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
  const d={version:1,sourceName,dims,origin,h,xyz,settings:settings(),zones:Array.from(zones),platform,elapsed,
    original:solid(original),final:solid(result.final),complianceHistory:result.history};
  download("structure.json",new Blob([JSON.stringify(d)],{type:"application/json"}));
}
async function start(){
  view=structureView($("part"),mark);
  $("setup").onsubmit=e=>{e.preventDefault();generate();};
  $("fit").onclick=()=>view.reset();
  $("undo").onclick=()=>{marks.pop();clear();info();redraw();tell("Mark removed. Generate to check the revision.");};
  $("stop").onclick=()=>{
    if(g)$("res").value=Math.max(...g.dims);
    finish();clear();info();redraw();tell("Stopped. The original and protected regions are intact.");
  };
  $("sample").onclick=()=>{history.replaceState(null,"","structure.html");load(null,"Example arm");};
  $("upload").onclick=()=>$("file").click();
  $("file").onchange=async()=>{
    const file=$("file").files[0];$("file").value="";
    if(!file)return;
    if(file.size>50000084)return tell("Choose a binary STL under 50 MB.",true);
    history.replaceState(null,"","structure.html");
    load(await file.arrayBuffer(),file.name);
  };
  $("inputs").oninput=e=>{
    if(e.target.id==="res")return;
    clear();info();redraw();tell("Inputs changed. Generate to recalculate.");
  };
  $("res").onchange=()=>{if(g||source)load(source,sourceName);};
  $("display").onchange=redraw;
  document.querySelectorAll("[data-model]").forEach(b=>b.onclick=()=>setModel(b.dataset.model));
  document.querySelectorAll("[data-mark]").forEach(b=>b.onclick=()=>{
    pause();brush=+b.dataset.mark;
    if(brush){mode="original";$("display").value="zones";}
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
  if(id&&["16","24","32","40","48","56","64"].includes(url.searchParams.get("res")))$("res").value=url.searchParams.get("res");
  const force=Number(url.searchParams.get("force"));
  if(id&&force>=.01&&force<=1000000)$("force").value=force;
  info();buttons();
  if(id){
    if(!/^[a-f0-9]{32}$/.test(id))throw Error("Invalid source revision.");
    const file=kind==="cad"?"recovered.stl":kind==="field"?"field.stl":"preview.stl";
    const r=await fetch("/geometry/"+id+"/"+file);
    if(!r.ok)throw Error("Source mesh unavailable. Choose a completed geometry revision.");
    load(await r.arrayBuffer(),id.slice(0,8)+" · "+file);
  }else{
    load(null,"Example arm");
    if(url.searchParams.get("demo")==="1")generate();
  }
}
start().catch(e=>failed(e.message));

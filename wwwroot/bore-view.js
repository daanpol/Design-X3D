import {structureView} from "./structure-view.js";
import {readStl} from "./mesh.js";
import {borePlan,cutSurface} from "./bores.mjs";
import {quadMesh,subdivide,cageObj} from "./wrap.mjs";
import {read} from "./projects.mjs";
import {machine,types,defaults,example} from "./machining.mjs";
import {shadeWalls,sectionTrace,axialView} from "./bore-inspection.mjs";

const $=id=>document.getElementById(id);
function element(tag,text){
  const node=document.createElement(tag);node.textContent=text;return node;
}
function download(name,data,type){
  const a=element("a","");a.href=URL.createObjectURL(new Blob([data],{type}));a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),10000);
}
function profile(mesh,result,b,index){
  const {left,right,top,bottom,lines}=sectionTrace(mesh,result.faceTools,b,index+1);
  const f=b.feature,span=b.high-b.low;
  const mm=n=>+n.toFixed(3);
  const info=f?.kind==="thread"?" · P"+mm(f.pitch):f?.kind==="countersink"?" · "+f.angle+"°":f?" × "+mm(f.depth):"";
  $("profileTitle").textContent="Bore "+(index+1)+"  /  "+types[f?.kind||"plain"]+" Ø"+mm(f?.diameter??2*b.radius)+info+" mm";
  const paths=["",""];
  const pos=([x,y])=>x.toFixed(5)+" "+(top-y).toFixed(5);
  for(const {start,end,cut} of lines)paths[+cut]+="M"+pos(start)+"L"+pos(end);
  $("trace").setAttribute("viewBox",[left,0,right-left,top-bottom].join(" "));
  $("skinLine").setAttribute("d",paths[0]);$("toolLine").setAttribute("d",paths[1]);
  $("guide").setAttribute("d","M0 0V"+(top-bottom)+"M"+span+" 0V"+(top-bottom)+"M0 "+(top-b.radius)+"H"+span);
  $("span").textContent=mm(span)+" mm";
}
async function source(){
  const url=new URL(location.href),id=url.searchParams.get("project"),item=url.searchParams.get("item");
  if(!id&&!item){
    $("back").href="studio.html?optimise=1";
    return (await fetch("examples/arm-cage.json")).json();
  }
  const project=await read(id);
  const study=project?.runs?.find(r=>r.items.some(i=>i.id===item&&i.wrap&&i.checked));
  if(!study)throw Error("Select a saved subdivision wrap in this browser.");
  const {cage}=await read(item,true);
  const {g:{dims,origin,h},features}=await read(id,true);
  $("back").href="studio.html?project="+encodeURIComponent(id);
  return {cage,g:{dims,origin,h},features,name:project.name};
}
async function start(){
  const buttons=[...document.querySelectorAll("[data-mode]")];
  buttons.forEach(b=>b.disabled=true);
  const {cage,g,name,features}=await source(),base=borePlan(features,cage.pitch);
  const params=new URL(location.href).searchParams;
  const demo=!params.has("project")&&["mounts","thread"].includes(params.get("features"))?params.get("features"):null;
  const storeKey="dx3d.features.v1/"+(params.get("item")||demo||"plain");
  const history=[],future=[];
  let stored=localStorage.getItem(storeKey),edits=stored?JSON.parse(stored):demo?example(demo):base.map(b=>defaults(b));
  let index=demo==="thread"?1:0,dirty=false,busy=false,plan,result,cut,before,stl;
  let mode=params.get("view")==="cutaway"?"detail":innerWidth<740||demo?"after":"pair";
  const valid=()=>!!result?.checks.every(c=>c.ok);
  const fmt=v=>v==null?"Incomplete":v.toFixed(5)+" mm";
  const pretty=x=>Number(x.toFixed(4));
  const status=(msg,warn=false)=>{$("feedback").textContent=msg;$("feedback").classList.toggle("warn",warn);};
  $("source").textContent=name;
  $("quads").textContent=cage.faces.length.toLocaleString("en-US")+" quads · Catmull–Clark × 2 · Boolean cuts";
  document.querySelectorAll("nav a").forEach(a=>{
    if(a.id!=="back"&&new URL(a.href).searchParams.get("features")===demo)a.setAttribute("aria-current","page");
  });
  const view=structureView($("part"),()=>{});
  const raw=quadMesh(cage);
  view.surface(g,raw,false,null,1,null,false,cage.faces);
  function show(next){
    const detail=next==="detail",wasDetail=mode==="detail";
    mode=next;
    const pair=mode==="pair",wire=mode==="cage";
    if(pair||mode==="before")before??=quadMesh(subdivide(subdivide(cage)));
    const focused=detail?axialView(cut,plan[index],g):null;
    const mesh=detail?focused.mesh:wire?raw:mode==="before"?before:cut;
    for(const btn of buttons)btn.setAttribute("aria-pressed",btn.dataset.mode===mode);
    $("stat").textContent=detail?"BORE "+(index+1)+" · AXIAL CUTAWAY":wire?"CONTROL CAGE · UNCUT":mode==="before"?"LEVEL 2 · UNCUT":
      pair?"LEVEL 2  /  BOOLEAN DIFFERENCE":result.shell.faces.toLocaleString("en-US")+" TRIANGLES · CLOSED";
    $("labels").hidden=!pair;
    $("transverse").hidden=detail;
    $("axis").hidden=detail;
    if(detail||wasDetail){
      view.cut(detail ? .5 : +$("cut").value/100);
      view.along(detail?[0,1,0]:[.185,.97,-.135]);
    }
    const body=[.14,.68,.67],metal=[.76,.83,.88],active=[1,.64,.27];
    view.surface(focused?.grid||g,mesh,false,mesh.tags,1,pair?{mesh:before}:null,false,wire?cage.faces:null,
      tag=>tag===0?body:tag===index+1&&!detail?active:metal);
  }
  function controls(){
    const locked=busy||dirty;
    $("editor").disabled=busy;
    $("apply").disabled=$("revert").disabled=!dirty;
    $("solid").disabled=$("obj").disabled=locked||!valid();
    $("adapt").hidden=params.has("project")||edits[2]?.kind!=="seat"||edits.some(e=>e.kind==="thread");
    $("adapt").disabled=locked||!valid();
    $("redistribute").hidden=$("adapt").hidden;
    $("redistribute").disabled=$("adapt").disabled;
    $("undo").disabled=locked||!history.length;
    $("redo").disabled=locked||!future.length;
    $("keep").disabled=locked||!valid()||stored===JSON.stringify(edits);
    for(const b of $("bores").children)b.disabled=locked;
    $("saved").textContent=busy?"Calculating…":dirty?"Unapplied settings":!valid()?"Review required":
      stored===JSON.stringify(edits)?"Saved locally":history.length||stored?"Unsaved features":"Local geometry";
  }
  function fields(edit){
    const kind=edit.kind,plain=kind==="plain",thread=kind==="thread",cone=kind==="countersink";
    $("kind").value=kind;
    for(const [key,visible] of Object.entries({side:!plain&&!thread,diameter:!plain,depth:!plain&&!thread,angle:cone,pitch:thread})){
      $(key+"Label").hidden=!visible;
      $(key).disabled=!visible;
      $(key).value=edit[key]??"";
    }
    $("depthTitle").textContent=cone?"Mouth inset mm":"Depth mm";
    $("hint").textContent=plain?"The source centre, axis and pilot diameter stay locked.":
      thread?"Right-hand, single-start 60° profile. Outer Ø sets the major diameter. Custom geometry without a fit class.":
      cone?"Inset locates the wide end of the taper from the nominal entry plane.":
      kind==="seat"?"Depth locates the flat bearing shoulder from the nominal entry plane. Allow for the required fit.":
      "Depth locates the flat annular face from the nominal entry plane.";
  }
  function select(i){
    index=i;dirty=false;
    const b=base[index];
    $("boreId").textContent="Bore "+(index+1);
    $("pilot").textContent="Pilot Ø "+pretty(2*b.radius)+" mm";
    [...$("bores").children].forEach((btn,j)=>btn.setAttribute("aria-pressed",i===j));
    profile(stl,result,plan[i],i);
    fields(edits[i]);controls();
  }
  function align(){
    $("cut").value=0;$("cut").oninput();
    const sign=plan[index].feature?.side==="high"?-1:1;
    view.along(base[index].axis.map(x=>sign*x));
  }
  function describe(){
    const count=plan.filter(b=>b.feature).length;
    $("heading").textContent=count?"Machined interfaces":"Through-bore cuts";
    $("bores").replaceChildren();
    const table=element("table",""),head=table.createTHead().insertRow();
    for(const label of ["Feature","Samples","Max radial error","Gauge","Backing"])head.append(element("th",label));
    const body=table.createTBody();
    result.checks.forEach((c,i)=>{
      const b=plan[i],f=b.feature,op=types[f?.kind||"plain"],d=pretty(f?.diameter??2*b.radius);
      const btn=element("button",(i+1)+" · "+op);
      const caption=element("span",c.ok?"Ø "+d+" mm":"Review");
      caption.className=c.ok?"good":"issue";btn.append(caption);
      btn.title="Pilot Ø "+pretty(2*b.radius)+" · ["+b.center.map(pretty).join(", ")+"] mm";
      btn.onclick=()=>{
        select(i);
        if(mode==="detail")show("detail");
        else{show("after");align();}
      };
      $("bores").append(btn);
      const tr=body.insertRow(),details=f?.kind==="thread"?" · P"+f.pitch:
        f?.kind==="countersink"?" · "+f.angle+"°":f?" × "+f.depth:"";
      for(const text of [op+" Ø"+d+details,c.count+" / "+c.samples,fmt(c.error),c.clear?"Clear":"Blocked",f?c.supported?"Pass":"Missing":"—"])tr.insertCell().textContent=text;
      if(!c.ok)tr.className="issue";
    });
    $("audit").replaceChildren(table);
    const worst=Math.max(...result.checks.map(c=>c.error??Infinity));
    const sum=k=>result.checks.reduce((n,c)=>n+c[k],0);
    const stats=[["Boolean cuts",plan.length],["Radial samples",sum("count")+" / "+sum("samples")],
      ["Max radial error",Number.isFinite(worst)?fmt(worst):"Incomplete"],["Open edges",result.shell.boundaryEdges]];
    $("metrics").replaceChildren();
    for(const [label,value] of stats){
      const div=element("div",label);div.append(element("strong",value));$("metrics").append(div);
    }
    const fail=result.checks.findIndex(c=>!c.ok);
    if(fail<0)status("One closed shell · "+((result.original-result.volume)/1000).toFixed(3)+" cm³ removed · all gauges pass through.");
    else status("Bore "+(fail+1)+" failed. "+(!result.checks[fail].supported?"Missing supporting material around the cut.":"Check the profile and available stock.")+" Adjust it or undo. Export is disabled.",true);
  }
  async function rebuild(next,action){
    if(busy)return;
    busy=true;controls();status("Cutting the subdivision surface and checking the exported triangles…");
    try{
      const proposed=base.map((b,i)=>machine(b,next[i]));
      const output=await cutSurface(cage,proposed);
      const mesh=readStl(output.bytes),displayMesh=shadeWalls(mesh,output.faceTools);
      if(action==="apply"){history.push(edits);future.length=0;}
      if(action==="undo"){future.push(edits);history.pop();}
      if(action==="redo"){history.push(edits);future.pop();}
      edits=next;plan=proposed;result=output;cut=displayMesh;stl=mesh;
      describe();select(index);
      show(action&&mode!=="detail"?"after":mode);
      return true;
    }catch(e){
      if(!result)throw e;
      status(e.message+" Displaying the previous geometry.",true);
    }finally{busy=false;controls();}
  }
  for(const [key,value] of Object.entries(types))$("kind").add(new Option(value,key));
  $("feature").oninput=e=>{
    if(e.target.id==="kind")fields(defaults(base[index],$("kind").value));
    dirty=true;controls();status("Draft settings. Apply to rebuild or revert before changing bore.");
  };
  $("feature").onsubmit=e=>{
    e.preventDefault();
    const next=structuredClone(edits);
    next[index]={kind:$("kind").value,side:$("side").value};
    for(const k of ["diameter","depth","angle","pitch"])if(!$(k).disabled)next[index][k]=+$(k).value;
    rebuild(next,"apply");
  };
  $("revert").onclick=()=>{describe();select(index);};
  $("undo").onclick=()=>rebuild(history.at(-1),"undo");
  $("redo").onclick=()=>rebuild(future.at(-1),"redo");
  $("keep").onclick=()=>{
    try{
      if(stored!==localStorage.getItem(storeKey))throw Error("Features changed in another tab. Reload before saving.");
      const text=JSON.stringify(edits);
      localStorage.setItem(storeKey,text);stored=text;controls();
      status("Features saved to this revision in this browser. Original geometry and FEA unchanged.");
    }catch(e){status(e.message,true);}
  };
  await rebuild(edits);
  for(const btn of buttons){btn.disabled=false;btn.onclick=()=>show(btn.dataset.mode);}
  $("axis").disabled=$("fit").disabled=$("cut").disabled=false;
  $("solid").onclick=()=>download("design-x3d-bored.stl",result.bytes,"model/stl");
  $("obj").onclick=()=>download("design-x3d-cage.obj",cageObj(cage,plan),"text/plain");
  $("adapt").onclick=()=>window.open("bearing.html?"+new URLSearchParams({cuts:JSON.stringify(edits)}),"_blank","noopener");
  $("redistribute").onclick=()=>window.open("bearing.html?"+new URLSearchParams({balance:"1",cuts:JSON.stringify(edits)}),"_blank","noopener");
  $("axis").onclick=align;
  $("cut").oninput=()=>{view.cut(+$("cut").value/100);$("pct").textContent=$("cut").value+"%";};
  function reset(){
    if(mode==="detail"){view.along([0,1,0]);return;}
    $("cut").value=0;$("cut").oninput();
    if(plan.every(b=>Math.abs(b.axis[1])>.999))view.along([.185,.97,-.135]);
    else view.reset();
  }
  $("fit").onclick=reset;
  $("part").ondblclick=reset;
  reset();
}
start().catch(e=>{$("feedback").textContent=e.message;$("feedback").classList.add("warn");});

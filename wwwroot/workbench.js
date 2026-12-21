import {brushes} from "./sculpt.mjs";
import {redistribute,rebuild} from "./sculpt-runner.mjs";
import {trial} from "./study-runner.mjs";
import {fitWrap,quadMesh,cageObj} from "./wrap.mjs";
import {readStl} from "./mesh.js";
import {interfaceIssues} from "./studio.mjs";
import {borePlan} from "./bores.mjs";

const $=id=>document.getElementById(id);
const fmt=(n,d=1)=>n.toFixed(d);
function text(id,t){$(id).textContent=t;}
const show=(id,on)=>$(id).hidden=!on;

export function workbench(mode,ctx,{view,save,close,log,download}){
  const {m,row,mesh,raw,run}=ctx;
  const sculpt=mode==="sculpt",strokes=[],redo=[];
  const maxDots=96;
  let tool=brushes[0],stroke,timer,job,coarse,solid,wrapped,frame,closed=false,saving=false;
  const ring=$("pointerRing");
  const numberOfDabs=()=>strokes.reduce((n,s)=>n+s.points.length,0);

  function cancel(){
    clearTimeout(timer);
    job?.abort();job=null;
  }
  function stop(){
    cancel();closed=true;
    view.brushMode(null);
    ring.hidden=true;
    show("workbench",false);show("benchStats",false);show("metrics",true);
  }
  function metrics(before,after,heading){
    const box=$("benchStats");box.replaceChildren();
    const label=document.createElement("strong");label.textContent=heading;box.append(label);
    for(const [key,name,unit,digits] of [["mass","Mass","g",1],["move","Motion","mm",4],["peak","Stress","MPa",1]]){
      const el=document.createElement("span");
      el.textContent=name+" "+fmt(before[key],digits)+(after?" → "+fmt(after[key],digits):"")+" "+unit;
      box.append(el);
    }
    const a=before.verification?.surface,b=after?.verification?.surface;
    if(a&&b){
      const el=document.createElement("span");
      el.textContent="Normal turning "+fmt(100*(b.turn/a.turn-1))+"%";box.append(el);
    }
  }
  function refresh(){
    const working=!!job||saving;
    $("evaluate").disabled=!strokes.length||working||!!solid;
    $("verify").disabled=working||!!solid||(sculpt?!strokes.length:!wrapped);
    $("obj").disabled=!wrapped;
    $("commitEdit").disabled=!solid||working||interfaceIssues(solid.item).length>0;
    $("undo").disabled=!strokes.length||saving;
    $("redo").disabled=!redo.length||saving;
    $("dismiss").disabled=saving;
    $("fitCage").disabled=working;
    $("display").disabled=saving;
    text("commitEdit",sculpt?"Keep edit":"Keep wrap");
    text("verify",working?"Calculating…":"Verify solid");
    for(const o of $("display").options){
      o.disabled=o.value==="final"?!solid:o.value==="voxel"?!coarse:o.value==="surface"?!wrapped:false;
    }
  }
  function brushMarks(){
    const marks=[];
    for(const s of strokes){
      const tint=brushes.find(b=>b[0]===s.type)[2];
      const color=[1,3,5].map(i=>parseInt(tint.slice(i,i+2),16)/255);
      for(const p of s.points)marks.push({p,r:s.radius,color});
    }
    return marks;
  }
  function ink(){
    const active=tool&&$("display").value==="paint"&&!saving;
    ring.hidden=true;
    view.brushMode({
      marks:brushMarks(),
      hover(e,scale){
        if(!active||!e){ring.hidden=true;return;}
        const r=$("part").getBoundingClientRect();
        // sc is a diameter in device pixels. In NDC the screen spans two units.
        const size=+$("dabSize").value*scale;
        ring.hidden=false;
        Object.assign(ring.style,{width:size+"px",height:size+"px",color:tool[2],left:e.clientX-r.left+"px",top:e.clientY-r.top+"px"});
      },
      begin(){
        stroke=$("dabSize").reportValidity()?{type:tool[0],radius:+$("dabSize").value,points:[]}:null;
      },
      dab:active?p=>{
        if(!stroke)return;
        if(numberOfDabs()>=maxDots){log("96 brush samples used. Verify the edit or undo a stroke.",true);return;}
        const last=stroke.points.at(-1);
        if(last&&Math.hypot(...p.map((v,k)=>v-last[k]))<stroke.radius*.33)return;
        if(!last){strokes.push(stroke);redo.length=0;invalidate();}
        stroke.points.push(p);
        ink();
      }:null,
      end(){
        if(stroke?.points.length)changed();
        stroke=null;
      }
    });
  }
  function display(type){
    $("display").value=type;
    ring.hidden=true;view.brushMode(null);
    show("labels",type==="final"||type==="voxel");
    const labels=$("labels").children;
    labels[0].textContent="PARENT";labels[1].textContent="PROPOSAL";
    if(type==="paint"){
      view.surface(m.g,mesh,false);ink();
      text("stat","PAINT   /   "+strokes.length+" strokes");
    }else if(type==="voxel"){
      view.show(m.g,coarse.coarse.payload.final.mask,[],null,1,true,{mask:raw.final.mask});
      text("stat","VOXEL PREVIEW");
    }else if(type==="final"){
      view.surface(m.g,frame,false,null,1,{mesh,same:true});
      text("stat","RECHECKED SOLID · CLOSED");
    }else if(wrapped){
      const cage=type==="cage",q=cage?wrapped.cage:wrapped.surface;
      view.surface(m.g,quadMesh(q),false,null,1,null,false,cage?q.faces:null);
      text("stat",cage?"CONTROL CAGE · CLOSED":"CATMULL–CLARK   /   LEVEL 2");
    }else{
      view.surface(m.g,mesh,false);text("stat","PARENT");
    }
    refresh();
  }
  function invalidate(){
    cancel();coarse=solid=frame=null;
    metrics(row,null,"Parent solid");refresh();
  }
  function changed(){
    invalidate();display("paint");
    if(!strokes.length){log("No pending strokes. The original solid is unchanged.");return;}
    log(strokes.length+" strokes · "+numberOfDabs()+" / "+maxDots+" samples · preview changes before saving.");
    if($("live").checked)timer=setTimeout(()=>calculate(false),650);
  }
  function choose(b){
    tool=b;
    for(const btn of $("brushes").children)btn.setAttribute("aria-pressed",btn.dataset.brush===(b?.[0]||"orbit"));
    text("guide",(b?.[3]||"Drag to turn the model.")+"   Shift-drag or right-drag to orbit. Scroll to zoom.");
    display("paint");
  }
  function fit(automatic=false){
    invalidate();wrapped=null;
    try{
      const opt={resolution:+$("cageRes").value,passes:+$("relax").value,offset:+$("offset").value};
      for(const id of ["cageRes","relax","offset"])if(!$(id).reportValidity())return;
      wrapped=fitWrap(mesh,opt,automatic);
      $("relax").value=wrapped.opt.passes;
      $("offset").value=wrapped.opt.offset;
      text("cageCount",wrapped.cage.faces.length.toLocaleString("en-US")+" quads");
      display("cage");
      log((wrapped.opt!==opt?"Reduced relaxation and outset to avoid a fold. ":"")+"Verify solid restores the interfaces and checks the final shape.");
    }catch(e){log(e.message,true);display("cage");}
  }
  async function calculate(finish){
    cancel();
    const signal=(job=new AbortController()).signal;
    const progress=t=>{if(!signal.aborted)log(t);};
    refresh();
    try{
      if(sculpt){
        if(!coarse){
          const result=await redistribute(ctx,structuredClone(strokes),signal,progress);
          signal.throwIfAborted();coarse=result;
        }
        const {item}=coarse.coarse;
        const {added,removed}=item.change;
        metrics(run.items.find(i=>i.id===row.parent),item,"Voxel FEA");
        progress(added+" cells added · "+removed+" removed · fixed material budget. Verify solid to see the finished mass and stress.");
        if(!finish)return;
        const result=await rebuild(ctx,coarse,signal,progress);
        signal.throwIfAborted();solid=result;
      }else{
        const step={kind:"smooth",wrap:{...wrapped.opt,quads:wrapped.cage.faces.length},reference:row.id,parent:row.parent,
          radius:row.radius??0,keep:row.keep,recipe:row.recipe};
        const result=await trial(m,run,step,signal,progress,new Map(),{...raw,surface:wrapped.surface});
        signal.throwIfAborted();solid=result;
        solid.payload.cage=wrapped.cage;
      }
      frame=readStl(solid.payload.bytes);
      const measured=solid.item,v=measured.verification;
      metrics(row,measured,"Solid FEA");display("final");
      const changes=v.comparison?.some(k=>k.removed||k.added);
      const lockCount=v.locks?.reduce((n,k)=>n+k.vertices,0)||0;
      log((measured.reasons.length?"Outside brief · "+measured.reasons.join(" · "):"Meets brief")+
        " · "+v.cells.toLocaleString("en-US")+" elements"+(changes?"":" · contact faces unchanged")+
        (lockCount?" · "+lockCount+" locked vertices unchanged":"")+" · review before keeping.",!!measured.reasons.length);
    }catch(e){if(!signal.aborted)log(e.message,true);}
    finally{if(!signal.aborted){job=null;refresh();}}
  }
  $("brushes").replaceChildren();
  for(const entry of [...brushes,null]){
    const btn=document.createElement("button");
    btn.textContent=entry?.[1]||"Orbit";btn.dataset.brush=entry?.[0]||"orbit";
    btn.style.setProperty("--brush",entry?.[2]||"#8a9eaa");
    btn.onclick=()=>choose(entry);$("brushes").append(btn);
  }
  $("display").replaceChildren();
  const options=sculpt?[["paint","Paint"],["voxel","Voxel comparison"]]:[["cage","Quad cage"],["surface","Subdivision surface"]];
  for(const [k,v] of [...options,["final","Verified comparison"]])$("display").add(new Option(v,k));
  $("display").onchange=()=>display($("display").value);
  $("dabSize").min=(m.g.h*.9).toFixed(4);
  $("dabSize").max=Math.max(m.g.h,Math.max(...m.g.dims)*m.g.h*.4);
  $("dabSize").value=+(2.4*m.g.h).toFixed(4);
  $("offset").value=+(.2*m.g.h).toFixed(4);
  for(const id of ["cageRes","relax","offset"])$(id).oninput=()=>{
    invalidate();wrapped=null;text("cageCount","");display("cage");log("Fit the cage to apply these settings.");
  };
  $("fitCage").onclick=()=>fit(false);
  $("undo").onclick=()=>{redo.push(strokes.pop());changed();};
  $("redo").onclick=()=>{strokes.push(redo.pop());changed();};
  $("live").onchange=()=>{if($("live").checked&&strokes.length&&!coarse)calculate(false);else clearTimeout(timer);};
  $("evaluate").onclick=()=>calculate(false);
  $("verify").onclick=()=>calculate(true);
  $("obj").onclick=()=>download("design-x3d-cage.obj",cageObj(wrapped.cage,borePlan(m.features,wrapped.cage.pitch)),"text/plain");
  $("dismiss").onclick=()=>{stop();close();};
  $("commitEdit").onclick=async()=>{
    if(!solid||saving||closed)return;
    saving=true;refresh();view.brushMode(null);
    for(const el of document.querySelectorAll("#workbench button,#workbench input"))el.disabled=true;
    try{await save(solid,coarse,stop);}
    catch(e){log(e.message,true);}
    finally{
      saving=false;
      for(const el of document.querySelectorAll("#workbench button,#workbench input"))el.disabled=false;
      if(!closed)refresh();
    }
  };
  show("brushPanel",sculpt);show("wrapPanel",!sculpt);show("workbench",true);
  show("liveLabel",sculpt);show("evaluate",sculpt);show("obj",!sculpt);
  show("metrics",false);show("benchStats",true);
  text("title",sculpt?"Sculpt the solid":"Subdivision wrap");
  metrics(row,null,"Parent solid");
  if(sculpt){
    choose(tool);
    log("Paint on the solid. Coloured strokes are a draft until you verify and keep them.");
  }else{
    $("cageRes").value=60;$("relax").value=22;
    fit(true);
  }
  return {stop};
}

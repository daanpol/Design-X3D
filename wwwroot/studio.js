import {hash} from "./surface/geometry.mjs";
import {sample,stl} from "./volume.mjs";
import {structureView} from "./structure-view.js";
import {readStl} from "./mesh.js";
import {projectField,ply} from "./surface-field.mjs";
import {arm,model,edit,machines,preflight,winner,nextStep,refinement,interfaceIssues} from "./studio.mjs";
import {turning} from "./fairness.mjs";
import {create,read,save} from "./projects.mjs";
import {post,trial} from "./study-runner.mjs";
import {alignParent,buildRoute} from "./families.mjs";
import {galleryView,thumbnail} from "./gallery.js";
import {workbench} from "./workbench.js";
import {cageObj} from "./wrap.mjs";
import {advance,initialWrap,retries} from "./cage-runner.mjs";
import {panel,movement} from "./cage-panel.js";
import {attemptsPerStep,missesFor} from "./organic.mjs";
import {evolutionPanel,shapeControls} from "./evolution-panel.js";
import {closedShell} from "./manifold.mjs";
import {borePlan} from "./bores.mjs";
import {cautions,independent,isEvolution} from "./trade-study.mjs";
import {tradePanel} from "./trade-panel.js";
import {meshReview} from "./mesh-review.js";
import {families as solutionFamilies} from "./alternatives.mjs";
import {diagnose,attempt} from "./relief.mjs";
import {reliefPanel} from "./relief-panel.js";

const $=id=>document.getElementById(id);
const put=(id,t)=>$(id).textContent=t;
const fmt=(x,n=1)=>Number(x).toFixed(n);
const displacement=(x,limit)=>Math.abs(x-limit)<.0001?fmt(x,7):fmt(x,4);
const num=v=>v.toLocaleString("en-US");
const direction=["−X","+X","−Y","+Y","−Z","+Z"];
const labels={voxel:"Topology",smooth:"Solid"};
const title=row=>row.solution?row.solutionName??solutionFamilies.find(([id])=>id===row.solution)?.[1]??"Shape search":row.relief?"Local relief · "+fmt(row.relief.radius,2)+" mm":row.cageStep?"Cage · step "+row.cageStep.depth:row.wrap?"Wrap · "+row.wrap.offset+" mm":row.recipe&&!row.reference?row.recipe.name+(row.parent?" · solid":""):row.radius?"Blend "+Number(row.radius.toFixed(4))+" mm":labels[row.kind]+" · "+row.keep+"%";
const uuid=()=>crypto.randomUUID();
const tag=(name,value)=>{const el=document.createElement(name);el.textContent=value;return el;};
const children=(id,...els)=>$(id).replaceChildren(...els);
const log=(msg,warn=false)=>{put("feedback",msg);$("feedback").classList.toggle("warn",warn);};
let p,seed,m,view,run,row,file,mesh,controller,tool="orbit",pair=false;
let browsing=false;
let editing=false;
const inspectMesh=meshReview($("meshPanel"));
const loadLayers=key=>read(key,true);
const showRelief=reliefPanel($("reliefPanel"),inspectMesh,loadLayers);
const needsIndependent=()=>run.brief.goal==="frontier"||isEvolution(row,run)||!!row.independent;
const evolution=evolutionPanel(guard(async id=>{
  await select(run.id,id);
  pair=false;$("field").value="stress";draw();controls();
  $("stage").scrollIntoView({block:"center"});
}));
const tradeView=tradePanel({
  open:guard(async id=>{await select(run.id,id);$("workspace").scrollIntoView({block:"start"});}),
  store:guard(async preferences=>{
    if(!run&&p.brief.goal==="frontier"){
      await update(d=>d.nextTrade={material:d.brief.material,machine:d.brief.machine,preferences});
      controls();log("Priorities saved for the next search on this material and machine.");return;
    }
    if(!current())return;
    const rid=run.id;
    await update(d=>d.runs.find(r=>r.id===rid).preferences=preferences);
    controls();tree();review();
    log("Priorities saved. The selected design and all existing solver results are unchanged.");
  }),
  verify:()=>task(verifySelected),title,warn:t=>log(t,true)
});
const gallery=galleryView(id=>guard(async()=>{
  await select(run.id,id);
  $("workspace").scrollIntoView({block:"start"});
})(),show=>{browsing=show;controls();});
let queue=Promise.resolve();
function update(mutator,key,value){
  // Serialise saves within this tab. Mutate a copy so a failed transaction
  // never puts the UI ahead of the persisted project.
  const result=queue.then(async()=>{
    const draft=structuredClone(p);
    mutator(draft);
    put("saved","Saving…");
    p=await save(draft,key,value);
    put("saved","● Saved locally");
    run=p.runs.find(r=>r.id===run?.id);
    row=run?.items.find(i=>i.id===row?.id);
  });
  queue=result.catch(()=>put("saved","Save failed"));
  return result;
}
const sameBrief=()=>run&&JSON.stringify({...run.brief,autonomy:p.brief.autonomy})===JSON.stringify(p.brief);
const current=()=>sameBrief()&&run.edits===p.edits.length;
const minKeep=()=>Math.ceil(100*(m.locks+.01*(m.g.xyz.length-m.locks))/m.g.xyz.length);
const step=()=>current()?nextStep(run,minKeep(),m.g.h):null;
const pendingFinish=()=>current()&&p.brief.goal==="frontier"&&p.brief.autonomy===2&&
  !step()&&winner(run)&&!run.completed;
const busy=()=>!!controller||editing;
const planned=()=>p.nextTrade?.material===p.brief.material&&p.nextTrade.machine===p.brief.machine?
  p.nextTrade.preferences:undefined;
function controls(){
  const locked=busy();
  for(const id of ["inputs","loadInputs","new","projects","send","report","stl","ply"])$(id).disabled=locked;
  $("ply").hidden=!file?.bytes||["change","zebra"].includes($("field").value);
  $("refiner").hidden=!file?.bytes;
  $("refine").disabled=$("blend").disabled=locked||!current();
  if(file?.bytes)put("ply","Blender · "+($("field").value==="plain"?"solid":$("field").value)+" PLY ↓");
  for(const btn of document.querySelectorAll("#tree button,#results button,[data-tool]"))btn.disabled=locked;
  $("stop").hidden=!controller;
  $("run").hidden=locked;
  $("run").disabled=false;
  const good=row&&current()&&row.kind==="smooth"&&row.checked&&!row.reasons.length&&
    (!needsIndependent()||!cautions(row,run.brief,run).length);
  $("accept").disabled=locked||!good||p.accepted===row?.id;
  put("accept",p.accepted&&p.accepted===row?.id?(good?"Accepted ✓":"Saved reference · review"):"Accept selected");
  $("finishes").hidden=locked||!current()||row?.kind!=="voxel"||!!row.error;
  const next=step();
  put("run",p.brief.autonomy===0?"Solve one topology →":p.brief.autonomy===1?
    next?"Next · "+title(next)+" →":"Start guided study →":next?"Resume Auto →":p.brief.goal==="surface"?"Compare radii →":"Run Auto →");
  if(p.brief.goal==="gallery"){
    put("run",next?(p.brief.autonomy===2?"Resume exploration →":"Next · "+title(next)+" →"):
      p.brief.autonomy===2?"Explore 20 designs →":"Start exploration →");
  }
  if(p.brief.goal==="frontier")put("run",next?(p.brief.autonomy===2?"Resume search →":"Next · "+title(next)+" →"):
    pendingFinish()?"Resume final checks →":p.brief.autonomy===2?"Search 5 families →":"Start Pareto study →");
  gallery(run,row,browsing,locked,sameBrief(),run&&winner(run),p.edits.length);
  const planning=!run&&p.brief.goal==="frontier";
  tradeView({run:planning?{id:"plan-"+p.brief.material+"-"+p.brief.machine,brief:p.brief,items:[],preferences:planned()}:run,
    row,busy:locked,active:planning||current(),editing,planning});
  if(run?.brief.goal==="gallery"){
    $("refiner").hidden=browsing||!file?.bytes;
    $("finishes").hidden||=!!row?.duplicate||run.items.some(i=>i.parent===row?.id&&i.checked);
  }
  const canEdit=!locked&&current()&&file?.bytes&&!browsing&&!row.wrap&&!row.relief;
  $("wrap").hidden=$("sculpt").hidden=!canEdit;
  $("cageFile").hidden=locked||!file?.cage||browsing;
  $("openBores").hidden=$("cageFile").hidden||!m.features.some(f=>f.type==="bore"&&f.on&&f.through);
  $("cagePanel").hidden=!file?.cage||browsing;
  $("wire").hidden=$("field").value!=="change"||!file?.cage||browsing;
  if(!$("cagePanel").hidden)panel({run,row,active:current(),locked,auto:p.brief.autonomy===2,
    choose:guard(async id=>{
      const field=$("field").value;
      await select(run.id,id);
      if(field!=="change"||row.cageStep){$("field").value=field;draw();controls();}
    })});
  evolution({run,row,file,g:m.g,visible:!$("cagePanel").hidden&&!editing,locked,active:current(),auto:p.brief.autonomy===2});
  const solid=row?.checked&&!editing&&!browsing;
  $("meshBar").hidden=!solid;
  $("refineP2").disabled=locked||!current();
  const adaptive=solid&&row.independent?.convergence;
  $("openSearch").hidden=locked||!solid||!file?.cage||!row?.wrap||!row.verification?.frame;
  if(!$("openSearch").hidden)$("openSearch").href="solutions.html?"+new URLSearchParams({project:p.id,run:run.id,item:row.id});
  $("openProbe").hidden=locked||!adaptive||!row.independent.meshKey;
  if(!$("openProbe").hidden)$("openProbe").href="probe.html?"+new URLSearchParams({project:p.id,run:run.id,item:row.id});
  put("meshNote",adaptive?"View the mesh and load history below.":"Use local refinement to check stress peaks on the finished STL.");
  const eligible=adaptive&&adaptive.status!=="stable"&&adaptive.levels.length>1&&
    row.verification.frame&&file?.keys&&(!row.wrap||file.cage)&&!row.relief;
  const study=eligible&&row.repairs?.find(t=>t.key===row.independent.meshKey);
  const repair=()=>task(signal=>testRelief(signal,study,repair.auto));
  repair.auto=p.brief.autonomy===2;
  showRelief(eligible?row:null,study,repair,locked||!current());
  if(!study?.trials.length)inspectMesh(adaptive?row:null,loadLayers);
  if(file?.cage||row?.relief)$("refiner").hidden=true;
  if(editing){
    for(const id of ["galleryBar","gallery","refiner","section","legend","tools","field","against","compare"])$(id).hidden=true;
  }else $("field").hidden=$("compare").hidden=false;
}
function describe(){
  const b=p.brief,v=b.autonomy;
  $("peakBox").hidden=b.goal!=="frontier";
  $("evoBox").hidden=b.goal!=="frontier"||v!==2;
  put("level",["Manual","Guided","Auto"][v]);
  put("policy",["Solve one budget. Select each finish yourself.","Review each step before running the next one.",
    b.goal==="surface"?"Compare the base solid with three blend radii. Recheck each surface and rank by normal turning.":"Compare three solid designs. Refine near the movement limit with up to two extra trials."][v]);
  put("machineNote",b.machine==="mill"?"One +Z setup · 20 mm reach. Screens column gaps only.":"Fully dense members. Example travel limits. Check supports and feature sizes separately.");
  put("locks",num(m.locks)+" locked cells · "+fmt(100*m.locks/m.g.xyz.length)+"% of source. Locked at every autonomy level.");
  if(m.s.endPads)put("locks",$("locks").textContent+" Both "+m.s.endPads.depth+" mm end pads require "+
    fmt(m.s.endPads.fraction*100,2)+"% of CAD volume.");
  if(b.goal==="gallery")put("policy",v===2?"Explore 20 layouts or develop four variations. Each distinct solid gets a fresh FEA. Allow about 1 GB of local storage for a full study. Stop to pause.":"Solve one layout per step. Choose a solid to verify or continue through the remaining designs.");
  if(b.goal==="frontier")put("policy",v===2?"Search five families, fit and adjust a cage, then check the recommended STL with NGSolve. Stop to pause.":"Advance one topology or finish at a time. Review the frontier and request the independent check on your selection.");
  if(b.goal==="frontier"&&b.organic&&v===2)put("policy","Evolve the starting cage for up to six trials. Check the first and last wraps with NGSolve. Stop to pause.");
}
function loadEditor(){
  const cases=p.brief.loads;
  children("vectors",...cases.map((c,i)=>{
    const line=tag("div","");line.className="row";
    for(const key of ["force","direction","weight"]){
      const el=tag(key==="direction"?"select":"input","");
      el.dataset.key=key;
      el.setAttribute("aria-label","Case "+(i+1)+" "+key);
      if(key==="direction")direction.forEach((v,k)=>el.add(new Option(v,k)));
      else{
        el.type="number";el.required=true;el.min=".01";el.step="any";
        el.max=key==="weight"?"100":"1000000";
        if(i===0&&key==="weight")el.disabled=true;
      }
      el.value=c[key]??1;
      line.append(el);
    }
    return line;
  }));
  $("addLoad").disabled=cases.length>=4;
  $("dropLoad").disabled=cases.length<=1+seed.s.extra.length;
}
function validLoads(){
  return Array.from($("vectors").querySelectorAll("input")).every(el=>el.reportValidity());
}
function showLoads(){
  children("loads",...[m.s,...m.s.extra].map((c,i)=>tag("div","LC"+(i+1)+"  /  "+c.force+" N "+direction[c.direction]+" · ×"+(c.weight??1))));
}
function form(){
  const b=p.brief;
  if(Number.isInteger(b.steps)&&b.steps>0&&b.steps<=100&&
     !Array.from($("steps").options).some(o=>+o.value===b.steps))$("steps").add(new Option(b.steps,b.steps));
  for(const k of ["save","move","machine","material","steps","keep","autonomy"])$(k).value=b[k];
  ["x","y","z"].forEach((k,i)=>$(k).value=b.travel[i]);
  $("name").value=p.name;
  $("goal").value=b.goal||"mass";
  $("peakLimit").value=b.peakLimit??"";
  $("autoShape").value=b.organic?"organic":"classic";
  loadEditor();
  describe();
}
function values(){
  const b={...p.brief};
  b.goal=$("goal").value;
  if(b.goal==="frontier"&&$("autoShape").value==="organic")b.organic=true;
  else delete b.organic;
  if(b.goal==="frontier")b.peakLimit=+$("peakLimit").value||null;
  else delete b.peakLimit;
  for(const k of ["move","save","steps","keep","autonomy"])b[k]=+$(k).value;
  b.material=$("material").value;b.machine=$("machine").value;
  b.travel=["x","y","z"].map(k=>+$(k).value);
  b.loads=Array.from($("vectors").children,(line,i)=>{
    const c={...b.loads[i]};
    for(const el of line.children)if(!el.disabled)c[el.dataset.key]=+el.value;
    return c;
  });
  return b;
}
async function saveBrief(change=0){
  if(!$("brief").checkValidity()||!validLoads())return;
  const b=values(),name=$("name").value.trim()||seed.sourceName;
  if(change===1&&b.loads.length<4)b.loads.push({face:-1,direction:2,force:100,weight:1});
  if(change===-1&&b.loads.length>seed.s.extra.length+1)b.loads.pop();
  if(JSON.stringify(b)===JSON.stringify(p.brief)&&name===p.name)return;
  await update(d=>{d.brief=b;d.name=name;});
  $("projects").selectedOptions[0].textContent=name;
  if(change)loadEditor();
  if(!run){m=model(seed,p.edits,b);showLoads();}
  describe();review();controls();metrics();
  const conflict=preflight(m,b);
  log(conflict||"Brief saved. Earlier proposals keep their original targets and material.",!!conflict);
}
function tree(){
  const list=$("tree");
  list.replaceChildren();
  function entry(depth,icon,name,active,action,flag){
    const btn=tag("button","");
    btn.append(tag("i",icon),document.createTextNode(name));
    btn.dataset.depth=depth;
    btn.setAttribute("aria-pressed",active);
    if(flag)btn.append(tag("b",flag));
    btn.onclick=guard(action);
    list.append(btn);
  }
  entry(0,"◇","Design volume",!run,()=>select(null));
  p.edits.forEach((e,i)=>entry(1,"▣",e.paint?"Sculpt "+(i+1)+" · "+e.strokes.length+" strokes":(e.cells?"Pad":"Patch")+" "+(i+1)+" · locked",false,
    async()=>{await select(null);log(e.paint?e.strokes.map(s=>s.type+" "+fmt(s.radius)+" mm").join("  /  "):
      "Lock "+(i+1)+" at ["+e.mark.at.map(x=>fmt(x)).join(", ")+"] mm · radius "+fmt(e.mark.radius)+" mm.");}));
  for(const [i,r] of [...p.runs.entries()].reverse()){
    const exploring=r.brief.goal==="gallery";
    entry(1,"R"+(i+1),(r.paint?"Sculpt":exploring?r.from?.recipe.name||"Gallery":r.brief.goal==="surface"?"Surface":"Study")+" · "+r.brief.material.toUpperCase(),r.id===run?.id&&!row,()=>select(r.id));
    if(exploring&&r.id!==run?.id)continue;
    const best=winner(r);
    for(const base of r.items.filter(x=>x.kind==="voxel")){
      for(const item of [base,...r.items.filter(x=>x.parent===base.id)]){
        entry(item.parent?3:2,item.error?"×":item.parent?"↳":"▥",title(item),row?.id===item.id,
          ()=>select(r.id,item.id),item.id===p.accepted?"✓":item.id===best?.id?"★":"");
      }
    }
  }
}
function review(){
  children("results");
  $("turnHead").hidden=true;
  $("details").hidden=!row?.checks;
  $("cad").hidden=$("cfd").hidden=$("flow").hidden=!row?.geometry;
  if(row?.geometry){
    $("cad").href="import.html?id="+row.geometry;
    $("flow").href="flow/?geometry="+row.geometry;
    $("cfd").href="tunnel.html?id="+row.geometry+"&geometry=source";
  }
  if(!run){
    put("budget","");put("why","Choose a starting material budget or select a previous study. Each new study starts from the full locked volume.");
    return;
  }
  const b=run.brief,best=winner(run);
  const fair=b.goal==="surface";
  $("turnHead").hidden=!fair&&!run.items.some(i=>i.radius||i.wrap);
  put("budget","≤ "+fmt(run.baseline*(1-b.save/100))+" g · ≤ "+b.move+" mm");
  for(const item of run.items){
    const tr=tag("tr",""),name=tag("button",title(item));
    tr.setAttribute("aria-selected",item.id===row?.id);
    tr.dataset.kind=item.kind;
    const first=tag("td","");first.append(name);tr.append(first);
    const status=item.error?"Failed":item.duplicate?"Near-duplicate":item.reasons.length?"Outside brief":best?.id===item.id?(fair?"★ Smoothest":b.goal==="frontier"?"★ GPU choice":"★ Lightest match"):item.checked?b.goal==="frontier"?"GPU pass":"Meets brief":"Coarse pass";
    for(const v of item.error?["—","—","—","—"]:[fmt(item.mass)+" g",fmt(100*(1-item.mass/run.baseline))+"%",displacement(item.move,b.move)+" mm",fmt(item.peak)+" MPa"])tr.append(tag("td",v));
    if(!$("turnHead").hidden)tr.append(tag("td",item.verification?.surface?fmt(item.verification.surface.turn,3):"—"));
    const end=tag("td",status);end.className=item.reasons.length?"issue":"good";tr.append(end);
    tr.title=item.reasons.join(" · ");
    tr.onclick=guard(()=>select(run.id,item.id));
    $("results").append(tr);
  }
  const note=!current()?"Historical study · "+b.machine+" · "+b.material.toUpperCase()+" · "+run.edits+" manual edits. Start a new study to use the current brief. ":"";
  put("why",note+(row?.reasons.length?row.reasons.join(" · "):row?.checked?
    "Fresh mesh · "+num(row.verification.cells)+" elements · "+fmt(row.verification.pitch,3)+" mm · "+row.engine:
    row?"Coarse topology. Select a finish to check the manufactured shape.":"Full source · "+fmt(run.baseline)+" g"));
  if(!row?.checks)return;
  children("checks",...row.checks.map((c,i)=>tag("div","LC"+(i+1)+" · "+c.force+" N "+direction[c.direction]+" · "+fmt(c.maxMove,5)+" mm · "+fmt(c.peak,2)+" MPa · relative residual "+c.relative.toExponential(2))));
  $("checks").append(tag("p",row.engine+" · "+fmt(row.seconds)+" s · "+row.span.map(x=>fmt(x,2)).join(" × ")+" mm"));
  if(row.checked){
    const v=row.verification;
    const quality=v.surface;
    if(v.shell)$("checks").append(tag("p","One connected shell · 0 open edges · 0 non-manifold vertices · consistent winding."));
    children("surfaceStats");
    if(quality){
      const before=file?.base?.stats;
      const change=before?100*(1-quality.turn/before.turn):0;
      const bores=quality.bores;
      const checked=bores.filter(x=>x.error!=null);
      const maximum=Math.max(0,...checked.map(x=>x.error));
      const audit=bores.length?checked.length+"/"+bores.length+" bores sampled · "+fmt(maximum,4)+" mm max radial error":"No confirmed through-bores";
      children("surfaceStats",tag("b",before?fmt(Math.abs(change))+"% "+(change>=0?"less":"more")+" normal turning":"Base solid"),
        tag("span",fmt(quality.turn,3)+" rad/mm"),tag("span",audit));
      if(v.comparison){
        const changes=v.comparison.reduce((n,x)=>n+x.removed+x.added,0);
        $("surfaceStats").append(tag("span",changes?num(changes)+" contact face changes":"Contact faces unchanged"));
      }
      $("checks").append(tag("p","Surface area "+fmt(quality.area)+" mm² · edges turning ≥ 30° total "+fmt(quality.sharp)+" mm. "+
        bores.map(h=>"Ø "+fmt(2*h.radius,2)+" mm · "+h.count+"/240 rays · "+(h.error==null?"incomplete":fmt(h.error,5)+" mm radial error")).join(" / ")));
    }
    put("surfaceNote","Lower turning per unit area means smoother transitions. Radius sets the blend scale up to "+fmt(3*m.g.h,3)+" mm. Use Zebra to inspect reflections.");
    $("checks").append(tag("p","Remapped contact areas "+v.areaRatios.map(r=>fmt(r*100)+"%").join(" / ")+" · "+v.isolated+" isolated cells discarded · "+row.unmapped+" unmapped vertices · "+v.missing+" missing marked centres."));
    if(row.cageStep){
      const trial=run.cageTrials.find(t=>t.to===row.id);
      for(const {name,before,after} of trial.grids){
        $("checks").append(tag("p",name+" grid · "+fmt(after.pitch,4)+" mm · "+num(after.cells)+" elements · contacts unchanged"));
        after.checks.forEach((v,i)=>{
          const a=before.checks[i];
          $("checks").append(tag("div","LC"+(i+1)+" · "+fmt(a.maxMove,5)+" → "+fmt(v.maxMove,5)+" mm · "+
            fmt(a.peak,3)+" → "+fmt(v.peak,3)+" MPa"));
        });
      }
    }
  }
}
function metrics(){
  const baseline=run?.baseline??m.g.xyz.length*m.g.h**3*m.s.density/1000;
  const r=row?.error?null:row;
  const checks=run?.items.find(i=>i.original)?.original;
  const mass=r?.mass??baseline;
  const max=k=>checks?Math.max(...checks.map(c=>c[k])):null;
  const move=r?.move??max("maxMove"),peak=r?.peak??max("peak");
  const values=[["Mass",fmt(mass)+" g"],["Mass saved",fmt(100*(1-mass/baseline))+"%"],["Max motion",move?displacement(move,run.brief.move)+" mm":"—"],["Peak stress",peak?fmt(peak)+" MPa":"—"]];
  children("metrics",...values.map(([k,v])=>{const el=tag("div",k);el.append(tag("strong",v));return el;}));
}
function draw(){
  const {g,zones}=m;
  const fine=!!file?.bytes,coarse=!!file?.final;
  for(const o of $("field").options)o.disabled=o.value==="change"?!row?.cageStep:o.value==="zebra"?!fine:o.value==="zones"?fine:o.value==="plain"?false:!file;
  if($("field").selectedOptions[0].disabled)$("field").value=fine?"plain":"zones";
  const field=$("field").value;
  const ancestor=$("against").value==="ancestor";
  const base=ancestor?file?.ancestor:$("against").value==="base"&&file?.base;
  const changes=field==="change";
  $("against").hidden=changes||!file?.base&&!file?.ancestor;
  $("against").options[0].textContent=row?.cageStep?"Starting wrap":"Base solid";
  for(const opt of $("against").options)opt.hidden=opt.value!=="source"&&!file?.[opt.value];
  const heat=field==="motion"||field==="stress",key=field==="motion"?"maxMove":"peak";
  const peak=heat?Math.max(field==="motion"?row.move:row.peak,pair?(base?base.row[key]??base.row.move:file.original[key]):0):1;
  $("compare").disabled=!file||changes;
  $("compare").setAttribute("aria-pressed",pair);
  $("section").hidden=!fine||changes;
  view.cut(changes?0:+$("cut").value/100);
  $("tools").hidden=!!run;
  $("labels").hidden=!pair||changes;
  $("legend").classList.toggle("signed",changes);
  if(changes){
    movement(view,g,file,run);
    return;
  }
  if(pair){
    const source=base?base.row:file.original;
    const metric=r=>field==="motion"?fmt(r.maxMove??r.move,4)+" mm":field==="stress"?fmt(r.peak)+" MPa":fmt(r.mass)+" g";
    children("labels",tag("span",(ancestor?"PARENT":base?row?.cageStep?"STARTING WRAP":"BASE SOLID":run.brief.goal==="frontier"?"SOURCE VOXELS":"ORIGINAL")+" · "+metric(source)),tag("span","PROPOSAL · "+metric(row)));
  }
  if(fine){
    if(!mesh)mesh=readStl(file.bytes);
    if(pair&&!base&&!file.source){
      const source=readStl(stl(g,file.original.mask));
      file.source={mesh:source,fields:projectField(source,g,file.original.stress,file.original.motion)};
    }
    const ref=base||file.source;
    const other=pair?{mesh:ref.mesh,field:ref.fields[field],same:!!base}:null;
    view.surface(g,mesh,false,file.fields[field],peak,other,field==="zebra");
  }else{
    const original=pair?{mask:file.original.mask,field:file.original[field]}:null;
    view.show(g,file?.final.mask??new Uint8Array(g.xyz.length).fill(1),field==="zones"?zones:[],file?.final[field],peak,coarse,original);
  }
  children("legend");
  if(field==="zones")children("legend",...["Fixed","Load","Locked"].map(x=>tag("span",x)));
  if(heat)children("legend",tag("b","0"),tag("i",""),tag("b",fmt(peak,field==="motion"?4:1)+(field==="motion"?" mm":" MPa")));
  put("stat",fine?"PicoGK · "+num(row.faces)+" faces"+(row.verification.shell?" · CLOSED":""):g.dims.join(" × ")+" · "+fmt(g.h,2)+" mm");
  put("title",file?(row.radius?"Refined solid · "+Number(row.radius.toFixed(4))+" mm":row.kind==="smooth"?"Smooth solid":"Optimised topology"):seed.sourceName);
  if(row?.recipe)put("title",row.recipe.name+(row.checked?" · "+Number(row.radius.toFixed(4))+" mm blend":" · topology"));
  if(row?.wrap)put("title","Subdivision · "+row.wrap.quads.toLocaleString("en-US")+" quads");
  if(row?.cageStep)put("title","Optimised cage · step "+row.cageStep.depth);
  if(row?.relief||row?.solution)put("title",title(row));
  put("crumb",run?"STUDY "+(p.runs.indexOf(run)+1)+" / "+(row?row.keep+"% KEEP · ":"")+run.brief.material.toUpperCase():"SOURCE / "+p.edits.length+" MANUAL EDITS");
  metrics();
}

let serial=0;
function chooseTool(name){
  tool=name;
  document.querySelectorAll("[data-tool]").forEach(b=>b.setAttribute("aria-pressed",b.dataset.tool===name));
  $("part").style.cursor=tool==="orbit"?"grab":"crosshair";
}
async function select(id,itemId,persist=true,browse=!itemId){
  const token=++serial;
  const r=p.runs.find(x=>x.id===id),item=r?.items.find(i=>i.id===itemId);
  const payload=item&&!item.error?await read(item.id,true):null;
  if(payload?.bytes)payload.original=(await read(item.parent,true)).original;
  if(payload?.bytes&&item.reference){
    const root=r.items.find(i=>i.id===item.reference);
    const {bytes,fields,cage}=await read(root.id,true);
    const source=readStl(bytes);
    payload.base={row:root,mesh:source,fields,cage,stats:root.verification.surface||turning(source)};
  }
  if(payload?.bytes&&r.from){
    const earlier=p.runs.find(a=>a.id===r.from.run).items.find(x=>x.id===r.from.item);
    if(earlier.checked){
      const {bytes,fields}=await read(earlier.id,true);
      payload.ancestor={row:earlier,fields,mesh:readStl(bytes)};
    }
  }
  if(token!==serial)return;
  if(persist)await update(d=>d.selected=id?{id,itemId,browse}:null);
  if(token!==serial)return;
  run=p.runs.find(x=>x.id===id);row=run?.items.find(i=>i.id===itemId);
  browsing=browse&&run?.brief.goal==="gallery";
  file=payload;mesh=null;pair=!!(file?.base||file?.ancestor);chooseTool("orbit");
  $("against").value=file?.base?"base":file?.ancestor?"ancestor":"source";
  m=model(seed,p.edits.slice(0,run?.edits??p.edits.length),run?.brief??p.brief);
  $("cut").value=0;$("cut").oninput();
  $("field").value=file?"plain":"zones";
  $("blend").max=3*m.g.h;
  $("blend").value=Number((row?.radius||2*m.g.h).toFixed(5));
  draw();tree();review();controls();describe();showLoads();
  if(!busy()){
    const msg=row?.error||(row?.checked?"Finished surface rechecked against all load cases. Select Stress or Displacement to inspect.":run?"Select a topology to compare it with the original.":"Drag to orbit. Click a face with Lock patch or Add pad to make a protected edit.");
    if(row?.reasons.length)log("Outside brief · "+row.reasons.join(" · "),true);
    else if(row?.independent&&cautions(row,run.brief,run).length)
      log("Independent check needs review · "+cautions(row,run.brief,run).join(" · "),true);
    else log(msg);
  }
}
function guard(fn){
  return async(...args)=>{
    if(busy())return;
    try{await fn(...args);}catch(e){log(e.message,true);}
  };
}
async function task(fn){
  if(busy())return;
  controller=new AbortController();
  controls();
  try{await fn(controller.signal);}
  catch(e){log(e.name==="AbortError"?"Stopped. Completed revisions are saved.":e.message,true);}
  finally{controller=null;controls();}
}
async function mark(i,face){
  if(busy()||run||tool==="orbit"||!$("radius").reportValidity())return;
  await task(async()=>{
    const e=edit(m,i,face,+$("radius").value,tool==="pad");
    const next=model(seed,[...p.edits,e],p.brief);
    if(e.cells?.some(k=>next.s.voids?.[next.g.cells[k]]))throw Error("Pad would fill a protected void.");
    await update(d=>{d.edits.push(e);d.selected=null;});
    await select(null,null,false);
    log((e.cells?e.cells.length+" cells added. ":"")+"Patch locked in future studies. Earlier studies remain available for review.");
  });
}
async function generate(signal,finish,from){
  await saveBrief();
  const fresh=model(seed,p.edits,p.brief);
  const conflict=preflight(fresh,p.brief);
  if(conflict)throw Error(conflict);
  const mode=p.brief.autonomy;
  if(!finish&&!from&&pendingFinish())return completeStudy(signal);
  if(finish&&!current())throw Error("The brief or locks changed. Start a study before finishing this design.");
  const exploring=p.brief.goal==="gallery";
  if(from&&(!exploring||!sameBrief()))throw Error("The brief changed. Start a new exploration.");
  let next=null;
  if(finish)next=typeof finish==="object"?finish:{kind:finish,keep:row.keep,parent:row.id};
  else if(!from&&(mode||exploring||p.brief.goal==="frontier"))next=step();
  if(!next){
    const id=uuid(),baseline=fresh.g.xyz.length*fresh.g.h**3*fresh.s.density/1000;
    // Keep an unchanged lineage on its first solid's verification grid.
    // Added pads can change the input envelope and need a new reference.
    const anchor=from&&current()&&(run.anchor||run.items.find(i=>i.checked));
    const reference=anchor?{id:anchor.id,verification:{
      frame:anchor.verification.frame,areaRatios:anchor.verification.areaRatios
    }}:undefined;
    const preferences=p.brief.goal==="frontier"?planned():undefined;
    await update(d=>d.runs.push({id,baseline,brief:d.brief,edits:d.edits.length,items:[],from,anchor:reference,preferences,quick:["sculpt","optimise","evolve"].includes(p.demo)&&!p.runs.length}));
    await select(id);
    next=step();
  }
  const masks=new Map();
  const browse=exploring&&mode===2&&!finish&&!run.quick;
  if(run.from&&!finish){
    const parent=p.runs.find(r=>r.id===run.from.run);
    if(parent.edits!==run.edits){
      const previous=model(seed,p.edits.slice(0,parent.edits),parent.brief);
      const {final}=await read(run.from.id,true);
      masks.set(run.from.id,alignParent(previous.g,final.mask,fresh.g));
    }
  }
  do{
    signal.throwIfAborted();
    const prefix=title(next)+"  /  ";
    log(prefix+"Preparing simulation…");
    let item,payload;
    try{
      ({item,payload}=await trial(fresh,run,next,signal,t=>log(prefix+t),masks));
      if((exploring||run.brief.goal==="frontier"&&item.checked)&&!item.duplicate)item.preview=thumbnail(fresh.g,payload);
    }catch(e){
      signal.throwIfAborted();
      item={...next,id:uuid(),error:e.message,reasons:[e.message]};
      payload=null;
    }
    const id=run.id;
    await update(d=>{
      d.runs.find(r=>r.id===id).items.push(item);
      d.selected={id,itemId:item.id,browse};
    },payload?item.id:null,payload);
    await select(id,item.id,false,browse);
    next=step();
    if(item.error&&/WebGPU|fallback|support|force balance|equilibrium/i.test(item.error)){
      log(item.error,true);return;
    }
  }while(mode===2&&!finish&&next);
  signal.throwIfAborted();
  const best=winner(run);
  if(best&&!finish&&!next&&mode===2&&run.brief.goal==="frontier")return completeStudy(signal);
  if(finish&&row.checked){
    log(row.reasons.length?"Outside brief · "+row.reasons.join(" · "):"New solid verified. Compare the surface and FEA before accepting.",!!row.reasons.length);
  }else if(best&&(mode===2&&!finish||!next)){
    await select(run.id,best.id,true,browse);
    if(p.demo===true&&run.brief.goal==="mass"){
      $("field").value="motion";pair=true;draw();controls();
    }
    log((run.brief.goal==="surface"?"Lowest normal turning within the brief · ":"Recommended · ")+title(best)+" saves "+fmt(100*(1-best.mass/run.baseline))+"% and stays within the motion limit. Review before accepting.");
  }else if(row.error)log(row.error,true);
  else if(mode===0&&!finish)log("Topology solved. Choose a finish below to recheck the final surface.");
  else if(next&&mode===1)log("Paused for review. Proposed next step → "+title(next)+".");
  else if(!best&&!next)log("No finished variant met every target. Review the failed checks or try a different starting budget. Locks preserved.",true);
  else log("Revision saved. Review the measured values below.");
}

function exportMesh(){
  if(row?.error)throw Error("Select an available design first.");
  const bytes=file?.bytes??stl(m.g,file?.final.mask??new Uint8Array(m.g.xyz.length).fill(1));
  const solid=file?.bytes&&mesh?mesh:readStl(bytes);
  closedShell(solid.positions.length/3,solid.indices);
  return bytes;
}
function download(name,data,type){
  const a=tag("a","");
  a.href=URL.createObjectURL(new Blob([data],{type}));a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),10000);
}
async function handoff(signal){
  const bytes=exportMesh();
  if(bytes.byteLength>128*1024*1024)throw Error("Export the STL and decimate a copy below 128 MiB for CAD recovery.");
  log("Sending this exact STL to the local geometry inspector…");
  const res=await post("/geometry/inspect?format=stl&tolerance=.08",bytes,signal,"application/octet-stream");
  const result=await res.json();
  if(!/^[a-f0-9]{32}$/.test(result?.id))throw Error("No inspection revision returned.");
  if(row){
    const id=row.id;
    await update(d=>d.runs.find(x=>x.id===run.id).items.find(x=>x.id===id).geometry=result.id);
  }
  $("cad").href="import.html?id="+result.id;
  $("flow").href="flow/?geometry="+result.id;
  $("cfd").href="tunnel.html?id="+result.id+"&geometry=source";
  $("cad").hidden=$("cfd").hidden=$("flow").hidden=false;
  log("STL inspected. Open the CAD or CFD link in Selected revision. Freeform geometry may remain a mesh.");
}
async function openTool(mode,verify=false){
  if(busy()||!current()||!file?.bytes||row.wrap||row.relief)return;
  editing=true;controls();
  const parentRun=run.id,parentItem=row.id;
  async function close(){
    editing=false;await select(parentRun,parentItem,false);
  }
  async function saveDraft(solid,preview,stop){
    const item=solid.item;
    const issues=interfaceIssues(item);
    if(issues.length)throw Error("Cannot keep this draft · "+issues.join(" · "));
    if(run.brief.goal==="gallery")item.preview=thumbnail(m.g,solid.payload);
    const writes=[[item.id,solid.payload]];
    if(preview){
      const {coarse,branch}=preview;
      if(run.brief.goal==="gallery")coarse.item.preview=thumbnail(m.g,coarse.payload);
      writes.push([coarse.item.id,coarse.payload]);
    }
    const id=preview?.branch.id||parentRun;
    await update(d=>{
      if(preview){
        d.edits.push(preview.layer);
        d.runs.push({...preview.branch,items:[preview.coarse.item,item]});
      }else d.runs.find(a=>a.id===id).items.push(item);
      d.selected={id,itemId:item.id};
    },writes);
    stop();editing=false;
    await select(id,item.id,false);
  }
  try{
    const raw=await read(row.parent,true);
    $("cut").value=0;view.cut(0);
    $("labels").hidden=true;
    workbench(mode,{m,seed,run,row,mesh,raw,brief:p.brief},{view,log,download,close,save:saveDraft});
    if(verify)$("verify").click();
  }catch(e){await close();log(e.message,true);}
}

async function optimiseCage(signal,example=false,automatic=false,evolve=null){
  if(!current()||!row?.checked||!$("rise").reportValidity())return;
  const allowance=automatic?2:+$("rise").value;
  const budget=automatic?Math.max(0,(evolve?6:2)-(run.cageTrials?.length||0)):p.brief.autonomy===2?+$("attempts").value:1;
  async function recordTrial(result,record,trace){
    signal.throwIfAborted();
    const id=run.id;
    if(result&&["gallery","frontier"].includes(run.brief.goal))result.item.preview=thumbnail(m.g,result.payload);
    const files=result?[[result.item.id,result.payload]]:[];
    if(trace){record.trace=uuid();files.push([record.trace,trace]);}
    await update(d=>{
      const study=d.runs.find(r=>r.id===id);
      if(record)(study.cageTrials??=[]).push(record);
      if(result){
        study.items.push(result.item);
        d.selected={id,itemId:result.item.id,browse:false};
      }
    },files);
    if(result)await select(id,result.item.id,false,false);
    else controls();
  }
  if(example){
    const start=await initialWrap(m,run,row,mesh,signal,log);
    await recordTrial(start);
  }
  if(!file?.cage)return;
  const start=row.cageStep?run.items.find(i=>i.id===row.reference):row;
  if(evolve&&!start.independent?.convergence)await verifySelected(signal,start,true);
  if(!mesh)mesh=readStl(file.bytes);
  let count=0,improved=0,reason="";
  const cache=new Map();
  const stalled=()=>evolve?missesFor(run,row,allowance,evolve)>=attemptsPerStep:retries(run,row,allowance)>=3;
  for(;count<budget&&!stalled();count++){
    signal.throwIfAborted();
    const progress=t=>log("Cage trial "+(count+1)+" / "+budget+" · "+t);
    const {record,result,trace}=await advance({m,run,row,mesh,file,allowance,cache,evolve},signal,progress);
    await recordTrial(result,record,trace);
    if(result)improved++;
    reason=record.reasons.join(" · ");
  }
  signal.throwIfAborted();
  if(evolve&&row.cageStep&&!row.independent?.convergence)await verifySelected(signal,row,true);
  if(row.cageStep&&example){$("field").value="change";draw();controls();}
  const alerts=evolve?cautions(row,run.brief,run):[];
  log(count+" trial"+(count===1?"":"s")+" · "+improved+" improvement"+(improved===1?"":"s")+" saved. "+
    (stalled()?"Search stalled. ":reason?"Last trial rejected · "+reason+". ":"")+
    (alerts.length?"Independent check needs review · "+alerts.join(" · "):row.cageStep?"Inspect Cage movement or Stress before accepting.":"Starting wrap unchanged."),!improved||!!alerts.length);
}

async function testRelief(signal,study,auto){
  if(!current()||row.relief||!file.bytes)throw Error("Select the original finished part under the current brief.");
  const id=row.id,rid=run.id,key=row.independent.meshKey;
  const plan=await diagnose(m,row,file);
  signal.throwIfAborted();
  if(!study){
    study={key,plan,trials:[]};
    await update(d=>{
      const base=d.runs.find(r=>r.id===rid).items.find(t=>t.id===id);
      (base.repairs??=[]).push(study);
    });
    controls();
    if(!plan.sites.length)return log("Review the flagged regions. No geometry changed.",true);
    if(!auto)return log("Diagnosis saved. Review the sites before testing the first blend.");
  }
  const remaining=plan.radii.slice(study.trials.length);
  for(const radius of auto?remaining:remaining.slice(0,1)){
    const files=[];
    let record,result;
    try{
      result=await attempt(m,run,row,file,plan,radius,signal,msg=>log(fmt(radius,2)+" mm · "+msg));
      const {item,payload,reasons}=result,report=item.independent;
      report.meshKey=uuid();
      files.push([report.meshKey,report.layers]);
      delete report.layers;
      record={id:item.id,checks:item.checks,independent:report,relief:item.relief,mass:item.mass,reasons};
      if(!reasons.length)files.push([item.id,payload]);
    }catch(e){
      signal.throwIfAborted();
      record={relief:{radius},error:e.message};
    }
    signal.throwIfAborted();
    await update(d=>{
      const r=d.runs.find(r=>r.id===rid);
      const original=r.items.find(t=>t.id===id);
      original.repairs.find(t=>t.key===key).trials.push(record);
      if(!record.error&&!record.reasons.length)r.items.push(result.item);
    },files);
    tree();review();controls();
  }
  const kept=row.repairs.find(t=>t.key===key).trials.filter(t=>!t.error&&!t.reasons.length);
  log(kept.length?kept.length+" separate revisions ready for review. Original still selected.":
    "No tested blend passed every check. Original unchanged.",!kept.length);
}

async function verifySelected(signal,target=row,force=false){
  if(!target?.checked||!file?.bytes||!current())throw Error("Select a finished solid under the current brief.");
  const id=target.id,rid=run.id;
  force||=!!target.independent?.convergence||!!target.priorChecks?.some(c=>c.convergence);
  if(isEvolution(target,run)){
    const root=run.items.find(i=>i.id===target.reference);
    if(!root.independent?.convergence&&!root.independent?.error)await verifySelected(signal,root,true);
    force=true;
  }
  const bytes=id===row.id?file.bytes:(await read(id,true)).bytes;
  log("NGSolve · "+(id===row.id?"selected STL":"starting wrap")+" · "+
    (force?"solving and refining stress peaks":"checking all loads and refining on disagreement")+". This can take several minutes.");
  let report;
  try{report=await independent(m,bytes,signal,target.checks,force,run.brief);}
  catch(e){signal.throwIfAborted();report={error:e.message};}
  signal.throwIfAborted();
  const files=[];
  if(report.layers){
    report.meshKey=uuid();
    files.push([report.meshKey,report.layers]);
    delete report.layers;
  }
  await update(d=>{
    const item=d.runs.find(r=>r.id===rid).items.find(t=>t.id===id);
    if(item.independent?.checks)(item.priorChecks??=[]).push(item.independent);
    item.independent=report;
  },files);
  const issues=cautions(run.items.find(t=>t.id===id),run.brief,run);
  review();controls();
  log(issues.length?"Independent check needs review · "+issues.join(" · "):
    "NGSolve finished · "+num(report.cells)+" tetrahedra. Review the two solver results before accepting.",!!issues.length);
}

async function completeStudy(signal){
  const rid=run.id;
  const saveStage=patch=>update(d=>Object.assign(d.runs.find(r=>r.id===rid),patch));
  if(!run.polished){
    const root=run.polishFrom||winner(run).id;
    await saveStage({polishFrom:root});
    const existing=run.items.filter(i=>i.wrap&&i.checked&&(i.reference===root||
      run.items.find(j=>j.id===i.reference)?.reference===root)).at(-1);
    await select(rid,existing?.id||root);
    let note="";
    try{
      await optimiseCage(signal,!existing,true,run.brief.organic?{}:null);
    }catch(e){
      signal.throwIfAborted();
      if(/storage|newer revision/i.test(e.message))throw e;
      note=e.message;
    }
    signal.throwIfAborted();
    await saveStage({polished:true,polishNote:note,evolved:run.brief.organic&&file?.cage?row.id:undefined});
  }
  const best=winner(run);
  if(best.id!==row.id)await select(rid,best.id);
  if(!row.independent)await verifySelected(signal);
  if(run.evolved&&run.evolved!==row.id)await select(rid,run.evolved);
  pair=false;$("field").value="stress";draw();
  if(!row.independent)await verifySelected(signal);
  signal.throwIfAborted();
  await saveStage({completed:true});
  if(run.evolved){
    const issues=cautions(row,run.brief,run);
    log("Showing the last retained wrap · "+(row.cageStep?.depth??0)+" improvements. "+
      (issues.length?"Review · "+issues.join(" · "):"Finished STL checked by WebGPU and NGSolve. Replay the trials below."),!!issues.length);
  }
}

async function start(){
  const url=new URL(location.href),id=url.searchParams.get("project"),toolDemo=["wrap","sculpt"].find(k=>url.searchParams.get(k)==="1");
  const demo=url.searchParams.get("evolve")==="1"?"evolve":url.searchParams.get("frontier")==="1"?"frontier":url.searchParams.get("optimise")==="1"?"optimise":toolDemo?"sculpt":url.searchParams.get("gallery")==="1"?"gallery":url.searchParams.get("refine")==="1"?"surface":url.searchParams.get("demo")==="1";
  const list=(await read()).sort((a,b)=>b.updated-a.updated);
  p=id?list.find(x=>x.id===id):demo?list.find(x=>x.demo===demo):url.searchParams.has("new")?null:list[0];
  if(id&&!p)throw Error("Project not found in this browser. Open Workspace to see local projects.");
  const auto=demo&&!p;
  if(!p){
    const example=demo==="frontier"?await (await import("./trade-example.mjs")).bridge():arm(sample(48));
    if(demo==="surface")example.sourceName="Arm · surface study";
    if(demo==="gallery")example.sourceName="Arm · design families";
    if(demo==="sculpt")example.sourceName="Arm · surface tools";
    if(demo==="optimise")example.sourceName="Arm · cage optimisation";
    if(demo==="evolve")example.sourceName="Arm · shape evolution";
    p=await create(example,demo);
    list.unshift(p);
  }
  seed=await read(p.id,true);
  if(seed.scan && (!seed.source || await hash(seed.source)!==seed.scan.meshHash))
    throw Error("Stored input differs from the checked scan. Reopen the scan revision.");
  p.brief.goal??="mass";
  for(const r of p.runs)r.brief.goal??="mass";
  history.replaceState(null,"","studio.html?project="+p.id);
  for(const project of list)$("projects").add(new Option(project.name,project.id));
  $("projects").value=p.id;
  $("projects").onchange=()=>location.assign("studio.html?project="+$("projects").value);
  $("new").onclick=()=>location.assign("studio.html?new=1");
  if(seed.scan){
    $("origin").textContent="Open scan · "+seed.scan.revision.slice(0,8)+" ↗";
    $("origin").href=seed.scan.url;
    if(seed.scan.stock){
      $("solidStudy").hidden=false;
      $("solidStudy").href="redesign/?project="+p.id;
    }
    $("origin").hidden=false;
  }else if(seed.sourceUrl){
    const id=new URL(seed.sourceUrl,location.origin).searchParams.get("id");
    if(/^[a-f0-9]{32}$/.test(id)){$("origin").href=seed.sourceUrl;$("origin").hidden=false;}
  }
  if(seed.source){
    $("originalFile").hidden=false;
    $("originalFile").onclick=()=>download("input.stl",seed.source,"model/stl");
  }
  const s=seed.s;
  put("contacts","Fixed "+(direction[s.fixed]||"brush")+" · load "+(direction[s.loaded]||"brush")+" · "+seed.features.filter(f=>f.on).length+" protected features · "+s.marks.length+" input marks.");
  view=structureView($("part"),mark);
  $("wrap").onclick=()=>openTool("wrap");
  $("sculpt").onclick=()=>openTool("sculpt");
  $("rise").oninput=controls;
  $("optimise").onclick=()=>task(signal=>optimiseCage(signal));
  $("evolve").onclick=()=>task(signal=>optimiseCage(signal,false,false,shapeControls()));
  $("evoCheck").onclick=()=>task(verifySelected);
  $("refineP2").onclick=()=>task(signal=>verifySelected(signal,row,true));
  for(const id of ["thickness","bend","fillet"])$(id).onchange=controls;
  $("wire").onclick=()=>{
    $("wire").setAttribute("aria-pressed",$("wire").getAttribute("aria-pressed")!=="true");draw();
  };
  $("cageFile").onclick=()=>download("design-x3d-cage.obj",cageObj(file.cage,borePlan(m.features,file.cage.pitch)),"text/plain");
  $("openBores").onclick=()=>location.assign("bores.html?"+new URLSearchParams({project:p.id,item:row.id}));
  $("field").onchange=()=>{draw();controls();};
  $("against").onchange=()=>{pair=true;draw();};
  $("cut").oninput=()=>{view.cut(+$("cut").value/100);put("pct",$("cut").value+"%");};
  $("fit").onclick=()=>view.reset();
  $("compare").onclick=()=>{pair=!pair;draw();};
  $("brief").onchange=guard(async e=>{
    if(e.target.id==="machine"){
      const profile=machines[$("machine").value];
      ["x","y","z"].forEach((k,i)=>$(k).value=profile.travel[i]);
    }
    await saveBrief();
  });
  $("autonomy").oninput=()=>put("level",["Manual","Guided","Auto"][+$("autonomy").value]);
  $("loadInputs").onchange=guard(()=>saveBrief());
  $("addLoad").onclick=guard(()=>saveBrief(1));
  $("dropLoad").onclick=guard(()=>saveBrief(-1));
  $("brief").onsubmit=e=>{e.preventDefault();if(validLoads())task(signal=>generate(signal));};
  $("stop").onclick=()=>controller?.abort();
  for(const btn of document.querySelectorAll("[data-tool]"))btn.onclick=()=>{
    chooseTool(btn.dataset.tool);
    $("field").value="zones";draw();
    log(tool==="orbit"?"Drag to orbit. Scroll to zoom.":tool==="pad"?"Click an exposed web face to add one locked layer within the envelope.":"Click a face to lock a spherical volume for every future study.");
  };
  $("accept").onclick=guard(async()=>{
    if(!current()||row?.kind!=="smooth"||!row.checked||row.reasons.length)return;
    if(needsIndependent()&&cautions(row,run.brief,run).length)return;
    const id=row.id;
    await update(d=>d.accepted=id);
    tree();controls();log("Accepted as the project reference. The original, edits and alternatives are still available.");
  });
  $("smooth").onclick=()=>task(signal=>generate(signal,row.recipe?buildRoute(row,m.g.h):"smooth"));
  $("develop").onclick=()=>{
    if(!sameBrief()||!row?.recipe||row.error||row.duplicate)return;
    const base=run.items.find(i=>i.id===(row.parent||row.id));
    const from={id:base.id,run:run.id,item:row.id,recipe:base.recipe,depth:(run.from?.depth||0)+1};
    $("workspace").scrollIntoView({block:"start"});
    task(signal=>generate(signal,null,from));
  };
  $("back").onclick=guard(()=>select(run.from.run,run.from.item));
  $("refine").onclick=()=>{
    if(!current()||!row?.checked||!$("blend").reportValidity())return;
    const base=file.base?.row??row;
    const proposal=refinement(base,+$("blend").value);
    if(base.radius&&Math.abs(base.radius-proposal.radius)<1e-6)return guard(()=>select(run.id,base.id))();
    const saved=run.items.find(i=>!i.relief&&i.reference===base.id&&i.checked&&Math.abs(i.radius-proposal.radius)<1e-6);
    if(saved)return guard(()=>select(run.id,saved.id))();
    task(signal=>generate(signal,proposal));
  };
  $("stl").onclick=guard(()=>download((row?.kind??"source")+"-"+(row?.id??p.id).slice(0,8)+".stl",exportMesh(),"model/stl"));
  $("ply").onclick=guard(()=>{
    const field=$("field").value;
    const limit=field==="motion"?row.move:row.peak;
    download(row.kind+"-"+field+".ply",ply(mesh,file.fields,field,limit),"application/octet-stream");
  });
  $("report").onclick=guard(()=>{
    const {g,s,features}=seed;
    const source={name:seed.sourceName,url:seed.sourceUrl,scan:seed.scan,dims:g.dims,origin:g.origin,pitch:g.h,features,s};
    download("design-review.json",JSON.stringify({version:"0.56",source,project:p},(k,v)=>k==="preview"||k==="flags"?undefined:v,2),"application/json");
  });
  $("send").onclick=()=>task(handoff);
  await select(p.selected?.id,p.selected?.itemId,false,!!(demo==="gallery"||p.selected?.browse));
  form();put("saved","● Saved locally");
  if(auto)await task(async signal=>{
    await generate(signal);
    if(demo==="optimise"&&row?.checked)await optimiseCage(signal,true);
  });
  else if(demo===true&&row?.checked){
    $("field").value="motion";pair=true;draw();controls();
  }
  if(toolDemo==="sculpt"&&row?.wrap)await select(run.id,row.reference);
  if(toolDemo&&current()&&row?.checked&&!row.wrap&&!row.relief){
    browsing=false;controls();await openTool(toolDemo,toolDemo==="wrap");
  }
}
start().catch(e=>log(e.message,true));

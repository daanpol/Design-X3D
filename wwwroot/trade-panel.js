import {settings,compare,objectives,cycles,cautions} from "./trade-study.mjs";
const $=id=>document.getElementById(id);
const fmt=(x,n=1)=>x.toFixed(n);
function add(box,type,text=""){
  const node=document.createElement(type);node.textContent=text;box.append(node);return node;
}
function svg(type,attrs,text){
  const node=document.createElementNS("http://www.w3.org/2000/svg",type);
  for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v);
  if(text!=null)node.textContent=text;
  $("tradePlot").append(node);
  return node;
}
function plot(rows,front,selected,open,busy){
  const [key,,,digits]=objectives[+$("axis").value];
  const extent=k=>{
    const v=rows.map(r=>r[k]),a=Math.min(...v),b=Math.max(...v);
    const pad=(b-a||b||1)*.12;
    return [Math.max(0,a-pad),b+pad];
  };
  const [left,right]=extent("mass"),[low,high]=extent(key);
  const x=r=>62+315*(r.mass-left)/(right-left),y=r=>136-118*(r[key]-low)/(high-low);
  $("tradePlot").replaceChildren();
  if(!rows.length){svg("text",{x:202,y:84,"text-anchor":"middle"},"Waiting for a finished solid");return;}
  for(let j=0;j<=4;j++){
    const u=j/4,a=62+315*u,b=136-118*u;
    svg("path",{d:"M62 "+b+" H377 M"+a+" 18 V136",stroke:"#dae5e4","stroke-dasharray":"3 3"});
    svg("text",{x:54,y:b+4,"text-anchor":"end"},fmt(low+u*(high-low),digits));
    svg("text",{x:a,y:156,"text-anchor":"middle"},fmt(left+u*(right-left)));
  }
  for(const [i,r] of rows.entries()){
    const a=x(r),b=y(r),bad=r.item.reasons.length>0;
    const g=svg("g",{transform:"translate("+a+" "+b+")",class:"candidate"});
    const shape=(type,attrs)=>g.append(svg(type,attrs));
    if(r.item.id===selected)shape("circle",{r:10,fill:"none",stroke:"#ef7338","stroke-width":2});
    if(bad)shape("path",{d:"M-4 -4 L4 4 M-4 4 L4 -4",stroke:"#b45021","stroke-width":2});
    else shape("circle",{r:5,fill:front.includes(r)?"#008476":"white",stroke:"#007569","stroke-width":2});
    shape("circle",{r:11,fill:"transparent"});
    g.append(svg("text",{x:8,y:-6},String(i+1)));
    g.append(svg("title",{},r.item.recipe?.name+" · "+fmt(r.mass)+" g · "+fmt(r[key],digits)));
    if(!busy)g.onclick=()=>open(r.item.id);
  }
}

function solverTable(row,run,busy,active){
  $("independent").hidden=!row?.checked;
  if(!row?.checked)return;
  const report=row.independent;
  $("checkP2").disabled=busy||!active;
  $("checkP2").textContent=report?.checks?"Recheck STL":"Run NGSolve";
  const tb=$("dual").tBodies[0];
  tb.replaceChildren();
  $("dual").hidden=!report?.checks;
  const issues=cautions(row,run.brief,run);
  const p=$("tetStatus");p.className=issues.length?"issue":"";
  if(!report?.checks){
    p.textContent=report?.error||"Use the exact finished STL for a separate tetrahedral solve. A local Python environment with NGSolve is required.";
    return;
  }
  for(const [i,c] of report.checks.entries()){
    const a=row.checks[i],tr=tb.insertRow();
    for(const text of ["LC"+(i+1),fmt(a.maxMove,5),fmt(c.maxMove,5),fmt(a.peak,2),fmt(c.peak,2),
        fmt(100*(c.maxMove/a.maxMove-1))+"%"])tr.insertCell().textContent=text;
  }
  p.textContent=[...issues,report.solver,report.cells.toLocaleString("en-US")+" tets",
    "STL "+report.hash.slice(0,12),"volume change "+fmt(100*(report.volume/report.original-1),2)+"%",
    "patch areas "+report.patches.map(a=>fmt(100*a.ratio)+"%").join(" / ")].join(" · ")+
    ". Peak stresses depend on the mesh. Review contact assumptions and convergence.";
}

export function tradePanel({open,store,verify,title,warn}){
  let state,last;
  const inputs=objectives.map(([,text,unit],i)=>{
    if(i)$("axis").add(new Option(text+" · "+unit,i));
    const label=add($("weights"),"label",text);
    const slider=add(label,"input");
    Object.assign(slider,{type:"range",min:0,max:100,step:5});
    add(label,"output");
    slider.oninput=()=>{
      const weights=inputs.map(el=>+el.value);
      slider.nextElementSibling.value=slider.value;
      draw({...settings(state.run),weights});
    };
    slider.onchange=()=>{
      const weights=inputs.map(el=>+el.value);
      if(!weights.some(Boolean)){
        slider.value=5;weights[i]=5;slider.nextElementSibling.value=5;
      }
      store({...settings(state.run),weights});
    };
    return slider;
  });
  const sn=Array.from($("sn").querySelectorAll("input"));
  $("axis").onchange=()=>draw(settings(state.run));
  $("checkP2").onclick=verify;
  $("applyRates").onclick=()=>{
    if(![...sn,$("kgRate"),$("areaRate")].every(e=>e.reportValidity()))return;
    const curve=sn.some(el=>el.value!=="")?sn.map(el=>+el.value):null;
    try{cycles(1,curve);}catch(e){warn(e.message);return;}
    store({...settings(state.run),kg:+$("kgRate").value,cm2:+$("areaRate").value,curve});
  };
  function draw(pref){
    const {run,row,busy}=state;
    const {front,best,rows}=compare({...run,preferences:pref});
    const selected=rows.find(r=>r.item===row);
    $("tradeCount").textContent=front.length+" Pareto · "+rows.length+" solids";
    $("pickBest").disabled=!best||busy;
    $("pickBest").onclick=()=>open(best.id);
    const options=$("alternatives");
    options.replaceChildren();
    rows.forEach((r,i)=>{
      const btn=add(options,"button");
      btn.disabled=busy;
      btn.onclick=()=>open(r.item.id);
      btn.setAttribute("aria-pressed",r===selected);
      if(r.item.preview){const pic=add(btn,"img");pic.alt="";pic.src=r.item.preview;}
      add(btn,"b",(i+1)+" · "+(r.item.cageStep?"Cage "+r.item.cageStep.depth:r.item.wrap?"Wrap":r.item.recipe?.name.split(" · ")[0]||title(r.item)));
      add(btn,"span",fmt(r.mass)+" g · "+fmt(r.peak)+" MPa");
      const badge=add(btn,"small",r.item===best?"★ GPU choice":r.item.reasons.length?"Outside":front.includes(r)?"Pareto":"Dominated");
      if(r.item.reasons.length)badge.className="issue";
      btn.title=r.item.reasons.join(" · ")||title(r.item);
    });
    plot(rows,front,row?.id,open,busy);
    $("recommend").textContent=state.planning?"Set priorities for the next search. Zero excludes an objective. Cost uses editable example rates.":
      (best?"GPU choice · "+title(best)+". ":"No qualifying solid yet. ")+
      (selected?"Selected · €"+fmt(selected.cost,2)+" estimated · "+fmt(selected.amplitude,2)+" MPa reversed LC1"+
        (pref.curve?selected.life?" · "+Math.round(selected.life).toLocaleString("en-US")+" estimated cycles":" · outside S–N range":" · no fatigue curve")+". ":"")+
      "Only positive priorities count. Adjusting priorities re-ranks existing results.";
  }
  return value=>{
    state=value;
    const {run,busy,active,row}=state;
    $("trades").hidden=run?.brief.goal!=="frontier"||value.editing;
    if($("trades").hidden)return;
    const pref=settings(run);
    inputs.forEach((el,i)=>{el.value=pref.weights[i];el.nextElementSibling.value=el.value;});
    if(last!==run.id){
      $("kgRate").value=pref.kg;$("areaRate").value=pref.cm2;
      sn.forEach((el,i)=>el.value=pref.curve?.[i]??"");
      last=run.id;
    }
    $("priorities").disabled=$("estimates").disabled=busy||!active;
    $("axis").disabled=busy;
    $("tradeNote").textContent=run.polishNote?"Cage refinement stopped · "+run.polishNote:
      run.polished?"Cage check · "+(run.cageTrials?.length||0)+" attempted moves · "+(run.cageTrials||[]).filter(t=>t.to).length+" retained.":"";
    solverTable(row,run,busy,active);
    draw(pref);
  };
}

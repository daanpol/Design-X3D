import {structureView} from "./structure-view.js";
import {quadMesh} from "./wrap.mjs";
import {read} from "./projects.mjs";
import {signedMotion} from "./cage-search.mjs";
import {signedColour} from "./cage-panel.js";
import {missesFor,attemptsPerStep} from "./organic.mjs";
import {cautions} from "./trade-study.mjs";

const $=id=>document.getElementById(id);
const put=(id,t)=>$(id).textContent=t;
const axes=["thickness","bend","fillet"];
export const shapeControls=()=>Object.fromEntries(axes.map(k=>[k,+$(k).value]));
const number=(n,d=0)=>n==null?"—":n.toFixed(d);

// A rejected mesh can be inspected but cannot serve as the next parent.
// Fetch a single lineage at a time and discard stale reads on selection.
async function frames(root,cage,trials){
  const sources=new Map([[root.id,cage.points]]);
  const list=[{to:root.id,from:cage.points,points:cage.points,data:root,values:cage.points.map(()=>0)}];
  for(const t of trials){
    const from=sources.get(t.from);
    let points;
    if(t.trace){
      const flat=await read(t.trace,true);
      if(from&&flat?.length===3*from.length)points=from.map((_,i)=>[flat[3*i],flat[3*i+1],flat[3*i+2]]);
    }
    if(!points&&t.to)points=(await read(t.to,true))?.cage.points;
    if(!from||t.to&&!points)throw Error("Missing stored cage.");
    if(t.to)sources.set(t.to,points);
    if(!t.strategy)continue;
    const values=signedMotion({...cage,points:from},{points:points||from});
    list.push({to:t.to,from,points:points||from,failed:!points,data:t,values});
  }
  return list;
}

function comparison(root,end,run){
  const body=$("evoCompare");
  body.replaceChildren();
  const warnings=[];
  const percent=x=>(x>0?"+":"")+number(100*x,2)+"%";
  for(const [name,first,last] of [["GPU H8",root,end],["NGSolve P2",root.independent,end.independent]]){
    if(!first?.checks||!last?.checks){
      warnings.push(first?.error||last?.error||"Both endpoints need an independent check.");
      continue;
    }
    for(const [i,c] of first.checks.entries()){
      const after=last.checks[i],line=body.insertRow(),lc="LC"+(i+1);
      line.insertCell().textContent=name;
      line.insertCell().textContent=lc;
      for(const [k,d] of [["maxMove",5],["peak",2]]){
        const change=after[k]/c[k]-1;
        line.insertCell().textContent=number(c[k],d)+" → "+number(after[k],d);
        const delta=line.insertCell();
        delta.textContent=percent(change);
        if(change>0)delta.className="issue";
      }
    }
  }
  if(end.independent?.checks)warnings.push(...cautions(end,run.brief,run));
  put("evoCaution",warnings.length?"Review · "+warnings.join(" · "):
    "H8 uses the finished STL on a voxel grid. P2 uses a separate tetrahedral mesh. Local peaks depend on mesh resolution.");
  $("evoCaution").className=warnings.length?"issue":"";
}

export function evolutionPanel(open){
  let view,version=0,key="",list=[],frameId,at=0,cage,scene,limit,locked;
  const seek=$("evoSeek"),ticks=$("evoTicks"),play=$("evoPlay"),wire=$("evoWire");
  function pause(){
    cancelAnimationFrame(frameId);frameId=null;play.textContent="▶ Replay";
  }
  function draw(t=1){
    const f=list[at];
    const points=t===1?f.points:f.points.map((p,i)=>p.map((x,k)=>f.from[i][k]+t*(x-f.from[i][k])));
    view.surface(scene,quadMesh({...cage,points}),false,t===1?f.values:f.values.map(x=>t*x),limit,
      null,false,wire.getAttribute("aria-pressed")==="true"?cage.faces:null,signedColour);
  }
  function show(i,t=1){
    at=i;seek.value=i;
    const f=list[i],d=f.data,a=d.audit;
    for(const [j,btn] of [...ticks.children].entries())btn.setAttribute("aria-pressed",j===i);
    $("evoStep").className=f.to?"good":"issue";
    put("evoStep",i?"Trial "+i+" · "+d.strategy:"Starting wrap");
    const box=$("evoValues");box.replaceChildren();
    for(const [name,value] of [["Mass",number(d.mass,2)+" g"],["Motion",number(d.move,5)+" mm"],["Peak",number(d.peak,2)+" MPa"]]){
      if(d.mass==null)break;
      const line=document.createElement("div"),k=document.createElement("span"),v=document.createElement("b");
      line.className="row";k.textContent=name;v.textContent=value;line.append(k,v);box.append(line);
    }
    put("evoAudit",a?a.grow+" out · "+a.trim+" in · "+a.frozen+" held. "+a.paired+" rib pairs · "+a.junctions+" blend sites.":
      i?"No finished result.":cage.faces.length.toLocaleString("en-US")+" control quads. Each trial starts from the last retained shape.");
    put("evoReason",!i?"Reference for the three grid checks.":f.to?"Retained as step "+d.depth+" · all three GPU grids passed.":
      (f.failed?"Parent shown. ":"")+"Rejected · "+d.reasons.join(" · "));
    $("evoReason").className=f.to?"good":"issue";
    $("evoOpen").hidden=!f.to;
    $("evoOpen").disabled=locked;
    draw(t);
  }
  function replay(){
    if(frameId){pause();show(at);return;}
    play.textContent="Ⅱ Pause";
    show(0);
    let start=performance.now()+500,i=1;
    const tick=now=>{
      if(now>=start){
        const f=list[i],s=(now-start)/1000;
        // Hold evaluated endpoints. Return rejected moves to their own
        // parent before advancing, including the final failed proposal.
        const u=Math.max(0,Math.min(1,s/.8,f.to?1:(2.45-s)/.8));
        const blend=u*u*(3-2*u);
        if(at!==i)show(i,blend);
        else if(s<.9||!f.to&&s>=1.65)draw(blend);
        if(s>=(f.to?1.75:2.45)){
          if(++i===list.length){pause();show(list.findLastIndex(x=>x.to));return;}
          start=now;
        }
      }
      frameId=requestAnimationFrame(tick);
    };
    frameId=requestAnimationFrame(tick);
  }
  wire.onclick=()=>{wire.setAttribute("aria-pressed",wire.getAttribute("aria-pressed")!=="true");draw();};
  play.onclick=replay;
  seek.oninput=()=>{pause();show(+seek.value);};
  $("evoOpen").onclick=()=>{pause();open(list[at].to);};
  return ({run,row,file,g,visible,locked:busy,active,auto})=>{
    locked=busy;
    const root=visible&&(row.cageStep?file.base.row:row);
    const trials=visible?(run.cageTrials||[]).filter(t=>t.root===root.id):[];
    const moves=trials.filter(t=>t.strategy);
    if(visible){
      const last=trials.findLast(t=>t.to)?.to??root.id;
      if($("evoTools").dataset.root!==root.id){
        $("evoTools").dataset.root=root.id;
        for(const k of axes)$(k).value=moves.at(-1)?.params[k]??(k==="bend" ? .7 : 1);
      }
      const stalled=missesFor(run,row,+$("rise").value,shapeControls())>=attemptsPerStep;
      const blocked=locked||!active||last!==row.id;
      $("evoCheck").disabled=locked||!active;
      if(moves.length)comparison(run.items.find(r=>r.id===root.id),run.items.find(r=>r.id===last),run);
      for(const k of axes)$(k).disabled=blocked;
      $("evolve").disabled=blocked||stalled;
      put("evolve",auto?"Evolve shape →":"Evolve one trial →");
      put("evoNote",stalled?"Stopped after four rejected directions. Adjust a shape control to try a different search.":
        "Uses the same peak and trial limits. Stops after four misses. Checks the last retained STL with NGSolve.");
    }
    const next=moves.length?[root.id,trials.length,row.id,locked].join("/"):"";
    $("evoOpen").disabled=locked;
    if(next===key)return;
    key=next;
    const token=++version;
    pause();list=[];$("evolution").hidden=true;
    if(!next)return;
    const base=row.cageStep?file.base.cage:file.cage;
    frames(root,base,trials).then(items=>{
      if(token!==version)return;
      list=items;cage=base;scene=g;
      $("evolution").hidden=false;
      view??=structureView($("evoCanvas"));
      const n=moves.filter(t=>t.to).length;
      put("evoState",n+" retained · "+(moves.length-n)+" rejected");
      limit=list.reduce((v,f)=>f.values.reduce((a,x)=>Math.max(a,Math.abs(x)),v),0)||1;
      put("evoKey","±"+number(limit,3)+" mm");
      seek.max=moves.length;
      ticks.replaceChildren(...list.map((f,i)=>{
        const btn=document.createElement("button");
        btn.textContent=i?i+(f.to?" ✓":" ×"):"Start";btn.className=f.to?"good":"issue";
        btn.onclick=()=>{pause();show(i);};return btn;
      }));
      show(locked?moves.length:Math.max(0,list.findLastIndex(f=>f.to===row.id)));
    }).catch(e=>{
      if(token!==version)return;
      $("evolution").hidden=true;put("evoNote","Replay unavailable · "+e.message);
    });
  };
}

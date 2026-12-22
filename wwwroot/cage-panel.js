import {quadMesh} from "./wrap.mjs";
import {signedMotion} from "./cage-search.mjs";
import {retries} from "./cage-runner.mjs";

const $=id=>document.getElementById(id);
function add(box,tag,value){
  const node=document.createElement(tag);node.textContent=value;box.append(node);return node;
}
const fmt=(x,n=1)=>x==null?"—":x.toFixed(n);
const delta=(a,b)=>{const x=(a/b-1)*100;return (x>0?"+":"")+fmt(x)+"%";};

export function panel({run,row,active,locked,auto,choose}){
  const root=row.cageStep?run.items.find(i=>i.id===row.reference):row;
  const trials=run.cageTrials?.filter(t=>t.root===root.id)??[];
  if($("rise").dataset.start!==root.id){
    $("rise").dataset.start=root.id;
    $("rise").value=trials.at(-1)?.allowance??2;
  }
  const steps=[root,...run.items.filter(i=>i.cageStep&&i.reference===root.id)];
  const last=steps.at(-1),history=last!==row;
  const paused=retries(run,row,+$("rise").value)>=3;
  $("rise").disabled=locked||!active||history;
  $("attempts").disabled=locked||!active||!auto||history;
  if(!auto)$("attempts").value="1";
  $("optimise").disabled=locked||!active||history||paused;
  $("optimise").textContent=auto?"Optimise cage →":"Try one step →";
  $("sequence").replaceChildren();
  for(const [i,s] of steps.entries()){
    const btn=add($("sequence"),"button",(i?"Step "+i:"Start")+" · "+fmt(s.mass)+" g");
    btn.disabled=locked;btn.setAttribute("aria-pressed",s===row);
    btn.onclick=()=>choose(s.id);
  }
  const box=$("gains");
  box.replaceChildren();
  if(row.cageStep){
    for(const [name,x,y] of [["Mass",row.mass,root.mass],["Motion",row.move,root.move],["Peak stress",row.peak,root.peak],
      ["Turning",row.verification.surface.turn,root.verification.surface.turn]]){
      const el=add(box,"span",name+" ");
      add(el,"b",delta(x,y)).className=x<=y?"good":"issue";
    }
    const a=row.cageStep.audit;
    add(box,"span",a.frozen.toLocaleString("en-US")+" points held");
    const trial=trials.find(t=>t.to===row.id);
    if(trial?.grids?.length===2){
      const ratios=(before,after)=>after.map((r,i)=>r.peak/before[i].peak);
      const worst=Math.max(...ratios(root.checks,row.checks),
        ...trial.grids.flatMap(g=>ratios(g.before.checks,g.after.checks)));
      add(box,"span","3 grids · largest case rise "+fmt((worst-1)*100,2)+"% / "+trial.allowance+"% allowed");
    }
  }else add(box,"span","Starting wrap · "+fmt(root.peak,2)+" MPa · "+fmt(root.move,5)+" mm");
  $("cageNote").textContent=!active?"Historical wrap. The brief or locks have changed.":
    history?"Select the last step to continue the search.":
    paused?"Three rejected trials at this setting. The last passing cage is unchanged.":
    "Each step must weigh less and stay at least as stiff as the starting wrap in every load case on all three grids. Turning may increase by up to 1%.";
  $("trialDetails").hidden=!trials.length;
  $("trialCount").textContent=trials.length+(trials.length===1?" trial":" trials")+" · "+(steps.length-1)+
    (steps.length===2?" improvement":" improvements")+" · "+(trials.length-steps.length+1)+" rejected";
  $("trialLog").replaceChildren();
  for(const [k,t] of trials.entries()){
    const tr=add($("trialLog"),"tr","");
    for(const x of [k+1,t.mass?fmt(t.mass)+" g":"—",t.move?fmt(t.move,5)+" mm":"—",t.peak?fmt(t.peak,2)+" MPa":"—",fmt(t.turn,4)])add(tr,"td",x);
    add(tr,"td",t.to?"Step "+t.depth:t.reasons.join(" · ")).className=t.to?"good":"issue";
    tr.title="Peak rise limit "+t.allowance+"%"+(t.audit?" · "+t.audit.grow+" outward · "+t.audit.trim+" inward · "+t.audit.frozen+" held":"");
  }
}

export function signedColour(t){
  const end=t<0?[.07,.36,1]:[1,.26,.045];
  return [.83,.9,.91].map((c,k)=>c+(end[k]-c)*Math.abs(t));
}
export function movement(view,g,file,run){
  const cage=file.cage;
  const shifts=signedMotion(file.base.cage,cage);
  const siblings=run.items.filter(r=>r.cageStep&&r.reference===file.base.row.id);
  const max=Math.max(...siblings.map(s=>s.cageStep.span??0),...shifts.map(Math.abs))||1;
  const wire=$("wire").getAttribute("aria-pressed")==="true";
  view.surface(g,quadMesh(cage),false,shifts,max,null,false,wire?cage.faces:null,signedColour);
  const box=$("legend");box.replaceChildren();
  add(box,"b","−"+fmt(max,2));add(box,"i","");add(box,"b","+"+fmt(max,2)+" mm");
  $("stat").textContent="CONTROL CAGE · BLUE IN / ORANGE OUT";
}

const fmt=x=>x.toFixed(2);
const el=(tag,text)=>{const a=document.createElement(tag);a.textContent=text;return a;};
const name=r=>r.relief?+r.relief.radius.toFixed(3)+" mm":"Original";

// Mesh previews are deliberately separate from the selected project solid.
export function reliefPanel(box,inspect,read){
  let selected,source;
  return (base,study,action,locked=false)=>{
    box.hidden=!base;
    if(!base){source=selected=null;return;}
    if(source!==base.independent.meshKey){source=base.independent.meshKey;selected=base.id;}
    const refresh=()=>render();
    function render(){
      const head=el("div",""),actions=el("div","");
      head.className=actions.className="mr-row";
      head.append(el("h2","Local stress relief"));
      const button=(label,fn)=>{
        const b=el("button",label);b.onclick=fn;b.disabled=locked;return b;
      };
      box.replaceChildren(head);
      if(!study){
        head.append(button(action.auto?"Diagnose & test blends":"Diagnose peak",action));
        box.append(el("p","Check the finished surface for inside corners near mesh-sensitive peaks. Your original stays selected."+
          (action.auto?" Automatic mode runs up to two dual-solver trials. This can take several minutes.":"")));
        return;
      }
      const {plan,trials}=study;
      const next=plan.radii[trials.length];
      if(next&&plan.sites.length&&action)
        head.append(button(action.auto?"Test remaining blends":"Test "+name({relief:{radius:next}})+" blend",action));
      const info=el("div","");
      info.className="relief-sites";
      plan.cases.forEach((c,i)=>{
        const text="LC"+(i+1)+" · "+c.label+" · "+c.angle.toFixed(1)+"° bend · "+fmt(c.contact)+" mm to "+c.face+
          (c.bore==null?"":" · "+fmt(c.bore)+" mm to bore");
        info.append(el("div",text));
      });
      box.append(info);
      if(!plan.sites.length){
        box.append(el("p","No free corner qualifies. Review the support model, locked geometry and mesh before changing the part."));
        return;
      }
      if(!trials.length){
        box.append(el("p",plan.sites.length+" peak sites. Test additive rounding on a copy, then check every load with H8 and refined P2."));
        return;
      }
      const records=[base,...trials.filter(t=>t.independent)];
      const current=records.find(r=>r.id===selected)??base;
      for(const record of records){
        const b=button(name(record)+(record===base?"":record.reasons.length?" · rejected":" · retained"),()=>{
          selected=record.id;refresh();
        });
        b.setAttribute("aria-pressed",current===record);
        actions.append(b);
      }
      actions.append(el("small","Mesh preview · "+fmt(current.mass)+" g"));
      box.append(actions);
      for(const t of trials.filter(t=>t.error))box.append(el("p",name(t)+" · stopped · "+t.error));
      const table=el("div","");table.className="relief-values";
      for(const [i,c] of current.checks.entries()){
        const pair=(a,b)=>fmt(a)+(current===base?"":" → "+fmt(b));
        table.append(el("div","LC"+(i+1)+"   H8  "+pair(base.checks[i].peak,c.peak)+" MPa   /   P2  "+
          pair(base.independent.checks[i].peak,current.independent.checks[i].peak)+" MPa"));
      }
      box.append(table);
      if(current!==base){
        const verdict=el("p",current.reasons.length?current.reasons.join(" · "):"Retained as a separate revision for review.");
        if(current.reasons.length)verdict.className="issue";
        box.append(verdict);
      }
      inspect(current,read);
    }
    render();
  };
}

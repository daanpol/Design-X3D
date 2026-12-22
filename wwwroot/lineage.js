import {count,generation,plans,title,frontier,usable} from "./breeding.mjs";

const $=id=>document.getElementById(id);
const color=["#526275","#137b73","#6553ba","#b85d09","#1673bc"];
const hue=n=>n?color[1+(n-1)%(color.length-1)]:color[0];
function svg(parent,tag,attributes,text){
  const node=document.createElementNS("http://www.w3.org/2000/svg",tag);
  for(const [key,value] of Object.entries(attributes))node.setAttribute(key,value);
  if(text!=null)node.textContent=text;
  parent.append(node);return node;
}
function target(el,caption,click){
  el.setAttribute("role","button");el.setAttribute("tabindex","0");
  el.setAttribute("aria-label",caption);svg(el,"title",{},caption);
  el.onclick=click;
  el.onkeydown=e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();click();}};
}
function tree(study,active,select){
  const chart=$("treePlot"),cx=116,gap=187,box=150;
  const nodes=[{...study.base,name:"Source",generation:0,x:0,y:128}];
  for(let n=1;n<=count(study);n++){
    const group=plans(study,n);
    group.forEach((p,i)=>{
      const row=study.rows.find(t=>t.family===p.family);
      nodes.push({...p,...row,x:cx+(n-1)*gap,y:128+50*(i-(group.length-1)/2),pending:!row});
    });
  }
  const byId=new Map(nodes.map(t=>[t.family,t]));
  const ancestors=new Set([active]);
  for(const node of [...nodes].reverse())if(ancestors.has(node.family))
    for(const parent of node.parents??[])ancestors.add(parent);
  const width=nodes.at(-1).x+box+6;
  chart.setAttribute("viewBox","-2 0 "+width+" 256");
  chart.style.minWidth=Math.max(500,width*.9)+"px";
  chart.replaceChildren();
  for(const highlight of [false,true])for(const t of nodes){
    if(ancestors.has(t.family)!==highlight)continue;
    for(const parent of t.parents??[]){
      const a=byId.get(parent),left=a.x+(a.generation?box:79),mid=(left+t.x)/2;
      svg(chart,"path",{d:"M"+left+","+a.y+" C"+mid+","+a.y+" "+mid+","+t.y+" "+t.x+","+t.y,
        fill:"none",stroke:highlight?"#008576":"#ccd6da","stroke-width":highlight?2.1:1.2,opacity:highlight ? .9 : .82});
    }
  }
  for(const t of nodes){
    const x=t.x,y=t.y,selected=active===t.family,ready=!t.pending&&!t.failed;
    const g=svg(chart,"g",{transform:"translate("+x+" "+y+")","data-node":t.family});
    const stroke=ancestors.has(t.family)?"#008576":"#d6dfe2";
    svg(g,"rect",{x:0,y:-20,width:t.generation?box:79,height:40,rx:7,
      fill:selected?"#133b41":ancestors.has(t.family)?"#e6f6f1":"#fafcfc",stroke,"stroke-width":selected?2:1});
    const fg=selected?"white":ready?"#172d33":"#6c7d85";
    svg(g,"text",{x:9,y:-4,fill:fg,"font-weight":600,"font-size":12},title(t));
    const label=(t.generation?"G"+t.generation+"  ":"")+(ready?t.mass.toFixed(2)+" g":t.failed?"Rejected":"Pending");
    svg(g,"text",{x:9,y:11,fill:selected?"#abefda":hue(t.generation),"font-size":11,"font-family":"Consolas,monospace"},label);
    if(t.verdict?.length||t.reasons?.length)svg(g,"circle",{cx:box-10,cy:5,r:4,fill:"#e66c2d"});
    if(ready)target(g,title(t)+" · "+label,()=>select(t.generation,t.family));
  }
  const row=byId.get(active);
  $("ancestry").textContent=row?.generation?"Generation "+row.generation+" · "+title(row):"Original model";
  const scroll=chart.parentElement;
  if(scroll.scrollWidth>scroll.clientWidth&&row){
    const pos=row.x*chart.clientWidth/width;
    if(pos<scroll.scrollLeft||pos+box>scroll.scrollLeft+scroll.clientWidth)
      scroll.scrollLeft=Math.max(0,pos+box-scroll.clientWidth);
  }
}

function scatter(study,active,select){
  const el=$("paretoPlot"),metric=$("objective").value,stress=metric==="peak";
  const rows=[{...study.base,generation:0,move:Math.max(...study.base.checks.map(c=>c.maxMove))},...study.rows.filter(usable).map(t=>({...t,generation:generation(t)}))];
  const front=frontier(rows,metric);
  el.replaceChildren();
  function limits(key){
    const values=rows.map(t=>t[key]),lo=Math.min(...values),hi=Math.max(...values);
    const pad=(hi-lo||Math.max(hi,.001)*.1)*.09;
    return [lo-pad,hi+pad];
  }
  const [x0,x1]=limits("mass"),[y0,y1]=limits(metric);
  const x=t=>62+(t.mass-x0)/(x1-x0)*367,y=t=>203-(t[metric]-y0)/(y1-y0)*180;
  for(let i=0;i<5;i++){
    const a=62+i/4*367,b=203-i/4*180;
    for(const d of ["M62 "+b+"H429","M"+a+" 23V203"])svg(el,"path",{d,stroke:"#e3eaed",fill:"none"});
    svg(el,"text",{x:a,y:221,"text-anchor":"middle"},(x0+(x1-x0)*i/4).toFixed(1));
    svg(el,"text",{x:55,y:b+4,"text-anchor":"end"},(y0+(y1-y0)*i/4).toFixed(stress?2:4));
  }
  svg(el,"text",{x:244,y:242,"text-anchor":"middle"},"Mass · g");
  svg(el,"text",{x:62,y:13},stress?"H8 peak · MPa":"H8 motion · mm");
  svg(el,"path",{d:front.map((t,i)=>(i?"L":"M")+x(t)+" "+y(t)).join(" "),fill:"none",stroke:"#028370","stroke-width":2});
  const label=t=>(t.family==="source"?"Source":"G"+generation(t)+" · "+title(t))+" · "+t.mass.toFixed(2)+" g · "+t[metric].toFixed(stress?3:5)+(stress?" MPa":" mm");
  const selected=rows.find(t=>t.family===active);
  const note=$("tradeNote");
  const explain=t=>t?label(t)+(front.includes(t)?" · On frontier":" · Dominated"):"Select a screened design.";
  for(const t of rows.sort((a,b)=>Number(a===selected)-Number(b===selected))){
    const g=svg(el,"g",{"data-dot":t.family});
    if(t===selected)svg(g,"circle",{cx:x(t),cy:y(t),r:10,fill:"none",stroke:"#162e3e","stroke-width":1.8});
    svg(g,"circle",{cx:x(t),cy:y(t),r:t===selected?7:5.6,fill:hue(t.generation),stroke:"white","stroke-width":1.5});
    target(g,label(t),()=>select(t.generation,t.family));
    g.onmouseenter=g.onfocus=()=>note.textContent=explain(t);
    g.onmouseleave=g.onblur=()=>note.textContent=explain(selected);
  }
  note.textContent=explain(selected);
}

export function lineage(study,n,id,select,disabled){
  const panel=$("lineage");
  panel.hidden=count(study)<2;
  if(panel.hidden)return;
  const tabs=$("tabs");
  tabs.replaceChildren();
  for(let k=1;k<=count(study);k++){
    const b=document.createElement("button");
    b.textContent="Generation "+k;
    b.setAttribute("aria-pressed",k===n);b.style.setProperty("--group",hue(k));
    b.disabled=disabled;b.onclick=()=>select(k);
    tabs.append(b);
  }
  const choose=(k,id)=>{if(!disabled)select(k||n,id);};
  tree(study,id,choose);scatter(study,id,choose);
  $("objective").onchange=()=>scatter(study,id,choose);
  $("toggleTree").onclick=()=>{
    $("plots").hidden=!$("plots").hidden;
    $("toggleTree").textContent=$("plots").hidden?"Show lineage":"Hide lineage";
    $("toggleTree").setAttribute("aria-expanded",!$("plots").hidden);
  };
}

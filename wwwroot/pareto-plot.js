import {frontier,metrics} from "./pareto.mjs";

const svg=document.getElementById("plot");

function add(tag,attrs,text){
  const node=document.createElementNS("http://www.w3.org/2000/svg",tag);
  for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v);
  if(text!=null)node.textContent=text;
  svg.append(node);
  return node;
}

function scale(rows,metric,start,end){
  const values=rows.map(r=>r[metric.key]);
  let min=Math.min(...values),max=Math.max(...values);
  const gap=max===min?Math.max(.03*Math.abs(max),10**-metric.digits):.12*(max-min);
  min-=gap;max+=gap;
  const point=f=>start+f*(end-start);
  const digits=Math.max(0,Math.min(8,Math.ceil(-Math.log10((max-min)/4))+1));
  return {point:r=>point((r[metric.key]-min)/(max-min)),
    ticks:Array.from({length:5},(_,i)=>[point(i/4),(min+i*(max-min)/4).toFixed(digits)])};
}

export function draw(rows,results,active,choose,name){
  svg.replaceChildren();
  const mx=metrics[+document.getElementById("x").value],my=metrics[+document.getElementById("y").value];
  const X=scale(rows,mx,83,692),Y=scale(rows,my,209,22);
  for(const [x,v] of X.ticks){
    add("line",{x1:x,x2:x,y1:22,y2:209});
    add("text",{x,y:231,"text-anchor":"middle"},v);
  }
  for(const [y,v] of Y.ticks){
    add("line",{y1:y,y2:y,x1:83,x2:692});
    add("text",{x:74,y:y+4,"text-anchor":"end"},v);
  }
  add("text",{x:83,y:12},my.label+" ("+my.unit+")");
  add("text",{x:690,y:251,"text-anchor":"end"},mx.label+" ("+mx.unit+")");
  const pair=frontier(results.valid,[mx,my]).sort((a,b)=>a[mx.key]-b[mx.key]);
  const x=X.point,y=Y.point;
  if(pair.length>1)add("polyline",{points:pair.map(r=>x(r)+","+y(r)).join(" ")});
  const used=[];
  for(const r of rows){
    const valid=results.valid.includes(r);
    const cls=valid?results.front.includes(r)?"front":"dominated":"excluded";
    const label=name(r)+" · "+mx.label+" "+r[mx.key].toFixed(mx.digits)+" "+mx.unit+" · "+
      my.label+" "+r[my.key].toFixed(my.digits)+" "+my.unit;
    const g=add("g",{transform:"translate("+x(r)+" "+y(r)+")",role:"button",tabindex:0,
      class:cls+(active===r?" active":""),"data-index":r.index,"aria-label":label});
    const item=(tag,attrs,text)=>g.append(add(tag,attrs,text));
    item("title",{},label);
    item("circle",{r:11,class:"ring"});
    if(valid)item("circle",{r:6,class:"dot"});
    else item("path",{d:"M-5 -5L5 5M-5 5L5 -5"});
    // Keep every mark at its true coordinates, with a separate target for close or tied values.
    const side=x(r)>388?-1:1;
    const options=[-12,15,-37,40,-62,65,-87,90].flatMap(dy=>[side,-side].map(s=>[s*37,dy]));
    for(const [dx,dy] of options){
      const px=x(r)+dx,py=y(r)+dy;
      if(px<98||px>690||py<26||py>205||
          used.some(([i,j])=>Math.abs(i-px)<40&&Math.abs(j-py)<21)||
          rows.some(t=>t!==r&&Math.abs(x(t)-px)<30&&Math.abs(y(t)-py)<18))continue;
      used.push([px,py]);
      item("line",{x1:Math.sign(dx)*8,y1:Math.sign(dy)*3,x2:dx,y2:dy});
      item("rect",{x:dx-18,y:dy-10,width:36,height:20,rx:4});
      item("text",{x:dx,y:dy+4,"text-anchor":"middle"},r.index?"D"+r.index:"Base");
      break;
    }
    g.onclick=()=>choose(r);
    g.onkeydown=e=>{
      if(e.key==="Enter"||e.key===" "){
        e.preventDefault();choose(r);
        svg.querySelector('[data-index="'+r.index+'"]')?.focus();
      }
    };
  }
  const picked=svg.querySelector(".active");
  if(picked)svg.append(picked);
}

import {thumbnails} from "./cage-view.js";

const $=id=>document.getElementById(id);
const fmt=x=>x.toFixed(3);
const short=row=>row.index?"D"+row.index:"Base";
const gridName=row=>row.flow.width===192?"Fine":"Coarse";
const methodName=cfg=>cfg.method==="guided"?"Surrogate guided":"Pattern search";
const methodText={
  guided:"After the original and two crown trials, a Gaussian process ranks new shapes. It alternates between promising estimates and less explored shapes. CFD determines the final ranking.",
  pattern:"Each pair tests opposite changes in crown height or bias along the flow. The next pair starts from the best measured score so far."
};

export function describeMethod(){
  const cfg=$("method").value,penalty=+$("penalty").value;
  $("objective").textContent=penalty?
    "Add "+penalty+"% of original drag to the score per full move limit of RMS movement.":
    "Rank by simulated drag alone. The movement limit still applies.";
  $("methodNote").textContent=cfg==="guided"&&+$("rounds").value===1?
    "One round tests the two starting shapes only. Choose two or more rounds to guide the next proposals with the model.":methodText[cfg];
}

function element(tag,body,cls){
  const node=document.createElement(tag);
  if(body!=null)node.textContent=body;
  if(cls)node.className=cls;
  return node;
}

function recap(state){
  const done=state?.verdict;
  $("recap").hidden=!done;
  $("setup").hidden=!!done;
  $("formTitle").textContent=done?"Study complete":"Search settings";
  const task=state?.next,f=task?.forecast;
  $("pending").hidden=!task;
  if(task){
    const link=element("a","Inspect next cage ↗");
    link.href="cage.html?id="+task.geometry;link.target="_blank";link.rel="noopener";
    $("pending").replaceChildren(element("b","Next · "+task.name+" · "+gridName(task)+" grid"));
    if(f){
      $("pending").append(element("p","Predicted drag "+fmt(f.mean_n)+" N on coarse"+
        (f.pairs?" and "+fmt(f.fine_mean_n)+" N on fine":"")+". "+
        f.samples+" measured cases · "+f.considered.toLocaleString("en")+" shapes considered."));
    }
    $("pending").append(link);
  }
  if(!done)return;
  const cfg=state.config,leader=state.fine.find(t=>t.index===done.leader);
  const runs=state.rows.concat(state.fine);
  const total=runs.reduce((sum,t)=>sum+t.seconds,0);
  $("methodLabel").textContent=methodName(cfg);
  $("metrics").replaceChildren();
  for(const [label,value] of [
    ["Verified designs",state.rows.length+" · "+cfg.rounds+" rounds"],
    ["GPU runs",state.rows.length+" coarse + "+state.fine.length+" fine"],
    ["Tunnel time",Math.floor(total/60)+"m "+Math.floor(total%60)+"s"],
    ["Flow","+"+cfg.axis+" · "+cfg.speed+" m/s"],
    ["Duration",({1:"Short",2:"Standard",4:"Extended"})[cfg.cycles]],
    ["Move limit",cfg.limit+" mm"],
    ["Shape penalty",(cfg.penalty||0)+"%"],
    ["Machine travel",cfg.machine==="none"?"Unrestricted":cfg.machine]
  ]){
    const row=element("div",null,"line");
    row.append(element("span",label),element("b",value));
    $("metrics").append(row);
  }
  $("conditions").textContent="Material volume held at "+(state.volume/1000).toFixed(2)+" cm³. All perimeter controls and pins retained.";
  $("takeaway").replaceChildren(element("div",state.engineering?"Before engineering checks":"Fine-grid selection","sub"),
    element("strong",short(leader)+" · "+leader.name),
    element("div",fmt(state.fine[0].drag)+" → "+fmt(leader.drag)+" N"));
}

function forecasts(state,choose){
  const rows=state.rows.filter(r=>r.forecast);
  $("predictions").hidden=!rows.length;
  $("analytics").classList.toggle("single",!rows.length);
  if(!rows.length)return;
  const header=element("div",null,"forecast");
  header.append(...["Trial","Predicted","CFD","Error"].map(s=>element("span",s)));
  $("predictionRows").replaceChildren(header);
  let error=0;
  for(const row of rows){
    const f=row.forecast,delta=f.mean_n-row.drag;
    error+=Math.abs(delta);
    const card=element("button",null,"forecast");
    card.type="button";card.dataset.run=row.run;
    card.append(element("b",short(row)),element("span",fmt(f.mean_n)),element("span",fmt(row.drag)),
      element("span",(delta>0?"+":"")+fmt(delta)));
    card.append(element("small",row.name+" · "+f.samples+" training runs · "+f.considered.toLocaleString("en")+
      " shapes scored · model spread "+fmt(f.spread_n)+" N"));
    if(f.pairs){
      const checked=state.fine.find(t=>t.index===row.index);
      card.append(element("small",f.pairs+" grid pairs · Fine estimate "+fmt(f.fine_mean_n)+" N · "+
        (checked?"Fine CFD "+fmt(checked.drag)+" N":"No fine solve")));
    }
    card.onclick=()=>choose(row.index);
    $("predictionRows").append(card);
  }
  $("predictionNote").textContent="Mean absolute error "+(error/rows.length).toFixed(4)+" N across "+rows.length+
    (rows.length===1?" forecast.":" forecasts.")+" Predictions were saved before each solve. Spread describes model uncertainty only.";
}

function pareto(rows){
  const sorted=[...rows].sort((a,b)=>a.movement_mm-b.movement_mm||a.drag-b.drag);
  const front=[];
  for(const row of sorted)if(!front.length||row.drag<front.at(-1).drag)front.push(row);
  return front;
}

function scatter(rows,choose){
  const svg=$("frontier");
  svg.replaceChildren();
  const maxX=Math.max(...rows.map(r=>r.movement_mm),.1)*1.1;
  const values=rows.map(r=>r.drag);
  const lo=Math.min(...values),hi=Math.max(...values);
  const pad=Math.max((hi-lo)*.14,.001*hi);
  const x=v=>67+449*v/maxX,y=v=>187-153*(v-lo+pad)/(hi-lo+2*pad);
  const add=(tag,attrs,text,parent=svg)=>{
    const node=document.createElementNS(svg.namespaceURI,tag);
    for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v);
    if(text!=null)node.textContent=text;
    parent.append(node);return node;
  };
  add("text",{x:10,y:15},"Drag (N)");
  add("text",{x:287,y:230,"text-anchor":"middle"},"RMS movement (mm)");
  for(let i=0;i<5;i++){
    const v=lo-pad+i*(hi-lo+2*pad)/4,mm=maxX*i/4;
    add("line",{x1:67,x2:516,y1:y(v),y2:y(v),stroke:"#dce4e2"});
    add("text",{x:56,y:y(v)+4,"text-anchor":"end"},Number(v.toPrecision(4)));
    add("text",{x:x(mm),y:208,"text-anchor":"middle"},mm.toFixed(maxX<1?2:1));
  }
  const front=pareto(rows);
  add("polyline",{points:front.map(r=>x(r.movement_mm)+","+y(r.drag)).join(" "),
    fill:"none",stroke:"#158b80","stroke-width":2,"stroke-dasharray":"5 3"});
  const placed=[];
  for(const r of rows){
    const a=x(r.movement_mm),b=y(r.drag);
    const title=short(r)+" · "+r.name+" · "+fmt(r.drag)+" N · "+r.movement_mm.toFixed(2)+" mm";
    const g=add("g",{"data-run":r.run,tabindex:0,role:"button","aria-label":title});
    add("title",{},title,g);
    add("circle",{cx:a,cy:b,r:10,class:"halo"},null,g);
    add("circle",{cx:a,cy:b,r:5,fill:front.includes(r)?"#007b73":"#75869e"},null,g);
    const labelX=Math.max(86,Math.min(508,a));
    const off=[-12,22,-26,36].find(d=>b+d>14&&b+d<197&&
      placed.every(([px,py])=>Math.abs(labelX-px)>36||Math.abs(b+d-py)>14));
    if(off!=null){
      add("text",{x:labelX,y:b+off,"text-anchor":"middle"},short(r),g);
      placed.push([labelX,b+off]);
    }
    g.onclick=()=>choose(r);
    g.onkeydown=e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();choose(r);}};
  }
}

export function review(choose,name){
  let state,all,group,original,renderer,width,active;
  const previews=new Map();
  const selectRow=row=>choose(all.indexOf(row));
  function rank(){
    const weight=+$("weight").value;
    $("weightValue").textContent=weight+"%";
    const score=t=>t.drag+group[0].drag*weight/100*t.movement_mm/state.config.limit;
    const pick=group.reduce((a,b)=>score(b)<score(a)?b:a);
    $("prefer").textContent="View "+short(pick);
    $("prefer").onclick=()=>selectRow(pick);
  }
  function gallery(){
    group=width===192?state.fine:state.rows;
    const grid=gridName(group[0]);
    $("plotGrid").textContent=grid+" grid";
    $("resolution").querySelectorAll("button").forEach(button=>{
      button.setAttribute("aria-pressed",Number(button.dataset.width)===width);
      button.disabled=button.dataset.width==="192"&&!state.fine.length;
    });
    $("gallery").replaceChildren();
    for(const r of group){
      const card=element("button",null,"design");
      card.type="button";card.dataset.run=r.run;
      if(!previews.has(r.geometry)){
        const canvas=element("canvas");
        canvas.setAttribute("aria-hidden","true");
        renderer??=thumbnails();
        const points=original.points.map((p,i)=>p.map((v,k)=>v+original.direction[k]*r.shift[i]));
        renderer(canvas,{...original,points},state.domain);
        previews.set(r.geometry,canvas);
      }
      const top=element("div",null,"line"),bottom=element("div",null,"line");
      top.append(element("b",short(r)),element("span",name(r)));
      const saving=100*(1-r.drag/group[0].drag);
      bottom.append(element("strong",fmt(r.drag)+" N"),element("span",r.index?
        (saving>0?"+":"")+saving.toFixed(1)+"%":"Reference",saving>0?"good":""));
      card.append(top,previews.get(r.geometry),bottom);
      card.onclick=()=>selectRow(r);
      $("gallery").append(card);
    }
    $("trade").hidden=group.length<2||group.some(r=>!Number.isFinite(r.movement_mm));
    if(!$("trade").hidden){scatter(group,selectRow);rank();}
    $("analytics").hidden=$("trade").hidden&&$("predictions").hidden;
  }
  $("weight").oninput=rank;
  for(const btn of $("resolution").querySelectorAll("button")){
    btn.onclick=()=>{
      const next=+btn.dataset.width===192?state.fine:state.rows;
      selectRow(next.find(r=>r.index===active?.index)||next[0]);
    };
  }
  return {
    update(data,doc){
      recap(data);
      if(!data?.rows.length)return;
      if(!state||data.study!==state.study)$("weight").value=data.config.penalty||0;
      state=data;original=doc;width=null;
      all=state.rows.concat(state.fine);
      forecasts(state,choose);
    },
    select(row){
      if(!row)return;
      active=row;
      if(width!==row.flow.width){width=row.flow.width;gallery();}
      for(const node of $("designs").querySelectorAll("[data-run]")){
        node.setAttribute("aria-pressed",node.dataset.run===row.run);
      }
    }
  };
}

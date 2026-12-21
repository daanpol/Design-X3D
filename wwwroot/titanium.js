import {structureView} from "./structure-view.js";
import {resolveArm,preview} from "./arm-fields.mjs";
import {digest} from "./seat-record.mjs";

const $=id=>document.getElementById(id);
const fmt=(x,n=3)=>x.toFixed(n);
const pct=(before,after)=>fmt(100*(1-after/before),1)+"%";
const max=(r,key)=>r.checks.reduce((a,b)=>a[key]>=b[key]?a:b);
const names=["Original · Al","Same shape · Ti","First truss · Ti","Braced truss · Ti"];
const solvers={gpu:"WebGPU H8",p2:"NGSolve P2"};
const runs=s=>s.fine?{...solvers,fine:"H8 · 2 mm"}:solvers;
const grid={dims:[424,404,104],origin:[-352,-28,-52],h:1};
const pocket={dims:[172,170,125],origin:[-105,176,-62],h:1};
let report,models,view,options,trial,choice=3,mode="solid",load=2,annotations=[];

function row(table,cells,active=false){
  const tr=$(table).tBodies[0].insertRow();
  if(active)tr.className="active";
  for(const x of cells){
    const td=tr.insertCell();
    if(x instanceof Node)td.append(x);
    else td.textContent=x;
  }
  return tr;
}

function download(name,contents,type){
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([contents],{type}));
  a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),10000);
}

function csv(){
  const lines=["design,material,mass_kg,case,solver,move_mm,p95_MPa,peak_MPa,x_mm,y_mm,z_mm,stl_sha256"];
  models.forEach((s,i)=>{
    for(const [key,title] of Object.entries(runs(s)))for(const c of s[key].checks)
      lines.push([s.part.name,i?"Ti-6Al-4V":"Al",s.part.mass,report.cases[c.k].name,
                  title,c.move,c.p95,c.peak,...c.peakAt,s.part.hash].join(","));
  });
  download("MX5-material-study.csv",lines.join("\n"),"text/csv");
}

function overlay(project){
  const node=$("arrows");
  const {width:w,height:h}=node.getBoundingClientRect();
  node.innerHTML=annotations.map((check,i)=>{
    const [u,y]=project(check.peakAt);
    if(u<0||u>w/2||y<0||y>h)return "";
    const x=u+w*i/2;
    const a=Math.max(36,Math.min(w/2-36,u-45))+w*i/2,b=y<100?y+42:y-36;
    return '<path stroke="#ad3c15" stroke-width="1.5" d="M'+x+' '+y+' L'+a+' '+b+'"/>'+
      '<circle cx="'+x+'" cy="'+y+'" r="4" fill="#ed541e" stroke="white" stroke-width="2"/>'+
      '<text x="'+a+'" y="'+b+'" text-anchor="middle">'+fmt(check.peak,1)+' MPa</text>';
  }).join("");
}

function display(){
  const s=models[choice],t=trial||s.part;
  const stress=["stress","detail"].includes(mode);
  $("scale").hidden=!stress;
  annotations=[];
  let labels,note;
  if(stress){
    const detail=mode==="detail";
    const [a,b]=detail?[models[2],models[3]]:[s,s];
    const key=detail?"p2":"gpu";
    annotations=[a[key].checks[load],b.p2.checks[load]];
    const limit=5*Math.ceil(2*Math.max(...annotations.map(c=>c.p95))/5);
    $("scale").querySelector("span").textContent=limit+"+ MPa";
    view.surface(detail?pocket:grid,b.mesh,false,b.fields.p2[load],limit,
                 {mesh:a.mesh,field:a.fields[key][load],peak:limit});
    labels=detail?["First truss · P2","Braced · P2"]:Object.values(solvers);
    note=(detail?"Coilover junction":names[choice])+" · "+report.cases[load].name+
      ". Shared colour scale. Dots project whole-arm peak locations when in view.";
  }else if(mode==="shape"){
    const left=choice===0?3:choice===3?1:0;
    view.surface(grid,s.mesh,false,null,1,{mesh:models[left].mesh});
    labels=[left,choice].map(i=>names[i]+" · "+fmt(models[i].part.mass)+" kg");
    note=choice===1?"One STL, two materials. The mass changes with density.":"Aligned joint centres and cutters. Drag either side to orbit both parts.";
  }else{
    const mesh=trial?preview(trial,options):s.mesh;
    const tint=trial?[.55,.65,.71]:choice===0?[.68,.78,.82]:[.34,.73,.72];
    view.surface(grid,mesh,false,new Float32Array(mesh.positions.length/3),1,null,false,null,()=>tint);
    labels=[(trial?"Screen · "+t.name:names[choice])+" · "+fmt(t.mass)+" kg"];
    note=trial?"Simplified geometry for inspection only. "+(t.intersections?"Rejected due to intersecting triangles.":"GPU values cover all seven cases."):
        "Drag to orbit · Scroll to zoom · Five machined interfaces · "+t.faces.toLocaleString("en-US")+" triangles";
  }
  $("caption").replaceChildren(...labels.map(text=>Object.assign(document.createElement("span"),{textContent:text})));
  $("note").textContent=note;
  $("download").disabled=!!trial;
  for(const b of $("modes").children){
    b.setAttribute("aria-pressed",b.value===mode);
    b.disabled=!!trial&&b.value!=="solid";
  }
  for(const b of $("which").children)b.setAttribute("aria-pressed",!trial&&Number(b.value)===choice);
  $("results").tBodies[0].replaceChildren();
  $("cases").disabled=$("worst").disabled=!!trial;
  $("cases").value=String(load);
  if(trial){
    $("delta").textContent=t.name+" · GPU screening only · "+fmt(t.mass)+" kg";
    row("results",["H8 max",fmt(t.move),fmt(t.p95,1),fmt(t.peak,1)]);
    $("reading").textContent="Independent maxima. Choose a history state to view individual events.";
  }else{
    const mass=models[0].part.mass;
    $("delta").textContent=[
      "Aluminium reference from the original suspension study.",
      "Changing material alone adds "+fmt(t.mass-mass)+" kg. The original geometry is unchanged.",
      "The upper and lower chords save "+pct(models[1].part.mass,t.mass)+" of the titanium swap’s mass.",
      fmt(mass-t.mass)+" kg lighter than aluminium. "+pct(models[1].part.mass,t.mass)+" lighter than the titanium swap."
    ][choice];
    for(const key in solvers){
      const c=s[key].checks[load];
      row("results",[solvers[key],fmt(c.move),fmt(c.p95,1),fmt(c.peak,1)]);
    }
    $("reading").textContent=report.cases[load].name+" · "+
      fmt(Math.hypot(...report.cases[load].forces.ball)/1000,2)+" kN at the ball joint. "+
      "P95 is the stress exceeded in 5% of the volume.";
  }
  for(const b of $("rank").querySelectorAll("button"))
    b.setAttribute("aria-pressed",Number(b.value)===(trial?.id??(choice>=2?s.id:-1)));
}

function select(index,next="solid",candidate=null){
  choice=index;mode=next;trial=candidate;
  display();
  $("reset").click();
}

function inspect(r){
  if(r.preview)select(choice,"solid",r);
  else select(r.id===report.parent?2:3);
  $("viewer").scrollIntoView({block:"start"});
}

function filter(){
  const mass=+$("weight").value,travel=+$("travel").value;
  $("kg").value=fmt(mass,2)+" kg";
  $("mm").value=fmt(travel,2)+" mm";
  const reason=r=>!r.closed||r.intersections?"Mesh":r.mass>=mass?"Mass":r.move>travel?"Travel":
      $("bulk").checked&&r.p95>report.previous.p95?"P95":"";
  const rows=report.rows.slice().sort((a,b)=>Number(!!reason(a))-Number(!!reason(b))||a.peak-b.peak||a.mass-b.mass);
  const shortlist=rows.filter(r=>!reason(r)),best=shortlist[0];
  $("shortlist").textContent=shortlist.length+" of "+rows.length+" qualify. "+
    (best?"Lowest peak · "+best.name+" at "+fmt(best.peak,1)+" MPa.":"No design meets every limit.");
  $("inspect").disabled=!best;
  $("inspect").onclick=()=>best&&inspect(best);
  $("rank").tBodies[0].replaceChildren();
  for(const r of rows){
    const button=document.createElement("button");
    button.textContent=r.name;
    button.value=r.id;
    button.onclick=()=>inspect(r);
    button.setAttribute("aria-pressed",r.id===(trial?.id??(choice>=2?models[choice].id:-1)));
    const tr=row("rank",[button,fmt(r.mass),fmt(r.move),fmt(r.p95,1),fmt(r.peak,1),reason(r)||(r===best?"Best":"In")],r===best);
    if(reason(r))tr.classList.add("reject");
  }
  $("gallery").scrollTop=0;
}

function historyTable(){
  const heaviest=Math.max(...models.map(m=>m.part.mass));
  models.forEach((s,i)=>{
    const b=document.createElement("button");
    b.value=i;b.textContent=names[i];
    b.append(Object.assign(document.createElement("b"),{textContent:fmt(s.part.mass)+" kg"}));
    b.append(document.createElement("i"));
    b.lastChild.style.width=(100*s.part.mass/heaviest)+"%";
    b.onclick=()=>select(i,mode==="detail"?"solid":mode);
    $("which").append(b);
    for(const [key,title] of Object.entries(runs(s))){
      const move=max(s[key],"move"),peak=max(s[key],"peak");
      row("envelope",[names[i],fmt(s.part.mass),title,fmt(move.move),report.cases[move.k].name,
          fmt(max(s[key],"p95").p95,1),fmt(peak.peak,1),report.cases[peak.k].name],i===3);
    }
  });
  const a=models[2],b=models[3];
  $("explain").textContent="Twelve starting shapes led to the first truss. Its GPU peak guided six brace variants. The selected one adds "+
    Math.round(1000*(b.part.mass-a.part.mass))+" g. Peak stress changed from "+fmt(max(a.gpu,"peak").peak,1)+" to "+
    fmt(max(b.gpu,"peak").peak,1)+" MPa on H8 and from "+fmt(max(a.p2,"peak").peak,1)+" to "+fmt(max(b.p2,"peak").peak,1)+" MPa on P2.";
  $("trade").textContent="The braced arm exceeds the original 22 MPa P95 budget. Its worst P95 reaches "+
    fmt(max(b.gpu,"p95").p95,1)+" MPa on H8 and "+fmt(max(b.p2,"p95").p95,1)+" MPa on P2. The new targets cover mass and movement only.";
  $("verification").textContent="Braced truss · "+b.gpu.cells.toLocaleString("en-US")+" voxels · "+
    b.p2.cells.toLocaleString("en-US")+" tetrahedra · maximum sampled radius error "+
    fmt(Math.max(...Object.values(b.gauges)),4)+" mm · "+report.rows.filter(r=>r.intersections).length+" trial meshes excluded for self-intersections.";
}

async function init(){
  const url="examples/titanium/";
  report=await (await fetch(url+"study.json")).json();
  [models,options]=await Promise.all([
    Promise.all(report.models.map(s=>resolveArm(report,s,"examples/"+s.asset))),
    fetch(url+"options.bin").then(r=>r.arrayBuffer())
  ]);
  if(await digest(options)!==report.previews||models[0].part.hash!==models[1].part.hash)
    throw Error("Inconsistent material study");
  view=structureView($("model"),null,overlay);
  for(const [k,c] of report.cases.entries())$("cases").add(new Option(c.name,k));
  $("cases").onchange=()=>{load=+$("cases").value;display();};
  $("worst").onclick=()=>{
    load=["gpu","p2"].map(k=>max(models[choice][k],"move")).sort((a,b)=>b.move-a.move)[0].k;
    display();
  };
  for(const b of $("modes").children)b.onclick=()=>{
    if(b.value==="detail")load=1;
    select(b.value==="detail"?3:choice,b.value,b.value==="solid"?trial:null);
  };
  $("reset").onclick=()=>{
    const wide=$("stage").clientWidth/$("stage").clientHeight>1.55;
    if(wide&&mode==="solid")view.along([-.7,1,-.60],1.28);
    else view.along([-.32,1,-.77]);
  };
  $("top").onclick=()=>view.along([0,1,-.99999]);
  $("side").onclick=()=>view.along([1,0,-.12]);
  $("model").ondblclick=$("reset").onclick;
  // Refit only when the wide desktop framing stops fitting or becomes available.
  let wide=$("stage").clientWidth/$("stage").clientHeight>1.55;
  new ResizeObserver(()=>{
    const now=$("stage").clientWidth/$("stage").clientHeight>1.55;
    if(wide!==now&&mode==="solid")$("reset").click();
    wide=now;
  }).observe($("stage"));
  $("download").onclick=()=>download("MX5-"+(choice?"Ti":"Al")+"-"+models[choice].part.name+"-concept.stl",models[choice].bytes,"model/stl");
  $("csv").onclick=csv;
  $("csv").disabled=false;
  for(const id of ["weight","travel","bulk"])$(id).oninput=filter;
  $("defaults").onclick=()=>{
    $("weight").value=report.limits.mass;
    $("travel").value=report.limits.move;
    $("bulk").checked=false;
    filter();
  };
  historyTable();
  $("defaults").click();
  select(3);
  $("busy").hidden=true;
}
init().catch(e=>{$("busy").hidden=false;$("busy").textContent=e.message;console.error(e);});

import {structureView} from "./structure-view.js";
import {readStl} from "./mesh.js";
import {borePlan,cutSurface} from "./bores.mjs";
import {quadMesh,subdivide,cageObj} from "./wrap.mjs";
import {read} from "./projects.mjs";

const $=id=>document.getElementById(id);
function element(tag,text){
  const node=document.createElement(tag);node.textContent=text;return node;
}
function download(name,data,type){
  const a=element("a","");a.href=URL.createObjectURL(new Blob([data],{type}));a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),10000);
}
// Split display normals at the cutter rims. The file retains its shared
// geometry and never uses these additional shading vertices.
function shadeWalls(mesh,plan){
  const {positions:p,indices:t}=mesh;
  const n=p.length/3,wall=new Int32Array(n).fill(-1);
  const normals=new Float32Array(p.length*2),positions=new Float32Array(p.length*2);
  positions.set(p);positions.set(p,p.length);
  for(const [j,b] of plan.entries()){
    const [a,d,c]=b.axis;
    for(let i=0;i<p.length;i+=3){
      const x=p[i]-b.center[0],y=p[i+1]-b.center[1],z=p[i+2]-b.center[2],h=a*x+d*y+c*z;
      if(h<b.low-b.extra||h>b.high+b.extra)continue;
      const u=h*a-x,v=h*d-y,w=h*c-z;
      if(Math.abs(Math.sqrt(u*u+v*v+w*w)-b.radius)>Math.max(.001,b.radius*.0001))continue;
      wall[i/3]=j;
      const k=i+p.length;
      normals[k]=u;normals[k+1]=v;normals[k+2]=w;
    }
  }
  const indices=t.slice();
  for(let i=0;i<t.length;i+=3){
    const a=3*t[i],b=3*t[i+1],c=3*t[i+2];
    if(wall[t[i]]>=0&&wall[t[i]]===wall[t[i+1]]&&wall[t[i]]===wall[t[i+2]]){
      indices[i]+=n;indices[i+1]+=n;indices[i+2]+=n;
      continue;
    }
    const x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2];
    const u=p[c]-p[a],v=p[c+1]-p[a+1],w=p[c+2]-p[a+2];
    for(const j of [a,b,c]){
      normals[j]+=y*w-z*v;normals[j+1]+=z*u-x*w;normals[j+2]+=x*v-y*u;
    }
  }
  return {positions,normals,indices};
}
async function source(){
  const url=new URL(location.href),id=url.searchParams.get("project"),item=url.searchParams.get("item");
  if(!id&&!item){
    $("back").href="studio.html?optimise=1";
    return (await fetch("examples/arm-cage.json")).json();
  }
  const project=await read(id);
  const study=project?.runs?.find(r=>r.items.some(i=>i.id===item&&i.wrap&&i.checked));
  if(!study)throw Error("Select a saved subdivision wrap in this browser.");
  const {cage}=await read(item,true);
  const {g:{dims,origin,h},features}=await read(id,true);
  $("back").href="studio.html?project="+encodeURIComponent(id);
  return {cage,g:{dims,origin,h},features,name:project.name};
}
async function start(){
  const buttons=[...document.querySelectorAll("[data-mode]")];
  buttons.forEach(b=>b.disabled=true);
  const {cage,g,name,features}=await source(),plan=borePlan(features,cage.pitch);
  $("source").textContent=name;
  $("quads").textContent=cage.faces.length.toLocaleString("en-US")+" control faces";
  const view=structureView($("part"),()=>{});
  const raw=quadMesh(cage);
  view.surface(g,raw,false,null,1,null,false,cage.faces);
  const result=await cutSurface(cage,plan);
  const cut=shadeWalls(readStl(result.bytes),plan);
  let before;
  function show(mode){
    const pair=mode==="pair",wire=mode==="cage";
    if(pair||mode==="before")before??=quadMesh(subdivide(subdivide(cage)));
    const mesh=wire?raw:mode==="before"?before:cut;
    for(const btn of buttons)btn.setAttribute("aria-pressed",btn.dataset.mode===mode);
    $("stat").textContent=wire?"CONTROL CAGE · UNCUT":mode==="before"?"LEVEL 2 · UNCUT":
      pair?"LEVEL 2  /  BOOLEAN DIFFERENCE":result.shell.faces.toLocaleString("en-US")+" TRIANGLES · CLOSED";
    $("labels").hidden=!pair;
    view.surface(g,mesh,false,null,1,pair?{mesh:before}:null,false,wire?cage.faces:null);
  }
  for(const btn of buttons){btn.disabled=false;btn.onclick=()=>show(btn.dataset.mode);}
  const ok=result.checks.every(c=>c.ok);
  const fmt=v=>v==null?"Incomplete":v.toFixed(5)+" mm";
  const worst=Math.max(...result.checks.map(c=>c.error??Infinity));
  const measured=result.checks.reduce((n,c)=>n+c.count,0);
  const stats=[["Boolean cuts",plan.length],["Radial samples",measured+" / "+plan.length*240],
    ["Max radial error",Number.isFinite(worst)?fmt(worst):"Incomplete"],["Open edges",result.shell.boundaryEdges]];
  for(const [label,value] of stats){
    const div=element("div",label);div.append(element("strong",value));$("metrics").append(div);
  }
  function align(i){
    $("cut").value=0;$("cut").oninput();view.along(plan[i].axis);
  }
  result.checks.forEach((c,i)=>{
    const btn=element("button","Ø "+Number((c.radius*2).toFixed(4))+" mm");
    const status=element("span",c.ok?"Δr "+fmt(c.error):c.clear?"Review fit":"Blocked");
    status.className=c.ok?"good":"issue";btn.append(status);
    btn.title="Bore "+(i+1)+" · centre ["+plan[i].center.map(x=>+x.toFixed(3)).join(", ")+"] mm";
    btn.onclick=()=>align(i);$("bores").append(btn);
  });
  $("feedback").textContent=ok?"One closed shell · "+((result.original-result.volume)/1000).toFixed(3)+" cm³ removed · all gauges pass through.":
    "One or more bores failed. Check the axes, depth and material around each opening before exporting.";
  $("feedback").classList.toggle("warn",!ok);
  $("solid").disabled=!ok;
  $("obj").disabled=$("axis").disabled=$("fit").disabled=$("cut").disabled=false;
  $("solid").onclick=()=>download("design-x3d-bored.stl",result.bytes,"model/stl");
  $("obj").onclick=()=>download("design-x3d-cage.obj",cageObj(cage,plan),"text/plain");
  $("axis").onclick=()=>align(0);
  $("cut").oninput=()=>{view.cut(+$("cut").value/100);$("pct").textContent=$("cut").value+"%";};
  function reset(){
    $("cut").value=0;$("cut").oninput();
    if(plan.every(b=>Math.abs(b.axis[1])>.999))view.along([.185,.97,-.135]);
    else view.reset();
  }
  $("fit").onclick=reset;
  show(innerWidth<740?"after":"pair");
  reset();
}
start().catch(e=>{$("feedback").textContent=e.message;$("feedback").classList.add("warn");});

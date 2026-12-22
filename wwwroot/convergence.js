import {meshReview} from "./mesh-review.js";

const $=id=>document.getElementById(id);
const inspect=meshReview($("meshPanel"));
const cache=new Map();
async function input(name){
  const res=await fetch("convergence-arm/"+name);
  if(!res.ok)throw Error("Could not load "+name);
  return res;
}
function show(item){
  for(const id of ["start","final"])$(id).setAttribute("aria-pressed",id===item.id);
  const levels=item.independent.convergence.levels;
  $("subtitle").textContent="Aluminium · "+item.mass.toFixed(2)+" g · "+item.checks.length+
    " static loads. Choose P2 or a refinement pass in the table to inspect its mesh.";
  inspect(item,key=>{
    if(!cache.has(key))cache.set(key,Promise.all(levels.map(async(_,i)=>(await input(key+i+".bin")).arrayBuffer())));
    return cache.get(key);
  });
  const result=(level,k)=>Math.max(...level.checks.map(c=>c[k]));
  $("insights").replaceChildren(...[
    ["peak","Maximum stress","MPa",2],["maxMove","Maximum motion","mm",5],["p95","Highest volume-weighted P95","MPa",2]
  ].map(([k,title,unit,d])=>{
    const a=result(levels[0],k),b=result(levels.at(-1),k);
    const el=document.createElement("div"),value=document.createElement("b");
    value.textContent=a.toFixed(d)+" → "+b.toFixed(d)+" "+unit;
    if(k==="peak")value.className="issue";
    el.append(title,value);return el;
  }));
  $("interpretation").hidden=false;
}
try{
  const parts=await (await input("results.json")).json();
  for(const item of parts)$(item.id).onclick=()=>show(item);
  show(parts.find(i=>i.id==="final"));
}catch(e){$("subtitle").textContent=e.message;}

import {meshReview} from "./mesh-review.js";
import {reliefPanel} from "./relief-panel.js";

const $=id=>document.getElementById(id);
async function input(name){
  const res=await fetch(name);
  if(!res.ok)throw Error("Could not load "+name);
  return res;
}
try{
  const study=await (await input("relief-arm/results.json")).json();
  const base=(await (await input("convergence-arm/results.json")).json())
    .find(r=>r.independent.hash===study.plan.hash);
  if(!base)throw Error("The recorded trials refer to a different original STL.");
  const cache=new Map();
  const read=key=>{
    const row=[base,...study.trials].find(t=>t.independent.meshKey===key);
    const dir=row===base?"convergence-arm/":"relief-arm/";
    if(!cache.has(key))cache.set(key,Promise.all(row.independent.convergence.levels.map(async(_,i)=>
      (await input(dir+key+i+".bin")).arrayBuffer())));
    return cache.get(key);
  };
  reliefPanel($("reliefPanel"),meshReview($("meshPanel")),read)(base,study);
  $("subtitle").textContent="Both blends were rejected. Select a radius to compare stress with the original. The corner measurements refer to the original STL.";
  $("interpretation").hidden=false;
}catch(e){$("subtitle").textContent=e.message;}

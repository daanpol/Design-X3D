import {families} from "./alternatives.mjs";
import {signedMotion} from "./cage-search.mjs";

export const generation=t=>t.generation??1;
export const cohort=(study,n)=>study.rows.filter(t=>generation(t)===n);
export const count=study=>1+(study.generations?.length??0);
export const initial=families.map(([family,name])=>({family,name,generation:1,parents:["source"]}));
export const plans=(study,n)=>n===1?initial:study.generations[n-2];
export const title=t=>t.name??initial.find(x=>x.family===t.family)?.name??"Source";
export const usable=t=>!!t.hash&&!t.failed&&!t.reasons?.length&&Number.isFinite(t.score);

// This frontier describes the currently plotted objectives, independently
// of the verification vetoes. A tied objective needs a strict win elsewhere.
export function frontier(rows,metric="move"){
  const pool=rows.filter(t=>Number.isFinite(t.mass)&&Number.isFinite(t[metric])&&
    (t.family==="source"||usable(t)));
  return pool.filter(a=>!pool.some(b=>b.mass<=a.mass&&b[metric]<=a[metric]&&
    (b.mass<a.mass||b[metric]<a[metric]))).sort((a,b)=>a.mass-b.mass);
}

// Use prior shapes as experimental traits. Never inherit boundary conditions,
// a verified flag or an accepted design, even from a passing parent.
export function breed(study){
  const n=count(study)+1,prev=cohort(study,n-1),seen=new Set();
  const pool=prev.filter(usable).sort((a,b)=>a.score-b.score||a.family.localeCompare(b.family))
    .filter(t=>!seen.has(t.hash)&&seen.add(t.hash));
  if(pool.length<2)return [];
  const [best,second]=pool;
  const extreme=(metric,other)=>pool.filter(t=>t!==other).sort((a,b)=>a[metric]-b[metric]||a.score-b.score)[0];
  const lean=extreme("mass",best),low=extreme("peak",best),stiff=extreme("move",lean);
  function child(code,name,a,b,weight,mutation,strength,bias=0){
    return {family:"g"+n+"-"+code,generation:n,name,parents:[a.family,b.family],
      weight,mutation,strength:strength*Math.pow(.82,n-2),bias};
  }
  return [
    child("hybrid","Balanced blend",best,second,.52,"fillet",.75),
    child("trim","Lean core",lean,stiff,.82,"transfer",.48,-.17),
    child("brace","Selective ribs",best,low,.68,"ribs",.65,.18),
    child("root","Smooth junctions",low,best,.72,"fillet",1.25,-.16)
  ];
}

// Cross over signed normal displacements relative to the locked source,
// then add a mutation driven by the lead parent's newly solved H8 field.
// The cage solver applies its freedom mask and travel cap after this step.
export function inherit(source,parents,plan,field){
  for(const p of parents)if(p.points.length!==source.points.length||p.pitch!==source.pitch||
    p.faces.length!==source.faces.length||p.faces.some((f,i)=>f.some((x,k)=>x!==source.faces[i][k])))
    throw Error("Incompatible parent cage topology.");
  const [a,b]=parents.map(p=>signedMotion(source,p));
  const {free,offset,demand}=field,h=source.pitch;
  field.offset=offset.map((mutation,i)=>{
    if(!free[i])return 0;
    const w=Math.min(.95,Math.max(.05,plan.weight+plan.bias*demand[i]));
    const move=(a[i]*w+b[i]*(1-w))/h+mutation*plan.strength;
    if(!Number.isFinite(move))throw Error("Invalid inherited displacement.");
    return move;
  });
}

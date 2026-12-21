import assert from "node:assert/strict";
import {sample,lookup,grid,regions} from "../wwwroot/volume.mjs";
import {post} from "../wwwroot/study-runner.mjs";
import {arm,defaults,model,edit,nextStep,winner} from "../wwwroot/studio.mjs";
import {alignParent,compareRoute,designs,direction,distance,galleryRows,guide} from "../wwwroot/families.mjs";

const seed=arm(sample(48)),brief={...defaults(seed.s),keep:48,goal:"gallery"};
const m=model(seed,[],brief);
assert.deepEqual(direction(m.g,m.zones),[0,2,1,1]);
const other=grid([7,9,10],[0,0,0],2,()=>true);
const {zones}=regions(other,{fixed:3,loaded:2,marks:[]});
assert.deepEqual(direction(other,zones),[1,2,0,-1]);
const routes=designs();
assert.equal(routes.length,20);
assert.equal(new Set(routes.map(x=>x.name)).size,20);
const weights=routes.map(recipe=>guide(m.g,m.zones,recipe));
for(const [i,w] of weights.entries()){
  assert.ok(w.every((x,j)=>m.zones[j]?x===1:Number.isFinite(x)&&x>0));
  for(let j=0;j<i;j++)assert.ok(w.some((x,k)=>Math.abs(x-weights[j][k])>.05));
}
const vox=Uint8Array.of(0,1,1,0),b=Uint8Array.of(1,1,0,1),locks=Uint8Array.of(1,0,0,0);
assert.equal(distance(vox,b,locks),2/3);
assert.equal(distance(vox,b,new Uint8Array(4)),.75);
assert.equal(compareRoute(vox,locks,new Map([["A",vox]])).duplicate,true);
assert.equal(compareRoute(vox,locks,new Map(),vox).duplicate,true);
assert.equal(compareRoute(vox,locks,new Map([["A",b]])).duplicate,false);
const parent=Uint8Array.from(m.g.xyz,([x,y])=>+(x<18||y===5));
const pad=edit(m,lookup(m.g,22,2,12),2,5,true);
const fresh=model(seed,[pad],brief);
const remapped=alignParent(m.g,parent,fresh.g);
assert.ok(pad.cells.every(k=>fresh.zones[fresh.g.cells[k]]===4));
for(const [k,i] of m.g.cells.entries())if(i>=0)assert.equal(remapped[fresh.g.cells[k]],parent[i]);
assert.throws(()=>alignParent(m.g,parent,{...fresh.g,h:1}));
const kids=designs(routes[5]);
assert.equal(kids.length,4);
for(const c of kids){
  const w=guide(fresh.g,fresh.zones,c,remapped);
  const alternate=guide(fresh.g,fresh.zones,c,remapped.map(x=>1-x));
  assert.ok(w.some((x,i)=>x!==alternate[i]));
  assert.ok(w.every((x,i)=>!fresh.zones[i]||x===1));
  assert.throws(()=>guide(fresh.g,fresh.zones,c,parent));
}
const run={brief,items:[]};
for(let i=0;i<20;i++){
  const r=nextStep(run,15,2.5);
  assert.deepEqual(r.recipe,routes[i]);
  run.items.push({...r,id:String(i),error:i===7?"invalid":undefined,duplicate:i===8});
}
assert.equal(galleryRows(run).length,18);
assert.equal(winner(run),undefined);
for(const {base} of galleryRows(run)){
  const s=nextStep(run,15,2.5);
  assert.equal(s.parent,base.id);
  run.items.push({...s,id:"s"+base.id,checked:true,mass:+base.id,reasons:base.id==="0"?["over"]:[]});
}
assert.equal(nextStep(run,15,2.5),null);
assert.equal(winner(run).id,"s1");
run.items.push({...winner(run),reference:"s1",id:"blend",mass:.4});
assert.equal(galleryRows(run)[1].item.id,"blend");
assert.equal(nextStep(run,15,2.5),null);
const originalFetch=globalThis.fetch;
try{
  let attempts=0;
  const c=new AbortController();
  globalThis.fetch=async()=>new Response("null",{status:++attempts===1?409:200});
  assert.ok((await post("/structure/finish","{}",c.signal)).ok);
  assert.equal(attempts,2);
  attempts=0;
  await assert.rejects(post("/geometry/inspect","{}",c.signal));
  assert.equal(attempts,1);
  attempts=0;
  const pending=post("/structure/finish","{}",c.signal);
  setTimeout(()=>c.abort(),10);
  await assert.rejects(pending,{name:"AbortError"});
  assert.equal(attempts,1);
}finally{globalThis.fetch=originalFetch;}
console.log("Passed 20 preferences, alternative axis, diversity, lock remapping and resumable solid queue.");

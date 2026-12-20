import assert from "node:assert/strict";
import {arm,defaults,edit,model,preflight,machines,millAccess,score,winner,nextStep,finishOptions} from "../wwwroot/studio.mjs";
import {sample,lookup,grid} from "../wwwroot/volume.mjs";
import {projectField,extent} from "../wwwroot/surface-field.mjs";

const seed=arm(sample(48)),b=defaults(seed.s),m=model(seed,[],b);
assert.equal(m.locks,1248);
assert.equal(preflight(m,b),"");
assert.match(preflight(m,{...b,machine:"h2d"}),/Material conflict/);
assert.match(preflight(m,{...b,travel:[12,12,12]}),/Travel conflict/);
assert.match(preflight(m,{...b,keep:10}),/Locks require/);
const pad=edit(m,lookup(m.g,22,2,12),2,5,true);
assert.equal(pad.cells.length,13);
assert.throws(()=>edit(m,lookup(m.g,0,2,12),0,3,true),/locked/);
for(const autonomy of [0,1,2]){
  const n=model(seed,[pad],{...b,autonomy});
  assert.equal(n.g.xyz.length,m.g.xyz.length+13);
  assert.ok(pad.cells.every(k=>n.zones[n.g.cells[k]]&4));
  for(const [k,i] of m.g.cells.entries())if(i>=0&&m.zones[i])assert.ok(n.zones[n.g.cells[k]]&m.zones[i]);
  assert.throws(()=>edit(n,lookup(n.g,22,1,12),2,2,true),/locked/);
}
assert.equal(m.g.cells[pad.cells[0]],-1);
assert.equal(seed.s.marks.length,0);
assert.deepEqual(finishOptions(m.g),{mode:"smooth",pitch:.36});
const g=grid([2,2,3],[0,0,0],1,()=>true),mask=new Uint8Array(12).fill(1);
assert.equal(millAccess(g,mask),0);
mask[5]=0;
assert.equal(millAccess(g,mask),1);
const part={kind:"smooth",mass:51,move:.08,checked:true,span:[10,10,10],reasons:[],id:"solid"};
assert.deepEqual(score(b,100,part),[]);
assert.equal(score(b,100,{...part,move:NaN,mass:NaN}).length,2);
assert.equal(score({...b,machine:"mill",travel:machines.mill.travel},100,{...part,hidden:1}).length,1);
const run={brief:b,items:[]};
for(const [keep,move] of [[50,.08],[40,.12],[45,.097]]){
  assert.deepEqual(nextStep(run,16),{kind:"voxel",keep});
  run.items.push({id:String(keep),kind:"voxel",mass:keep,move,keep,reasons:[]});
}
assert.equal(winner(run),undefined);
for(const keep of [40,45,50]){
  assert.deepEqual(nextStep(run,16),{parent:String(keep),kind:"smooth",keep});
  run.items.push({...part,keep,parent:String(keep),move:keep===40?.10001:.08,reasons:keep===40?["motion"]:[]});
}
assert.deepEqual(nextStep(run,16),{kind:"voxel",keep:43});
run.items.push({...part,kind:"gyroid",id:"wrong",mass:41});
assert.equal(winner(run).id,"solid");
const mesh={positions:[0,0,0,1.5,1.5,2.5,7,7,7]};
assert.deepEqual(extent(mesh),[7,7,7]);
const a=projectField(mesh,g,Uint8Array.from(g.cells),mask);
assert.equal(a.misses,1);
assert.equal(a.stress[1],11);
assert.ok(Number.isNaN(a.stress[2]));
console.log("Passed lock replay, budgets, manufacturing, ranking and field projection.");

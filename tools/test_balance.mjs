import assert from "node:assert/strict";
import {readFile,mkdir,writeFile} from "node:fs/promises";
import {finish,judgeStep} from "../wwwroot/seat-study.mjs";
import {digest,displacements,replay,wallAtLoad} from "../wwwroot/seat-record.mjs";
import {wallRings,inspectStock,collarDemand,redistribution,moveStock} from "../wwwroot/redistribute.mjs";
import {cageObj} from "../wwwroot/wrap.mjs";
import {readStl} from "../wwwroot/mesh.js";
import {ply} from "../wwwroot/surface-field.mjs";

const src=new URL("../wwwroot/examples/",import.meta.url);
const json=async name=>JSON.parse(await readFile(new URL(name+".json",src)));
const {steps,plan,transfer}=await json("balance-run");
const old=await json("seat-run"),{cage}=await json("arm-cage");
const out=process.argv[2];
if(out)await mkdir(out,{recursive:true});
assert.equal(steps.length,4);
assert.deepEqual(plan,old.plan);
assert.equal(steps[0].summary.hash,old.steps[0].summary.hash);
const rings=wallRings(plan,transfer.wall),root=steps[0].summary;
let previous=root;
for(const item of steps){
  const step=replay(cage,item),{summary:s}=step,i=s.i;
  const cut=await finish(step.cage,plan,rings);
  assert.equal(await digest(cut.bytes),s.hash);
  assert.deepEqual(cut.stock,s.inspection.stock);
  assert.ok(cut.shell.shells===1&&!cut.shell.boundaryEdges&&cut.checks.every(c=>c.ok));
  const field=await readFile(new URL("balance-"+i+".bin",src));
  assert.equal(await digest(field),s.fieldHash);
  const stress=new Float32Array(field.buffer,field.byteOffset,field.length/4);
  const mesh=readStl(cut.bytes);
  assert.equal(stress.length,mesh.positions.length/3);
  assert.ok(stress.every(Number.isFinite));
  assert.ok(Math.max(...displacements(cage,step.cage))<.85*cage.pitch+.00001);
  if(i){
    assert.deepEqual(judgeStep(root,previous,s),[]);
    assert.ok(s.mass<=transfer.budget&&s.mass<previous.mass);
    assert.ok(s.balance.added>0&&s.balance.removed>s.balance.added);
    assert.ok(Math.abs(previous.mass+s.balance.added-s.balance.removed-s.mass)<1e-8);
    assert.ok(cut.stock.every(Boolean));
    const {protectedPoints}=inspectStock(cut,[]);
    assert.equal(protectedPoints.size,0);
  }else{
    assert.deepEqual(cut.stock,[true,true,false]);
    const collar=collarDemand(cut,plan,1.2);
    assert.ok(Math.max(...collar)>0);
    const pins=[{center:[1.7356,1.1427,36.2154],radius:5}];
    const protectedPoints=inspectStock(cut,pins).protectedPoints;
    assert.ok(protectedPoints.size>50);
    const energy=cage.points.map(([x])=>x<25 ? .03 : 4);
    const map=redistribution(cage,cage,plan,s.demand,energy,{pins,collar});
    const trial=moveStock(cage,cage,map,.12);
    const check=await finish(trial,plan,rings);
    inspectStock(check,pins,protectedPoints);
    assert.throws(()=>inspectStock(check,pins,new Set(["moved"])),/locked patch/);
    assert.throws(()=>wallRings(plan,0),/wall/);
  }
  if(out){
    const path=out+"/step-"+i;
    await writeFile(path+".stl",new Uint8Array(cut.bytes));
    await writeFile(path+".obj",cageObj(step.cage,plan));
    await writeFile(path+"-stress.ply",new Uint8Array(ply(mesh,{stress},"stress",30)));
  }
  console.log(i,"mass",s.mass,"walls",wallAtLoad(mesh,plan[2],false),wallAtLoad(mesh,plan[2],true),"faces",cut.shell.faces);
  previous=s;
}
const before=old.steps.at(-1).summary;
for(const [j,g] of previous.grids.entries()){
  assert.ok(g.p95<before.grids[j].p95&&g.seatPeak<before.grids[j].seatPeak);
  assert.ok(g.checks.every((c,k)=>c.move<before.grids[j].checks[k].move));
}
console.log("Passed geometry, locks, clearance, material accounting, field hashes and comparisons.");

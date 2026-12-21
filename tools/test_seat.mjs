import assert from "node:assert/strict";
import {readFile,mkdir,writeFile} from "node:fs/promises";
import {bearing,finish,judgeStep,reinforce} from "../wwwroot/seat-study.mjs";
import {digest,displacements,replay,wallAtLoad} from "../wwwroot/seat-record.mjs";
import {cageObj} from "../wwwroot/wrap.mjs";
import {readStl} from "../wwwroot/mesh.js";

const src=new URL("../wwwroot/examples/",import.meta.url);
const {steps,plan}=JSON.parse(await readFile(new URL("seat-run.json",src)));
const {cage}=JSON.parse(await readFile(new URL("arm-cage.json",src)));
const seat=bearing(plan);
const out=process.argv[2];
if(out)await mkdir(out,{recursive:true});
assert.equal(steps.length,4);
const first=steps[0].summary;
let prev=cage;
for(const item of steps){
  const step=replay(cage,item),{summary:s}=step,i=s.i;
  if(i){
    const from=steps[i-1].summary;
    assert.deepEqual(judgeStep(first,from,s),[]);
    assert.ok(judgeStep(first,from,{...s,mass:218}).length);
    assert.ok(judgeStep(first,from,from).length);
    const result=reinforce(cage,prev,seat,from.demand,s.gain);
    const distance=displacements(result.cage,step.cage);
    assert.ok(Math.max(...distance)<1e-8);
    assert.ok(Math.max(...displacements(cage,step.cage))<=.85*cage.pitch+.00001);
    for(const [j,p] of cage.points.entries()){
      if(p[0]<65||Math.hypot(p[0]-seat.x,p[2]-seat.z)<=seat.R)
        assert.deepEqual(step.cage.points[j],p);
    }
  }
  prev=step.cage;
  const cut=await finish(step.cage,plan);
  assert.equal(await digest(cut.bytes),s.hash);
  assert.equal(cut.shell.shells,1);
  assert.equal(cut.shell.boundaryEdges,0);
  assert.ok(cut.checks.every(c=>c.ok&&c.supported&&c.clear));
  const field=await readFile(new URL("seat-"+i+".bin",src));
  assert.equal(await digest(field),s.fieldHash);
  const mesh=readStl(cut.bytes);
  assert.equal(field.length,mesh.positions.length/3*4);
  const lower=wallAtLoad(mesh,plan[2],false),upper=wallAtLoad(mesh,plan[2],true);
  if(i===0)assert.ok(Math.abs(lower-upper)<.001);
  if(i===3)assert.ok(lower>3.2&&upper<2&&upper>1.7);
  console.log(i,s.mass,s.grids.map(g=>g.p95),s.shell.faces);
  if(out){
    await writeFile(out+"/step-"+i+".stl",new Uint8Array(cut.bytes));
    await writeFile(out+"/step-"+i+".obj",cageObj(step.cage,plan));
  }
}
const demand=first.demand;
assert.throws(()=>bearing([{...plan[0],feature:{kind:"thread"}},...plan.slice(1)]),/fixed patches/);
const normal=reinforce(cage,cage,seat,demand,.44).cage;
const inverted=reinforce(cage,cage,seat,[...demand].reverse(),.44).cage;
assert.ok(Math.max(...displacements(normal,inverted))>.25);
assert.throws(()=>reinforce(cage,cage,seat,demand.map(()=>0),.44),/No load/);
console.log("Passed cutter checks, fixed regions, response to stress reversal, acceptance rules and STL hashes.");

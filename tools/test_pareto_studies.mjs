// End-to-end test with three fresh patches, FreeCAD and a local FluidX3D worker.
// node tools/test_pareto_studies.mjs 5231 [ribs|fin|lip]
import assert from "node:assert/strict";
import {evaluate} from "../wwwroot/surface.mjs";
import {compare} from "../wwwroot/pareto.mjs";

const origin="http://127.0.0.1:"+(process.argv[2]||5231);
const url=(id,name="report.json")=>"/geometry/"+id+"/"+name;
async function request(path,data,status=200){
  const res=await fetch(origin+path,data?{method:"POST",
    headers:{Origin:origin,"X-Design-Run":"1","Content-Type":"application/json"},
    body:JSON.stringify(data)}:{});
  const payload=await res.text();
  assert.equal(res.status,status,path+" "+payload.slice(0,350));
  return status===200?JSON.parse(payload):payload;
}
const edit=(id,mode,opts={},code)=>request(url(id,"edit"),{mode,...opts},code);

function patch(kind){
  const ribs=kind==="ribs",lip=kind==="lip",cols=lip?4:ribs?10:5,rows=lip?4:ribs?5:7;
  const points=Array.from({length:cols*rows},(_,i)=>{
    const u=(i%cols)/(cols-1),v=Math.floor(i/cols)/(rows-1);
    // Narrow rolled lip with only one control available to the first search.
    if(lip)return [132*u,47*v,14*(1-u)**3+4*v*v+6*u*v];
    // Offset corrugated cover with a flared footprint. Air flows along Y.
    if(ribs)return [240+(u-.5)*(98+15*v),-110+143*v,
      32+14*Math.cos(4*Math.PI*u)+8*Math.sin(Math.PI*v)];
    // Upright, tapered blade in the YZ plane with a swept leading edge. Air flows along Z.
    return [-80+14*Math.sin(Math.PI*v)*(1-.5*u)+9*u*v,
      53+(u-.5)*(69-17*v)+24*v*v,120+155*v+9*u];
  });
  const doc={schema:"dx-panel-1",cols,rows,points,pins:lip?[5,6,9]:ribs?[14,25,32]:[6,8,11,13,16,18],
    depth:lip?6.5:ribs?11:8,direction:ribs||lip?[0,0,1]:[1,0,0],fairness:0};
  doc.source={...evaluate(doc,41,31),name:lip?"Rolled lip":ribs?"Corrugated cover":"Vertical blade"};
  return doc;
}

async function run(kind){
  const doc=patch(kind),ribs=kind==="ribs";
  const config={speed:ribs?13:26,axis:ribs?"Y":"Z",method:"guided",machine:"H2D-single",
    rounds:1,limit:ribs?5:4,cycles:1,penalty:0};
  if(kind==="lip")Object.assign(config,{speed:38,axis:"X",machine:"3-axis-example"});
  const base=await request("/geometry/panel",doc);
  console.log(kind,"base",base.id);
  const evolve=opts=>edit(base.id,"evolve",opts);
  let study=await evolve({config});
  while(study.next){
    const t=study.next;
    const r=await request("/tunnel/"+t.geometry,t.flow);
    study=await evolve({previous:study.id,run:r.id});
    console.log(kind,"checkpoint",study.id,"drag",r.drag,"drift",r.drift);
  }
  const settings={machine:config.machine,load:ribs?110:260,young:ribs?1800:5200,poisson:.3,density:1.13,
    stress:8,deflection:.6,lift:3,mass:700,wall:2,allowance:5,u0:0,u1:45,v0:15,v1:100};
  const review=await edit(study.id,"engineering",{settings});
  assert.equal(review.cases.length,3);
  assert.ok(review.passing>0);
  const branch=(id,action,opts={},code)=>edit(id,"pareto",{action,...opts},code);
  const start=await branch(review.id,"open");
  const anchor=review.leader;
  const locked=kind==="lip"?10:ribs?16:12;
  const plan={anchor,weights:[5,100,10,5],floor:75,locks:[locked]};
  await branch(start.id,"propose",{...plan,locks:[0]},400);
  await branch(start.id,"propose",{...plan,weights:[0,0,0,0]},400);
  if(kind==="lip")await branch(start.id,"propose",{...plan,floor:100},400);
  const pending=await branch(start.id,"propose",plan);
  const t=pending.next;
  console.log(kind,"pending",pending.id,t.geometry,t.depth);
  assert.equal(t.depth,.75*doc.depth);
  const seed=await request(url(start.cases.find(r=>r.index===anchor).geometry,"panel.json"));
  const candidate=await request(url(t.geometry,"panel.json"));
  for(let i=0;i<doc.points.length;i++){
    const u=i%doc.cols,v=Math.floor(i/doc.cols);
    if(u===0||v===0||u===doc.cols-1||v===doc.rows-1||doc.pins.includes(i))
      assert.deepEqual(candidate.points[i],doc.points[i]);
  }
  assert.deepEqual(seed.points[locked],candidate.points[locked]);
  assert.ok(candidate.pins.includes(locked));
  await branch(pending.id,"record",{run:start.cases[0].run},400);
  await branch(pending.id,"propose",plan,400);
  assert.deepEqual(await request(url(pending.id)),pending);
  const run=await request("/tunnel/"+t.geometry,t.flow);
  const end=await branch(pending.id,"record",{run:run.id});
  const check=compare(end.cases,end.weights);
  assert.deepEqual(check.front.map(r=>r.index),end.front);
  const last=end.cases.at(-1);
  assert.equal(last.run,run.id);
  assert.ok(Math.abs(last.mass/start.cases[0].mass-.75)<1e-8);
  assert.deepEqual(await request(url(base.id,"panel.json")),doc);
  assert.deepEqual(await request(url(start.id)),start);
  assert.equal(last.meshes.length,2);
  assert.equal(last.field.stress.length,493);
  console.log(kind,"complete",end.id,"review",review.id,"front",end.front,
    "drag",last.drag,"mass",last.mass,"motion",last.deflection,"rejected",last.failed);
  // A mass cap below every design must leave no automatic fallback.
  const impossible=await edit(study.id,"engineering",{settings:{...settings,mass:.01}});
  const empty=await branch(impossible.id,"open");
  assert.deepEqual(empty.front,[]);
  await branch(empty.id,"propose",plan,400);
  console.log(kind,"infeasible",empty.id);
}

for(const kind of process.argv[3]?[process.argv[3]]:["ribs","fin","lip"]){
  assert.ok(["ribs","fin","lip"].includes(kind));
  await run(kind);
}

import assert from "node:assert/strict";
import {opposite,organicSettings,evolveField,missesFor,attemptsPerStep} from "../wwwroot/organic.mjs";
import {contactSnapshot} from "../wwwroot/structure-finish.mjs";
import {retries} from "../wwwroot/cage-runner.mjs";
import {post} from "../wwwroot/local-job.mjs";
import {cautions} from "../wwwroot/trade-study.mjs";

const x=[1,0,0],nx=[-1,0,0];
const rib={points:[[0,0,0],[3,0,0],[0,20,0],[3,20,0]],pitch:1};
const normals=[nx,x,nx,x];
assert.deepEqual(opposite(rib,normals),[1,0,3,2]);
assert.deepEqual(opposite(rib,[x,nx,x,nx]),[-1,-1,-1,-1]);
assert.equal(opposite({...rib,pitch:.4},normals)[1],-1);
const field=()=>({free:[1,1,1,1],normals,near:[[2],[3],[0],[1]],demand:[1,.5,-.4,-.9],
  lap:[0,0,0,0],weights:[1,1,1,1],load:[5,4,2,1]});
const base={...organicSettings(0,0),trim:0,freeze:0};
function scenario(demand,opts,part=rib){
  const f=field();
  f.demand=demand;
  // Include one identical-demand neighbour to avoid cancelling a two-node
  // example completely during the local averaging pass.
  f.near=f.near.map((a,i)=>[...a,i]);
  const a=evolveField(part,f,{...base,...opts});
  assert.equal(a.paired,2);
  return f.offset;
}
const thick=scenario([1,1,-1,-1],{bend:0});
assert.ok(thick[0]>0&&thick[0]===thick[1]&&thick[2]<0&&thick[2]===thick[3]);
const bend=scenario([1,-1,-1,1],{thickness:0});
assert.ok(bend[0]>0&&bend[0]===-bend[1]);
assert.deepEqual(scenario([1,-1,-1,1],{bend:0,thickness:0}),[0,0,0,0]);
const thin=scenario([1,1,-1,-1],{}, {...rib,pitch:2});
assert.equal(Math.abs(thin[2])+Math.abs(thin[3]),0);
const pinned=field();pinned.free[0]=0;
evolveField(rib,pinned,{...base,freeze:2});
assert.equal(pinned.free[0],0);
assert.equal(pinned.free[2],0);
assert.equal(pinned.free[1],1);
const blocked=field();blocked.free.fill(0);
assert.throws(()=>evolveField(rib,blocked,base),/No free/);
const concave={...rib,points:[[0,0,0],[3,0,0],[-.4,1,0],[3.4,1,0]]};
const round=scenario([1,1,-1,-1],{thickness:0,bend:0},concave);
assert.ok(round[0]>0&&round[0]>round[2]);
assert.deepEqual(scenario([1,1,-1,-1],{thickness:0,bend:0,fillet:0},concave),[0,0,0,0]);

const row={id:"base"},run={cageTrials:[]},strategies=new Set();
for(let i=0;i<attemptsPerStep;i++){
  const params=organicSettings(0,missesFor(run,row,2,{}));
  strategies.add(params.strategy);
  run.cageTrials.push({from:row.id,allowance:2,strategy:params.strategy,params});
}
assert.equal(strategies.size,attemptsPerStep);
assert.equal(missesFor(run,row,2,{}),attemptsPerStep);
assert.equal(missesFor(run,row,3,{}),0);
assert.equal(missesFor(run,row,2,{bend:0}),0);
assert.equal(missesFor(run,{id:"child"},2,{}),0);
assert.equal(retries(run,row,2),0);

// A child's box expands one cell in Y, leaving the world-space contacts
// unchanged. Reusing the child's saved keys must not report false changes.
const a={origin:[0,0,0],h:.4,xyz:[[2,1,2],[8,0,1]]};
const b={origin:[0,-.4,0],h:.4,xyz:[[2,2,2],[8,1,1]]};
const fixtures={supports:[[0,4]],loads:[[1,1]],cases:[{faces:[[1,1]]}]};
const first=contactSnapshot(a,fixtures,null,null,true);
const child=contactSnapshot(b,fixtures,a,first.keys,true);
const clone=contactSnapshot(b,fixtures,b,child.keys,true);
const audit=contactSnapshot(b,fixtures,a,null,false);
assert.deepEqual(first.keys,audit.keys);
assert.notDeepEqual(first.keys,child.keys);
for(const s of [child,clone])assert.ok(s.comparison.every(c=>!c.added&&!c.removed));
const moved=contactSnapshot(b,{...fixtures,loads:[[1,2]]},b,child.keys,true);
assert.deepEqual(moved.comparison[1],{faces:1,added:1,removed:1});
const ref={id:"base",independent:{checks:[{maxMove:.2,peak:20}]}};
const candidate={reference:"base",checks:[{maxMove:.19,peak:20}],cageStep:{strategy:"Load paths",allowance:2},
  independent:{checks:[{maxMove:.19,peak:21}]}};
const issues=()=>cautions(candidate,{move:1},{items:[ref]});
assert.match(issues()[0],/P2 peak rose/);
candidate.independent.checks[0].peak=20.1;
assert.deepEqual(issues(),[]);
candidate.independent.checks[0].maxMove=.201;
assert.match(issues()[0],/P2 motion increased/);
delete ref.independent;
assert.match(issues()[0],/Starting wrap/);

const realFetch=globalThis.fetch,realTimer=globalThis.setTimeout;
try{
  const url="/structure/independent",cancel=new AbortController();
  let calls=0;
  globalThis.setTimeout=fn=>realTimer(fn,0);
  globalThis.fetch=async()=>new Response("{}",{status:++calls===1?409:200});
  await post(url,"",cancel.signal);
  assert.equal(calls,2);
  globalThis.fetch=async()=>{calls++;return new Response('"rejected"',{status:400});};
  await assert.rejects(post(url,"",cancel.signal),/rejected/);
  assert.equal(calls,3);
  globalThis.fetch=async()=>{calls++;cancel.abort();return new Response("{}",{status:409});};
  await assert.rejects(post(url,"",cancel.signal),{name:"AbortError"});
  assert.equal(calls,4);
}finally{globalThis.fetch=realFetch;globalThis.setTimeout=realTimer;}
console.log("Passed rib pairing, bending, thickness, junction blending, locks, stopping, contact frames, independent limits and busy solver retry.");

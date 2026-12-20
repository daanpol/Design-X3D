import assert from "node:assert/strict";
import {grid,regions} from "../wwwroot/volume.mjs";
import {detect,protection} from "../wwwroot/interfaces.mjs";
import {finishBody,remapContacts} from "../wwwroot/structure-finish.mjs";
import {cpuSolver,problem,optimise} from "../wwwroot/elastic.mjs";

// A ring, a stepped seat and a synthetic single-start helical inner wall.
function fixture(type){
  const pos=[],ids=[],n=48;
  const rings=[[0,18],[20,18]];
  if(type==="seat")rings.push([20,8],[14,8],[14,5],[0,5]);
  else if(type==="thread")for(let j=80;j>=0;j--)rings.push([j/4,5]);
  else rings.push([20,5],[0,5]);
  for(let i=0;i<rings.length;i++)for(let j=0;j<n;j++){
    const [z,r]=rings[i],a=2*Math.PI*j/n;
    const rad=r+(type==="thread"&&i>1&&z>0&&z<20?.45*Math.sin(2*Math.PI*z/4-a):0);
    const x=rad*Math.cos(a),y=rad*Math.sin(a);
    pos.push(12+.8*x+.6*z,-6+y,21-.6*x+.8*z);
    const v=i*n,w=((i+1)%rings.length)*n,k=(j+1)%n;
    ids.push(v+j,v+k,w+k,w+k,w+j,v+j);
  }
  return {positions:Float32Array.from(pos),indices:Uint32Array.from(ids)};
}
for(const type of ["bore","seat","thread"]){
  const list=detect(fixture(type));
  const f=list.find(v=>v.type===type);
  assert.ok(f?.on,type+" candidate missing");
  assert.ok(Math.abs(f.radius-(type==="seat"?8:5))<.001);
  assert.ok(list.some(v=>v.type==="plane"&&!v.on));
  if(type==="thread")assert.ok(Math.abs(f.thread.pitch-4)<.02);
  const domain=grid([30,30,30],[-10,-30,0],2,()=>true);
  assert.ok(protection(domain,[f]).includes(1));
  assert.ok(!protection(domain,[{...f,on:false}]).includes(1));
}
const g=grid([8,4,4],[0,0,0],2,()=>true);
const s={E:70000,nu:.3,force:900,fixed:0,loaded:1,direction:1,marks:[],density:2.7,fraction:.75,steps:6,
  extra:[{force:450,face:-1,direction:1,weight:2}]};
const p=problem(g,s),run=await optimise(g,p,s,cpuSolver(p),()=>{});
for(const r of [run.original,run.final]){
  const [a,b]=r.checks;
  assert.ok(Math.abs(a.work-4*b.work)<1e-6);
  assert.ok(Math.abs(r.work-(a.work+2*b.work)/3)<1e-6);
  assert.ok(Math.abs(r.peak-a.peak)<1e-6);
  assert.equal(r.maxMove,a.maxMove);
}
const fine=grid([16,8,8],[0,0,0],1,()=>true);
const patches=remapContacts(g,regions(g,s),fine);
assert.deepEqual(patches.areaRatios,[1,1,1]);
assert.throws(()=>remapContacts(g,regions(g,s),{...fine,origin:[17,0,0]}),/area/);
const opts={mode:"gyroid",pitch:.3,thin:.8,thick:1.6,period:8};
const field=JSON.parse(finishBody(g,p.zones,run.final,opts));
assert.equal(atob(field.flags).length,p.n);
assert.equal(atob(field.flags).charCodeAt(0),2);
assert.throws(()=>finishBody(g,p.zones,run.final,{...opts,thin:.2}),/walls/);
assert.throws(()=>problem(g,{...s,extra:[{...s.extra[0],face:0}]}),/Separate/);
console.log("Passed rotated hole, seat, helical signature, plane, weighted compliance, remapping and field checks.");

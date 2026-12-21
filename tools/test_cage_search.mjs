import assert from "node:assert/strict";
import {grid} from "../wwwroot/volume.mjs";
import {subdivide,quadMesh} from "../wwwroot/wrap.mjs";
import {direction,propose,signedMotion,freedom,judge,settings} from "../wwwroot/cage-search.mjs";
import {retries} from "../wwwroot/cage-runner.mjs";
import {closedShell,checkCage} from "../wwwroot/manifold.mjs";

const cube={points:[[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0,0,1],[1,0,1],[1,1,1],[0,1,1]],
  faces:[[0,3,2,1],[4,5,6,7],[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7]]};
const cage=subdivide(subdivide(subdivide(cube)));
assert.equal(checkCage(cage).boundaryEdges,0);
const t=[0,2,1,0,1,3,0,3,2,1,2,3];
assert.equal(closedShell(4,t).shells,1);
assert.throws(()=>closedShell(4,t.slice(3)),/Open mesh/);
assert.throws(()=>closedShell(4,[...t,...t]),/Non-manifold/);
assert.throws(()=>closedShell(4,[...t.slice(0,3).reverse(),...t.slice(3)]),/winding/);
assert.throws(()=>closedShell(7,[...t,...t.map(i=>i?i+3:0)]),/Pinched/);
assert.throws(()=>closedShell(8,[...t,...t.map(i=>i+4)]),/Disconnected/);
cage.pitch=.1;
const mesh=quadMesh(cage);
const g=grid([12,12,12],[-.1,-.1,-.1],.1,()=>true);
const m={g,zones:new Uint8Array(g.xyz.length),s:{}};
const stress=Float32Array.from(cage.points,p=>p[0]>.5?20:2);
const original=structuredClone(cage);
const field=direction(m,cage,mesh,stress);
const moved=propose(cage,cage,field,{gain:.18,trim:0,fair:0});
assert.deepEqual(cage,original);
assert.equal(moved.cage.faces,cage.faces);
const change=signedMotion(cage,moved.cage);
for(const [i,p] of cage.points.entries()){
  if(p[0]>.75)assert.ok(change[i]>0);
  if(p[0]<.25)assert.ok(change[i]<0);
}
assert.ok(Math.max(...change.map(Math.abs))<=.4*cage.pitch+1e-8);
const reversed=direction(m,cage,mesh,stress.map(x=>22-x));
for(const [i,p] of cage.points.entries()){
  if(p[0]>.75)assert.ok(reversed.demand[i]<0);
  if(p[0]<.25)assert.ok(reversed.demand[i]>0);
}
const pinned=cage.points.find(p=>p[0]>.8);
m.s.surfacePaint={pins:[{area:[...pinned,.09]}]};
const locked=direction(m,cage,mesh,stress);
const test=propose(cage,cage,locked,{gain:.18,trim:0,fair:0});
assert.deepEqual(test.cage.points[cage.points.indexOf(pinned)],pinned);
assert.ok(test.audit.frozen>0&&test.audit.trim>0&&test.audit.grow>0);
m.zones.fill(1);
assert.equal(freedom(m,[.2,.3,.4],.1),0);
assert.throws(()=>direction(m,cage,mesh,stress),/No movable/);
m.zones.fill(0);
assert.throws(()=>direction(m,cage,mesh,stress.map(()=>NaN)),/No movable/);
assert.throws(()=>direction(m,cage,mesh,stress.slice(1)),/Missing/);

const base={id:"base",checked:true,mass:100,peak:20,move:1,reasons:[],
  checks:[{peak:20,maxMove:1,work:5,force:10,direction:1},{peak:10,maxMove:.4,work:2,force:8,direction:0}],
  verification:{contactReference:"base",pitch:.4,missing:0,comparison:[{removed:0,added:0}],surface:{turn:1}}};
const next=structuredClone(base);
next.mass=98;next.move=.91;next.checks[0].maxMove=.91;next.checks[0].work=4.5;
const assess=(allowance=2)=>judge(base,base,next,[{},{weight:20}],allowance).reasons;
assert.deepEqual(assess(),[]);
next.checks[1].work=2.01;
assert.match(assess()[0],/LC2 lost/);
next.checks[1].work=2;next.checks[1].peak=10.19;
assert.deepEqual(assess(),[]);
assert.match(assess(0)[0],/LC2 exceeds/);
next.checks[1].peak=10.21;
assert.match(assess()[0],/LC2 exceeds/);
next.checks[1].peak=10;next.verification.surface.turn=1.011;
assert.match(assess()[0],/turning/);
next.verification.surface.turn=1;next.verification.comparison[0].removed=1;
assert.match(assess()[0],/contact/);
assert.throws(()=>assess(NaN),/peak rise/);
assert.equal(retries({cageTrials:[{from:"base",allowance:2},{from:"base",allowance:1}]},base,2),1);
assert.ok(settings(0,1).gain<settings(0,0).gain);
console.log("Passed stress reversal, pinning, bounds, per-case limits, stiffness, contact and retry checks.");

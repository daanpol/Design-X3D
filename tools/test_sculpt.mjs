import assert from "node:assert/strict";
import {arm,model,defaults,preflight,interfaceIssues} from "../wwwroot/studio.mjs";
import {grid,sample,lookup,connected,neighbours} from "../wwwroot/volume.mjs";
import {layerFor,preferenceFor,patchCheck} from "../wwwroot/sculpt.mjs";
import {binary} from "../wwwroot/elastic.mjs";
import {subdivide,checkFolds,cageObj} from "../wwwroot/wrap.mjs";

const seed=arm(sample(48)),brief=defaults(seed.s);
const m=model(seed,[],brief);
const bore={count:240,error:.01},fixture={added:0,removed:0};
const draft={options:{pitch:.5},verification:{comparison:[fixture],surface:{turn:.3,bores:[bore]}}};
assert.deepEqual(interfaceIssues(draft),[]);
bore.count--;fixture.removed++;
assert.equal(interfaceIssues(draft).length,2);
bore.count++;fixture.removed--;bore.error=.26;
assert.equal(interfaceIssues(draft).length,1);
const brush=(type,point,radius=4)=>({type,points:[point],radius});
const grow=brush("grow",[42.5,6.25,41.25]),cut=brush("cut",[57.5,6.25,16.25]);
const lock=brush("lock",[42.5,6.25,16.25],6);
const mask=Uint8Array.from(m.g.xyz,([x])=>+(x!==17));
const field={flags:"source",radius:2.5};
assert.throws(()=>layerFor(m,mask,"id",[brush("cut",[1,6,10])],field),/protected/);
assert.throws(()=>layerFor(m,mask,"id",[lock,{...lock,type:"cut"}],field),/lock/);
const layer=layerFor(m,mask,"id",[grow,cut,lock,brush("preserve",[42.5,6.25,31.25]),brush("smooth",[63,6,48])],field);
assert.ok(layer.filled.length&&layer.empty.length&&layer.keep.length&&layer.away.length);
for(const autonomy of [0,1,2]){
  const n=model(seed,[layer],{...brief,autonomy});
  assert.equal(preflight(n,brief),"");
  assert.ok(n.s.voids.some(Boolean));
  assert.ok(n.s.frozen.some(Boolean));
  assert.equal(n.s.surfacePaint.pins[0].flags,"source");
  assert.equal(n.s.surfacePaint.round.length,4);
  const preference=preferenceFor(n.s);
  assert.ok(preference[lookup(n.g,17,2,16)]>1);
  assert.ok(preference[lookup(n.g,17,2,12)]<1);
  const kept=binary(n.g,Float64Array.from(n.g.xyz,([x,y,z])=>Math.exp(-z*.01)),n.zones,
    Math.round(n.g.xyz.length*.7),n.s.voids);
  assert.ok(kept.every((v,i)=>!n.s.voids[i]||v===0));
  assert.ok(kept.every((v,i)=>!n.zones[i]||v===1));
  assert.equal(kept.reduce((v,x)=>v+x),Math.round(kept.length*.7));
  assert.deepEqual(connected(neighbours(n.g),kept),kept);
}
const box=grid([4,3,2],[0,0,0],1,()=>true),locked=new Uint8Array(24);
locked[0]=1;
assert.throws(()=>binary(box,new Float64Array(24),locked,8,new Uint8Array(24).fill(1)),/locked/);
const left={positions:[0,0,1,0,0,2]},right={positions:[0,0,1,0,0,3]};
assert.deepEqual(patchCheck(left,right,[0,0,0,4]),{vertices:2,missing:1,added:1});
assert.deepEqual(patchCheck(left,right,[0,0,0,1.5]),{vertices:1,missing:0,added:0});

const cube={points:[[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0,0,1],[1,0,1],[1,1,1],[0,1,1]],
  faces:[[0,3,2,1],[4,5,6,7],[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7]]};
const once=subdivide(cube),twice=subdivide(once);
assert.equal(once.points.length,26);
assert.equal(twice.faces.length,96);
assert.ok(once.points[0].every(t=>Math.abs(t-2/9)<1e-12));
assert.equal(cageObj(once).match(/^f /gm).length,24);
assert.throws(()=>subdivide({...cube,faces:cube.faces.slice(1)}),/open/);
checkFolds(twice,.25);
assert.throws(()=>checkFolds({points:[...cube.points.slice(0,4),[.25,-1,-1],[.25,2,-1],[.25,2,1],[.25,-1,1]],faces:cube.faces.slice(0,2)},.5),/folds/);
console.log("Passed brush replay, exclusion, connectivity, locked vertices, Catmull-Clark and fold checks.");

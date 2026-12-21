import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {borePlan} from "../wwwroot/bores.mjs";
import {machine,example,threadRadius} from "../wwwroot/machining.mjs";
import {shadeWalls,sectionTrace,axialView} from "../wwwroot/bore-inspection.mjs";
import {booleanSolid} from "../wwwroot/boolean-solid.mjs";
import {cageObj} from "../wwwroot/wrap.mjs";
import {readStl} from "../wwwroot/mesh.js";

const {cage,g,features}=JSON.parse(await readFile(new URL("../wwwroot/examples/arm-cage.json",import.meta.url)));
const base=borePlan(features,cage.pitch);
const original=cageObj(cage,base);
for(const kind of ["mounts","thread"]){
  const edits=example(kind),plan=base.map((b,i)=>machine(b,edits[i]));
  const obj=cageObj(cage,plan);
  assert.deepEqual(JSON.parse(obj.split("\n")[1].split("v2 ")[1]),plan);
  assert.equal(obj.slice(obj.indexOf("\nv ")),original.slice(original.indexOf("\nv ")));
  const {bytes,shell,checks,faceTools}=await booleanSolid(cage,plan);
  assert.equal(shell.shells,1);
  assert.equal(shell.boundaryEdges,0);
  assert.ok(checks.every(c=>c.ok&&c.supported&&c.clear&&c.count===c.samples&&c.error<.001));
  assert.equal(checks.reduce((n,c)=>n+c.count,0),kind==="thread"?1392:1248);
  assert.equal(faceTools.length,shell.faces);
  const mesh=readStl(bytes),display=shadeWalls(mesh,faceTools);
  for(const [i,b] of plan.entries()){
    const trace=sectionTrace(mesh,faceTools,b,i+1);
    const wall=trace.lines.filter(s=>s.cut).flatMap(s=>[s.start,s.end]);
    const radii=wall.map(p=>p[1]);
    assert.ok(Math.abs(Math.max(...radii)-edits[i].diameter/2)<.002);
    assert.ok(Math.abs(Math.min(...radii)-base[i].radius)<.002);
    assert.equal(axialView(display,b,g).mesh.indices,display.indices);
    if(b.feature.kind==="thread"){
      assert.equal(threadRadius(b,b.low+.75,0),6.2);
      assert.equal(threadRadius(b,b.low+.75,.5),5.5);
      assert.equal(threadRadius(b,b.low+1.125,.25),6.2);
    }else{
      assert.ok(wall.some(([d,r])=>Math.abs(d-edits[i].depth)<.002&&Math.abs(r-edits[i].diameter/2)<.002));
    }
  }
  console.log(kind,shell.faces,"triangles",Math.max(...checks.map(c=>c.error)),"mm radial error");
}
assert.equal(cageObj(cage,base),original);
const recess=example("mounts")[0],sink=example("mounts")[1],thread=example("thread")[1];
const reject=(edit,re)=>assert.throws(()=>machine(base[0],edit),re);
reject({...recess,diameter:11},/diameter/);
reject({...recess,depth:-1},/depth/);
reject({...recess,side:"middle"},/plane/);
reject({...sink,angle:170},/angle/);
reject({...sink,depth:25},/too deep/);
reject({...thread,pitch:.1},/pitch/);
reject({...thread,diameter:16},/groove/);
const missing=await booleanSolid(cage,[machine(base[0],{...recess,diameter:26})]);
assert.ok(!missing.checks[0].ok&&!missing.checks[0].supported);

// Exercise the frame and mirrored profile away from the sample arm.
const cube={points:[[-5,-5,-5],[5,-5,-5],[5,5,-5],[-5,5,-5],[-5,-5,5],[5,-5,5],[5,5,5],[-5,5,5]],
  faces:[[0,3,2,1],[4,5,6,7],[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7]]};
for(const axis of [[.6,0,.8],[0,0,-1]]){
  const [pilot]=borePlan([{...features[0],center:[0,0,0],axis,radius:1.2,low:-3.5,high:3.5}],1.2);
  for(const side of ["low","high"]){
    for(const edit of [{...recess,side,diameter:3.4,depth:1.7},{...sink,side,diameter:3.5,depth:1.1,angle:82}]){
      const cut=await booleanSolid(cube,[machine(pilot,edit)]);
      assert.ok(cut.checks[0].ok,JSON.stringify(cut.checks));
    }
  }
  const helical=await booleanSolid(cube,[machine(pilot,{...thread,diameter:2.8,pitch:.63})]);
  assert.ok(helical.checks[0].ok,JSON.stringify(helical.checks));
}
console.log("Passed cutter dimensions, locked cages, section profiles, stock checks and oblique cuts.");

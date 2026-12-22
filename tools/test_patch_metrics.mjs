import assert from "node:assert/strict";
import fs from "node:fs";
import {clipArea,measure,change,paired,peakSites,rankSites} from "../wwwroot/patch-metrics.mjs";
import {projectEntries} from "../wwwroot/probe-data.mjs";
import {unpack} from "../wwwroot/mesh-review.js";
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8, x+" != "+y);
const tri=[0,0,0, 3,0,0, 0,4,0];
const area=(p,c,r)=>clipArea(p,0,3,6,c,r);
near(area(tri,[0,0,0],5),6);
near(area(tri,[0,0,0],1),Math.PI/4);
near(area(tri,[0,0,.8],1),.36*Math.PI/4);
near(area(tri,[0,0,1.1],1),0);
near(area(tri,[2,3,0],.1),0);
near(area(tri,[1,1,0],.5),Math.PI/4);
near(area(tri,[1,0,0],.6),.18*Math.PI);
near(area(tri,[1,1,.5],.5),0);
near(area([0,0,0, 1,1,1, 2,2,2],[0,0,0],1),0);
const rotate=([x,y,z])=>[.8*y+.6*z+50,x-10,.6*y-.8*z-12];
const oblique=[rotate([0,4,0]),rotate([3,0,0]),rotate([0,0,0])].flat();
near(area(oblique,rotate([0,0,.6]),1),.64*Math.PI/4);
// The centre lies outside the triangle. Only a circular segment overlaps.
near(area(tri,[1,-.5,0],1),Math.PI/3-Math.sqrt(3)/4);
const center=[0,0,0],layer={coords:[...tri,-3,0,0],ids:[0,1,2,0,2,3],nf:2,fields:[2,8,7,9]};
const x=measure(layer,0,center,1);
near(x.area,.5*Math.PI);near(x.mean,5);near(x.max,8);near(x.p95,8);
near(measure(layer,1,center,1).mean,8);
// Subdivide only the right side. A triangle-count average would drift.
const split={coords:[...layer.coords,1.5,2,0],ids:[0,1,4,0,4,2,0,2,3],nf:3,fields:[2,2,8]};
for(const r of [.1,1,2.5,3.8,5]){
  const a=measure(layer,0,center,r),b=measure(split,0,center,r);
  near(a.area,b.area);near(a.mean,b.mean);near(a.p95,b.p95);
}
const empty=measure(layer,0,[8,1,2],1);
assert.deepEqual(empty,{area:0,faces:0,mean:null,p95:null,max:null,above:null});
near(measure(layer,0,center,1,2).above,Math.PI/4);
near(measure(split,0,center,1,2).above,Math.PI/4);
near(measure(layer,0,center,1,8).above,0);
assert.throws(()=>measure(layer,0,center,1,-1));
assert.equal(change(empty.mean,x.mean),null);assert.equal(change(4,null),null);
assert.throws(()=>measure(layer,2,center,1));assert.throws(()=>measure(layer,0,center,0));
const c={force:20,direction:1,peakAt:center};
const row={checks:[c],independent:{checks:[c],meshKey:"1",convergence:{limits:{shift:2}}}};
assert.ok(paired(row,row));assert.equal(peakSites([row,row],0,2).length,2);
const b=structuredClone(row);b.checks[0].force++;
assert.ok(!paired(row,b)&&!paired({},row));
console.log("Passed planar, oblique, circular segment, off-surface, split, empty and load identity checks.");

const get=name=>fs.readFileSync(new URL("../wwwroot/"+name,import.meta.url));
const [start,final]=JSON.parse(get("convergence-arm/results.json"));
const study=JSON.parse(get("relief-arm/results.json"));
const rows=[start,final,...study.trials];
const layers=[];
for(const [i,row] of rows.entries()){
  const dir=i<2?"convergence-arm/":"relief-arm/",q=row.independent;
  assert.ok(paired(final,row));
  const levels=await Promise.all(q.convergence.levels.map((_,j)=>{
    const bin=get(dir+q.meshKey+j+".bin");
    return unpack(bin.buffer.slice(bin.byteOffset,bin.byteOffset+bin.length),q.checks.length);
  }));
  layers.push(levels.at(-1));
  for(const [lc,c] of final.independent.checks.entries()){
    const patches=levels.map(l=>measure(l,lc,c.peakAt,5,20));
    for(const a of patches){
      assert.ok(a.faces>0&&a.area>0&&a.above>=0&&a.above<=a.area);
      assert.ok(a.max>=a.mean&&a.max>=a.p95);
      // The boundary stays fixed during subdivision, within float32 precision.
      assert.ok(Math.abs(a.area/patches[0].area-1)<1e-5);
    }
  }
}
const sites=peakSites([final,rows[3]],0,2.5);
const ranked=rankSites([layers[1],layers[3]],0,sites,5);
assert.ok(ranked[0].gain>37&&ranked.at(-1).gain<0);
const first=ranked.find(p=>p.index===0);
assert.ok(first.b.mean<first.a.mean&&first.b.max>first.a.max);
const input={...final,checked:true,priorChecks:[start.independent],repairs:[{...study,key:"final"}]};
const run={items:[input]};
assert.equal(projectEntries(run,input).length,4);
input.repairs[0].plan.hash="mismatched";
assert.equal(projectEntries(run,input).length,2);
console.log("Passed all 16 stored layers, refinement area invariance, hotspot ranking and study association.");

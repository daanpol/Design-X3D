import assert from "node:assert/strict";
import fs from "node:fs";
import {gunzipSync} from "node:zlib";
import {validateCheck,cautions} from "../wwwroot/trade-study.mjs";
import {disagreement,validateSeries,convergenceIssues,interpretation} from "../wwwroot/convergence.mjs";

const get=name=>fs.readFileSync(new URL("../wwwroot/convergence-arm/"+name,import.meta.url));
const [start,end]=JSON.parse(get("results.json"));
for(const item of [start,end]){
  const r=item.independent,s=r.convergence;
  const job={reference:item.checks,hash:r.hash,h:s.limits.shift,patches:r.patches,
    loads:item.checks,refinement:"always"};
  r.layers=s.levels.map((l,i)=>{
    const data=gunzipSync(get(item.id+i+".bin"));
    const [version,n,f,c]=Array.from({length:4},(_,j)=>data.readUInt32LE(4*j));
    assert.equal(version,1);assert.equal(c,item.checks.length);
    assert.equal(data.byteLength,16+12*(n+f)+4*f*c);
    for(let k=0;k<3*f;k++)assert.ok(data.readUInt32LE(16+12*n+4*k)<n);
    for(let j=0;j<c;j++){
      let maximum=0;
      for(let k=0;k<f;k++){
        const vm=data.readFloatLE(16+12*(n+f)+4*(j*f+k));
        assert.ok(vm>=0);maximum=Math.max(maximum,vm);
      }
      assert.ok(maximum>0&&maximum<=l.checks[j].peak*1.00001);
    }
    return true;
  });
  validateCheck(job,r);
  assert.match(convergenceIssues(item)[0],/unresolved/);
  assert.match(interpretation(s,0),/Mesh-sensitive/);
  for(const edit of [
    t=>t.convergence.status="stable",
    t=>t.convergence.levels[1].cells=1,
    t=>t.convergence.levels[2].checks[0].force*=2,
    t=>t.convergence.levels[0].checks[1].relative=.1,
    t=>t.convergence.levels[1].changes[1].shift=0,
    t=>t.convergence.levels[1].changes[0].refinedSize=0,
    t=>t.layers.pop(),t=>t.checks[0].peak*=.99,t=>delete t.convergence
  ]){
    const changed=structuredClone(r);edit(changed);
    assert.throws(()=>validateSeries(job,changed));
  }
}
const a={peak:30,maxMove:1,peakAt:[0,0,0]};
assert.ok(!disagreement(a,a,1));
assert.ok(disagreement(a,{...a,peakAt:[3,0,0]},1));
assert.ok(!disagreement(a,{...a,peakAt:[3,0,0],uniform:true},1));
assert.ok(disagreement(a,{...a,maxMove:.96},1));
assert.ok(disagreement(a,{...a,peak:31},1));
assert.ok(disagreement(a,{...a,peak:30.2},1,{peak:30.1}));
const stable={checks:[a],independent:{checks:[a],convergence:{status:"stable",limits:{shift:1}}}};
assert.deepEqual(convergenceIssues(stable),[]);
stable.checks=[{...a,peak:20}];
assert.match(convergenceIssues(stable)[0],/disagree/);
const trial={...end,cageStep:{strategy:"Load paths",allowance:2},reference:start.id};
const alerts=cautions(trial,{move:1},{items:[start,end]});
assert.ok(alerts.some(s=>s.includes("Starting wrap · P2 refinement unresolved")));
assert.ok(alerts.some(s=>s.startsWith("P2 refinement unresolved")));
console.log("Passed H8 triggers, nested P2 sequence, field integrity, altered results and acceptance checks.");

import assert from "node:assert/strict";
import fs from "node:fs";
import {gunzipSync} from "node:zlib";
import {corner,decision,locked,locate} from "../wwwroot/relief.mjs";
import {validateCheck} from "../wwwroot/trade-study.mjs";

const get=name=>fs.readFileSync(new URL("../wwwroot/"+name,import.meta.url));
const base=JSON.parse(get("convergence-arm/results.json"))[1];
const {plan,trials}=JSON.parse(get("relief-arm/results.json"));
const run={brief:{move:.1}};
assert.equal(plan.hash,base.independent.hash);
assert.deepEqual(plan.targets,[0,1]);
assert.equal(plan.sites.length,6);
assert.deepEqual(trials.map(t=>t.relief.radius),plan.radii);
for(const t of trials){
  const q=t.independent,s=q.convergence;
  assert.notEqual(q.hash,plan.hash);
  assert.deepEqual(t.relief.centers,plan.sites.flat());
  assert.equal(t.contacts.length,3);
  assert.ok(t.contacts.every(c=>c.faces&&!c.added&&!c.removed));
  assert.deepEqual(t.bores.map(b=>b.count),[240,240,240]);
  assert.deepEqual(t.bores,trials[0].bores);
  q.layers=s.levels.map((level,i)=>{
    const data=gunzipSync(get("relief-arm/"+q.meshKey+i+".bin"));
    const [v,n,f,c]=Array.from({length:4},(_,j)=>data.readUInt32LE(4*j));
    assert.equal(v,1);assert.equal(c,base.checks.length);
    assert.equal(data.length,16+12*(n+f)+4*f*c);
    for(let k=0;k<3*f;k++)assert.ok(data.readUInt32LE(16+12*n+4*k)<n);
    for(let j=0;j<c;j++){
      let maximum=0;
      for(let k=0;k<f;k++){
        const vm=data.readFloatLE(16+12*(n+f)+4*(j*f+k));
        assert.ok(vm>=0);maximum=Math.max(maximum,vm);
      }
      assert.ok(maximum>0&&maximum<=level.checks[j].peak*1.00001);
    }
    return true;
  });
  validateCheck({hash:q.hash,h:2.5,loads:base.checks,patches:base.independent.patches,refinement:"always"},q);
  assert.deepEqual(decision(base,{...t,reasons:[]},plan,run),t.reasons);
  assert.match(t.reasons.join(","),/unresolved.*LC1 H8.*LC2 P2/);
}

// Two triangles meeting at 90 degrees. Reversing winding exchanges
// inside and outside. A distant peak must not see the same corner.
const mesh={positions:[0,0,0,1,0,0,0,1,0,0,0,1],indices:[0,1,2,1,0,3]};
assert.equal(corner(mesh,[.5,0,0],.4),90);
assert.equal(corner(mesh,[4,0,0],.4),0);
mesh.indices.reverse();
assert.equal(corner(mesh,[.5,0,0],.4),0);
const bores=[{center:[0,0,0],radius:2,axis:[0,0,1],low:-1,high:1}];
const near=locate([2,0,0],[[[0,0,0,0]]],bores,1);
assert.deepEqual(near,{contact:2,face:"support",bore:0});
assert.equal(locate([2,0,5],[[[0,0,0,0]]],bores,1).bore,4);
const m={s:{marks:[{kind:4,at:[0,0,0],radius:1}],surfacePaint:{pins:[{area:[10,0,0,1]}]}}};
assert.ok(locked(m,[.2,0,0],0)&&locked(m,[11.1,0,0],.2)&&!locked(m,[5,0,0],.2));

// Synthetic comparisons test the gate separately from the solver validator.
const checks=base.checks.map(c=>({...c,peak:10,maxMove:.03,work:10}));
const good={checks,reasons:[],independent:{hash:"new",checks:structuredClone(checks),
  convergence:{status:"stable",limits:{shift:2.5}}}};
assert.deepEqual(decision(base,good,plan,run),[]);
for(const change of [
  a=>a.independent.hash=plan.hash,
  a=>a.checks.pop(),
  a=>a.independent.checks.pop(),
  a=>a.independent.convergence.status="pass limit",
  a=>a.independent.checks[0].peak=24,
  a=>a.checks[1].work=100,
  a=>a.checks[0].direction=8,
  a=>a.checks[0].peak=26,
  a=>a.checks[1].maxMove=.09,
  a=>a.reasons.push("mass above brief")
]){
  const t=structuredClone(good);change(t);
  assert.ok(decision(base,t,plan,run).length);
}
console.log("Relief checks passed. Verified both trials, eight layers, geometry and rejection rules.");

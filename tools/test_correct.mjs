import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {bearing} from "../wwwroot/seat-study.mjs";
import {replay} from "../wwwroot/seat-record.mjs";
import {diagnose,correctionField,inspect,fit,patterns} from "../wwwroot/correct-seat.mjs";

const json=async name=>JSON.parse(await readFile(new URL("../wwwroot/examples/"+name+".json",import.meta.url)));
const [{cage},run,study]=await Promise.all(["arm-cage","balance-run","repair"].map(json));
const {plan,transfer}=run,b=bearing(plan),hot=study.hot;
const data=(v,h)=>[{p2:[v],h8:[h]}];
assert.ok(diagnose(b,hot.xyz,data(26,20)).trigger);
assert.ok(!diagnose(b,hot.xyz,data(21,20)).trigger);
assert.ok(!diagnose(b,[112,1,32.5],data(26,20)).trigger);
assert.throws(()=>diagnose(b,hot.xyz,data(NaN,20)),/Invalid stress/);
assert.throws(()=>diagnose(b,[0,0,NaN],data(26,20)),/Invalid probe/);

const base=replay(cage,run.steps.at(-1)).cage;
const before=await inspect(base,plan,transfer);
assert.equal(before.summary.hash,study.source);
const mask=correctionField(base,b,hot,patterns[0],[]);
const i=mask.indexOf(1),center=base.points[i];
const pin={center,radius:1};
const locked=correctionField(base,b,hot,patterns[0],[pin]);
assert.equal(locked[i],0);
assert.throws(()=>correctionField(base,b,hot,patterns[0],[{center,radius:180}]),/Locked/);
await assert.rejects(fit(base,plan,{...transfer,budget:before.summary.mass},before,hot,patterns[0]),/No mass/);

for(const item of study.candidates.slice(1)){
  const pattern=patterns.find(p=>p.name===item.name);
  const next=await fit(base,plan,transfer,before,hot,pattern);
  assert.deepEqual(next.cage.points,replay(base,item).cage.points);
  assert.equal(next.summary.hash,item.summary.hash);
  assert.equal(next.summary.moved,item.moved.length);
  assert.ok(next.summary.mass<=transfer.budget&&next.summary.mass>before.summary.mass);
  assert.ok(next.summary.bores.every(c=>c.ok));
  console.log(item.name,next.summary.hash.slice(0,12),"OK");
}

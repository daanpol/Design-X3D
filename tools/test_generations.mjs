import assert from "node:assert/strict";
import fs from "node:fs";
import {cohort,count,frontier,generation} from "../wwwroot/breeding.mjs";
import {openStudy,recording,nextAction} from "../wwwroot/solution-study.mjs";
import {scoreVariant,shortlist,verdict} from "../wwwroot/solution-search.mjs";
import {validateCheck} from "../wwwroot/trade-study.mjs";
import {unpack} from "../wwwroot/mesh-review.js";

const get=file=>fs.readFileSync(new URL("../wwwroot/"+file,import.meta.url));
const file="generations-arm/results.json";
const tree=JSON.parse(get(file));
globalThis.fetch=async url=>new Response(url===file?JSON.stringify(tree):get(url));
const app=await openStudy(new URLSearchParams()),{study}=app,{rows,base,brief}=study;
assert.equal(nextAction(study),null);
assert.equal(count(study),5);
assert.equal(rows.length,21);
assert.equal(new Set([base,...rows].map(t=>t.hash)).size,22);
const source=await app.geometry(base);
let layers=0;
for(let n=2;n<=3;n++){
  const group=cohort(study,n),leaders=shortlist(group);
  assert.deepEqual(leaders,["g"+n+"-brace","g"+n+"-hybrid"]);
  assert.equal(group.length,4);
  for(const t of group){
    assert.equal(new Set(t.parents).size,2);
    assert.ok(t.parents.every(p=>rows.some(r=>r.family===p&&generation(r)===n-1&&!r.reasons.length)));
    assert.deepEqual(t.bores,base.bores);
    assert.equal(t.missing,0);
    assert.ok(t.contacts.every(c=>!c.added&&!c.removed));
    assert.deepEqual(t.frame,base.frame);
    assert.match(t.engine,/WebGPU/);
    assert.equal(scoreVariant(base,t),t.score);
    const {mesh,stress,cage}=await app.geometry(t);
    assert.ok(mesh.indices.every(i=>i<mesh.positions.length/3));
    assert.ok(stress.every(x=>Number.isFinite(x)&&x>=0));
    const moved=cage.points.filter((v,j)=>v.some((x,k)=>x!==source.cage.points[j][k])).length;
    assert.ok(moved>0&&moved<=cage.points.length-t.audit.frozen);
    assert.ok(t.audit.frozen>3000);
    assert.equal(!!t.independent,leaders.includes(t.family));
    if(!t.independent)continue;
    assert.equal(t.independent.hash,t.hash);
    assert.deepEqual(t.shifted.after.frame,t.shifted.before.frame);
    assert.notDeepEqual(t.shifted.after.frame,base.frame);
    assert.deepEqual(verdict(base,t,brief),t.verdict);
    assert.ok(t.verdict.some(s=>s.includes("unresolved")));
    const q=t.independent;
    q.layers=await app.layers(q.meshKey);
    for(const [j,l] of q.convergence.levels.entries()){
      const layer=await unpack(q.layers[j],base.checks.length);
      for(const [k,c] of l.checks.entries()){
        const values=layer.fields.subarray(k*layer.nf,(k+1)*layer.nf);
        assert.ok(values.every(x=>x>=0&&x<=c.peak*1.00001));
      }
      layers++;
    }
    validateCheck({hash:t.hash,h:study.scene.h,loads:brief.loads,patches:base.independent.patches,refinement:"always"},q);
  }
}
assert.equal(layers,16);
const pool=[...rows,{...base,move:Math.max(...base.checks.map(c=>c.maxMove))}];
assert.notDeepEqual(frontier(pool),frontier(pool,"peak"));
tree.rows[0].parents.reverse();
await assert.rejects(recording(),/mismatched child/);
tree.rows[0].parents.reverse();
tree.generations[0][0].strength++;
await assert.rejects(recording(),/lineage/);
console.log("Passed 5 generations, 21 unique trials, 8 inherited cage previews, 4 shifted checks, 16 P2 layers and lineage tampering tests.");

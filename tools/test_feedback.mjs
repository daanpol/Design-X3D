import assert from "node:assert/strict";
import fs from "node:fs";
import {targets,corrections,reinforce} from "../wwwroot/feedback.mjs";
import {inspectTargets,scoreVariant,shortlist,verdict} from "../wwwroot/solution-search.mjs";
import {recording,openStudy} from "../wwwroot/solution-study.mjs";
import {validateCheck} from "../wwwroot/trade-study.mjs";
import {cohort} from "../wwwroot/breeding.mjs";

const get=file=>fs.readFileSync(new URL("../wwwroot/"+file,import.meta.url));
const file="generations-arm/results.json",tree=JSON.parse(get(file));
globalThis.fetch=async url=>new Response(url===file?JSON.stringify(tree):get(url));
const app=await openStudy(new URLSearchParams()),{study}=app,{rows,base,brief}=study;
const parent=rows.find(t=>t.family==="g3-brace");
const sites=targets(base,parent);
assert.deepEqual(sites.map(s=>s.lc),[0]);
for(const damage of [
  p=>p.independent.hash=base.hash,
  p=>p.checks[0].force++,
  p=>p.independent.convergence.levels.at(-2).checks[0].peakAt[0]+=10,
  p=>p.independent.convergence.levels.at(-1).checks[0].peak++,
  p=>p.independent.checks[0].peakAt[0]=NaN,
  p=>p.reasons.push("Lost contact"),
  p=>p.verdict=[]
]){
  const copy=structuredClone(parent);damage(copy);
  assert.deepEqual(targets(base,copy),[]);
}

// Two nearby walls separated by a gap, and a lock on a connected route.
const cage={pitch:1,points:[[0,0,0],[1,0,0],[2,0,0],[3,0,0],[1,.01,0]]};
const field={near:[[1],[0,2],[1,3],[2],[]],free:[0,1,0,1,1],demand:[0,1,1,1,1]};
const feedback={sites:[{at:[0,0,0],lc:0,peak:12,reference:10}],width:4,gain:.21};
const [route]=reinforce(cage,field,feedback);
assert.equal(route.seed,1);
assert.deepEqual(field.offset.map(v=>v>0),[false,true,false,false,false]);
const local=field.offset[1];
feedback.sites[0].peak=10.4;
reinforce(cage,field,feedback);
assert.ok(field.offset[1]<local);
feedback.sites[0].at=[100,0,0];
assert.throws(()=>reinforce(cage,field,feedback),/No reachable/);

const prior={...study,generations:study.generations.slice(0,2)};
const plans=corrections(prior),group=cohort(study,4);
assert.deepEqual(plans,study.generations[2]);
assert.deepEqual(shortlist(group),["g4-local1","g4-spread1"]);
assert.deepEqual(plans.map(t=>t.feedback.sites.length),[1,1,2,2]);
let solved=0;
for(const t of group){
  const lead=rows.find(r=>r.family===t.parents[0]);
  assert.equal(t.feedback.parent,lead.hash);
  assert.equal(t.score,scoreVariant(base,t));
  assert.deepEqual(t.bores,base.bores);
  assert.equal(t.missing,0);
  assert.deepEqual(t.frame,base.frame);
  assert.ok(t.contacts.every(c=>!c.added&&!c.removed));
  assert.ok(t.audit.frozen>=lead.audit.frozen);
  const a=(await app.geometry(lead)).cage,b=(await app.geometry(t)).cage;
  const moved=b.points.filter((v,j)=>v.some((x,k)=>x!==a.points[j][k])).length;
  assert.ok(moved>0&&moved<=t.audit.adjusted);
  assert.equal(t.audit.routes.length,t.feedback.sites.length);
  for(const [j,r] of t.audit.routes.entries()){
    assert.ok(r.gap>0&&r.gap<=12*b.pitch);
    assert.ok(r.anchor.every((v,k)=>Math.abs(a.points[r.seed][k]-v)<1e-5));
    assert.equal(r.lc,t.feedback.sites[j].lc);
  }
  if(!t.independent){
    assert.ok(!shortlist(group).includes(t.family));
    continue;
  }
  solved++;
  assert.equal(t.independent.hash,t.hash);
  assert.deepEqual(t.shifted.after.frame,t.shifted.before.frame);
  assert.notDeepEqual(t.shifted.after.frame,base.frame);
  const layers=await app.layers(t.independent.meshKey),old=await app.layers(lead.independent.meshKey);
  validateCheck({hash:t.hash,h:study.scene.h,loads:brief.loads,patches:base.independent.patches,refinement:"always"},{...t.independent,layers});
  const fresh=await inspectTargets(base,t,lead,old,layers);
  for(const [i,r] of fresh.entries())for(const key of ["before","after"])
    for(const [j,v] of r[key].entries())for(const metric of ["mean","area","max"])
      assert.ok(Math.abs(v[metric]-t.regions[i][key][j][metric])<1e-7);
  assert.deepEqual(verdict(base,t,brief),t.verdict);
  assert.ok(t.verdict.length>0);
  const changed=structuredClone(t);
  changed.regions[0].after[0].mean=9999;
  assert.ok(verdict(base,changed,brief).some(s=>s.includes("regional mean")));
  delete changed.regions;
  assert.ok(verdict(base,changed,brief).some(s=>s.includes("region incomplete")));
  await assert.rejects(inspectTargets(base,t,lead,old,[]),/Missing/);
}
assert.equal(solved,2);
tree.generations[2][0].feedback.sites[0].at[0]++;
await assert.rejects(recording(),/lineage/);
console.log("Passed P2 hotspot persistence, load and mesh identity, connected routes, unreachable locks, four real children and both independent region comparisons.");

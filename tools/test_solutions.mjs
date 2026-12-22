import assert from "node:assert/strict";
import fs from "node:fs";
import {gunzipSync} from "node:zlib";
import {families,routes,sculptField} from "../wwwroot/alternatives.mjs";
import {scoreVariant,shortlist,verdict,verifyFinalist} from "../wwwroot/solution-search.mjs";
import {nextAction} from "../wwwroot/solution-study.mjs";
import {validateCheck} from "../wwwroot/trade-study.mjs";
import {unpack} from "../wwwroot/mesh-review.js";

const get=file=>fs.readFileSync(new URL("../wwwroot/"+file,import.meta.url));
const study=JSON.parse(get("solutions-arm/results.json"));
const {base,rows,brief}=study;
const original=JSON.parse(get("convergence-arm/results.json"))[1];
assert.equal(base.hash,original.independent.hash);
assert.equal(nextAction({base,rows:[]}).type,"reference");
base.independent=original.independent;
assert.deepEqual(rows.map(t=>t.family),families.map(f=>f[0]));
assert.equal(new Set([base,...rows].map(t=>t.hash)).size,6);
assert.equal(scoreVariant(base,base),1);
assert.deepEqual(shortlist(rows),["taper","transfer"]);
assert.equal(nextAction(study),null);
const pending=rows.map(({independent,...t})=>t);
assert.equal(nextAction({base,rows:pending}).family,"taper");
assert.equal(nextAction({base,rows:pending.slice(0,2)}).family,"fillet");
assert.deepEqual(shortlist([...rows,{family:"bad",hash:"invalid",score:.5,reasons:["lock"]}]),shortlist(rows));
assert.deepEqual(shortlist([rows[1],rows[1],rows[4]]),["taper","transfer"]);
const bad=structuredClone(rows[0]);bad.checks[0].force++;
assert.throws(()=>scoreVariant(base,bad),/Load/);
const faces=gunzipSync(get("solutions-arm/faces.bin"));
assert.equal(faces.length,7368*4*4);
let source;
for(const t of [base,...rows]){
  const bin=gunzipSync(get("solutions-arm/"+t.family+".bin"));
  const [version,n,f,c]=[0,4,8,12].map(i=>bin.readUInt32LE(i));
  assert.equal(version,33);assert.equal(c,7358);
  assert.equal(bin.length,16+4*(4*n+3*f+3*c));
  for(let i=0;i<f*3;i++)assert.ok(bin.readUInt32LE(16+12*n+4*i)<n);
  const pts=bin.subarray(bin.length-12*c);
  if(t===base){source=pts;continue;}
  let moved=0;
  for(let i=0;i<c;i++)if(!pts.subarray(i*12,i*12+12).equals(source.subarray(i*12,i*12+12)))moved++;
  assert.ok(moved>0&&moved<=c-t.audit.frozen);
  assert.ok(t.audit.frozen>3000);
  assert.ok(t.contacts.every(c=>!c.added&&!c.removed));
  assert.deepEqual(t.bores,base.bores);assert.equal(t.missing,0);
  assert.equal(scoreVariant(base,t),t.score);
  assert.match(t.engine,/WebGPU/);
  if(!t.independent){
    assert.ok(!shortlist(rows).includes(t.family));
    assert.ok(verdict(base,t,brief).includes("Verification incomplete"));
    continue;
  }
  assert.equal(t.independent.hash,t.hash);
  assert.deepEqual(t.shifted.before.frame,t.shifted.after.frame);
  assert.notDeepEqual(t.shifted.before.frame,base.frame);
  assert.deepEqual(verdict(base,t,brief),t.verdict);
  assert.ok(t.verdict.some(s=>s.includes("unresolved")));
  const q=t.independent;
  q.layers=await Promise.all(q.convergence.levels.map(async(l,i)=>{
    const bytes=get("solutions-arm/"+q.meshKey+i+".bin");
    const layer=await unpack(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),base.checks.length);
    for(const [j,c] of l.checks.entries()){
      const values=layer.fields.subarray(j*layer.nf,(j+1)*layer.nf);
      assert.ok(values.every(x=>x<=c.peak*1.00001));
    }
    return true;
  }));
  validateCheck({hash:t.hash,h:study.scene.h,loads:brief.loads,patches:base.independent.patches,refinement:"always"},q);
  const copy=structuredClone(t);copy.independent.hash=base.hash;
  assert.ok(verdict(base,copy,brief).includes("Mesh identity mismatch"));
  copy.shifted.after.comparison[0].added++;
  assert.ok(verdict(base,copy,brief).some(s=>s.includes("contacts")));
  await assert.rejects(verifyFinalist({},base,new ArrayBuffer(8),t,new ArrayBuffer(8),brief,{},new AbortController().signal,()=>{}),/no longer matches/);
}
// Two equally long paths. Prefer the heavily loaded one. Never cross a gap.
const p=[[0,0,0],[1,1,0],[1,-1,0],[2,0,0]];
const edges=[[1,2],[0,3],[0,3],[1,2]],patches=[[p[0]],[p[3]]];
assert.deepEqual(routes(p,edges,[0,1,0,0],patches),[[0,1,3]]);
assert.deepEqual(routes(p,edges,[0,0,1,0],patches),[[0,2,3]]);
assert.throws(()=>routes(p,[[],[],[],[]],[0,0,1,0],patches),/connected/);
const f={near:edges,free:[0,1,1,1],demand:[0,1,-1,0],normals:p.map(()=>[0,0,1]),weights:[1,1,1,1]};
sculptField({points:p,pitch:1},"taper",f,patches);
assert.deepEqual(f.free,[0,0,0,0]);
console.log("Passed routing, lock buffer, five cage previews, ranking, replay, two shifted checks, eight P2 layers and input mismatch vetoes.");

import assert from "node:assert/strict";
import {settings,compare,propose,cycles,cautions,fixtureJob,validateCheck} from "../wwwroot/trade-study.mjs";
import {bridge} from "../wwwroot/trade-example.mjs";
import {model,defaults,preflight,score} from "../wwwroot/studio.mjs";

const seed=await bridge(),b={...defaults(seed.s),goal:"frontier",material:"ti"};
assert.equal(seed.features.filter(f=>f.through&&f.on).length,2);
const m=model(seed,[],b);
assert.equal(m.s.density,4.43);
assert.equal(preflight(m,b),"");
assert.match(preflight(m,{...b,steps:0}),/iterations/);
assert.match(preflight(m,{...b,machine:"creatbot"}),/Material conflict/);
const job=fixtureJob(m,"key");
assert.deepEqual(job.patches.map(x=>x.length),[200,120,120]);
const report={cells:50,hash:"key",checks:job.loads.map(c=>({...c,peak:5,maxMove:.1,relative:1e-12})),
  patches:job.patches.map(()=>({ratio:1,offset:0}))};
validateCheck(job,report);
assert.throws(()=>validateCheck(job,{...report,hash:"other"}));
assert.throws(()=>validateCheck(job,{...report,checks:report.checks.slice().reverse()}));
const solid=(mass,move,peak,area=10)=>({kind:"smooth",checked:true,reasons:[],mass,move,peak,
  verification:{surface:{area}},checks:[{peak,maxMove:move},{peak,maxMove:move}]});
const a=solid(30,.09,7,5000),c=solid(40,.05,6),d=solid(41,.06,7),fail=solid(10,.01,1);
fail.reasons=["face changed"];
const run={brief:b,items:[a,c,d,fail,{kind:"voxel"}]};
assert.deepEqual(compare(run).front.map(x=>x.item).sort((x,y)=>x.mass-y.mass),[a,c]);
run.preferences={weights:[100,0,0,0,0]};
assert.equal(compare(run).best,a);
run.preferences={weights:[0,0,0,100,0]};
assert.equal(compare(run).best,c);
assert.equal(settings(run).cm2,.05);
assert.equal(compare({...run,items:[fail]}).best,undefined);
assert.equal(cycles(7,null),null);
assert.equal(cycles(201,[200,1e3,20,1e6]),null);
assert.ok(Math.abs(cycles(100,[200,1000,50,100000])-10000)<1e-6);
assert.throws(()=>cycles(10,[1,1,2,2]));
assert.equal(cautions(a,b).length,1);
assert.deepEqual(cautions({...a,independent:report},b),[]);
assert.ok(cautions({...c,independent:report},b).length);
assert.ok(score({...b,peakLimit:5},100,a).some(x=>x.includes("MPa")));
const study={brief:b,items:[]};
for(let i=0;i<5;i++){
  const v=propose(study,45,2);
  assert.equal(v.kind,"voxel");
  assert.ok(v.keep>=45);
  study.items.push({...v,id:String(i)});
  const s=propose(study,45,2);
  assert.equal(s.parent,String(i));
  study.items.push(s);
}
assert.equal(propose(study,45,2),null);
console.log("Passed Pareto filtering, screening, load identity, stress-life interpolation and budget checks.");

import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import {checkStudy,mission,breakEven,modes} from "../wwwroot/mission.mjs";
const d=JSON.parse(readFileSync("out/geometry/"+process.argv[2]+"/report.json"));
checkStudy(d);
const settings={height:80,turnMinutes:2,watts:.25};
for(const m of modes){
  const flight=mission(d,m,settings);
  assert.ok(Math.abs(flight.phases.reduce((v,r)=>v+r.wh,0)-d.energy)<1e-8);
  assert.ok(Math.abs(flight.phases.reduce((v,r,i)=>v+r.seconds*d.rows[i][m].vertical,0))<1e-8);
  assert.equal(flight.phases[2].seconds,120);
  for(const p of d.rows){
    const r=p[m],g=r.path*Math.PI/180,w=r.mass*9.80665;
    assert.ok(Math.abs(r.lift*Math.cos(r.bank*Math.PI/180)-w*Math.cos(g))<.001);
    assert.ok(Math.abs(r.thrust-r.drag-w*Math.sin(g))<1e-6);
    assert.ok(r.moment>0&&r.load.length===38);
  }
  console.log(m,flight.km);
}
assert.ok(mission(d,"active",settings).km<mission(d,"active",{...settings,watts:0}).km);
assert.equal(mission(d,"active",{...settings,watts:10000}),null);
for(const m of modes.slice(1)){
  const watts=breakEven(d,settings,m);
  const target=mission(d,m,settings).km;
  if(watts===null)assert.ok(mission(d,"active",{...settings,watts:0}).km<target);
  else assert.ok(Math.abs(mission(d,"active",{...settings,watts}).km-target)<1e-6);
}
d.rows[1].active.pack+=.001;
assert.throws(()=>checkStudy(d));

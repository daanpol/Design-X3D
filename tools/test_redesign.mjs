import assert from 'node:assert/strict';
import {problem} from '../wwwroot/elastic.mjs';
import {grid} from '../wwwroot/volume.mjs';
import {fixtures} from '../wwwroot/redesign/screen.mjs';
import {decision,pick} from '../wwwroot/redesign/study.mjs';

const holes=[-12,0,12].map(x=>({xy:[x,0],radius:3}));
const g=grid([40,20,5],[-20,-10,-2.5],1,(x,y)=>holes.every(h=>Math.hypot(x-19.5-h.xy[0],y-9.5)>=3));
const spec={loads:[[250,4],[150,3]],role:1,rise:5,motion:.15,stress:50,saving:30};
const patches=fixtures(g,{holes},spec);
assert.ok(patches.areas.every(a=>Math.abs(a/(30*Math.PI)-1)<.08));
assert.equal(patches.supports.length,2*patches.loads.length);
// Scanner Y and Z both have contributions on multiple local axes.
const localAxes=[[0,.6,.8],[0,-.8,.6],[1,0,0]];
const p=problem(g,{E:69000,nu:.33,density:2.7,force:250,direction:4,localAxes},patches);
for(const [i,target] of [[0,[-200,-150,0]],[1,[90,-120,0]]]){
  p.choose(p.scenarios[i]);
  const sum=[0,0,0];
  p.force.forEach((v,j)=>{if(j%4!==3)sum[j%4]+=v;});
  sum.forEach((v,j)=>assert.ok(Math.abs(v-target[j])<1e-8));
}
const c={maxMove:.1,p99:20,peak:32,relative:.0001,imbalance:.0002};
const base={fea:{cases:[c,c]}};
const make=(x={},saving=30)=>({saving,fea:{cases:[c,{...c,...x}]}});
const good=make({maxMove:.104});
assert.equal(decision(good,base,spec).status,'Needs verification');
for(const row of [make({maxMove:.1052}),make({p99:50,peak:55}),make({imbalance:.01}),make({relative:.002}),
  make({peak:NaN}),make({},29.99),{fea:{cases:[c]}},{error:'Invalid STEP'},{failure:'No GPU'}])
  assert.equal(decision(row,base,spec).status,'Rejected');
assert.equal(pick([base,make({maxMove:.106}),good],spec),2);
console.log('Projected sleeve areas, rotated resultants, incomplete solutions and second-case limits passed.');

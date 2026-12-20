import assert from "node:assert/strict";
import {grid,sample,stl,voxelise,regions,neighbours,connected} from "../wwwroot/volume.mjs";
import {problem,element,cpuSolver,optimise} from "../wwwroot/elastic.mjs";
import {readStl} from "../wwwroot/mesh.js";

const near=(x,y,tol=1e-8)=>assert.ok(Math.abs(x-y)<tol, x+" vs "+y);
const settings={E:70000,nu:0,force:900,fixed:0,loaded:1,direction:1,marks:[],density:2.7,fraction:.6,steps:12};

// Uniform axial stress under uniform traction with nu=0 gives an exact
// solution even at a fully fixed end. This also checks the units of K.
const block=grid([8,3,2],[13,-7,31],5,()=>true);
const p=problem(block,settings),solve=cpuSolver(p);
const full=new Uint8Array(p.n).fill(1);
const sys=p.system(full,true),u=await solve(sys);
const r=p.measure(u,sys);
const stress=900/(15*10),dx=40*stress/settings.E;
near(r.maxMove,dx,1e-7);
near(r.peak,stress,1e-4);
near(r.work,900*dx,1e-6);
near(p.force.reduce((a,b)=>a+b),900);
const reaction=new Float64Array(p.force.length);
p.apply(u,sys.weight,reaction);
near(reaction.reduce((v,x,i)=>v+(p.fixed[i>>2]&&i%4===0?x:0),0),-900,.001);
const {K}=element(.33);
for(let i=0;i<32;i++){
  for(let j=0;j<32;j++)near(K[32*i+j],K[32*j+i]);
  for(let j=0;j<3;j++){
    let translation=0;
    for(let k=0;k<8;k++)translation+=K[32*i+4*k+j];
    near(translation,0);
  }
}
const mesh=readStl(stl(block,full));
const imported=voxelise(mesh,8);
assert.deepEqual(imported.xyz,block.xyz);
assert.deepEqual(imported.origin,block.origin);
assert.throws(()=>voxelise({...mesh,indices:mesh.indices.slice(3)},8),/Open mesh/);
assert.throws(()=>problem(block,{...settings,loaded:0}),/Separate/);
assert.throws(()=>problem(block,{...settings,fixed:-1}),/at least one/);
const isolated=grid([10,4,4],[0,0,0],2,x=>x!==4);
assert.throws(()=>voxelise(readStl(stl(isolated,new Uint8Array(isolated.xyz.length).fill(1))),10),/disconnected/);

const g=sample(16),s={...settings,nu:.33,direction:4,marks:[{kind:4,at:[60,15,34],radius:11}]};
const fem=problem(g,s),z=regions(g,s).zones;
assert.ok(z.includes(4));
const run=await optimise(g,fem,s,cpuSolver(fem),()=>{});
assert.equal(run.final.mask.reduce((a,b)=>a+b),Math.round(s.fraction*fem.n));
assert.ok(z.every((v,i)=>!v||run.final.mask[i]));
assert.ok(run.final.work>=run.original.work);
assert.ok(run.history.at(-1)<run.history[0]);
assert.deepEqual(connected(neighbours(g),run.final.mask),run.final.mask);
const recover=voxelise(readStl(stl(g,run.final.mask)),16);
assert.equal(recover.xyz.length,run.final.mask.reduce((a,b)=>a+b));
await assert.rejects(optimise(g,fem,{...s,fraction:.001},cpuSolver(fem),()=>{}),/conflicts/);
console.log("Passed analytical axial patch, reaction balance, mesh, protection, budget and export checks.");

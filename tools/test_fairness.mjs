import assert from "node:assert/strict";
import {arm,model,defaults,score,winner,nextStep,refinement} from "../wwwroot/studio.mjs";
import {sample,grid,stl,voxelise} from "../wwwroot/volume.mjs";
import {collarCells,finishBody} from "../wwwroot/structure-finish.mjs";
import {turning,inspectBore} from "../wwwroot/fairness.mjs";

const seed=arm(sample(48)),brief={...defaults(seed.s),goal:"surface",keep:43};
const {g,zones,s,features}=model(seed,[],brief);
const mask=new Uint8Array(g.xyz.length).fill(1);
const seats=collarCells(g,s,features,zones);
const first=seats.findIndex(Boolean);
assert.ok(first>=0);
const at=g.xyz[first].map((x,i)=>g.origin[i]+g.h*(x+.5));
const hand={...s,marks:[{kind:4,face:2,at,radius:g.h}]};
assert.equal(collarCells(g,hand,features,zones)[first],0);
const body=JSON.parse(finishBody(g,zones,{mask},{mode:"smooth",radius:3,pitch:.36},features,hand));
const flags=atob(body.flags);
assert.equal(flags.charCodeAt(g.cells.indexOf(first)),2);
for(let k=0;k<g.cells.length;k++)if((zones[g.cells[k]]&3)!==0)assert.equal(flags.charCodeAt(k),2);
assert.throws(()=>finishBody(g,zones,{mask},{mode:"smooth",radius:8,pitch:.36}),/radius/);

const box=grid([4,3,2],[0,0,0],1,()=>true),bytes=new DataView(stl(box,new Uint8Array(24).fill(1)));
const verts=[],indices=[],ids=new Map();
for(let i=96;i<bytes.byteLength;i+=50)for(let j=0;j<3;j++){
  const p=[0,4,8].map(k=>bytes.getFloat32(i+12*j+k,true));
  if(!ids.has(p.join())){ids.set(p.join(),verts.length/3);verts.push(...p);}
  indices.push(ids.get(p.join()));
}
const mesh={positions:verts,indices};
const q=turning(mesh);
assert.equal(q.area,52);assert.equal(q.sharp,36);
assert.ok(Math.abs(q.turn-18*Math.PI/52)<1e-10);
const frame={origin:[-.1,.1,.05],h:.5};
const regrid=voxelise(mesh,8,1000,true,frame);
assert.deepEqual(regrid.origin,frame.origin);
assert.deepEqual(regrid.dims,[8,6,4]);

// A tilted circular bore sampled from a regular 96-sided polygon.
const a=Math.SQRT1_2,axis=[a,0,a],center=[5,-3,4],positions=[],triangles=[];
for(let i=0;i<96;i++){
  const u=Math.cos(i*Math.PI/48)*3,v=Math.sin(i*Math.PI/48)*3;
  for(const z of [-5,5])positions.push(5+a*(z+u),-3+v,4+a*(z-u));
  const k=2*i,l=(k+2)%192;
  triangles.push(k,l,l+1,k,l+1,k+1);
}
const bore={axis,center,low:-5,high:5,radius:3};
const result=inspectBore({positions,indices:triangles},bore);
assert.equal(result.count,240);assert.ok(result.error<.002);
assert.ok(inspectBore({positions,indices:triangles.slice(120)},bore).count<240);
const voxel={id:"grid",kind:"voxel",keep:43};
const base={kind:"smooth",parent:"grid",id:"a",keep:43,checked:true,mass:170,move:.09,reasons:[],verification:{surface:{turn:.4,bores:[result]}}};
const smooth={...base,...refinement(base,2.5),id:"b",mass:178,options:{pitch:.36},verification:{surface:{turn:.32,bores:[result]}}};
const run={brief,items:[voxel,base,smooth]};
assert.equal(nextStep(run,15,2.5).radius,5);
assert.equal(winner(run).id,"b");
assert.equal(winner({...run,brief:{...brief,goal:"mass"}}).id,"a");
assert.deepEqual(score(brief,360,smooth),[]);
smooth.verification.areaDrift=.03;
assert.match(score(brief,360,smooth)[0],/area/);
smooth.verification.areaDrift=0;
smooth.verification.surface.bores=[{...result,count:239}];
assert.match(score(brief,360,smooth)[0],/bore/);
console.log("Passed contact registration, locked cells, tilted bore probes, edge turning and goal selection.");

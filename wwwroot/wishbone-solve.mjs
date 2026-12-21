import {voxelise,faces,boundary} from "./volume.mjs";
import {readStl} from "./mesh.js";
import {problem} from "./elastic.mjs";
import {gpuSolver} from "./elastic-gpu.mjs";
import {digest} from "./seat-record.mjs";
import {projectField} from "./surface-field.mjs";

// A linearly varying traction corrects the centroid of each discrete band.
// Sum weights = 1 and sum weights*(face centre - joint centre) = 0.
// A vector force at the joint then has its exact resultant and moment.
export function distribute(rows){
  const q=rows.map(({offset})=>[1,...offset]);
  const M=[0,1,2,3].map(i=>[...[0,1,2,3].map(j=>q.reduce((s,v)=>s+v[i]*v[j],0)),+(i===0)]);
  for(let i=0;i<4;i++){
    const a=M[i][i];
    if(!(a>1e-8))throw Error("Insufficient independent contact faces");
    M[i]=M[i].map(v=>v/a);
    for(let k=0;k<4;k++)if(k!==i)M[k]=M[k].map((v,j)=>v-M[k][i]*M[i][j]);
  }
  const weights=q.map(v=>v.reduce((s,x,j)=>s+x*M[j][4],0));
  for(let i=0;i<4;i++)if(Math.abs(q.reduce((s,v,j)=>s+v[i]*weights[j],0)-+(i===0))>1e-8)
    throw Error("Inconsistent traction centroid");
  if(weights.some(w=>!(w>0)))throw Error("Unbalanced contact");
  return weights;
}

function fixtures(g,ports,points){
  const bands=Object.fromEntries(Object.keys(ports).map(k=>[k,[]]));
  const zones=new Uint8Array(g.xyz.length);
  boundary(g,zones.slice().fill(1),(i,f)=>{
    const a=f>>1;
    const pos=g.xyz[i].map((v,j)=>g.origin[j]+g.h*(v+(a===j?f&1:.5)));
    for(const [key,[axis,r,lo,hi]] of Object.entries(ports)){
      if(axis===a)continue;
      const offset=pos.map((v,j)=>v-points[key][j]);
      const axial=Math.abs(offset[axis]);
      if(axial<lo||axial>hi||offset[a]*(f&1?1:-1)>=0)continue;
      if(Math.abs(Math.hypot(offset[(axis+1)%3],offset[(axis+2)%3])-r)>g.h*.54)continue;
      zones[i]|=(key==="front"||key==="rear")?1:2;
      bands[key].push({i,f,offset});
    }
  });
  const count=Object.fromEntries(Object.entries(bands).map(([k,b])=>[k,b.length]));
  if(Object.values(count).some(v=>v<12))throw Error("Underresolved bore "+JSON.stringify(count));
  const supports=[...bands.front,...bands.rear].map(({i,f})=>[i,f]);
  const patches=["ball","spring","bar"].map(key=>({key,patch:bands[key],weights:distribute(bands[key])}));
  const loads=patches.flatMap(({patch})=>patch.map(({i,f})=>[i,f]));
  const apply=(p,c)=>{
    p.force.fill(0);
    for(const {key,patch,weights} of patches){
      const force=c.forces[key];
      patch.forEach(({i,f},j)=>{
        for(const m of faces[f])for(let a=0;a<3;a++)
          p.force[4*p.nodes[i*8+m]+a]+=force[a]*weights[j]/4;
      });
    }
  };
  return {supports,loads,zones,cases:[],count,apply};
}

export async function run(bytes,part,ports,study,h,save,material={E:69000,nu:.33,density:2700}){
  const {E,nu,density}=material;
  if(!(E>0&&nu>=0&&nu<.49&&density>0&&Number.isFinite(E+nu+density)))
    throw Error("Invalid elastic material");
  if(await digest(bytes)!==part.hash)throw Error("Wrong STL");
  const mesh=readStl(bytes);
  const g=voxelise(mesh,230,300000,false,{h,origin:[.31,.27,.12]});
  const fix=fixtures(g,ports,study.points);
  const p=problem(g,{E,nu,density,force:1,direction:5},fix);
  const sys=p.system(new Uint8Array(p.n).fill(1),true);
  const gpu=await gpuSolver(p,true);
  const report={hash:part.hash,material:{E,nu,density},solver:gpu.label,h,cells:p.n,volume:p.n*h**3,counts:fix.count,checks:[]};
  try{
    for(const [k,c] of study.cases.entries()){
      if(!save&&![1,2,3,4,6].includes(k))continue;
      fix.apply(p,c);
      const u=await gpu.solve(sys);
      const v=p.measure(u,sys);
      const sorted=v.stress.slice().sort(),p95=sorted[Math.ceil(p.n*.95)-1];
      const peakAt=g.xyz[v.stress.indexOf(v.peak)].map((s,i)=>g.origin[i]+(s+.5)*h);
      report.checks.push({k,work:v.work,move:v.maxMove,peak:v.peak,p95,relative:v.relative,peakAt});
      if(save){
        const field=projectField(mesh,g,v.stress,v.motion);
        if(field.misses)throw Error("Unmapped GPU vertices");
        await save(k,Array.from(field.stress));
      }
    }
  }finally{gpu.close();}
  return report;
}

import {readStl} from '../mesh.js';
import {voxelise,dirs,lookup,grid,connected,neighbours} from '../volume.mjs';
import {materials} from '../studio.mjs';
import {problem} from '../elastic.mjs';
import {gpuSolver} from '../elastic-gpu.mjs';

export function localMesh(bytes,{axes,center}){
  const mesh=readStl(bytes),p=mesh.positions;
  for(let i=0;i<p.length;i+=3){
    const x=p[i]-center[0],y=p[i+1]-center[1],z=p[i+2]-center[2];
    for(let j=0;j<3;j++){
      const a=axes[j];
      p[i+j]=x*a[0]+y*a[1]+z*a[2];
    }
  }
  return mesh;
}

// Both STEP files contain exact cylinders. Independently tessellated copies
// can straddle different voxel centres. Sample the shared analytic walls
// inside the checked interface rings only, and bound every changed sample.
export function registeredGrid(input,stock,brief){
  if(!stock.holes.length)return {grid:input,corrected:0,depth:0};
  const {origin,h,dims}=input;
  let corrected=0,depth=0;
  const result=grid(dims,origin,h,(x,y,z,k)=>{
    const original=input.cells[k]>=0;
    for(const hole of stock.holes){
      const dx=origin[0]+(x+.5)*h-hole.xy[0];
      const dy=origin[1]+(y+.5)*h-hole.xy[1];
      const d=Math.hypot(dx,dy)-hole.radius;
      if(d>brief.lock)continue;
      if(original!==(d>=0)){
        depth=Math.max(depth,Math.abs(d));
        corrected++;
        if(depth>.025)throw Error('CAD and sleeve grid disagree by more than 0.025 mm.');
      }
      return d>=0;
    }
    return original;
  });
  if(corrected&&connected(neighbours(result),new Uint8Array(result.xyz.length).fill(1)).includes(0))
    throw Error('A sleeve disconnected after analytic sampling.');
  return {grid:result,corrected,depth};
}

export function fixtures(g,{holes},spec){
  const zones=new Uint8Array(g.xyz.length),supports=[],loads=[],areas=holes.map(()=>0);
  for(const [e,[x,y,z]] of g.xyz.entries()){
    if(!holes.length){
      if(x===0){supports.push([e,0]);zones[e]|=1;}
      if(x===g.dims[0]-1){loads.push([e,1]);zones[e]|=2;}
      continue;
    }
    for(let face=0;face<4;face++){
      const [a,b]=dirs[face];
      if(lookup(g,x+a,y+b,z)>=0)continue;
      for(const [i,{xy,radius}] of holes.entries()){
        const dx=g.origin[0]+g.h*(x+.5+a*.5)-xy[0];
        const dy=g.origin[1]+g.h*(y+.5+b*.5)-xy[1];
        const r=Math.hypot(dx,dy);
        // Reject outside faces. Weight staircase facets by their projection
        // onto the analytic cylindrical surface before normalising the load.
        if(Math.abs(r-radius)>.65*g.h || a*dx+b*dy>=0)continue;
        const w=-(a*dx+b*dy)/r;
        const fixed=i!==spec.role;
        (fixed?supports:loads).push([e,face,w]);
        zones[e]|=fixed?1:2;
        areas[i]+=w*g.h*g.h;
        break;
      }
    }
  }
  if(areas.some((area,i)=>Math.abs(area/(2*Math.PI*holes[i].radius*g.h*g.dims[2])-1)>.08))
    throw Error('A sleeve wall is unresolved. Refine the grid.');
  return {supports,loads,zones,areas,cases:spec.loads.slice(1).map(([force,direction])=>({faces:loads,force,direction,weight:1}))};
}

export async function screen({bytes,stock,brief,res}){
  const mesh=localMesh(bytes,stock);
  const h=Math.max(...stock.size)/res;
  const frame={h,origin:stock.size.map(s=>-.5*h*Math.round(s/h))};
  const {grid:g,corrected,depth}=registeredGrid(voxelise(mesh,res,500000,false,frame),stock,brief);
  const patches=fixtures(g,stock,brief);
  const [force,direction]=brief.loads[0];
  const p=problem(g,{...materials[brief.material],force,direction,localAxes:stock.axes},patches);
  const sys=p.system(new Uint8Array(p.n).fill(1),true);
  const gpu=await gpuSolver(p,true);
  try{
    const cases=[];
    for(const c of p.scenarios){
      p.choose(c);
      const u=await gpu.solve(sys);
      const {stress,maxMove,peak,relative,work}=p.measure(u,sys);
      const internal=new Float64Array(u.length);
      p.apply(u,sys.weight,internal);
      const reaction=[0,0,0];
      for(let j=0;j<p.nn;j++)if(p.fixed[j])
        for(let a=0;a<3;a++)reaction[a]+=internal[4*j+a];
      const scanner=(v,offset=[0,0,0])=>offset.map((s,i)=>v.reduce((t,y,k)=>t+stock.axes[k][i]*y,s));
      const net=scanner(reaction);
      const imbalance=Math.hypot(...net.map((x,i)=>x+c.force*dirs[c.direction][i]))/c.force;
      const at=g.xyz[stress.indexOf(peak)].map((x,i)=>g.origin[i]+g.h*(x+.5));
      const p99=stress.sort()[Math.ceil(stress.length*.99)-1];
      if(![maxMove,peak,p99,relative,imbalance].every(Number.isFinite)||!(maxMove>0&&p99>0))
        throw Error('Inconclusive WebGPU solution.');
      cases.push({loadMove:work/c.force,maxMove,peak,p99,relative,imbalance,peakAt:scanner(at,stock.center),reaction:net});
    }
    return {solver:gpu.label,res,corrected,depth,h:g.h,cells:p.n,dims:g.dims,areas:patches.areas,
      fixedFaces:patches.supports.length,loadFaces:patches.loads.length,cases};
  }finally{gpu.close();}
}

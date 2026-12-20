import {problem,cpuSolver,optimise,conform} from "./elastic.mjs";
import {detect} from "./interfaces.mjs";
import {gpuSolver} from "./elastic-gpu.mjs";
import {voxelise,regions,lookup} from "./volume.mjs";
import {extent,projectField} from "./surface-field.mjs";
import {millAccess} from "./studio.mjs";
import {remapContacts} from "./structure-finish.mjs";
import {readStl} from "./mesh.js";

self.onmessage=async({data:{g,s,bytes,res,verify,overlay,mill}})=>{
  let gpu;
  try{
    if(verify){
      const mesh=readStl(bytes);
      const fine=voxelise(mesh,res,1800000,true);
      const contacts=remapContacts(g,regions(g,s),fine);
      const p=problem(fine,s,contacts);
      if(s.engine==="cpu")throw Error("Select WebGPU to check a fine surface.");
      gpu=await gpuSolver(p,true);
      const sys=p.system(new Uint8Array(p.n).fill(1),true),checks=[];
      const stress=new Float32Array(p.n),motion=new Float32Array(p.n);
      for(const c of p.scenarios){
        p.choose(c);
        const u=await gpu.solve(sys),r=p.measure(u,sys);
        if(overlay)for(let i=0;i<p.n;i++){
          stress[i]=Math.max(stress[i],r.stress[i]);
          motion[i]=Math.max(motion[i],r.motion[i]);
        }
        checks.push({peak:r.peak,maxMove:r.maxMove,work:r.work,relative:r.relative,force:c.force,direction:c.direction});
      }
      let missing=0;
      if(overlay){
        const marked=regions(g,{...s,protected:null}).zones;
        for(const [i,pt] of g.xyz.entries())if(marked[i]&4){
          const coord=pt.map((x,k)=>Math.floor((g.origin[k]+(x+.5)*g.h-fine.origin[k])/fine.h));
          if(lookup(fine,...coord)<0)missing++;
        }
      }
      postMessage({fields:overlay?projectField(mesh,fine,stress,motion):undefined,
        verification:{engine:gpu.label,checks,areaRatios:contacts.areaRatios,span:extent(mesh),missing,
        hidden:mill?millAccess(fine,new Uint8Array(p.n).fill(1)):0,
        cells:p.n,isolated:fine.isolated||0,pitch:fine.h,mass:p.n*fine.h**3*s.density/1000}});
      return;
    }
    if(bytes){
      const mesh=readStl(bytes);
      postMessage({grid:conform(voxelise(mesh,res)),features:detect(mesh)});
      return;
    }
    const p=problem(g,s);
    if(s.engine!=="cpu"){
      try{gpu=await gpuSolver(p,s.multigrid);}
      catch(e){
        if(s.engine==="gpu")throw e;
        postMessage({warning:e.message});
      }
    }
    if(!gpu&&p.n>6000)throw Error("Use a smaller grid for the CPU fallback (6,000 solid cells maximum).");
    postMessage({engine:gpu?.label||"CPU · Float64",dofs:p.nn*3});
    const result=await optimise(g,p,s,gpu?.solve||cpuSolver(p),m=>postMessage(m));
    postMessage({result});
  }catch(e){postMessage({error:e.message});}
  finally{gpu?.close();}
};

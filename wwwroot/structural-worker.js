import {problem,cpuSolver,optimise,conform} from "./elastic.mjs";
import {detect} from "./interfaces.mjs";
import {gpuSolver} from "./elastic-gpu.mjs";
import {voxelise,regions} from "./volume.mjs";
import {remapContacts} from "./structure-finish.mjs";
import {readStl} from "./mesh.js";

self.onmessage=async({data:{g,s,bytes,res,verify}})=>{
  let gpu;
  try{
    if(verify){
      const fine=voxelise(readStl(bytes),res,1800000,true);
      const contacts=remapContacts(g,regions(g,s),fine);
      const p=problem(fine,s,contacts);
      if(s.engine==="cpu")throw Error("Select WebGPU to check a fine surface.");
      gpu=await gpuSolver(p,true);
      const sys=p.system(new Uint8Array(p.n).fill(1),true),checks=[];
      for(const c of p.scenarios){
        p.choose(c);
        const u=await gpu.solve(sys),r=p.measure(u,sys);
        checks.push({peak:r.peak,maxMove:r.maxMove,work:r.work,relative:r.relative,force:c.force,direction:c.direction});
      }
      postMessage({verification:{engine:gpu.label,checks,areaRatios:contacts.areaRatios,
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

import {problem,cpuSolver,optimise} from "./elastic.mjs";
import {gpuSolver} from "./elastic-gpu.mjs";
import {voxelise} from "./volume.mjs";
import {readStl} from "./mesh.js";

self.onmessage=async({data:{g,s,bytes,res}})=>{
  let gpu;
  try{
    if(bytes){
      postMessage({grid:voxelise(readStl(bytes),res)});
      return;
    }
    const p=problem(g,s);
    if(s.engine!=="cpu"){
      try{gpu=await gpuSolver(p);}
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

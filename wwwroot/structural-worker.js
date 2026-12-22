import {problem,cpuSolver,optimise,conform} from "./elastic.mjs";
import {detect} from "./interfaces.mjs";
import {gpuSolver} from "./elastic-gpu.mjs";
import {voxelise,regions,lookup} from "./volume.mjs";
import {extent,projectField} from "./surface-field.mjs";
import {millAccess} from "./studio.mjs";
import {remapContacts,contactKeys,contactSnapshot} from "./structure-finish.mjs";
import {readStl} from "./mesh.js";
import {turning,inspectBore} from "./fairness.mjs";
import {closedShell} from "./manifold.mjs";
import {sampleRegion} from "./region-sample.mjs";

self.onmessage=async({data:{g,s,bytes,res,verify,overlay,audit,mill,bores=[],frame,keys,legacy,site}})=>{
  let gpu;
  try{
    if(verify){
      // Older local projects predate contact snapshots. Recover the exact
      // base grid from their saved STL and recorded verification pitch.
      if(legacy){
        const base=voxelise(readStl(legacy.bytes),legacy.res,1800000,true,frame);
        frame={origin:base.origin,h:base.h};
        keys=contactKeys(base,remapContacts(g,regions(g,s),base));
      }
      const mesh=readStl(bytes);
      const shell=overlay?closedShell(mesh.positions.length/3,mesh.indices):undefined;
      const fine=voxelise(mesh,res,1800000,true,frame);
      const surface=overlay?{...turning(mesh),bores:bores.map(b=>inspectBore(mesh,b))}:undefined;
      const contacts=remapContacts(g,regions(g,s),fine);
      const {keys:savedKeys,comparison}=overlay||audit?contactSnapshot(fine,contacts,frame,keys,overlay):{};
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
        const peakAt=fine.xyz[r.stress.indexOf(r.peak)].map((x,k)=>fine.origin[k]+(x+.5)*fine.h);
        const probe=site?.lc===checks.length?sampleRegion(fine,r.stress,site,frame):undefined;
        checks.push({peak:r.peak,peakAt,maxMove:r.maxMove,work:r.work,relative:r.relative,force:c.force,direction:c.direction,...(probe&&{probe})});
      }
      let missing=0;
      if(overlay||audit){
        const marked=regions(g,{...s,protected:null}).zones;
        for(const [i,pt] of g.xyz.entries())if(marked[i]&4){
          const coord=pt.map((x,k)=>Math.floor((g.origin[k]+(x+.5)*g.h-fine.origin[k])/fine.h));
          if(lookup(fine,...coord)<0)missing++;
        }
      }
      postMessage({fields:overlay?projectField(mesh,fine,stress,motion):undefined,keys:savedKeys,
        verification:{engine:gpu.label,checks,areaRatios:contacts.areaRatios,span:extent(mesh),missing,surface,shell,
        frame:{h:fine.h,origin:fine.origin},comparison,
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

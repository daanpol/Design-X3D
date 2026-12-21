import {analyse} from "./seat-study.mjs";
import {digest} from "./seat-record.mjs";
import {closedShell} from "./manifold.mjs";
import {readStl} from "./mesh.js";

// Fresh, paired holdout solves. Only STL bytes, loading and feature
// definitions are inputs. Do not copy any of the search fields or metrics.
self.onmessage=async({data:{parts,plan,up,reverse}})=>{
  try{
    const report={parts:[],plan,grids:[]};
    for(const {bytes,label,hash} of parts){
      if(await digest(bytes)!==hash)throw Error("Selected STL changed.");
      const mesh=readStl(bytes);
      report.parts.push({label,hash,shell:closedShell(mesh.positions.length/3,mesh.indices)});
    }
    for(const frame of [{h:.65,origin:[.18,.24,.21],name:"Check"},{h:.5,origin:[.11,.12,.17],name:"Fine check"}]){
      let ref;
      const rows=[];
      for(const {bytes,label} of parts){
        postMessage({progress:frame.h+" mm · "+label+" · recomputing FEA from STL"});
        const {summary,reference}=await analyse({bytes},plan,frame,up,ref,false,{reverse});
        ref=reference;
        rows.push(summary);
      }
      report.grids.push(rows);
    }
    postMessage({report});
  }catch(e){postMessage({error:e.message});}
};

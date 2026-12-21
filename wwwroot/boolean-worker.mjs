import {booleanSolid} from "./boolean-solid.mjs";
self.onmessage=async({data:{cage,bores}})=>{
  try{
    const result=await booleanSolid(cage,bores);
    postMessage(result,[result.bytes]);
  }catch(e){postMessage({error:e.message||"Boolean operation failed."});}
};

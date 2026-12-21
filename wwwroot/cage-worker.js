import {direction,propose} from "./cage-search.mjs";
import {fitWrap} from "./wrap.mjs";

self.onmessage=({data:{m,cage,mesh,stress,origin,settings}})=>{
  try{
    if(!cage){
      postMessage(fitWrap(mesh,settings,true));
      return;
    }
    const field=direction(m,cage,mesh,stress,origin);
    postMessage(propose(cage,origin,field,settings));
  }catch(e){postMessage({error:e.message});}
};

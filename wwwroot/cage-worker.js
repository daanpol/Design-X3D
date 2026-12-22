import {direction,propose} from "./cage-search.mjs";
import {fitWrap} from "./wrap.mjs";
import {evolveField} from "./organic.mjs";
import {alternative} from "./alternatives.mjs";

self.onmessage=({data:{m,cage,mesh,stress,origin,settings}})=>{
  try{
    if(settings.family){
      postMessage(alternative({m,cage,mesh,stress,origin,family:settings.family,patches:settings.patches}));
      return;
    }
    if(!cage){
      postMessage(fitWrap(mesh,settings,true));
      return;
    }
    const field=direction(m,cage,mesh,stress,origin);
    const changes=settings.organic?evolveField(cage,field,settings):null;
    const result=propose(cage,origin,field,settings);
    if(changes)Object.assign(result.audit,changes);
    postMessage(result);
  }catch(e){postMessage({error:e.message});}
};

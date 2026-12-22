import {direction,propose} from "./cage-search.mjs";
import {fitWrap} from "./wrap.mjs";
import {evolveField} from "./organic.mjs";
import {alternative,sculptField,limitShrink} from "./alternatives.mjs";
import {inherit} from "./breeding.mjs";
import {correct} from "./feedback.mjs?v=36";
import {applyMoves,selectZones} from "./sensitivity.mjs";

self.onmessage=({data:{m,cage,mesh,stress,origin,settings}})=>{
  try{
    if(settings.plan?.feedback){
      postMessage(correct(m,cage,origin,mesh,stress,settings,settings.scan?selectZones:settings.plan.response?applyMoves:null));
      return;
    }
    if(settings.plan){
      const {plan,parents,patches}=settings;
      const field=direction(m,cage,mesh,stress,origin);
      const audit=sculptField(cage,plan.mutation,field,patches);
      inherit(cage,parents,plan,field);
      limitShrink(cage,field);
      const result=propose(cage,origin,field);
      Object.assign(result.audit,audit);
      postMessage(result);
      return;
    }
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

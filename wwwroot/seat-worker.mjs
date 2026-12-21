import {analyse,bearing,finish,grids,reinforce,judgeStep} from "./seat-study.mjs";
import {materials} from "./studio.mjs";
import {digest} from "./seat-record.mjs";

self.onmessage=async({data:{cage:start,plan,up,limit}})=>{
  const progress=text=>postMessage({progress:text});
  try{
    if(!Number.isInteger(limit)||limit<1||limit>5)throw Error("Choose one to five passes.");
    const b=bearing(plan),refs=[];
    let first,last,current=start,demand,reason;
    for(let i=0;i<=limit;i++){
      for(let attempt=0;attempt<2;attempt++){
        const gain=.44/(attempt+1);
        progress(i?"Pass "+i+" · "+(attempt?"retrying with half the movement":"moving the stressed cage regions"):"Rebuilding the finished starting model");
        const cage=i?reinforce(start,current,b,demand,gain).cage:start;
        const cut=await finish(cage,plan);
        const mass=cut.volume*materials.al.density/1000;
        const results=[];
        for(const [j,grid] of grids.entries()){
          progress((i?"Pass "+i:"Original")+" · "+grid.name+" grid · solving both loads");
          const result=await analyse(cut,plan,grid,up,refs[j],j===0);
          refs[j]??=result.reference;
          results.push(result);
        }
        const summary={i,mass,grids:results.map(r=>r.summary),gain:i?gain:0,volume:cut.volume,
          shell:cut.shell,bores:cut.checks,demand:results[0].demand,hash:await digest(cut.bytes)};
        if(i){
          const issues=judgeStep(first,last,summary);
          if(issues.length){
            reason=issues.join(" · ");
            postMessage({rejected:{i,gain,reason,mass,grids:summary.grids}});
            continue;
          }
        }
        first??=summary;
        last=summary;current=cage;demand=summary.demand;reason=null;
        const stress=results[0].fields.stress;
        summary.fieldHash=await digest(stress.buffer);
        postMessage({step:{summary,cage,stress,bytes:cut.bytes,faceTools:cut.faceTools}},
          [stress.buffer,cut.bytes,cut.faceTools.buffer]);
        break;
      }
      if(reason)break;
    }
    postMessage({done:true,reason});
  }catch(e){postMessage({error:e.message});}
};

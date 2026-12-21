import {analyse,bearing,finish,grids,reinforce,judgeStep} from "./seat-study.mjs";
import {materials} from "./studio.mjs";
import {digest} from "./seat-record.mjs";
import {energyMap,wallRings,balanceStep,inspectStock,collarDemand} from "./redistribute.mjs";

self.onmessage=async({data:{cage:start,plan,up,limit,transfer}})=>{
  const progress=text=>postMessage({progress:text});
  try{
    if(!Number.isInteger(limit)||limit<1||limit>5)throw Error("Choose one to five passes.");
    if(transfer&&(!(transfer.budget>0&&transfer.budget<=216.06)||!Array.isArray(transfer.pins)||
      transfer.pins.length>80||transfer.pins.some(p=>!(p.radius>=1&&p.radius<=20)||p.center?.length!==3||
      !p.center.every(Number.isFinite))))throw Error("Check mass budget and surface locks.");
    const b=bearing(plan),refs=[],rings=transfer?wallRings(plan,transfer.wall):[];
    let first,last,current=start,demand,reason,energy,locked,collar;
    for(let i=0;i<=limit;i++){
      for(let attempt=0;attempt<2;attempt++){
        const gain=(transfer ? .54 : .44)/(attempt+1);
        progress(i?"Pass "+i+" · "+(attempt?"retrying with half the movement":transfer?"balancing reinforcement against low-energy regions":"moving the stressed cage regions"):"Rebuilding the finished starting model");
        let cage=start,cut,balance,inspection;
        if(transfer&&i){
          ({cage,cut,balance}=await balanceStep({start,current,plan,demand,energy,settings:transfer,previous:last.mass,attempt,rings,collar}));
        }else{
          if(i)cage=reinforce(start,current,b,demand,gain).cage;
          cut=await finish(cage,plan,rings);
        }
        if(transfer){
          const audit=inspectStock(cut,transfer.pins,locked);
          locked??=audit.protectedPoints;
          inspection={span:audit.span,locked:locked.size,wall:transfer.wall,bed:"powder",stock:cut.stock};
        }
        const mass=cut.volume*materials.al.density/1000;
        const results=[];
        for(const [j,grid] of grids.entries()){
          progress((i?"Pass "+i:"Original")+" · "+grid.name+" grid · solving "+(transfer?.reverse?"three":"two")+" loads");
          const result=await analyse(cut,plan,grid,up,refs[j],j===0,{transfer:!!transfer,reverse:transfer?.reverse});
          refs[j]??=result.reference;
          results.push(result);
        }
        const summary={i,mass,grids:results.map(r=>r.summary),gain:i?gain:0,volume:cut.volume,balance,inspection,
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
        if(transfer){
          energy=energyMap(cut,results[0].fields,cage);
          collar=collarDemand(cut,plan,transfer.wall);
        }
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

import {cohort,count} from "./breeding.mjs";
import {targets,distances} from "./feedback.mjs?v=36";
import {distance} from "./convergence.mjs";
import {limitShrink} from "./alternatives.mjs";

// Keep a previously measured centre if the current peak still lies inside
// that probe. This lets several generations measure the same physical spot.
export function trackedTargets(base,parent){
  return targets(base,parent).map(s=>{
    const old=parent.feedback?.sites.find(p=>p.lc===s.lc&&p.radius===s.radius&&distance(s.at,p.at)<=s.radius);
    return old?{...s,at:old.at.slice()}:s;
  });
}

export function startScan(study){
  const n=count(study);
  const options=cohort(study,n).flatMap(t=>trackedTargets(study.base,t).map(site=>({site,t})));
  options.sort((a,b)=>b.site.peak/b.site.reference-a.site.peak/a.site.reference||a.t.score-b.t.score);
  if(!options.length)return null;
  const {site,t}=options[0];
  return {generation:n+1,parent:t.family,hash:t.hash,site,width:6,step:.26,tests:[]};
}

// Start next to the target, then spread the other samples over the cage.
// Higher local demand breaks the preference for distance alone.
export function selectZones(cage,field,scan){
  const {points,pitch}=cage,{free,demand}=field,zones=[];
  while(zones.length<4){
    let best=-Infinity,seed=-1;
    points.forEach((v,j)=>{
      if(free[j]<(zones.length ? .75 : .25))return;
      const gap=zones.length?Math.min(...zones.map(z=>distance(v,z.anchor))):distance(v,scan.site.at);
      if(zones.length&&gap<scan.width*pitch)return;
      const score=zones.length?gap*(1+.45*Math.max(-1,Math.min(1,demand[j]))):-gap;
      if(score>best){best=score;seed=j;}
    });
    if(seed<0)break;
    zones.push({seed,anchor:points[seed].slice(),label:String.fromCharCode(65+zones.length)});
  }
  return zones;
}

export function applyMoves(cage,field,plan){
  const {points,pitch}=cage,{free,near}=field;
  const radius=plan.feedback.width*pitch,site=plan.feedback.sites[0];
  field.offset=points.map(()=>0);
  const routes=plan.response.moves.map(({seed,anchor,amount,label})=>{
    if(!free[seed]||distance(points[seed],anchor)>1e-6||!(Math.abs(amount)>0&&Math.abs(amount)<=.4))
      throw Error("Invalid sensitivity control.");
    const dist=distances(points,near,free,seed,radius);
    let controls=0;
    dist.forEach((d,i)=>{
      if(d>=radius)return;
      field.offset[i]+=amount*(1-(d/radius)**2)**2;
      controls++;
    });
    return {lc:site.lc,seed,anchor,gap:distance(site.at,anchor),radius,controls,label};
  });
  // Apply the same thinning bound in both directions for paired samples.
  const raw=field.offset;
  field.offset=raw.map(x=>-Math.abs(x));
  limitShrink(cage,field);
  field.offset=field.offset.map((x,i)=>-x*Math.sign(raw[i]));
  return routes;
}

export function sameCells(a,b){
  return a?.cells>0&&a.cells===b?.cells&&a.cells===a.mask?.length&&b.cells===b.mask?.length&&
    a.mask.every((v,i)=>v===b.mask[i])&&[a.mean,b.mean].every(x=>Number.isFinite(x)&&x>0);
}

export function validateScan(study,scan){
  const request=startScan(study);
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const fail=()=>{throw Error("Mismatched sensitivity reference or measurement.");};
  if(!request||Object.keys(request).some(k=>k!=="tests"&&!same(request[k],scan[k])))fail();
  if(!scan.reference){
    if(scan.tests.length)fail();
    return;
  }
  const load=study.base.checks[scan.site.lc];
  const valid=(checks,probe)=>{
    const c=checks?.[scan.site.lc];
    return c?.force===load.force&&c?.direction===load.direction&&same(probe,c.probe)&&
      sameCells(scan.reference,probe);
  };
  if(!(scan.pitch>0&&scan.reference.cells>=8&&scan.zones.length>=2&&scan.zones.length<=4)||
     scan.tests.length>2*scan.zones.length||!valid(scan.checks,scan.reference))fail();
  const seen=new Set([scan.hash]);
  for(const [i,t] of scan.tests.entries()){
    if(t.reasons?.length)continue;
    const zone=scan.zones[Math.floor(i/2)],route=t.audit?.routes?.[0];
    if(!t.hash||seen.has(t.hash)||!valid(t.checks,t.probe)||route?.seed!==zone.seed||
      !same(route.anchor,zone.anchor)||!t.contacts?.length||t.contacts.some(c=>c.added||c.removed))fail();
    seen.add(t.hash);
  }
}

export function testPlan(scan,index){
  const z=scan.zones[Math.floor(index/2)],sign=index%2?1:-1;
  return {family:"sample-"+scan.generation+"-"+index,parents:[scan.parent],
    feedback:{parent:scan.hash,sites:[scan.site],width:scan.width},
    response:{moves:[{...z,amount:sign*scan.step}]}};
}

export function sensitivities(scan){
  const {reference,step,pitch}=scan;
  return scan.zones.map((zone,j)=>{
    const [a,b]=scan.tests.slice(j*2,j*2+2);
    const valid=[a,b].every(t=>t?.hash&&!t.reasons.length&&sameCells(reference,t.probe));
    if(!valid||a.hash===b.hash)return {...zone};
    const slope=(b.probe.mean-a.probe.mean)/(2*step*pitch);
    const win=a.probe.mean<b.probe.mean?a:b;
    return {...zone,slope,amount:win===a?-step:step,gain:reference.mean-win.probe.mean};
  });
}

export function responsePlans(scan){
  if(!scan.zones||scan.tests.length!==scan.zones.length*2)return [];
  const ranked=sensitivities(scan).filter(z=>z.gain>0&&Math.abs(z.slope)>0).sort((a,b)=>b.gain-a.gain);
  if(!ranked.length)return [];
  const n=scan.generation;
  function plan(code,name,size,scale){
    const moves=ranked.slice(0,size).map(({seed,anchor,label,amount,gain})=>({seed,anchor,label,
      amount:amount*scale*Math.sqrt(gain/ranked[0].gain)}));
    return {family:"g"+n+"-"+code,generation:n,name,parents:[scan.parent],
      feedback:{parent:scan.hash,sites:[scan.site],width:scan.width},
      response:{moves,mean:scan.reference.mean,estimate:scan.reference.mean+moves.reduce((v,m,j)=>v+m.amount*scan.pitch*ranked[j].slope,0)}};
  }
  return [plan("fine","Half step",1,.5),plan("strong","Full reach",1,1.42),
    plan("pair",ranked.length>1?"Paired edit":"Three-quarter step",2,ranked.length>1?1:.75),
    plan("mix","Weighted edit",ranked.length,ranked.length>1?1.28:1.16)];
}

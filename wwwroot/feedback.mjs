import {cohort,count,usable} from "./breeding.mjs";
import {distance} from "./convergence.mjs";
import {direction,propose,signedMotion,freedom} from "./cage-search.mjs";
import {bufferLocks} from "./alternatives.mjs";

// A repeatable location can guide a trial even if its magnitude has not
// converged. The ordinary verification vetoes still apply to every child.
export function targets(base,parent){
  const q=parent.independent,ref=base.independent;
  if(!usable(parent)||!parent.verdict?.length||!q||!ref||ref.hash!==base.hash||q.hash!==parent.hash)return [];
  const levels=q.convergence?.levels,h=q.convergence?.limits.shift;
  if(!(levels?.length>=2&&h>0&&Number.isFinite(h)&&h===ref.convergence?.limits.shift)||
     ![q.checks,ref.checks,parent.checks,...levels.map(l=>l.checks)].every(a=>a?.length===base.checks.length))return [];
  const out=[];
  for(const [lc,load] of base.checks.entries()){
    const a=ref.checks[lc],b=q.checks[lc],prior=levels.at(-2).checks[lc],last=levels.at(-1).checks[lc];
    if(![a,b,parent.checks[lc],prior,last].every(c=>c?.force===load.force&&c.direction===load.direction&&Number.isFinite(c.peak)&&c.peak>0)||
       ![b,prior,last].every(c=>c.peakAt?.length===3&&c.peakAt.every(Number.isFinite))||
       b.peak!==last.peak||distance(b.peakAt,last.peakAt)!==0)return [];
    if(b.peak<=a.peak||distance(prior.peakAt,b.peakAt)>h)continue;
    out.push({lc,at:b.peakAt.slice(),radius:h,peak:b.peak,reference:a.peak,prior:prior.peakAt.slice()});
  }
  return out;
}

export function corrections(study){
  const n=count(study)+1,plans=[];
  const parents=cohort(study,n-1).filter(t=>t.independent&&usable(t))
    .sort((a,b)=>a.score-b.score||a.family.localeCompare(b.family));
  for(const [i,t] of parents.entries()){
    const sites=targets(study.base,t);
    if(!sites.length)continue;
    for(const [code,label,width,gain] of [["local","Local",4,.21],["spread","Spread",7,.36]]){
      plans.push({family:"g"+n+"-"+code+(i+1),generation:n,name:label+" support "+(i+1),parents:[t.family],
        feedback:{parent:t.hash,sites,width,gain}});
    }
  }
  return plans;
}

// Walk cage edges through movable controls only. Euclidean falloff alone
// could jump between disconnected walls on opposite sides of a slot.
export function distances(points,near,free,seed,radius){
  const dist=points.map(()=>Infinity),queue=[seed];
  dist[seed]=0;
  for(let k=0;k<queue.length;k++){
    const i=queue[k];
    for(const j of near[i]){
      if(!free[j])continue;
      const d=dist[i]+distance(points[i],points[j]);
      if(d<radius&&d<dist[j]){dist[j]=d;queue.push(j);}
    }
  }
  return dist;
}

export function reinforce(cage,field,feedback){
  const {free,near,demand}=field,{points,pitch}=cage;
  const offset=points.map(()=>0),routes=[];
  for(const site of feedback.sites){
    let gap=Infinity,seed=-1;
    points.forEach((v,i)=>{
      if(free[i]<.25)return;
      const d=distance(v,site.at);
      if(d<gap){gap=d;seed=i;}
    });
    if(seed<0||gap>12*pitch)throw Error("No reachable cage region near LC"+(site.lc+1)+" peak within 12 pitches.");
    const radius=feedback.width*pitch,dist=distances(points,near,free,seed,radius);
    const gain=feedback.gain*Math.min(1,.5+3*(site.peak/site.reference-1));
    let controls=0;
    dist.forEach((d,i)=>{
      if(d>=radius)return;
      const hot=Math.max(0,Math.min(1,.5+.5*demand[i]));
      const value=gain*(1-(d/radius)**2)**2*(.6+.4*hot);
      offset[i]=Math.max(offset[i],value);
      controls++;
    });
    routes.push({lc:site.lc,seed,anchor:points[seed].slice(),gap,radius,controls});
  }
  field.offset=offset;
  return routes;
}

export function correct(m,source,origin,mesh,stress,settings,operation){
  const parent=settings.parents[0],{feedback}=settings.plan;
  if(parent.pitch!==source.pitch||parent.points.length!==source.points.length||parent.faces.length!==source.faces.length||
    parent.faces.some((f,i)=>f.length!==source.faces[i].length||f.some((v,j)=>v!==source.faces[i][j])))
    throw Error("Incompatible feedback cage topology.");
  const field=direction(m,parent,mesh,stress,origin);
  field.free=field.free.map((v,i)=>Math.min(v,freedom(m,source.points[i],source.pitch)));
  bufferLocks(field);
  if(settings.scan)return {zones:operation(parent,field,settings.scan)};
  const routes=operation?operation(parent,field,settings.plan):reinforce(parent,field,feedback);
  const result=propose(parent,origin,field);
  const movement=signedMotion(source,result.cage);
  result.audit={...result.audit,routes,adjusted:result.audit.grow+result.audit.trim,
    grow:movement.filter(v=>v>1e-8).length,trim:movement.filter(v=>v< -1e-8).length,
    max:Math.max(...movement.map(Math.abs))};
  return result;
}

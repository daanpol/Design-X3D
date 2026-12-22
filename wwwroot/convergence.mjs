// Screening tolerances for nested P2 solves. Motion, peak and the weighted
// 95th percentile are relative. Location is in mm, one design cell.
export const limits={maxMove:.005,peak:.02,p95:.02};
const finite=x=>Number.isFinite(x)&&x>0;
const close=(a,b)=>Math.abs(a-b)<1e-8*Math.max(1,Math.abs(b));
export const distance=(a,b)=>Math.hypot(...a.map((v,k)=>v-b[k]));
export const gap=(value,base)=>Math.abs(value/base-1);

export function interpretation(series,i){
  const recent=series.levels.slice(-2).filter(l=>l.changes.length);
  if(recent.length<2)return "More refinement is needed to test stability.";
  if(recent.every(l=>l.changes[i].stable))
    return "Peak, position and displacement are stable on the last two passes. Physical validation is still required.";
  if(recent.some(l=>l.changes[i].maxMove>limits.maxMove||l.changes[i].p95>limits.p95))
    return "The wider stress distribution or motion is still changing. Review global mesh resolution.";
  if(recent.some(l=>l.changes[i].peak>limits.peak))
    return "Mesh-sensitive peak. Motion and P95 settled while the peak still changed. Inspect the local shape and constraints.";
  if(recent.some(l=>l.changes[i].shift>series.limits.shift))
    return "The peak moved to another region. Inspect competing hotspots before accepting.";
  return "Local refinement at the previous peak could not be confirmed.";
}

export function disagreement(a,b,h,ceilings={}){
  return ["peak","maxMove"].some(k=>ceilings[k]>0&&(a[k]<=ceilings[k])!==(b[k]<=ceilings[k]))||
    gap(b.peak,a.peak)>.02||gap(b.maxMove,a.maxMove)>.02||
    !!(!b.uniform&&a.peakAt&&b.peakAt&&distance(a.peakAt,b.peakAt)>2*h);
}

export function validateSeries(job,report){
  const series=report.convergence;
  if(!series){
    if(job.refinement==="always"||job.refinement==="auto"&&
      job.reference.some((a,i)=>disagreement(a,report.checks[i],job.h,job.ceilings)))
      throw Error("The requested adaptive solve is missing.");
    return;
  }
  const {levels,status}=series;
  const fail=()=>{throw Error("Inconsistent mesh refinement results.");};
  if(!levels?.length||levels.length>4||!["stable","cell limit","pass limit","no growth"].includes(status)||
    !close(series.limits.shift,job.h)||Object.keys(limits).some(k=>series.limits[k]!==limits[k])||
    levels.at(-1).cells!==report.cells||levels.at(-1).dofs!==report.dofs||
    report.layers?.length!==levels.length)fail();
  let streak=0;
  levels.forEach((level,j)=>{
    const prior=levels[j-1];
    if(!Number.isInteger(level.cells)||level.cells<=0||level.cells>260000||
      !(level.dofs>0)||level.checks?.length!==job.loads.length||
      !Number.isInteger(level.marked)||level.changes.length!==(j?job.loads.length:0)||
      (j?level.cells<=prior.cells||level.marked<1||level.marked>prior.cells:level.marked!==0))fail();
    let stable=!!j;
    level.checks.forEach((c,i)=>{
      if(![c.maxMove,c.peak,c.localSize,c.p95].every(finite)||c.p95>c.peak||
        c.peakAt?.length!==3||!c.peakAt.every(Number.isFinite)||
        !(c.relative>=0&&c.relative<1e-6)||c.force!==job.loads[i].force||c.direction!==job.loads[i].direction)fail();
      if(j===levels.length-1){
        const last=report.checks[i];
        if(["peak","maxMove","p95","relative"].some(k=>c[k]!==last[k])||
           distance(c.peakAt,last.peakAt)!==0)fail();
      }
      if(!j)return;
      const a=prior.checks[i],d=level.changes[i];
      if(!finite(d.refinedSize)||!close(d.shift,distance(a.peakAt,c.peakAt))||
        Object.keys(limits).some(k=>!close(d[k],gap(c[k],a[k]))))fail();
      const ok=d.shift<=job.h&&d.refinedSize<.99*a.localSize&&Object.keys(limits).every(k=>d[k]<=limits[k]);
      if(d.stable!==ok)fail();
      stable&&=ok;
    });
    streak=stable?streak+1:0;
  });
  if(series.streak!==streak||(streak>=2)!==(status==="stable")||status==="pass limit"&&levels.length!==4)fail();
}

export function convergenceIssues(item){
  const s=item?.independent?.convergence;
  if(!s)return [];
  if(s.status!=="stable")return ["P2 refinement unresolved · "+s.status];
  return item.checks.flatMap((c,i)=>disagreement(c,item.independent.checks[i],s.limits.shift)?
    ["LC"+(i+1)+" H8 and refined P2 still disagree"]:[]);
}

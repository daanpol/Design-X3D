import {grid,dirs,lookup,regions} from "./volume.mjs";
import {armFeatures,protection} from "./interfaces.mjs";
import {conform} from "./elastic.mjs";
import {nextRoute,designs,buildRoute} from "./families.mjs";
import {paintModel} from "./sculpt.mjs";
import {propose,compare} from "./trade-study.mjs";

export const materials={
  al:{E:69000,nu:.33,density:2.7},
  ti:{E:113800,nu:.34,density:4.43},
  steel:{E:200000,nu:.30,density:7.85},
  pla:{E:3200,nu:.35,density:1.24}
};
// FFF and mill travel match pipeline/machines.json. These are editable examples.
export const machines={
  powder:{travel:[250,250,300],materials:["al","steel","ti"]},
  h2d:{travel:[325,320,325],materials:["pla"]},
  creatbot:{travel:[1000,1000,1000],materials:["pla"]},
  mill:{travel:[250,150,80],reach:20,materials:["al","steel","ti","pla"]}
};
export function defaults(s){
  const machine=s.material==="pla"?"h2d":"powder";
  return {save:40,move:.1,machine,travel:machines[machine].travel,material:s.material,
    autonomy:1,keep:Math.round(s.fraction*100),steps:s.steps,goal:"mass",
    loads:[{force:s.force,direction:s.direction},...s.extra]};
}
export function arm(g){
  return {g,features:armFeatures(g),sourceName:"Three-bore arm",s:{material:"al",engine:"auto",marks:[],
    fixed:0,loaded:1,direction:4,force:500,res:48,steps:16,fraction:.5,multigrid:true,
    extra:[{face:-1,direction:3,force:280,weight:1}]}};
}
export function model(seed,edits,brief){
  let g=seed.g;
  const s={...seed.s,marks:[...seed.s.marks],material:brief.material,...materials[brief.material],steps:brief.steps};
  if(brief.loads){
    const [main,...extra]=brief.loads;
    Object.assign(s,main,{extra});
  }
  for(const e of edits){
    if(e.paint)continue;
    if(e.cells){
      const ids=new Set(e.cells);
      g=grid(g.dims,g.origin,g.h,(x,y,z,k)=>g.cells[k]>=0||ids.has(k));
    }
    s.marks.push(e.mark);
  }
  s.protected=protection(g,seed.features);
  paintModel(g,s,edits);
  const {zones}=regions(g,s);
  if(s.voids?.some((x,i)=>x&&zones[i]))throw Error("A cut conflicts with a locked region. Existing locks are unchanged.");
  const locks=zones.reduce((n,x)=>n+!!x,0);
  return {g,s,zones,locks,features:seed.features,edits};
}

// Add a single layer only over coplanar exposed cells. Record exact cell IDs
// for replay. A protected sphere includes both the pad and its supporting web.
export function edit({g,zones,s,features},i,face,radius,pad){
  if(!g.xyz[i]||!dirs[face]||!(radius>0&&Number.isFinite(radius)))throw Error("Choose a face and a positive radius.");
  const p=g.xyz[i],d=dirs[face],axis=face>>1;
  const at=p.map((v,k)=>g.origin[k]+g.h*(v+.5));
  const mark={kind:4,at,face,radius};
  if(!pad)return {mark};
  const cells=[],ids=new Set(),[nx,ny]=g.dims;
  for(const [j,q] of g.xyz.entries()){
    if(p[axis]!==q[axis]||g.h*Math.hypot(...q.map((v,k)=>v-p[k]))>radius)continue;
    const a=q.map((v,k)=>v+d[k]);
    if(lookup(g,...a)>=0)continue;
    if(a.some((v,k)=>v<0||v>=g.dims[k])||zones[j])
      throw Error("Pad would leave the design envelope or cover a locked face. Try a smaller radius on the web.");
    const k=a[0]+nx*(a[1]+ny*a[2]);
    ids.add(k);cells.push(k);
  }
  if(!cells.length)throw Error("Pick an exposed face.");
  const next=grid(g.dims,g.origin,g.h,(x,y,z,k)=>g.cells[k]>=0||ids.has(k));
  const guarded=regions(next,{...s,protected:protection(next,features)}).zones;
  if(cells.some(k=>guarded[next.cells[k]]))throw Error("Pad would enter an interface. Move the pad away from the contact.");
  if(conform(next).xyz.length!==next.xyz.length)throw Error("Ambiguous pad contact. Try another location.");
  mark.radius=Math.hypot(radius,g.h)+1e-6;
  return {mark,cells};
}

export function preflight(m,b){
  if(!Number.isInteger(b.steps)||b.steps<1||b.steps>100)return "Choose a positive number of topology iterations, up to 100.";
  if(m.s.endPads && b.save>100*(1-m.s.endPads.fraction)+1e-8){
    const required=100*m.s.endPads.fraction;
    return "Infeasible brief. The two "+m.s.endPads.depth+" mm pads require "+required.toFixed(2)+
      "% of the original solid. This target leaves "+Number((100-b.save).toFixed(3))+
      "%. Both pads stay locked. Reduce the saving target to leave room for the connecting structure.";
  }
  if(m.s.voids&&Math.round(m.g.xyz.length*b.keep/100)>m.g.xyz.length-m.s.voids.reduce((a,x)=>a+x,0))
    return "Not enough space after cuts. Lower Initial keep or reduce the new stroke.";
  const preset=machines[b.machine];
  if(!preset?.materials.includes(b.material))return "Material conflict. Select "+(b.material==="pla"?"an FFF profile":"the powder bed or mill")+" or change material explicitly.";
  const n=m.g.xyz.length,min=Math.ceil(100*(m.locks+.01*(n-m.locks))/n);
  if(min>b.keep)return "Locks require at least "+min+"% retained. "+(min>95?"Review the source in Topology.":"Proposed change → keep "+min+"% or more. All locks stay in place.");
  if(b.travel.some((v,k)=>v<m.g.dims[k]*m.g.h-1e-6))
    return "Travel conflict. Use a larger machine or reorient the source. The envelope will stay at full scale.";
  return "";
}

export function millAccess(g,mask){
  const [nx,ny,nz]=g.dims;
  let hidden=0;
  for(let i=0;i<nx*ny;i++){
    let hit=false,gap=false;
    for(let z=nz-1;z>=0;z--){
      const id=g.cells[i+z*nx*ny];
      if(id<0||!mask[id]){if(hit)gap=true;continue;}
      if(gap){hidden++;break;}
      hit=true;
    }
  }
  return hidden;
}

export function interfaceIssues(item){
  const reasons=[],v=item.verification;
  if(!(v?.surface?.turn>0))reasons.push("surface measurement missing");
  if(v?.areaDrift>.02)reasons.push("interface area shifted by over 2% relative to the reference solid");
  if(v?.comparison?.some(c=>c.added||c.removed))reasons.push("fixture faces changed on the recheck grid");
  if(v?.surface?.bores.some(h=>h.count!==240||h.error==null||h.error>item.options.pitch*.5))
    reasons.push("bore deviation exceeds half a pitch or a section is incomplete");
  return reasons;
}

export function score(b,baseline,item){
  const reasons=[];
  if(item.radius>0||item.wrap||item.relief||item.verification?.painted){
    reasons.push(...interfaceIssues(item));
  }
  if(item.error)reasons.push(item.error);
  if(b.goal==="frontier"&&b.peakLimit&&!(item.peak<=b.peakLimit))
    reasons.push("peak above "+b.peakLimit+" MPa");
  if(!(item.mass>0&&item.mass<=baseline*(1-b.save/100)+1e-6))reasons.push("mass above "+(baseline*(1-b.save/100)).toFixed(1)+" g");
  if(!(item.move>=0&&item.move<=b.move))reasons.push("motion "+Number(item.move).toFixed(7)+" mm exceeds "+b.move+" mm");
  if(item.span?.some((v,i)=>v>b.travel[i]))reasons.push("outside travel");
  if(b.machine==="mill"){
    if(item.hidden)reasons.push(item.hidden+" columns contain undercuts");
    if(item.span?.[2]>machines.mill.reach)reasons.push("stock taller than tool reach");
  }
  return reasons;
}
export function winner(run){
  if(run.brief.goal==="frontier")return compare(run).best;
  return run.items.filter(row=>row.checked&&row.kind==="smooth"&&!row.reasons.length)
    .sort((a,b)=>run.brief.goal==="surface"?
      a.verification.surface.turn-b.verification.surface.turn||a.mass-b.mass:a.mass-b.mass)[0];
}
export function refinement(base,radius){
  return {kind:"smooth",parent:base.parent,reference:base.id,keep:base.keep,radius,recipe:base.recipe};
}
export function finishOptions(g){
  let pitch=Math.min(g.h/2,.36);
  while(pitch<g.h/2&&g.dims.reduce((v,n)=>v*(n*g.h/pitch+10),1)>32e6)pitch=Math.min(pitch*1.1,g.h/2);
  return {mode:"smooth",pitch};
}

// Spend at most three coarse solves. Bracket the movement ceiling and refine
// towards the lightest admissible solid, reserving room for finish effects.
export function nextStep(run,min,h){
  if(run.paint)return null;
  if(run.quick){
    if(!run.items.length)return {kind:"voxel",keep:run.brief.keep,recipe:designs()[2]};
    return run.items.length===1&&!run.items[0].error?buildRoute(run.items[0],h):null;
  }
  const b=run.brief,rows=run.items.filter(r=>r.kind==="voxel");
  if(b.goal==="gallery")return nextRoute(run,h);
  if(b.goal==="frontier")return propose(run,min,h);
  const valid=rows.filter(r=>!r.error),ok=valid.filter(r=>r.move<=b.move).sort((a,b)=>a.mass-b.mass);
  if(!rows.length)return {kind:"voxel",keep:b.keep};
  if(b.goal==="surface"){
    if(!valid.length)return null;
    const base=run.items.find(i=>i.kind==="smooth"&&!i.radius);
    if(!base)return {kind:"smooth",parent:valid[0].id,keep:valid[0].keep};
    if(!base.checked)return null;
    for(const radius of [h,2*h,3*h]){
      if(!run.items.some(i=>i.reference===base.id&&Math.abs(i.radius-radius)<1e-6))
        return refinement(base,radius);
    }
    return null;
  }
  if(rows.length<3){
    const lower=Math.max(min,10,...rows.filter(r=>r.error||r.move>b.move).map(r=>r.keep));
    const upper=ok[0]?.keep??95;
    const keep=ok.length?(rows.length===1?Math.max(min,b.keep-10):Math.round((upper+lower)/2)):Math.min(95,lower+10);
    if(keep>=min&&!rows.some(r=>r.keep===keep))return {kind:"voxel",keep};
  }
  // Finishing changes the stiffness, so solve every exported solid even
  // if the raw voxel version was just outside the displacement limit.
  const surfaces=run.items.filter(r=>r.kind==="smooth"&&!r.radius);
  for(const base of valid.slice().sort((a,b)=>a.keep-b.keep)){
    if(!surfaces.some(x=>x.parent===base.id))return {kind:"smooth",parent:base.id,keep:base.keep};
  }
  if(rows.length>=5)return null;
  const passes=surfaces.filter(x=>x.checked&&x.move<=b.move);
  const hi=Math.min(...passes.map(x=>x.keep));
  const lo=Math.max(...surfaces.filter(x=>x.checked&&x.move>b.move&&x.keep<hi).map(x=>x.keep));
  if(!Number.isFinite(hi-lo)||hi-lo<2)return null;
  const keep=Math.round((hi+lo)/2);
  return rows.some(r=>r.keep===keep)?null:{kind:"voxel",keep};
}

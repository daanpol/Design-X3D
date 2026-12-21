import {model,preflight} from "./studio.mjs";
import {layerFor,difference} from "./sculpt.mjs";
import {finishBody} from "./structure-finish.mjs";
import {trial} from "./study-runner.mjs";

// A draft is private to the editor. Its two results and the locks are
// committed in one IndexedDB transaction only after an explicit Keep.
export async function redistribute(ctx,strokes,signal,progress){
  const {seed,m,raw,row,run,brief}=ctx;
  const mask=raw.final.mask;
  const field=JSON.parse(finishBody(m.g,m.zones,raw.final,row.options,m.features,m.s));
  const layer=layerFor(m,mask,row.id,strokes,field);
  const draft=model(seed,[...m.edits,layer],brief);
  const conflict=preflight(draft,{...brief,keep:row.keep});
  if(conflict)throw Error(conflict);
  const branch={
    id:crypto.randomUUID(),baseline:run.baseline,brief,edits:draft.edits.length,items:[],paint:true,
    from:{id:row.parent,run:run.id,item:row.id,recipe:row.recipe,depth:(run.from?.depth||0)+1},
    anchor:{id:row.id,verification:{frame:row.verification.frame,areaRatios:row.verification.areaRatios},span:row.span}
  };
  const topology={kind:"voxel",keep:row.keep,recipe:row.recipe};
  const reuseMask=strokes.every(s=>s.type==="lock"||s.type==="smooth");
  const input={...draft,s:{...draft.s,startMask:mask,reuseMask}};
  const coarse=await trial(input,branch,topology,signal,progress);
  const {added,removed}=difference(mask,coarse.payload.final.mask);
  coarse.item.change={added,removed};
  branch.items.push(coarse.item);
  return {draft,branch,coarse,layer};
}

export async function rebuild(ctx,preview,signal,progress){
  const {draft,branch,coarse}=preview;
  const step={kind:"smooth",recipe:ctx.row.recipe,keep:ctx.row.keep,radius:ctx.row.radius??0,parent:coarse.item.id};
  const solid=await trial(draft,branch,step,signal,progress,new Map(),coarse.payload);
  const v=solid.item.verification;
  if(v.comparison?.some(k=>k.removed||k.added))
    throw Error("The new shape shifted a support or load face. Adjust the stroke. The parent is unchanged.");
  return solid;
}

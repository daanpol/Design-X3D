// Every dab is stored in world millimetres. Solid/empty decisions use the
// source lattice's stable keys so a pad cannot renumber a saved stroke.
export const brushes=[
  ["grow","Grow","#14be63","Attract material here. The optimiser takes it from elsewhere."],
  ["cut","Remove","#ef4941","Carve a round cut. Keep clear of fixtures and locked patches."],
  ["lock","Lock","#3182f6","Freeze this surface and the solid and empty cells around it."],
  ["smooth","Smooth","#ffc522","Soften local transitions during the PicoGK rebuild."],
  ["preserve","Preserve","#a36af2","Favour this silhouette while allowing the solver to adjust it."]
];

function visit(g,stroke,fn,extra=0){
  const [nx,ny,nz]=g.dims,r=stroke.radius+extra;
  for(const point of stroke.points){
    const c=point.map((v,k)=>(v-g.origin[k])/g.h-.5);
    const lo=c.map(x=>Math.max(0,Math.ceil(x-r/g.h)));
    const hi=c.map((x,k)=>Math.min(g.dims[k]-1,Math.floor(x+r/g.h)));
    for(let z=lo[2];z<=hi[2];z++)for(let y=lo[1];y<=hi[1];y++)for(let x=lo[0];x<=hi[0];x++){
      const d=Math.hypot(x-c[0],y-c[1],z-c[2])*g.h;
      if(d>r)continue;
      const key=x+nx*(y+ny*z);
      fn(key,g.cells[key],d);
    }
  }
}
function balls(strokes,type){
  return strokes.filter(s=>s.type===type).flatMap(s=>s.points.flatMap(p=>[...p,s.radius]));
}
function overlaps(a,b,gap){
  for(let i=0;i<a.length;i+=4)for(let j=0;j<b.length;j+=4)
    if(Math.hypot(a[i]-b[j],a[i+1]-b[j+1],a[i+2]-b[j+2])<=a[i+3]+b[j+3]+gap)return true;
  return false;
}
export function layerFor(m,mask,source,strokes,field){
  const {g,s,zones}=m;
  if(!strokes.length)throw Error("Paint a surface first.");
  const filled=new Set(),empty=new Set(),keep=new Set(),away=new Set();
  const area=balls(strokes,"lock"),cuts=balls(strokes,"cut");
  const old=s.surfacePaint;
  for(const pin of [...old?.pins||[],{area}]){
    if(overlaps(pin.area,cuts,g.h))throw Error("Cut too close to a blue lock. Move the red stroke or reduce its radius.");
  }
  for(const stroke of strokes){
    if(!brushes.some(b=>b[0]===stroke.type)||!(stroke.radius>0)||!stroke.points.length)
      throw Error("Invalid brush stroke.");
    if(stroke.type==="cut"){
      visit(g,stroke,(_,i)=>{
        if(i>=0&&zones[i])throw Error("Cut touches a protected region. Move it away or use a smaller radius.");
      },g.h*.87);
    }
    if(stroke.type==="lock"||stroke.type==="preserve"){
      const lock=stroke.type==="lock";
      visit(g,stroke,(key,i)=>{
        if(i<0&&!lock)return;
        (lock?(mask[i]?filled:empty):(mask[i]?keep:away)).add(key);
      });
    }
  }
  const pin=area.length?{area,flags:field.flags,radius:field.radius,round:field.round,cuts:field.cuts}:undefined;
  return {paint:true,source,strokes,filled:[...filled],empty:[...empty],keep:[...keep],away:[...away],pin};
}
export function paintModel(g,s,edits){
  const layers=edits.filter(e=>e.paint);
  if(!layers.length)return;
  const n=g.xyz.length,voids=new Uint8Array(n),frozen=new Uint8Array(n);
  const preference=new Float32Array(n).fill(1);
  const round=[],cuts=[],pins=[];
  for(const layer of layers){
    for(const k of layer.filled)frozen[g.cells[k]]=1;
    for(const k of layer.empty)if(g.cells[k]>=0)voids[g.cells[k]]=1;
    for(const k of layer.keep)preference[g.cells[k]]=2.8;
    for(const k of layer.away)preference[g.cells[k]]=.36;
    if(layer.pin)pins.push(layer.pin);
    for(const stroke of layer.strokes){
      if(stroke.type==="cut")visit(g,stroke,(_,i)=>{if(i>=0)voids[i]=1;});
      if(stroke.type==="grow")visit(g,stroke,(_,i,d)=>{
        if(i>=0)preference[i]=Math.max(preference[i],1+5*(1-(d/stroke.radius)**2));
      });
    }
    round.push(...balls(layer.strokes,"smooth"));
    cuts.push(...balls(layer.strokes,"cut"));
  }
  if(pins.length>8||cuts.length>1024||round.length>1024)
    throw Error("This part reached its local field limit. Keep the existing locks and shorten the new stroke.");
  Object.assign(s,{frozen,voids,paintPreference:preference,surfacePaint:{round,cuts,pins}});
}
export function preferenceFor(s,guide){
  if(!s.paintPreference)return guide;
  return s.paintPreference.map((v,i)=>v*(guide?.[i]??1)*(s.startMask?(s.startMask[i]?1.25:.8):1));
}
export function difference(a,b){
  let added=0,removed=0;
  for(let i=0;i<a.length;i++)if(a[i]!==b[i])b[i]?added++:removed++;
  return {added,removed};
}

// Compare both directions. An extra vertex in an empty part of a locked
// patch is as significant as a missing vertex on the original surface.
export function patchCheck(before,after,area){
  function subset({positions:p}){
    const set=new Set();
    for(let i=0;i<p.length;i+=3)for(let j=0;j<area.length;j+=4){
      const x=p[i]-area[j],y=p[i+1]-area[j+1],z=p[i+2]-area[j+2];
      if(x*x+y*y+z*z>area[j+3]**2)continue;
      set.add(p[i]+","+p[i+1]+","+p[i+2]);break;
    }
    return set;
  }
  const a=subset(before),b=subset(after);
  let missing=0;
  for(const v of a)if(!b.delete(v))missing++;
  return {vertices:a.size,missing,added:b.size};
}

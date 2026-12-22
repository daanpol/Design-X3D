import {dirs,lookup,regions} from "./volume.mjs";
import {protection} from "./interfaces.mjs";

// Only automatically detected through-bore cells that lie completely
// within an analytic collar may blend into it. Preset faces, brushed
// edits, pads and other protected features always use the hard guard.
export function collarCells(g,s,features,zones){
  const through=f=>f.on&&f.type==="bore"&&f.through;
  const hard=regions(g,{...s,protected:protection(g,features.filter(f=>!through(f)))}).zones;
  const mask=new Uint8Array(zones.length);
  for(const bore of features.filter(through)){
    const [a,b,c]=bore.axis;
    const reach=.5*g.h*(Math.abs(a)+Math.abs(b)+Math.abs(c));
    const outer=bore.radius+Math.max(1.15*g.h,.30*bore.radius)+.73*g.h;
    for(let i=0;i<mask.length;i++){
      if(mask[i]||hard[i]||zones[i]!==4)continue;
      const p=g.xyz[i].map((x,k)=>g.origin[k]+g.h*(x+.5)-bore.center[k]);
      const t=p[0]*a+p[1]*b+p[2]*c;
      if(t-reach<bore.low-1e-6||t+reach>bore.high+1e-6)continue;
      mask[i]=1;
      for(let j=0;j<8;j++){
        const x=p[0]+((j&1)?.5:-.5)*g.h;
        const y=p[1]+((j&2)?.5:-.5)*g.h;
        const z=p[2]+((j&4)?.5:-.5)*g.h;
        if(x*x+y*y+z*z-(x*a+y*b+z*c)**2>outer**2){mask[i]=0;break;}
      }
    }
  }
  return mask;
}

// Transfer the exact verified solid mask, never a relaxed iteration.
export function finishBody(g,zones,final,settings,features=[],s=null){
  const {dims:size,origin,h}=g;
  const {mode,pitch,radius=0}=settings;
  if(!(radius>=0&&radius<=3*h))throw Error("Choose a blend radius up to three design cells.");
  if(mode!=="smooth")throw Error("Generative studies require a solid finish.");
  if(!(pitch>=.02&&pitch<=h/2))throw Error("Choose a pitch between 0.02 and "+(h/2).toFixed(3)+" mm.");
  if(size.reduce((v,n)=>v*(n*h/pitch+10),1)>32e6)
    throw Error("Increase pitch to stay under 32 million padded samples.");
  const flags=new Uint8Array(g.cells.length);
  const seats=radius&&s?collarCells(g,s,features,zones):null;
  for(let j=0;j<flags.length;j++){
    const i=g.cells[j];
    if(i<0)continue;
    if(zones[i]&&!final.mask[i])throw Error("Protected volume missing from result.");
    if(final.mask[i]){
      flags[j]=seats?.[i]?3:(zones[i]&7)?2:1;
    }
  }
  let binary="";
  for(let k=0;k<flags.length;k+=16384)binary+=String.fromCharCode(...flags.subarray(k,k+16384));
  const bores=features.filter(f=>f.on&&f.type==="bore"&&f.through);
  return JSON.stringify({size,origin,h,mode,pitch,radius,flags:btoa(binary),bores,...s?.surfacePaint});
}

// Project fine exposed faces back onto their original world-space patches.
// Match orientation, normal offset and in-plane footprint. Refuse large
// contact-area differences instead of silently shifting the fixtures.
export function remapContacts(coarse,r,fine){
  const zones=new Uint8Array(fine.xyz.length),areaRatios=[];
  const lists=[r.supports,r.loads,...r.cases.map(c=>c.faces)];
  const faces=lists.map(()=>[]);
  const flags=new Uint8Array(coarse.xyz.length*6);
  lists.forEach((list,k)=>list.forEach(([i,f])=>flags[6*i+f]|=1<<k));
  const h=fine.h/coarse.h;
  for(let i=0;i<fine.xyz.length;i++){
    const p=fine.xyz[i];
    for(let f=0;f<6;f++){
      const d=dirs[f];
      if(lookup(fine,p[0]+d[0],p[1]+d[1],p[2]+d[2])!==-1)continue;
      const q=p.map((x,j)=>(fine.origin[j]-coarse.origin[j])/coarse.h+(x+.5+.5*d[j])*h);
      const axis=f>>1;
      if(Math.abs(q[axis]-Math.round(q[axis]))>.48)continue;
      const a=q.map(Math.floor);
      a[axis]=Math.round(q[axis])-(f&1);
      const at=lookup(coarse,...a);
      if(at<0)continue;
      const mask=flags[at*6+f];
      for(let k=0;k<lists.length;k++)if(mask&(1<<k)){
        faces[k].push([i,f]);zones[i]|=k===0?1:2;
      }
    }
  }
  for(const [k,list] of lists.entries()){
    const ratio=h*h*faces[k].length/list.length;
    if(!(ratio>.8&&ratio<1.2))throw Error("Contact area changed by over 20%. Review the fixtures on this surface.");
    areaRatios.push(ratio);
  }
  return {supports:faces[0],loads:faces[1],zones,areaRatios,cases:r.cases.map((c,i)=>({...c,faces:faces[i+2]}))};
}

// Encode face orientation and the three integer cell indices in the base
// lattice. The 2.6M node cap and 240-cell span keep these keys exact.
export function contactKeys(g,contacts,origin=g.origin){
  const offset=g.origin.map((v,k)=>Math.round((v-origin[k])/g.h));
  return [contacts.supports,contacts.loads,...contacts.cases.map(c=>c.faces)].map(faces=>
    Float64Array.from(faces,([i,f])=>{
      const [x,y,z]=g.xyz[i];
      return f+6*(x+offset[0]+4096*(y+offset[1]+4096*(z+offset[2])));
    }));
}
export function compareContacts(base,next){
  return base.map((list,i)=>{
    const remaining=new Set(list);
    let extra=0;
    for(const key of next[i])if(!remaining.delete(key))extra++;
    return {faces:list.length,removed:remaining.size,added:extra};
  });
}

// Compare in the parent's frame. A saved child may become a new reference
// after its envelope moves by whole cells, so keep its own local face keys.
// Grid audits instead reuse a prescribed origin for both solves.
export function contactSnapshot(fine,contacts,frame,reference,local){
  const relative=contactKeys(fine,contacts,frame?.origin);
  return {comparison:reference?compareContacts(reference,relative):null,
    keys:local&&frame?contactKeys(fine,contacts):relative};
}

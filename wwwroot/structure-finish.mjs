import {dirs,lookup} from "./volume.mjs";
// Transfer the exact verified solid mask and the envelope of re-solved
// stresses to the local PicoGK process. Never send a relaxed iteration.
export function finishBody(g,zones,final,settings,features=[]){
  const {dims:size,origin,h}=g;
  const {mode,pitch}=settings;
  if(mode!=="smooth")throw Error("Generative studies require a solid finish.");
  if(!(pitch>=.02&&pitch<=h/2))throw Error("Choose a pitch between 0.02 and "+(h/2).toFixed(3)+" mm.");
  if(size.reduce((v,n)=>v*(n*h/pitch+10),1)>32e6)
    throw Error("Increase pitch to stay under 32 million padded samples.");
  const flags=new Uint8Array(g.cells.length);
  for(let j=0;j<flags.length;j++){
    const i=g.cells[j];
    if(i<0)continue;
    if(zones[i]&&!final.mask[i])throw Error("Protected volume missing from result.");
    if(final.mask[i]){
      flags[j]=zones[i]?2:1;
    }
  }
  let binary="";
  for(let k=0;k<flags.length;k+=16384)binary+=String.fromCharCode(...flags.subarray(k,k+16384));
  const bores=features.filter(f=>f.on&&f.type==="bore"&&f.through);
  return JSON.stringify({size,origin,h,mode,pitch,flags:btoa(binary),bores});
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

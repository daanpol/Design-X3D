import {lookup} from "./volume.mjs";

// A fixed world-space sphere on the parent lattice. Record all occupied
// cell indices relative to the same bounding cube, including across resizes.
export function sampleRegion(g,values,site,frame){
  const {at,radius}=site,{h,origin}=frame;
  if(g.h!==h||!(h>0&&radius>0&&radius/h<=64)||at.length!==3||!at.every(Number.isFinite))
    throw Error("Invalid H8 probe frame.");
  const shift=g.origin.map((x,k)=>(x-origin[k])/h);
  if(shift.some(v=>Math.abs(v-Math.round(v))>1e-6))throw Error("H8 lattice shifted.");
  const offset=shift.map(Math.round);
  const mid=at.map((x,k)=>Math.floor((x-origin[k])/h));
  const mask=[],r=Math.ceil(radius/h);
  let total=0,peak=0,id=0;
  for(let z=-r;z<=r;z++)for(let y=-r;y<=r;y++)for(let x=-r;x<=r;x++,id++){
    const p=[mid[0]+x,mid[1]+y,mid[2]+z];
    if(p.reduce((a,v,k)=>a+(origin[k]+(v+.5)*h-at[k])**2,0)>radius**2)continue;
    const i=lookup(g,p[0]-offset[0],p[1]-offset[1],p[2]-offset[2]);
    if(i<0)continue;
    if(!(values[i]>=0&&Number.isFinite(values[i])))throw Error("Invalid H8 probe sample.");
    mask.push(id);total+=values[i];peak=Math.max(peak,values[i]);
  }
  return {mean:mask.length?total/mask.length:null,peak,cells:mask.length,mask};
}

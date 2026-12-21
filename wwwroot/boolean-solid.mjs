import Module from "./vendor/manifold/manifold.mjs";
import {frame} from "./bores.mjs";
import {closedShell,checkCage} from "./manifold.mjs";
import {subdivide,quadMesh} from "./wrap.mjs";
import {readStl} from "./mesh.js";
import {cutterMesh,inspectProfile} from "./machining.mjs";

let module;
// Extend a slightly undersized gauge beyond both cutter ends. Radial
// samples alone can miss a cap just outside the nominated feature span.
function clearPassage(Manifold,part,b){
  const matrix=frame(b).flatMap((v,i)=>[...v,i===3?1:0]);
  const r=b.radius*Math.cos(Math.PI/b.segments)*.999;
  const gauge=Manifold.cylinder(b.high-b.low+2.2*b.extra,r,r,b.segments,true);
  let placed,common;
  try{
    placed=gauge.transform(matrix);common=part.intersect(placed);
    return common.status()==="NoError"&&common.isEmpty();
  }finally{common?.delete();placed?.delete();gauge.delete();}
}
// Require a continuous annulus just behind the shoulder, extending a
// little beyond its diameter. A missing patch can hide between probe rays.
function backing(Manifold,part,b){
  const f=b.feature;
  if(!f)return true;
  const R=f.diameter/2,T=b.high-b.low,h=Math.min(.4,T*.04,R*.04);
  const thread=f.kind==="thread";
  const height=thread ? .6*T : h;
  const z=thread?0:(f.side==="high"?-1:1)*(f.floor-T/2+.6*h);
  return containsRing(Manifold,part,b,z,height,thread?R+.05*h:b.radius+.05*h,R+h);
}
function containsRing(Manifold,part,b,z,height,r,outerRadius){
  const basis=frame(b);
  basis[3]=basis[3].map((x,i)=>x+z*b.axis[i]);
  const outer=Manifold.cylinder(height,outerRadius,outerRadius,b.segments,true);
  const inner=Manifold.cylinder(height+1,r,r,b.segments,true);
  let ring,placed,missing;
  try{
    ring=outer.subtract(inner);
    placed=ring.transform(basis.flatMap((v,i)=>[...v,i===3?1:0]));
    missing=placed.subtract(part);
    return missing.status()==="NoError"&&missing.isEmpty();
  }finally{missing?.delete();placed?.delete();ring?.delete();inner.delete();outer.delete();}
}
export function binary({vertProperties:p,triVerts:t}){
  const out=new DataView(new ArrayBuffer(84+50*t.length/3));
  out.setUint32(80,t.length/3,true);
  let k=84;
  function put(v){out.setFloat32(k,v,true);k+=4;}
  for(let i=0;i<t.length;i+=3){
    const a=3*t[i],b=3*t[i+1],c=3*t[i+2];
    const x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2];
    const u=p[c]-p[a],v=p[c+1]-p[a+1],w=p[c+2]-p[a+2];
    const nx=y*w-z*v,ny=z*u-x*w,nz=x*v-y*u;
    const h=Math.hypot(nx,ny,nz);
    if(!(h>0))throw Error("Collapsed triangle after cutting. Adjust the cage fit.");
    put(nx/h);put(ny/h);put(nz/h);
    for(const j of [a,b,c]){put(p[j]);put(p[j+1]);put(p[j+2]);}
    k+=2;
  }
  return out.buffer;
}

export async function booleanSolid(cage,bores,rings=[]){
  if(!bores.length)throw Error("No confirmed through-bores.");
  checkCage(cage);
  const surface=quadMesh(subdivide(subdivide(cage)));
  module??=Module().then(m=>{m.setup();return m;});
  const {Manifold,Mesh}=await module;
  let part=new Manifold(new Mesh({numProp:3,vertProperties:surface.positions,triVerts:surface.indices}));
  try{
    const original=part.volume();
    if(!(original>0)||part.status()!=="NoError")throw Error("Invalid starting subdivision surface.");
    const removed=[],tools=new Map();
    for(const b of bores){
      const matrix=frame(b).flatMap((v,i)=>[...v,i===3?1:0]);
      const raw=b.feature?new Manifold(new Mesh(cutterMesh(b))):
        Manifold.cylinder(b.high-b.low+2*b.extra,b.radius,b.radius,b.segments,true);
      let cutter,tagged;
      try{
        // Keep the generating tool ID on every new triangle for inspection.
        // Assign IDs before placement so each tool has its own identity.
        tagged=raw.asOriginal();
        tools.set(tagged.originalID(),removed.length+1);
        cutter=tagged.transform(matrix);
        const prev=part.volume(),cut=part.subtract(cutter);
        part.delete();part=cut;
        if(part.status()!=="NoError"||part.isEmpty())throw Error("Boolean failed for bore "+(removed.length+1)+".");
        removed.push(prev-part.volume());
      }finally{raw.delete();tagged?.delete();cutter?.delete();}
    }
    const result=part.getMesh();
    const faceTools=new Uint8Array(result.triVerts.length/3);
    result.runOriginalID.forEach((id,i)=>{
      if(tools.has(id))faceTools.fill(tools.get(id),result.runIndex[i]/3,result.runIndex[i+1]/3);
    });
    const bytes=binary(result),mesh=readStl(bytes);
    const shell=closedShell(mesh.positions.length/3,mesh.indices);
    const checks=bores.map((b,i)=>{
      const probe=inspectProfile(mesh,b);
      const tolerance=Math.max(.001,(b.feature?.diameter/2||b.radius)*.0001);
      const clear=clearPassage(Manifold,part,b);
      const supported=backing(Manifold,part,b);
      return {...probe,removed:removed[i],tolerance,clear,supported,
        ok:clear&&supported&&probe.error!=null&&probe.error<=tolerance&&removed[i]>0};
    });
    const stock=rings.map(({index,z,height,r,wall})=>{
      const b=bores[index];
      // Circumscribe the outer gauge so its sides also meet the requested width.
      return containsRing(Manifold,part,b,z,height,r+.002,(r+wall)/Math.cos(Math.PI/b.segments));
    });
    return {bytes,faceTools,checks,shell,volume:part.volume(),original,stock};
  }finally{part.delete();}
}

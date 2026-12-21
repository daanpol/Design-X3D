import {normalField} from "./tet-view.mjs";
import {readStl} from "./mesh.js";
import {digest} from "./seat-record.mjs";
// Separate the cylindrical wall normals from the flat ends. Positions and
// stresses on both sides of each display seam still come from the same STL.
function shadeBores(mesh,fields,report){
  const {positions:p,indices:t}=mesh;
  const sources=Array.from({length:p.length/3},(_,j)=>j),copies=new Map();
  const wall=new Int8Array(sources.length).fill(-1);
  const axes=Object.entries(report.ports).map(([key,[axis,r]],k)=>{
    const b=report.points[key],u=(axis+1)%3,v=(axis+2)%3;
    for(let i=0;i<wall.length;i++){
      const d=Math.hypot(p[3*i+u]-b[u],p[3*i+v]-b[v]);
      if(Math.abs(d-r)<.008&&Math.abs(p[3*i+axis]-b[axis])<40)wall[i]=k;
    }
    return {u,v,b};
  });
  for(let i=0;i<t.length;i+=3){
    const k=wall[t[i]];
    if(k<0||wall[t[i+1]]!==k||wall[t[i+2]]!==k)continue;
    for(let j=i;j<i+3;j++){
      const v=t[j];
      if(!copies.has(v))copies.set(v,sources.push(v)-1);
      t[j]=copies.get(v);
    }
  }
  mesh.positions=Float32Array.from({length:3*sources.length},(_,i)=>p[3*sources[Math.floor(i/3)]+i%3]);
  const n=mesh.normals=normalField(mesh.positions,t);
  for(const [i,j] of copies){
    const {u,v,b}=axes[wall[i]];
    n.fill(0,3*j,3*j+3);
    for(const a of [u,v])n[3*j+a]=b[a]-p[3*i+a];
  }
  for(const key of Object.keys(fields))fields[key]=fields[key].map(f=>Float32Array.from(sources,i=>f[i]));
}
export async function resolveArm(report,s,url){
  const res=await fetch(url);
  if(!res.ok)throw Error("Missing geometry for "+s.part.name);
  const data=await res.arrayBuffer(),bytes=data.slice(0,s.bytes);
  const hash=await digest(bytes);
  if(await digest(data)!==s.sha||[s.part,s.gpu,s.p2].some(q=>q.hash!==hash))throw Error("Geometry and solver data differ");
  const mesh=readStl(bytes),n=mesh.positions.length/3;
  const fields={};
  if(n!==s.part.vertices||s.bytes+4*n*14!==data.byteLength)throw Error("Incomplete surface fields");
  let offset=0;
  for(const k of ["p2","gpu"])fields[k]=report.cases.map(()=>new Float32Array(data,s.bytes+4*n*offset++,n));
  shadeBores(mesh,fields,report);
  return {...s,fields,mesh,bytes};
}
export function preview(r,options){
  const [offset,n,t]=r.preview;
  const positions=new Float32Array(options,offset,3*n);
  const indices=new Uint32Array(options,offset+12*n,3*t);
  return {positions,indices,normals:normalField(positions,indices)};
}

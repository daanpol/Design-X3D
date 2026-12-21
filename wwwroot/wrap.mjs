import {boundary,grid as volume,voxelise} from "./volume.mjs";
import {conform} from "./elastic.mjs";
import {checkCage} from "./manifold.mjs";

const plus=(a,b)=>a.map((v,k)=>v+b[k]);
const minus=(a,b)=>a.map((v,k)=>v-b[k]);
const mul=(a,s)=>a.map(v=>v*s);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit=a=>mul(a,1/(Math.hypot(...a)||1));
const mean=(ids,p)=>mul(ids.reduce((v,i)=>plus(v,p[i]),[0,0,0]),1/ids.length);
function links({points,faces}){
  const grid=points.map(()=>({near:[],around:[]})),edges=new Map();
  const sides=faces.map((f,j)=>f.map((a,k)=>{
    const b=f[(k+1)%4],key=Math.min(a,b)*points.length+Math.max(a,b);
    grid[a].around.push(j);grid[a].near.push(b);
    if(!edges.has(key))edges.set(key,{a,b,index:points.length+edges.size,faces:[]});
    const edge=edges.get(key);
    if(edge.faces.length&&edge.a===a)throw Error("Inconsistent winding in subdivision cage.");
    edge.faces.push(j);
    return edge.index;
  }));
  for(const e of edges.values())if(e.faces.length!==2)throw Error("An open or non-manifold cage cannot be subdivided.");
  return {grid,edges,sides};
}
// Closed Catmull–Clark surface, including extraordinary vertices.
export function subdivide(cage){
  const {points:p,faces}=cage,{grid,edges,sides}=links(cage);
  const centers=faces.map(f=>mean(f,p));
  const points=grid.map(({near,around},i)=>{
    const n=near.length;
    return mul(plus(plus(mean(around,centers),mean(near,p)),mul(p[i],n-2)),1/n);
  });
  for(const {a,b,faces:[i,j]} of edges.values())
    points.push(mul(plus(plus(p[a],p[b]),plus(centers[i],centers[j])),.25));
  const offset=points.length;
  for(const pt of centers)points.push(pt);
  const quads=[];
  faces.forEach((f,j)=>f.forEach((v,k)=>quads.push([v,sides[j][k],offset+j,sides[j][(k+3)%4]])));
  return {points,faces:quads};
}
export function vertexNormals(points,faces){
  const normals=points.map(()=>[0,0,0]);
  for(const face of faces){
    const [a,b,c,d]=face.map(i=>points[i]);
    const n=cross(minus(c,a),minus(d,b));
    for(const i of face)normals[i]=plus(normals[i],n);
  }
  return normals.map(unit);
}
export function quadMesh({points,faces}){
  return {positions:Float32Array.from(points.flat()),normals:Float32Array.from(vertexNormals(points,faces).flat()),
    indices:Uint32Array.from(faces.flatMap(([a,b,c,d])=>[a,b,c,a,c,d]))};
}
export function cageObj(cage,bores=[]){
  checkCage(cage);
  return ["# Design X3D | mm | Catmull-Clark levels 2",
    ...(bores.length?["# design-x3d-bores-v"+(bores.some(b=>b.feature)?2:1)+" "+JSON.stringify(bores)]:[]),
    ...cage.points.map(p=>"v "+p.join(" ")),...cage.faces.map(f=>"f "+f.map(i=>i+1).join(" "))].join("\n")+"\n";
}
// Filter sub-cage slits before building the quad topology. Without this
// step a tiny through-slot can collapse and fold during relaxation.
function envelope(g,rounds){
  let a=Float32Array.from(g.cells,i=>i<0?0:1),b=new Float32Array(a.length);
  const [nx,ny]=g.dims;
  for(let k=0;k<rounds;k++)for(let axis=0;axis<3;axis++){
    const stride=[1,nx,nx*ny][axis],size=g.dims[axis];
    for(let i=0;i<a.length;i++){
      const j=Math.floor(i/stride)%size;
      b[i]=.5*a[i]+.25*((j?a[i-stride]:a[i])+(j<size-1?a[i+stride]:a[i]));
    }
    [a,b]=[b,a];
  }
  return volume(g.dims,g.origin,g.h,(x,y,z,k)=>a[k]>.42);
}
// Spatial bins keep the crossing test local. Ignore neighbouring quads
// and tangencies, which are naturally common on a subdivision surface.
function crosses(p,a,b,c,u,v){
  const e=minus(p[b],p[a]),f=minus(p[c],p[a]),d=minus(p[v],p[u]),w=minus(p[u],p[a]);
  const dot=(x,y)=>x[0]*y[0]+x[1]*y[1]+x[2]*y[2];
  const h=cross(d,f),det=dot(e,h);
  if(Math.abs(det)<1e-14)return false;
  const r=dot(w,h)/det;
  if(r<0||r>1)return false;
  const q=cross(w,e),s=dot(d,q)/det;
  if(s<0||s+r>1)return false;
  const t=dot(f,q)/det;
  return t>1e-7&&t<1-1e-7;
}
export function checkFolds({points,faces},pitch){
  const bins=new Map(),seen=new Int32Array(faces.length);
  const boxes=new Float64Array(6*faces.length);
  let visits=0;
  function hit(f,q){
    for(let i=0;i<4;i++){
      const a=q[i],b=q[(i+1)%4];
      if(crosses(points,f[0],f[1],f[2],a,b)||crosses(points,f[0],f[2],f[3],a,b))return true;
    }
    return false;
  }
  for(let i=0;i<faces.length;i++){
    const f=faces[i],base=6*i;
    for(let j=0;j<3;j++){
      const a=points[f[0]][j],b=points[f[1]][j],c=points[f[2]][j],d=points[f[3]][j];
      boxes[base+j]=Math.min(a,b,c,d);
      boxes[base+j+3]=Math.max(a,b,c,d);
    }
    const coord=k=>Math.floor(boxes[base+k]/pitch);
    for(let x=coord(0);x<=coord(3);x++)
    for(let y=coord(1);y<=coord(4);y++)
    for(let z=coord(2);z<=coord(5);z++){
      const key=x+2048*(y+2048*z);
      if(!bins.has(key))bins.set(key,[]);
      const bin=bins.get(key);
      for(const k of bin){
        if(++visits>3e7)throw Error("Cage too dense to check. Reduce resolution.");
        if(seen[k]===i+1)continue;
        seen[k]=i+1;
        const q=faces[k],j=k*6;
        if(boxes[j]>boxes[base+3]||boxes[j+3]<boxes[base]||boxes[j+1]>boxes[base+4]||
           boxes[j+4]<boxes[base+1]||boxes[j+2]>boxes[base+5]||boxes[j+5]<boxes[base+2]||
           q.some(v=>f.includes(v)))continue;
        if(hit(f,q)||hit(q,f))throw Error("The cage folds near a thin opening. Reduce the outset or relaxation, or change resolution.");
      }
      bin.push(i);
    }
  }
}
export function wrap(mesh,{resolution=60,passes=22,offset=.5,rounds=5}={}){
  if(!(Number.isInteger(resolution)&&resolution>=16&&resolution<=96&&
       Number.isInteger(passes)&&passes>=1&&passes<=30&&Number.isInteger(rounds)&&rounds>=0&&rounds<=6&&Number.isFinite(offset)&&offset>=0))
    throw Error("Check wrap settings.");
  const g=conform(envelope(voxelise(mesh,resolution,1800000,true),rounds));
  if(offset>g.h*.6)throw Error("Choose an offset below 60% of the cage pitch.");
  const table=new Map(),faces=[],[nx,ny]=g.dims;
  let points=[];
  boundary(g,new Uint8Array(g.xyz.length).fill(1),(_,f,q)=>faces.push(q.map(([x,y,z])=>{
    const id=x+(nx+1)*(y+(ny+1)*z);
    if(!table.has(id)){
      table.set(id,points.length);
      points.push([x,y,z].map((v,k)=>v*g.h+g.origin[k]));
    }
    return table.get(id);
  })));
  if(faces.length>17000)throw Error("Over 17,000 cage quads. Reduce the cage resolution.");
  const {grid}=links({points,faces});
  // Relax along the shell. Push out on the smoothed normals to compensate
  // for curvature shrinkage and add an adjustable allowance in mm.
  for(let k=0;k<passes;k++)points=points.map((v,i)=>plus(mul(v,.5),mul(mean(grid[i].near,points),.5)));
  const normals=vertexNormals(points,faces);
  points=points.map((v,i)=>plus(v,mul(normals[i],offset)));
  const cage={points,faces,pitch:g.h};
  checkCage(cage);
  checkFolds(cage,g.h);
  const surface=subdivide(subdivide(cage));
  checkFolds(surface,g.h*.4);
  return {cage,surface};
}

// Only the first automatic fit may adapt. Explicit settings are honoured.
export function fitWrap(mesh,opt,automatic=false){
  const attempts=automatic?[opt,...[14,8,4].map(passes=>({...opt,passes,offset:opt.offset/2}))]:[opt];
  for(const settings of attempts){
    try{return {...wrap(mesh,settings),opt:settings};}
    catch(e){
      if(!e.message.includes("cage folds")||settings===attempts.at(-1))throw e;
    }
  }
}

import {frame} from "./bores.mjs";

// Keep the subdivided body smooth while preserving the sharp shoulders,
// taper edges and thread crests. Only the display splits cutter vertices.
export function shadeWalls({positions:p,indices:t},faceTools){
  const n=p.length/3,extra=3*faceTools.reduce((a,id)=>a+(id!==0),0);
  const positions=new Float32Array(p.length+3*extra),normals=new Float32Array(positions.length);
  const tags=new Uint8Array(n+extra),indices=t.slice();
  positions.set(p);
  let next=n;
  for(let i=0;i<t.length;i+=3){
    const a=3*t[i],b=3*t[i+1],c=3*t[i+2];
    const x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2];
    const u=p[c]-p[a],v=p[c+1]-p[a+1],w=p[c+2]-p[a+2];
    const nx=y*w-z*v,ny=z*u-x*w,nz=x*v-y*u,id=faceTools[i/3];
    for(let k=i;k<i+3;k++){
      let j=3*t[k];
      if(id){
        indices[k]=next;
        tags[next]=id;
        positions.set(p.subarray(j,j+3),next*3);
        j=3*next++;
      }
      normals[j]+=nx;normals[j+1]+=ny;normals[j+2]+=nz;
    }
  }
  return {positions,normals,indices,tags};
}

// Put the selected axis along screen X, keeping the complete part in depth
// for the viewer's stencil cut. The camera fits the local bore, not the arm.
export function axialView(mesh,b,g){
  const [u,v,axis,origin]=frame(b),basis=[axis,u,v];
  const depth=2*Math.hypot(...g.dims)*g.h;
  const dims=[1.06*(b.high-b.low),depth,1.65*(b.feature?.diameter||2*b.radius)];
  function project(p,shift){
    const data=new Float32Array(p.length);
    for(let i=0;i<p.length;i+=3){
      const x=p[i]-shift[0],y=p[i+1]-shift[1],z=p[i+2]-shift[2];
      for(let j=0;j<3;j++){
        const d=basis[j];data[i+j]=x*d[0]+y*d[1]+z*d[2];
      }
    }
    return data;
  }
  return {grid:{dims,h:1,origin:dims.map(x=>-.5*x)},
    mesh:{...mesh,positions:project(mesh.positions,origin),normals:project(mesh.normals,[0,0,0])}};
}

// Slice the actual STL triangles with a plane containing the bore axis.
// Inspect one wall, slightly off an angular seam to avoid coplanar edges.
// X is distance from the low plane. Y is the distance from the axis.
export function sectionTrace({positions:p,indices:t},faceTools,b,id){
  const [u,v]=frame(b),theta=.003;
  const normal=u.map((x,i)=>x*Math.cos(theta)-v[i]*Math.sin(theta));
  const radial=v.map((x,i)=>x*Math.cos(theta)+u[i]*Math.sin(theta));
  const H=b.high-b.low,R=b.feature?.diameter/2||b.radius;
  const pad=Math.max((R-b.radius)*.2,b.radius*.06);
  const left=-H*.035,right=H-left,bottom=b.radius-pad,top=R+pad;
  const s=new Float64Array(p.length/3),lines=[];
  function dot(i,d){
    return (p[i]-b.center[0])*d[0]+(p[i+1]-b.center[1])*d[1]+(p[i+2]-b.center[2])*d[2];
  }
  for(let i=0;i<s.length;i++)s[i]=dot(3*i,normal);
  function point(a,bx){
    const f=s[a]/(s[a]-s[bx]);
    const lerp=d=>dot(3*a,d)*(1-f)+dot(3*bx,d)*f;
    return [lerp(b.axis)-b.low,lerp(radial)];
  }
  for(let i=0;i<t.length;i+=3){
    const a=t[i],c=t[i+1],d=t[i+2];
    if((s[a]<0)===(s[c]<0)&&(s[c]<0)===(s[d]<0))continue;
    const [j,k,l]=(s[a]<0)===(s[c]<0)?[d,a,c]:(s[c]<0)===(s[d]<0)?[a,c,d]:[c,d,a];
    const start=point(j,k),end=point(j,l);
    if(Math.max(start[1],end[1])<bottom||Math.min(start[1],end[1])>top||
       Math.max(start[0],end[0])<left||Math.min(start[0],end[0])>right)continue;
    lines.push({start,end,cut:faceTools[i/3]===id});
  }
  return {left,right,top,bottom,lines};
}

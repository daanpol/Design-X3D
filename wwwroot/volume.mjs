// Spatial convention throughout the studio: millimetres, X fastest, then Y, Z.
// Corner bits 0,1,2 give the local positive X,Y,Z sides of each H8 element.
export function grid(dims,origin,h,occupied){
  const [nx,ny,nz]=dims;
  if((nx+1)*(ny+1)*(nz+1)>2600000)throw Error("Over 2.6M nodes. Choose a coarser grid.");
  const cells=new Int32Array(nx*ny*nz).fill(-1),xyz=[];
  for(let z=0,k=0;z<nz;z++)for(let y=0;y<ny;y++)for(let x=0;x<nx;x++,k++){
    if(occupied(x,y,z,k)){cells[k]=xyz.length;xyz.push([x,y,z]);}
  }
  if(!xyz.length)throw Error("No solid cells found. Check the scale or refine the grid.");
  if(xyz.length>1250000||(nx+1)*(ny+1)*(nz+1)>2600000)
    throw Error("Choose a coarser grid. Limit 1.25M solid cells or 2.6M grid nodes.");
  return {dims,origin,h,cells,xyz};
}
export function lookup(g,x,y,z){
  const [nx,ny,nz]=g.dims;
  return x<0||y<0||z<0||x>=nx||y>=ny||z>=nz?-1:g.cells[x+nx*(y+ny*z)];
}
export const dirs=[[-1,0,0],[1,0,0],[0,-1,0],[0,1,0],[0,0,-1],[0,0,1]];
export const corners=Array.from({length:8},(_,i)=>[i&1,(i>>1)&1,(i>>2)&1]);
export const faces=[[0,4,6,2],[1,3,7,5],[0,1,5,4],[2,6,7,3],[0,2,3,1],[4,5,7,6]];
export function neighbours(g){
  return g.xyz.map(([x,y,z])=>dirs.map(([a,b,c])=>lookup(g,x+a,y+b,z+c)).filter(i=>i>=0));
}
export function connected(adj,mask,first=mask.findIndex(Boolean)){
  const seen=new Uint8Array(mask.length),stack=[];
  if(first>=0&&mask[first]){seen[first]=1;stack.push(first);}
  while(stack.length){
    for(const j of adj[stack.pop()])if(mask[j]&&!seen[j]){seen[j]=1;stack.push(j);}
  }
  return seen;
}
export function sample(res=32){
  // Cantilever with a vertical web and three transverse through-holes.
  const h=120/res,ny=Math.round(res*.25),nz=Math.round(res*.55);
  return grid([res,ny,nz],[0,0,0],h,(i,j,k)=>{
    const x=(i+.5)*h,y=(j+.5-ny/2)*h,z=(k+.5-nz/2)*h;
    const r=Math.hypot(x-100,z);
    if(Math.hypot(x-13,Math.abs(z)-19)<5.5||r<9)return false;
    return (x<=26||Math.abs(y)<11||r<=20)&&(x<=26||r<=20||(x<=100&&Math.abs(z)<34-.16*x));
  });
}

// Parallel rays along +X. A small deterministic in-plane offset keeps samples
// away from shared edges. A closed mesh is required, never silently cap a scan.
export function voxelise(mesh,res,maxTriangles=1000000,fromExterior=false,frame=null){
  const {positions:p,indices:ids}=mesh;
  if(!Number.isInteger(res)||res<8||res>240||ids.length>maxTriangles*3)throw Error("Choose a grid of 8–240 within the triangle limit.");
  const lo=[Infinity,Infinity,Infinity],hi=lo.map(x=>-x);
  for(let k=0;k<p.length;k++){
    if(!Number.isFinite(p[k]))throw Error("Invalid vertex.");
    lo[k%3]=Math.min(lo[k%3],p[k]);hi[k%3]=Math.max(hi[k%3],p[k]);
  }
  const span=hi.map((v,i)=>v-lo[i]),h=frame?.h??Math.max(...span)/res;
  if(!(h>0&&h<1e5)||Math.min(...span)<1.9*h)throw Error("Too thin to resolve. Choose a finer grid or check the units.");
  // Keep the baseline sample lattice fixed for surface comparisons. Grow
  // the box by whole grid cells as needed, never shift the grid half a
  // cell just because a shoulder became a fraction of a mm wider.
  const origin=lo.map((x,i)=>frame?
    frame.origin[i]+Math.round((x-frame.origin[i])/h)*h:
    x+(span[i]-Math.round(span[i]/h)*h)*.5);
  const dims=span.map((x,i)=>Math.max(2,Math.round((hi[i]-origin[i])/h)));
  if(dims.reduce((v,x)=>v*(x+1),1)>2600000)throw Error("Over 2.6M nodes. Choose a coarser grid.");
  const [nx,ny,nz]=dims,rows=Array.from({length:ny*nz},()=>[]);
  const edges=new Map(),vertices=p.length/3;
  let visits=0;
  for(let t=0;t<ids.length;t+=3){
    for(let i=0;i<3;i++){
      const a=ids[t+i],b=ids[t+(i+1)%3],key=Math.min(a,b)*vertices+Math.max(a,b);
      const flag=edges.get(key)??0;
      if(a===b||flag===2||flag===(a<b?1:-1))throw Error("Degenerate, inconsistent or non-manifold scan. Repair the mesh first.");
      edges.set(key,flag?2:a<b?1:-1);
    }
    const a=ids[t]*3,b=ids[t+1]*3,c=ids[t+2]*3;
    const by=p[b+1]-p[a+1],bz=p[b+2]-p[a+2],cy=p[c+1]-p[a+1],cz=p[c+2]-p[a+2];
    const det=by*cz-bz*cy;
    if(Math.abs(det)<1e-14*h*h)continue;
    const lower=j=>Math.max(0,Math.floor((Math.min(p[a+j],p[b+j],p[c+j])-origin[j])/h));
    const upper=j=>Math.min(dims[j]-1,Math.floor((Math.max(p[a+j],p[b+j],p[c+j])-origin[j])/h));
    const y0=lower(1),y1=upper(1),z0=lower(2),z1=upper(2);
    visits+=(1+y1-y0)*(1+z1-z0);
    if(visits>4e7)throw Error("Scan too complex for this resolution. Decimate or lower the grid.");
    for(let z=z0;z<=z1;z++)for(let y=y0;y<=y1;y++){
      const dy=origin[1]+h*(y+.500013)-p[a+1],dz=origin[2]+h*(z+.500037)-p[a+2];
      const u=(dy*cz-dz*cy)/det,v=(dz*by-dy*bz)/det;
      if(u>=0&&v>=0&&u+v<=1)rows[z*ny+y].push(p[a]+u*(p[b]-p[a])+v*(p[c]-p[a]));
    }
  }
  for(const flag of edges.values())if(flag!==2)throw Error("Open mesh. Close scan holes before analysis.");
  const inside=new Uint8Array(nx*ny*nz);
  rows.forEach((xs,i)=>{
    if(xs.length%2)throw Error("Ambiguous scan intersections. Repair the mesh or change resolution.");
    xs.sort((a,b)=>a-b);
    for(let j=0;j<xs.length;j+=2)for(let x=0;x<nx;x++){
      const pos=origin[0]+h*(x+.5);
      if(pos>=xs[j]&&pos<xs[j+1])inside[i*nx+x]=1;
    }
  });
  const result=grid(dims,origin,h,(_,y,z,k)=>inside[k]);
  const adj=neighbours(result);
  const seen=connected(adj,new Uint8Array(result.xyz.length).fill(1),adj.findIndex(a=>a.length));
  if(seen.includes(0)){
    const isolated=seen.reduce((a,b)=>a+1-b,0);
    // The local PicoGK exterior has already passed its single-shell check.
    // Report isolated centre samples from remeshing. Never drop a connected
    // fragment or apply this exception to an arbitrary imported scan.
    if(!fromExterior||isolated>seen.length*.0001||seen.some((v,i)=>!v&&adj[i].length))
      throw Error("Multiple disconnected regions in the grid. Isolate one part or refine the grid.");
    result.xyz=result.xyz.filter((p,i)=>seen[i]);
    result.cells.fill(-1);
    result.xyz.forEach(([x,y,z],i)=>result.cells[x+nx*(y+ny*z)]=i);
    result.isolated=isolated;
  }
  return result;
}

export function boundary(g,mask,emit){
  for(const [i,[x,y,z]] of g.xyz.entries())if(mask[i]){
    dirs.forEach(([a,b,c],f)=>{
      if(!mask[lookup(g,x+a,y+b,z+c)])emit(i,f,faces[f].map(j=>{
        const d=corners[j];
        return [x+d[0],y+d[1],z+d[2]];
      }));
    });
  }
}
export function stl(g,mask){
  const quads=[];
  boundary(g,mask,(i,f,q)=>quads.push([f,q]));
  const data=new DataView(new ArrayBuffer(84+100*quads.length));
  data.setUint32(80,quads.length*2,true);
  let u=84;
  const write=v=>{data.setFloat32(u,v,true);u+=4;};
  for(const [f,q] of quads)for(const tri of [[0,1,2],[0,2,3]]){
    dirs[f].forEach(write);
    for(const j of tri)q[j].forEach((v,k)=>write(g.origin[k]+g.h*v));
    u+=2;
  }
  return data.buffer;
}

// Each mark is a brush centred on the chosen voxel face. It remains in world
// coordinates so a resolution change can be checked against the original pick.
export function regions(g,settings){
  const {fixed,loaded,marks}=settings;
  const zones=new Uint8Array(g.xyz.length),supports=[],loads=[];
  const cases=(settings.extra||[]).map(c=>({...c,faces:c.face===-1?loads:[]}));
  const onEnd=(p,f)=>f>=0&&p[f>>1]===((f&1)?g.dims[f>>1]-1:0);
  for(const [i,p] of g.xyz.entries()){
    if(onEnd(p,fixed)){supports.push([i,fixed]);zones[i]|=1;}
    if(onEnd(p,loaded)){loads.push([i,loaded]);zones[i]|=2;}
    if(settings.protected?.[i])zones[i]|=4;
    if(settings.frozen?.[i])zones[i]|=8;
    for(const m of marks){
      const offset=p.map((v,k)=>g.origin[k]+g.h*(v+.5)-m.at[k]);
      if(Math.hypot(...offset)>m.radius)continue;
      if(m.kind===4){zones[i]|=4;continue;}
      const d=dirs[m.face];
      if(lookup(g,p[0]+d[0],p[1]+d[1],p[2]+d[2])<0&&!(zones[i]&m.kind)){
        (m.kind===1?supports:loads).push([i,m.face]);zones[i]|=m.kind;
      }
    }
  }
  for(const c of cases)if(c.face>=0){
    for(let i=0;i<g.xyz.length;i++)if(onEnd(g.xyz[i],c.face)){
      c.faces.push([i,c.face]);zones[i]|=2;
    }
  }
  return {supports,loads,zones,cases};
}

export async function digest(bytes){
  const hash=await crypto.subtle.digest("SHA-256",bytes);
  return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,"0")).join("");
}

export function displacements(start,cage){
  return Float32Array.from(cage.points,(p,i)=>Math.hypot(...p.map((x,k)=>x-start.points[i][k])));
}

// Save exact coordinates for moved points only. Indices always refer to the
// unmodified control cage. Intermediate animation frames never enter a run.
export function record(start,{summary,cage}){
  const moved=[];
  cage.points.forEach((p,i)=>{
    if(p.some((v,k)=>v!==start.points[i][k]))moved.push([i,...p]);
  });
  return {summary,moved};
}
export function replay(start,{summary,moved}){
  const points=start.points.slice();
  for(const [i,...p] of moved)points[i]=p;
  return {summary,cage:{...start,points}};
}

// Intersect a line through the bearing centre with the finished triangles.
// Default to half seat depth. Measure the first solid interval along Z.
export function wallAtLoad({positions:p,indices:t},b,up,depth=b.feature.depth/2){
  const f=b.feature,X=b.center[0];
  const Y=b.center[1]+(f.side==="high"?b.high-depth:b.low+depth);
  const hits=[];
  for(let i=0;i<t.length;i+=3){
    const a=3*t[i],j=3*t[i+1],k=3*t[i+2];
    const dx=X-p[a],dy=Y-p[a+1];
    const u=p[j]-p[a],v=p[j+1]-p[a+1],w=p[k]-p[a],q=p[k+1]-p[a+1];
    const det=u*q-v*w;
    if(Math.abs(det)<1e-14)continue;
    const l=(dx*q-dy*w)/det,m=(u*dy-v*dx)/det;
    if(l< -1e-7||m< -1e-7||l+m>1.0000001)continue;
    const z=(1-l-m)*p[a+2]+l*p[j+2]+m*p[k+2];
    const radius=(z-b.center[2])*(up?1:-1);
    if(radius>0)hits.push(radius);
  }
  hits.sort((a,b)=>a-b);
  if(!(Math.abs(hits[0]-f.diameter/2)<.002))return null;
  const end=hits.find(x=>x-hits[0]>.0001);
  return end==null?null:end-hits[0];
}

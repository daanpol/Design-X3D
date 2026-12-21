// Analytic feature records use millimetres. Only enabled, confirmed
// through-bores become cutters. Never infer a bore from a cage opening.
export function borePlan(features,pitch){
  if(!(pitch>0&&Number.isFinite(pitch)))throw Error("Missing cage pitch.");
  const bores=features.filter(f=>f.type==="bore"&&f.on&&f.through);
  if(bores.length>64)throw Error("Too many bores.");
  return bores.map(({axis,center,radius,low,high})=>{
    if(axis?.length!==3||center?.length!==3||![...axis,...center,radius,low,high].every(Number.isFinite)||
       Math.abs(Math.hypot(...axis)-1)>.001||radius<=0||high<=low)throw Error("Invalid bore dimensions.");
    const extra=Math.min(2*pitch,(high-low)*.25);
    return {center:[...center],axis:axis.map(x=>x/Math.hypot(...axis)),radius,low,high,extra,segments:256};
  });
}
export function frame({center,axis,low,high}){
  const [x,y,z]=axis,d=Math.hypot(x,y);
  const u=d>1e-10?[-y/d,x/d,0]:[1,0,0];
  const v=[y*u[2]-z*u[1],z*u[0]-x*u[2],x*u[1]-y*u[0]];
  return [u,v,axis,center.map((c,i)=>c+axis[i]*(low+high)/2)];
}

export function cutSurface(cage,bores,signal){
  signal?.throwIfAborted();
  const worker=new Worker(new URL("./boolean-worker.mjs",import.meta.url),{type:"module"});
  let stop;
  return new Promise((resolve,reject)=>{
    stop=()=>reject(signal.reason);
    signal?.addEventListener("abort",stop,{once:true});
    worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data);
    worker.onerror=e=>reject(Error(e.message||"Boolean library unavailable."));
    worker.onmessageerror=()=>reject(Error("Surface transfer failed."));
    worker.postMessage({cage,bores});
  }).finally(()=>{worker.terminate();signal?.removeEventListener("abort",stop);});
}

import {corners,faces,regions,neighbours,connected,lookup} from "./volume.mjs";

// A fully integrated, trilinear 8-node cube. DOFs use 4 slots per node
// for direct vec4 storage on the GPU. E=1, edge length=1 until assembly.
export function element(nu){
  const mu=.5/(1+nu),lambda=nu/((1+nu)*(1-2*nu));
  const K=new Float64Array(32*32);
  function gradients(p){
    return corners.map(b=>b.map((v,i)=>b.reduce((a,t,j)=>j===i?a:a*(t?p[j]:1-p[j]),v?1:-1)));
  }
  for(const q of corners){
    const d=gradients(q.map(t=>.5+(t-.5)/Math.sqrt(3)));
    for(let i=0;i<8;i++)for(let j=0;j<8;j++){
      const dot=d[i].reduce((s,v,k)=>s+v*d[j][k],0);
      for(let a=0;a<3;a++)for(let b=0;b<3;b++)
        K[(4*i+a)*32+4*j+b]+=(lambda*d[i][a]*d[j][b]+mu*(d[i][b]*d[j][a]+(a===b?dot:0)))/8;
    }
  }
  const d=gradients([.5,.5,.5]);
  function vonMises(u,nodes,e){
    const g=new Float64Array(9);
    for(let j=0;j<8;j++)for(let a=0;a<3;a++)for(let b=0;b<3;b++)g[3*a+b]+=u[nodes[8*e+j]*4+a]*d[j][b];
    const sq=x=>x*x;
    return mu*Math.sqrt(2*(sq(g[0]-g[4])+sq(g[4]-g[8])+sq(g[8]-g[0]))+
      3*(sq(g[1]+g[3])+sq(g[2]+g[6])+sq(g[5]+g[7])));
  }
  return {K,vonMises};
}
export function problem(g,s){
  const {supports,loads,zones}=regions(g,s);
  if(!supports.length||!loads.length)throw Error("Select at least one support and load face on the part.");
  if(zones.some(v=>(v&3)===3))throw Error("Separate the support and load zones.");
  const [nx,ny,nz]=g.dims,nn=(nx+1)*(ny+1)*(nz+1),n=g.xyz.length;
  const nodes=new Uint32Array(8*n),adj=new Uint32Array(8*nn);
  const index=(x,y,z)=>x+(nx+1)*(y+(ny+1)*z);
  for(const [e,[x,y,z]] of g.xyz.entries())for(let j=0;j<8;j++){
    const [a,b,c]=corners[j],v=index(x+a,y+b,z+c);
    nodes[8*e+j]=v;adj[8*v+j]=e+1;
  }
  const force=new Float64Array(nn*4),fixed=new Uint8Array(nn);
  for(const [e,f] of supports)for(const j of faces[f])fixed[nodes[8*e+j]]=1;
  for(const [e,f] of loads)for(const j of faces[f]){
    const v=nodes[8*e+j];
    if(fixed[v])throw Error("Support and load faces share nodes. Move the load away from the support.");
    force[4*v+(s.direction>>1)]+=((s.direction&1)?1:-1)*s.force/(loads.length*4);
  }
  if(!(s.force>0&&s.E>0&&s.nu>=0&&s.nu<.49&&s.density>0))throw Error("Check load and material inputs.");
  const {K,vonMises}=element(s.nu);
  const scale=s.E*g.h;
  function system(rho,solid){
    const weight=new Float64Array(n),inv=new Float64Array(nn);
    for(let e=0;e<n;e++){
      // No fictitious material in the solid and final binary checks.
      weight[e]=scale*(solid?rho[e]:.001+.999*rho[e]**3);
      for(let i=0;i<8;i++)inv[nodes[8*e+i]]+=K[0]*weight[e];
    }
    for(let i=0;i<nn;i++)inv[i]=fixed[i]||!inv[i]?0:1/inv[i];
    return {weight,inv};
  }
  // Direct element scatter in double precision for independent equilibrium checks.
  function apply(u,weight,out,energy=null){
    out.fill(0);
    const v=new Float64Array(32);
    for(let e=0;e<n;e++){
      if(!weight[e])continue;
      for(let i=0;i<8;i++)for(let a=0;a<3;a++)v[i*4+a]=u[nodes[8*e+i]*4+a];
      let work=0;
      for(let i=0;i<8;i++)for(let a=0;a<3;a++){
        const row=4*i+a;
        let f=0;
        for(let j=0,k=row*32;j<32;j+=4,k+=4)
          f+=K[k]*v[j]+K[k+1]*v[j+1]+K[k+2]*v[j+2];
        out[4*nodes[8*e+i]+a]+=weight[e]*f;
        work+=v[row]*f;
      }
      if(energy)energy[e]=Math.max(0,work)*scale;
    }
  }
  function residual(u,sys,energy){
    const r=new Float64Array(nn*4);
    apply(u,sys.weight,r,energy);
    let sum=0;
    for(let k=0;k<r.length;k++){
      r[k]=fixed[k>>2]?0:force[k]-r[k];
      sum+=r[k]*r[k];
    }
    return {r,relative:Math.sqrt(sum/dot(force,force))};
  }
  function measure(u,sys){
    const energy=new Float64Array(n),stress=new Float32Array(n),motion=new Float32Array(n);
    const {relative}=residual(u,sys,energy);
    let peak=0,maxMove=0;
    for(let e=0;e<n;e++)if(sys.weight[e]){
      stress[e]=vonMises(u,nodes,e)*s.E/g.h;
      peak=Math.max(peak,stress[e]);
      for(let i=0;i<8;i++){
        const j=4*nodes[e*8+i];
        motion[e]=Math.max(motion[e],Math.hypot(u[j],u[j+1],u[j+2]));
      }
      maxMove=Math.max(maxMove,motion[e]);
    }
    const work=dot(force,u);
    if(!(work>0&&Number.isFinite(work)&&relative<=.001))throw Error("Equilibrium check failed. Refine or revise the boundary conditions.");
    return {work,energy,relative,peak,maxMove,stress,motion};
  }
  return {n,nn,K,nodes,adj,fixed,force,zones,system,apply,residual,measure};
}
export const dot=(a,b)=>{
  let v=0;
  for(let i=0;i<a.length;i++)v+=a[i]*b[i];
  return v;
};

export function cpuSolver(p){
  return async sys=>{
    const f=p.force,u=new Float64Array(f.length),r=f.slice(),v=u.slice(),q=u.slice();
    const target=dot(f,f)*1e-10;
    let prev=1;
    for(let it=0;it<2400;it++){
      let rz=0;
      for(let i=0;i<f.length;i++)rz+=r[i]*r[i]*sys.inv[i>>2];
      if(!(rz>0))throw Error("Singular stiffness matrix.");
      const beta=rz/prev;
      for(let i=0;i<f.length;i++)v[i]=r[i]*sys.inv[i>>2]+beta*v[i];
      p.apply(v,sys.weight,q);
      const alpha=rz/dot(v,q);
      let err=0;
      for(let i=0;i<f.length;i++)if(sys.inv[i>>2]){
        u[i]+=alpha*v[i];r[i]-=alpha*q[i];err+=r[i]*r[i];
      }
      if(err<target)return u;
      prev=rz;
    }
    throw Error("CPU solver did not converge. Check supports or use a coarser grid.");
  };
}

// Spatial sensitivity filter and optimality-criteria update. The volume
// constraint is global and includes all fully dense protected elements.
export function filter(g){
  return g.xyz.map(([x,y,z])=>{
    const [nx,ny,nz]=g.dims,nb=[];
    for(let a=x-1;a<=x+1;a++)for(let b=y-1;b<=y+1;b++)for(let c=z-1;c<=z+1;c++){
      if(a<0||b<0||c<0||a>=nx||b>=ny||c>=nz)continue;
      const j=g.cells[a+nx*(b+ny*c)],w=1.6-Math.hypot(x-a,y-b,z-c);
      if(j>=0&&w>0)nb.push([j,w]);
    }
    return nb;
  });
}
function update(rho,energy,zones,nb,target){
  const grad=rho.map((v,i)=>{
    let a=0,b=0;
    for(const [j,w] of nb[i]){
      a+=w*rho[j]**3*energy[j];b+=w;
    }
    return Math.sqrt(Math.max(1.e-30,a/(Math.max(.01,v)*b)));
  });
  const result=rho.slice();
  let lo=0,hi=grad.reduce((m,x)=>Math.max(m,x),0)*200;
  for(let k=0;k<50;k++){
    const mid=(lo+hi)*.5;
    let vol=0;
    for(let i=0;i<rho.length;i++){
      const v=rho[i];
      result[i]=zones[i]?1:Math.max(.01,v-.18,Math.min(1,v+.18,v*grad[i]/mid));
      vol+=result[i];
    }
    if(vol>target)lo=mid;else hi=mid;
  }
  return result;
}

// For each possible 2x2x2 neighbourhood of a grid vertex, both the solid
// and the void must be face-connected. Alternating cells around any edge
// would produce an STL with four triangles meeting along the same edge.
const valid=Array.from({length:256},(_,mask)=>{
  for(const face of faces){
    const b=face.reduce((v,j)=>2*v+((mask>>j)&1),0);
    if(b===5||b===10)return false;
  }
  for(const m of [mask,255^mask]){
    let seen=m&-m;
    for(let i=0;i<8;i++)for(let j=0;j<8;j++)if(seen&(1<<j))
      for(const d of [1,2,4])seen|=m&(1<<(j^d));
    if(seen!==m)return false;
  }
  return true;
});
function regularise(g,rho,zones,mask,target,order,adj){
  const [nx,ny,nz]=g.dims;
  function block(x,y,z){
    return corners.map(([a,b,c])=>lookup(g,x+a-1,y+b-1,z+c-1));
  }
  const code=ids=>ids.reduce((v,j,k)=>v|((mask[j]||0)<<k),0);
  const fail=reason=>{throw Error(reason+" Refine the grid or increase material.");};
  const removed=new Uint8Array(mask.length);
  for(let pass=0;pass<12;pass++){
    let edits=0;
    for(let z=0;z<=nz;z++)for(let y=0;y<=ny;y++)for(let x=0;x<=nx;x++){
      const ids=block(x,y,z),m=code(ids);
      if(valid[m])continue;
      const inside=ids.reduce((v,j,k)=>v|((j>=0&&!removed[j]?1:0)<<k),0);
      const locks=ids.reduce((v,j,k)=>v|((zones[j]?1:0)<<k),0);
      let best=-1,cost=Infinity;
      for(let v=0;v<256;v++)if(valid[v]&&!(v&~inside)&&(v&locks)===locks){
        let score=0;
        for(let k=0;k<8;k++)if((m^v)&(1<<k))score+=(m&(1<<k))?3+rho[ids[k]]:1-.5*rho[ids[k]];
        if(score<cost){best=v;cost=score;}
      }
      if(best<0)throw Error("Touching edges at a locked region. Try another resolution or select a different patch. All locks are unchanged.");
      ids.forEach((j,k)=>{
        if(j<0)return;
        const next=(best>>k)&1;
        if(mask[j]&&!next)removed[j]=1;
        mask[j]=next;
      });
      edits++;
    }
    if(!edits)break;
    if(pass===11)fail("Unable to separate touching edges.");
  }
  const main=connected(adj,mask,zones.findIndex(Boolean));
  if(zones.some((v,i)=>v&&!main[i]))fail("A protected region became disconnected.");
  mask.set(main);
  let count=mask.reduce((a,b)=>a+b);
  const removing=count>target;
  for(const i of removing?order.slice().reverse():order){
    if(count===target)break;
    if(zones[i]||Boolean(mask[i])!==removing)continue;
    const around=adj[i].filter(j=>mask[j]);
    if(!around.length||removing&&around.length===6)continue;
    mask[i]^=1;
    const [x,y,z]=g.xyz[i];
    if(!corners.every(([a,b,c])=>valid[code(block(x+a,y+b,z+c))])){mask[i]^=1;continue;}
    if(removing&&around.length>1){
      // Avoid cutting thin ligaments when trimming to the exact cell budget.
      const seen=new Set([around[0]]);
      for(const j of seen)for(const k of adj[j]){
        if(mask[k]&&g.xyz[k].every((v,a)=>Math.abs(v-g.xyz[i][a])<=1))seen.add(k);
      }
      if(!around.every(j=>seen.has(j))){mask[i]=1;continue;}
    }
    count+=removing?-1:1;
  }
  if(count!==target)fail("Unable to meet the volume budget.");
  if(connected(adj,mask).some((x,i)=>x!==mask[i]))fail("Material became disconnected.");
  return mask;
}

// Keep the densest connected component, then add face neighbours in density
// order to reach the requested count. Never bridge through excluded space.
export function binary(g,rho,zones,target){
  const order=Array.from(rho.keys()).sort((a,b)=>(!!zones[b])-(!!zones[a])||rho[b]-rho[a]);
  const adj=neighbours(g),mask=new Uint8Array(rho.length);
  for(let i=0;i<target;i++)mask[order[i]]=1;
  // On coarse grids a density threshold can cut a loaded zone loose.
  // Relax it in small batches until every protected island is reachable,
  // then remove low-value surface cells under the same material budget.
  const first=zones.findIndex(Boolean);
  let result=connected(adj,mask,first),limit=target;
  while(zones.some((v,i)=>v&&!result[i])){
    if(limit===mask.length)throw Error("The protected zones are disconnected in the input grid.");
    const next=Math.min(mask.length,limit+Math.ceil(mask.length*.01));
    while(limit<next)mask[order[limit++]]=1;
    result=connected(adj,mask,first);
  }
  let count=result.reduce((a,b)=>a+b,0);
  while(count<target){
    const before=count;
    for(const j of order)if(!result[j]&&adj[j].some(i=>result[i])){
      result[j]=1;
      if(++count===target)break;
    }
    if(count===before)throw Error("Disconnected source volume.");
  }
  return regularise(g,rho,zones,result,target,order,adj);
}
export async function optimise(g,p,s,solve,progress){
  const {zones,n}=p,locked=zones.reduce((v,x)=>v+(x?1:0),0);
  const target=Math.round(n*s.fraction);
  if(!Number.isInteger(target)||target>=n||target<locked+.01*(n-locked))
    throw Error("Protected volume conflicts with the target. Raise the material budget above "+Math.ceil(100*(locked+.01*(n-locked))/n)+"%.");
  const full=new Uint8Array(n).fill(1);
  const check=async mask=>{
    const sys=p.system(mask,true),u=await solve(sys);
    const {energy,...r}=p.measure(u,sys);
    return {...r,mask,mass:mask.reduce((a,b)=>a+b)*g.h**3*s.density/1000};
  };
  const original=await check(full);
  progress({original});
  const nb=filter(g);
  let rho=Float64Array.from(zones,x=>x?1:(target-locked)/(n-locked));
  const history=[];
  for(let k=1;k<=s.steps;k++){
    const sys=p.system(rho,false),u=await solve(sys),energy=new Float64Array(n);
    const {relative}=p.residual(u,sys,energy);
    if(!(relative<.001))throw Error("Density iteration failed its force balance check.");
    const work=dot(p.force,u);
    history.push(work);
    progress({step:k,work,rho:Float32Array.from(rho)});
    if(k<s.steps)rho=update(rho,energy,zones,nb,target);
  }
  const final=await check(binary(g,rho,zones,target));
  return {original,final,history};
}

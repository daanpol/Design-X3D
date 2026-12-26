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
export function problem(g,s,interfaces=regions(g,s)){
  const {supports,loads,zones,cases}=interfaces;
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
  const scenarios=[{faces:loads,force:s.force,direction:s.direction,weight:1},...cases];
  for(const c of scenarios){
    if(!c.faces.length||!(c.force>0&&c.weight>0&&Number.isInteger(c.direction)&&c.direction>=0&&c.direction<6))
      throw Error("Each load case needs an exposed face, positive force and weight.");
    for(const [e,f] of c.faces)for(const j of faces[f])
      if(fixed[nodes[8*e+j]])throw Error("Support and load faces share nodes. Move the load away from the support.");
  }
  function choose(c){
    force.fill(0);
    const sign=(c.direction&1)?1:-1,axis=c.direction>>1;
    if(!s.localAxes){
      const df=sign*c.force/(c.faces.length*4);
      for(const [e,f] of c.faces)for(const j of faces[f])force[4*nodes[8*e+j]+axis]+=df;
      return;
    }
    const area=c.faces.reduce((sum,[,,w=1])=>sum+w,0);
    if(!(area>0))throw Error("Empty traction patch.");
    const df=s.localAxes.map(row=>sign*c.force*row[axis]/(area*4));
    for(const [e,f,w=1] of c.faces)for(const j of faces[f])
      for(let a=0;a<3;a++)force[4*nodes[8*e+j]+a]+=df[a]*w;
  }
  choose(scenarios[0]);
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
  return {n,nn,K,nodes,adj,fixed,force,zones,dims:g.dims,scenarios,choose,system,apply,residual,measure};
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
  // Store the stencil once per grid. A compact integer table avoids
  // allocating millions of small JS arrays on fine meshes.
  const weights=[],offsets=[];
  for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++){
    const w=1.6-Math.hypot(x,y,z);
    if(w>0){offsets.push([x,y,z]);weights.push(w);}
  }
  const ids=new Int32Array(g.xyz.length*offsets.length);
  for(let i=0,k=0;i<g.xyz.length;i++){
    const [x,y,z]=g.xyz[i];
    for(const [a,b,c] of offsets)ids[k++]=lookup(g,x+a,y+b,z+c);
  }
  return {weights,ids};
}
function update(rho,energy,zones,nb,target,preference,voids){
  const grad=rho.map((v,i)=>{
    let a=0,b=0;
    for(let k=0;k<nb.weights.length;k++){
      const j=nb.ids[i*nb.weights.length+k],w=nb.weights[k];
      if(j<0)continue;
      a+=w*rho[j]**3*energy[j];b+=w;
    }
    const sensitivity=Math.sqrt(Math.max(1.e-30,a/(Math.max(.01,v)*b)));
    return preference?sensitivity*preference[i]:sensitivity;
  });
  const result=rho.slice();
  let lo=0,hi=grad.reduce((m,x)=>Math.max(m,x),0)*200;
  for(let k=0;k<50;k++){
    const mid=(lo+hi)*.5;
    let vol=0;
    for(let i=0;i<rho.length;i++){
      const v=rho[i];
      result[i]=zones[i]?1:voids?.[i]?0:Math.max(.01,v-.18,Math.min(1,v+.18,v*grad[i]/mid));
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
  if(target===null)return connected(adj,mask,mask.findIndex(Boolean));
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

// Remove ambiguous corner-only voxels from the initial rasterisation before
// assigning any constraints. Both solves use the same reported baseline.
export function conform(g){
  const n=g.xyz.length,full=new Uint8Array(n).fill(1);
  const ok=regularise(g,full,new Uint8Array(n),full.slice(),null,[],neighbours(g));
  const removed=n-ok.reduce((a,b)=>a+b,0);
  if(!removed)return g;
  if(removed>n*.02)throw Error("Too many ambiguous voxel contacts. Refine the resolution or repair this mesh.");
  const xyz=g.xyz.filter((p,i)=>ok[i]),cells=g.cells.slice().fill(-1),[nx,ny]=g.dims;
  xyz.forEach(([x,y,z],i)=>cells[x+nx*(y+ny*z)]=i);
  return {...g,xyz,cells,removed};
}

// Keep the densest connected component, then add face neighbours in density
// order to reach the requested count. Never bridge through excluded space.
export function binary(g,rho,zones,target,voids){
  if(voids?.some(Boolean)){
    // Make a compact subgrid so even connectivity repair and final
    // volume trimming cannot bridge an intentionally empty cell.
    const ids=[],cells=g.cells.slice(),xyz=[];
    for(let k=0;k<cells.length;k++){
      const i=cells[k];
      if(i<0)continue;
      if(voids[i]){
        if(zones[i])throw Error("A cut overlaps locked material.");
        cells[k]=-1;continue;
      }
      cells[k]=ids.length;ids.push(i);xyz.push(g.xyz[i]);
    }
    if(target>ids.length)throw Error("Not enough available cells. Reduce the cut or keep less material.");
    const compact=binary({...g,cells,xyz},Float64Array.from(ids,i=>rho[i]),Uint8Array.from(ids,i=>zones[i]),target);
    const expanded=new Uint8Array(rho.length);
    ids.forEach((v,i)=>expanded[v]=compact[i]);
    return expanded;
  }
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
  const available=n-(s.voids?.reduce((a,b)=>a+b,0)||0);
  if(target>available)throw Error("Cut or frozen void exceeds this budget. Reduce the cut or keep less material.");
  if(!Number.isInteger(target)||target>=n||target<locked+.01*(n-locked))
    throw Error("Protected volume conflicts with the target. Raise the material budget above "+Math.ceil(100*(locked+.01*(n-locked))/n)+"%.");
  const full=new Uint8Array(n).fill(1);
  const total=p.scenarios.reduce((a,c)=>a+c.weight,0);
  const check=async mask=>{
    const sys=p.system(mask,true),checks=[];
    const stress=new Float32Array(n),motion=new Float32Array(n);
    let work=0;
    for(const c of p.scenarios){
      p.choose(c);
      const u=await solve(sys),r=p.measure(u,sys);
      checks.push({work:r.work,peak:r.peak,maxMove:r.maxMove,relative:r.relative,
        direction:c.direction,force:c.force,weight:c.weight,faces:c.faces.length});
      work+=c.weight*r.work/total;
      for(let j=0;j<n;j++){
        stress[j]=Math.max(stress[j],r.stress[j]);
        motion[j]=Math.max(motion[j],r.motion[j]);
      }
    }
    const max=k=>Math.max(...checks.map(c=>c[k]));
    return {work,checks,stress,motion,peak:max("peak"),maxMove:max("maxMove"),relative:max("relative"),
      mask,mass:mask.reduce((a,b)=>a+b)*g.h**3*s.density/1000};
  };
  const original=await check(full);
  progress({original});
  if(s.reuseMask)return {original,final:await check(s.startMask),history:[]};
  const nb=filter(g);
  const fraction=(target-locked)/(available-locked);
  let rho=Float64Array.from(zones,(x,i)=>x?1:s.voids?.[i]?0:fraction);
  // Start close to the chosen layout, with room for new material.
  if(s.startMask){
    const freeOn=s.startMask.reduce((a,v,i)=>a+(v&&!zones[i]&&!s.voids?.[i]?1:0),0);
    const freeOff=available-locked-freeOn;
    const high=Math.min(.91,(target-locked-.01*freeOff)/Math.max(1,freeOn));
    const low=(target-locked-high*freeOn)/Math.max(1,freeOff);
    for(let i=0;i<n;i++)if(!zones[i]&&!s.voids?.[i])rho[i]=s.startMask[i]?high:Math.min(1,low);
  }
  const history=[];
  for(let k=1;k<=s.steps;k++){
    const sys=p.system(rho,false),energy=new Float64Array(n),one=new Float64Array(n);
    let work=0;
    for(const c of p.scenarios){
      p.choose(c);
      const u=await solve(sys);
      const {relative}=p.residual(u,sys,one);
      if(!(relative<.001))throw Error("Density iteration failed its force balance check.");
      const weight=c.weight/total;
      work+=weight*dot(p.force,u);
      for(let j=0;j<n;j++)energy[j]+=weight*one[j];
    }
    history.push(work);
    progress({step:k,work,rho:Float32Array.from(rho)});
    if(k<s.steps)rho=update(rho,energy,zones,nb,target,s.preference,s.voids);
  }
  const final=await check(binary(g,rho,zones,target,s.voids));
  p.choose(p.scenarios[0]);
  return {original,final,history};
}

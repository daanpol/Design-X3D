import {multigrid} from "./multigrid.mjs";
// Matrix-free preconditioned conjugate gradients. One invocation
// gathers up to eight incident bricks. No floating point atomic writes.
const source=String.raw`
struct Vectors { x: vec4f, r: vec4f, q: vec4f }
struct State { rz:f32, alpha:f32, beta:f32, threshold:f32, done:u32 }
@group(0) @binding(0) var<storage,read> nodes:array<u32>;
@group(0) @binding(1) var<storage,read> adj:array<u32>;
@group(0) @binding(2) var<storage,read> weight:array<f32>;
@group(0) @binding(3) var<storage,read> K:array<vec4f>;
@group(0) @binding(4) var<storage,read_write> v:array<Vectors>;
@group(0) @binding(5) var<storage,read_write> d:array<vec4f>;
@group(0) @binding(6) var<storage,read_write> parts:array<vec2f>;
@group(0) @binding(7) var<storage,read_write> s:State;
var<workgroup> scratch:array<vec2f,128>;
fn sum(i:u32,w:vec2f)->vec2f{
  scratch[i]=w;
  workgroupBarrier();
  for(var step=64u;step>0u;step=step/2u){
    if(i<step){scratch[i]+=scratch[i+step];}
    workgroupBarrier();
  }
  return scratch[0];
}
fn total(i:u32)->vec2f{
  var acc=vec2f(0);
  for(var j=i;j<arrayLength(&parts);j+=128u){acc+=parts[j];}
  return sum(i,acc);
}
@compute @workgroup_size(128)
fn product(@builtin(global_invocation_id) id:vec3u,@builtin(local_invocation_index) i:u32){
  let a=id.x;
  var pq=0.;
  if(a<arrayLength(&v)&&s.done==0u&&v[a].r.w>0.){
    var f=vec3f(0);
    let center=d[a];
    for(var local=0u;local<8u;local++){
      let m=adj[8u*a+local];
      if(m==0u){continue;}
      let e=m-1u;
      if(weight[e]==0.){continue;}
      var g=vec3f(0);
      for(var j=0u;j<8u;j++){
        // Each stiffness row sums to zero over translations. Subtract
        // before multiplying to reduce cancellation in single precision.
        let delta=d[nodes[8u*e+j]]-center;
        let k=32u*local+j;
        g+=vec3f(dot(K[k],delta),dot(K[k+8u],delta),dot(K[k+16u],delta));
      }
      f+=weight[e]*g;
    }
    v[a].q=vec4f(f,0.);
    pq=dot(center.xyz,f);
  }
  let r=sum(i,vec2f(pq,0.));
  if(i==0u){parts[a/128u]=r;}
}
@compute @workgroup_size(128)
fn scale(@builtin(local_invocation_index) i:u32){
  let pq=total(i).x;
  if(i==0u&&s.done==0u){
    if(pq>0.){s.alpha=s.rz/pq;}else{s.done=2u;}
  }
}
@compute @workgroup_size(128)
fn update(@builtin(global_invocation_id) id:vec3u,@builtin(local_invocation_index) i:u32){
  let a=id.x;
  var t=vec2f(0.);
  if(a<arrayLength(&v)&&s.done==0u){
    let r=v[a].r-s.alpha*v[a].q;
    v[a].r=r;
    v[a].x+=s.alpha*d[a];
    let rr=dot(r.xyz,r.xyz);
    t=vec2f(rr*r.w,rr);
  }
  let res=sum(i,t);
  if(i==0u){parts[a/128u]=res;}
}
@compute @workgroup_size(128)
fn ratio(@builtin(local_invocation_index) i:u32){
  let r=total(i);
  if(i==0u&&s.done==0u){
    s.beta=r.x/s.rz;
    s.rz=r.x;
    if(r.y<=s.threshold){s.done=1u;}
  }
}
@compute @workgroup_size(128)
fn direction(@builtin(global_invocation_id) id:vec3u){
  let a=id.x;
  if(a<arrayLength(&v)&&s.done==0u){
    let r=v[a].r;
    d[a]=vec4f(r.xyz*r.w,0.)+s.beta*d[a];
  }
}`;

export async function gpuSolver(p,useMG=p.n>=30000){
  const adapter=await navigator.gpu?.requestAdapter({powerPreference:"high-performance"});
  if(!adapter||adapter.info?.isFallbackAdapter)throw Error("No hardware WebGPU adapter in this browser.");
  const device=await adapter.requestDevice();
  const {nn}=p,groups=Math.ceil(nn/128),queue=device.queue,U=GPUBufferUsage;
  const buffer=(size,usage)=>device.createBuffer({size,usage});
  const data=(size,flags=0)=>buffer(size,U.STORAGE|U.COPY_DST|flags);
  const vectors=data(nn*48,U.COPY_SRC),state=data(20,U.COPY_SRC);
  const buffers=[data(p.nodes.byteLength),data(p.adj.byteLength),data(p.n*4),data(4096),
    vectors,data(nn*16),data(groups*8),state];
  const download=buffer(nn*48+20,U.MAP_READ|U.COPY_DST);
  queue.writeBuffer(buffers[0],0,p.nodes);
  queue.writeBuffer(buffers[1],0,p.adj);
  queue.writeBuffer(buffers[3],0,Float32Array.from(p.K));
  const module=device.createShaderModule({code:source});
  const errors=(await module.getCompilationInfo()).messages.filter(m=>m.type==="error");
  if(errors.length)throw Error(errors[0].lineNum+" "+errors[0].message);
  device.pushErrorScope("validation");
  const layout=device.createBindGroupLayout({entries:buffers.map((b,binding)=>({
    binding,visibility:GPUShaderStage.COMPUTE,buffer:{type:binding<4?"read-only-storage":"storage"}
  }))});
  const bind=device.createBindGroup({layout,entries:buffers.map((buffer,binding)=>({binding,resource:{buffer}}))});
  const all=device.createPipelineLayout({bindGroupLayouts:[layout]});
  const pipelines=await Promise.all(["product","scale","update","ratio","direction"].map(entryPoint=>
    device.createComputePipelineAsync({layout:all,compute:{module,entryPoint}})));
  const mg=useMG?await multigrid(device,p,buffers):null;
  const error=await device.popErrorScope();
  if(error)throw Error(error.message);
  const scratch=new Float32Array(nn*12),dir=new Float32Array(nn*4);
  async function correction(r,inv,u){
    let rz=0,rr=0;
    scratch.fill(0);
    for(let i=0;i<nn;i++){
      for(let j=0;j<3;j++){
        const f=r[i*4+j];
        scratch[12*i+4+j]=f;
        dir[i*4+j]=mg?0:f*inv[i];
        rz+=f*f*inv[i];rr+=f*f;
      }
      scratch[12*i+7]=inv[i];
    }
    queue.writeBuffer(vectors,0,scratch);
    queue.writeBuffer(buffers[5],0,dir);
    queue.writeBuffer(state,0,new Float32Array([mg?1:rz,0,0,rr*1.e-9,0]));
    for(let batch=0;batch<(mg?120:48);batch++){
      const encoder=device.createCommandEncoder(),pass=encoder.beginComputePass();
      function dispatch(j){pass.setPipeline(pipelines[j]);pass.dispatchWorkgroups(j%2?1:groups);}
      function direction(){
        if(mg)mg.cycle(pass);
        pass.setBindGroup(0,bind);dispatch(3);
        if(mg){
          pass.setBindGroup(0,mg.bind);pass.setPipeline(mg.stepD);pass.dispatchWorkgroups(groups);
          pass.setBindGroup(0,bind);
        }else dispatch(4);
      }
      pass.setBindGroup(0,bind);
      if(mg&&batch===0)direction();
      for(let k=0;k<(mg?16:96);k++){
        dispatch(0);dispatch(1);dispatch(2);direction();
      }
      pass.end();
      encoder.copyBufferToBuffer(state,0,download,0,20);
      queue.submit([encoder.finish()]);
      await download.mapAsync(GPUMapMode.READ,0,20);
      const done=new Uint32Array(download.getMappedRange(0,20))[4];
      download.unmap();
      if(done===2)throw Error("WebGPU stiffness matrix lost positive definiteness.");
      if(done===1){
        const copy=device.createCommandEncoder();
        copy.copyBufferToBuffer(vectors,0,download,0,nn*48);
        queue.submit([copy.finish()]);
        await download.mapAsync(GPUMapMode.READ,0,nn*48);
        const result=new Float32Array(download.getMappedRange(0,nn*48));
        for(let i=0;i<nn;i++)for(let j=0;j<3;j++)u[4*i+j]+=result[12*i+j];
        download.unmap();
        return;
      }
    }
    throw Error("WebGPU solver did not converge. Check supports or coarsen the grid.");
  }
  async function solve(sys){
    mg?.prepare(sys);
    queue.writeBuffer(buffers[2],0,Float32Array.from(sys.weight));
    const u=new Float64Array(nn*4);
    let r=p.force;
    for(let pass=0;pass<4;pass++){
      await correction(r,sys.inv,u);
      const check=p.residual(u,sys);
      if(check.relative<.00015)return u;
      r=check.r;
    }
    throw Error("GPU force balance failed the double-precision check.");
  }
  const label=["WebGPU",adapter.info?.vendor,adapter.info?.architecture,mg?mg.levels+" levels":""].filter(Boolean).join(" · ");
  return {solve,label,close:()=>device.destroy()};
}

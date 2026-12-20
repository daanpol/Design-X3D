// Geometric V-cycle for the matrix-free brick solver. Each level uses a
// rediscretised operator, the transpose of trilinear interpolation to restrict
// forces, and matching pre/post damped Jacobi steps. Fixed DOFs stay zero.
const code=`
struct Node { b:vec4f, z:vec4f, residual:vec4f }
struct Vectors { x:vec4f, r:vec4f, q:vec4f }
struct State { rz:f32, alpha:f32, beta:f32, threshold:f32, done:u32 }
struct Shape { size:vec4u, coarse:vec4u }
@group(0) @binding(0) var<storage,read_write> m:array<Node>;
@group(0) @binding(1) var<storage,read_write> next:array<Node>;
@group(0) @binding(2) var<storage,read> material:array<vec2f>;
@group(0) @binding(3) var<storage,read> K:array<vec4f>;
@group(0) @binding(4) var<storage,read_write> v:array<Vectors>;
@group(0) @binding(5) var<storage,read_write> d:array<vec4f>;
@group(0) @binding(6) var<storage,read_write> parts:array<vec2f>;
@group(0) @binding(7) var<storage,read_write> s:State;
@group(0) @binding(8) var<uniform> shape:Shape;
const omega=.32;
fn indexOf(p:vec3u,size:vec3u)->u32{return p.x+size.x*(p.y+p.z*size.y);}
fn coord(a:u32,size:vec3u)->vec3u{return vec3u(a%size.x,(a/size.x)%size.y,a/(size.x*size.y));}
fn bits(j:u32)->vec3u{return vec3u(j&1u,(j>>1u)&1u,j>>2u);}
fn stiffness(a:u32,alternate:bool)->vec3f{
  let size=shape.size.xyz;
  var center=m[a].z;
  if(alternate){center=m[a].residual;}
  var f=vec3f(0);
  for(var i=0u;i<8u;i++){
    let e=a-indexOf(bits(i),size);
    // Last plane in each axis carries no element, so flattened indices
    // wrapping across a row or a layer can never contribute.
    if(e>=arrayLength(&material)||material[e].x==0.){continue;}
    var g=vec3f(0);
    for(var j=0u;j<8u;j++){
      let b=e+indexOf(bits(j),size);
      var other=m[b].z;
      if(alternate){other=m[b].residual;}
      let delta=other-center;
      let k=32u*i+j;
      g+=vec3f(dot(K[k],delta),dot(K[k+8u],delta),dot(K[k+16u],delta));
    }
    f+=material[e].x*g;
  }
  return f;
}
@compute @workgroup_size(128)
fn start(@builtin(global_invocation_id) id:vec3u){
  let a=id.x;
  if(a<arrayLength(&m)&&s.done==0u){m[a].b=vec4f(v[a].r.xyz,0.);}
}
@compute @workgroup_size(128)
fn pre(@builtin(global_invocation_id) id:vec3u){
  let a=id.x;
  if(a<arrayLength(&m)&&s.done==0u){m[a].z=omega*material[a].y*m[a].b;}
}
@compute @workgroup_size(128)
fn defect(@builtin(global_invocation_id) id:vec3u){
  let a=id.x;
  if(a<arrayLength(&m)&&s.done==0u){
    var r=vec4f(0);
    if(material[a].y>0.){r=m[a].b-vec4f(stiffness(a,false),0.);}
    m[a].residual=r;
  }
}
@compute @workgroup_size(128)
fn restrictGrid(@builtin(global_invocation_id) id:vec3u){
  let a=id.x;
  if(a>=arrayLength(&next)||s.done!=0u){return;}
  let p=coord(a,shape.coarse.xyz)*2u;
  var b=vec4f(0);
  for(var k=0u;k<27u;k++){
    let t=vec3u(k%3u,(k/3u)%3u,k/9u);
    let q=p+t-vec3u(1);
    if(all(q<shape.size.xyz)){
      let w=select(vec3f(.5),vec3f(1.),t==vec3u(1));
      b+=w.x*w.y*w.z*m[indexOf(q,shape.size.xyz)].residual;
    }
  }
  next[a].b=b;
}
@compute @workgroup_size(128)
fn interpolate(@builtin(global_invocation_id) id:vec3u){
  let a=id.x;
  if(a>=arrayLength(&m)||s.done!=0u||material[a].y==0.){return;}
  let p=coord(a,shape.size.xyz);
  var u=vec4f(0);
  for(var j=0u;j<8u;j++){
    let q=(p+bits(j))/2u;
    u+=next[indexOf(q,shape.coarse.xyz)].z;
  }
  m[a].z+=.125*u;
}
@compute @workgroup_size(128)
fn post(@builtin(global_invocation_id) id:vec3u){
  let a=id.x;
  if(a<arrayLength(&m)&&s.done==0u){
    var z=vec4f(0);
    if(material[a].y>0.){
      z=m[a].z+omega*material[a].y*(m[a].b-vec4f(stiffness(a,false),0.));
    }
    m[a].residual=z;
  }
}
@compute @workgroup_size(128)
fn even(@builtin(global_invocation_id) id:vec3u){
  let a=id.x;
  if(a<arrayLength(&m)&&s.done==0u&&material[a].y>0.){
    m[a].z=m[a].residual+omega*material[a].y*(m[a].b-vec4f(stiffness(a,true),0.));
  }
}
@compute @workgroup_size(128)
fn copyZ(@builtin(global_invocation_id) id:vec3u){
  if(id.x<arrayLength(&m)&&s.done==0u){m[id.x].z=m[id.x].residual;}
}
var<workgroup> partial:array<vec2f,128>;
@compute @workgroup_size(128)
fn inner(@builtin(global_invocation_id) id:vec3u,@builtin(local_invocation_index) i:u32){
  let a=id.x;
  var val=vec2f(0);
  if(a<arrayLength(&m)&&s.done==0u){
    let r=v[a].r.xyz;
    val=vec2f(dot(r,m[a].z.xyz),dot(r,r));
  }
  partial[i]=val;
  workgroupBarrier();
  for(var n=64u;n>0u;n/=2u){
    if(i<n){partial[i]+=partial[i+n];}
    workgroupBarrier();
  }
  if(i==0u){parts[a/128u]=partial[0];}
}
@compute @workgroup_size(128)
fn stepD(@builtin(global_invocation_id) id:vec3u){
  let a=id.x;
  if(a<arrayLength(&m)&&s.done==0u){d[a]=m[a].z+s.beta*d[a];}
}`;

export async function multigrid(device,p,buffers){
  const U=GPUBufferUsage;
  const module=device.createShaderModule({code});
  const errors=(await module.getCompilationInfo()).messages.filter(m=>m.type==="error");
  if(errors.length)throw Error(errors[0].lineNum+" "+errors[0].message);
  const layout=device.createBindGroupLayout({entries:Array.from({length:9},(_,binding)=>({
    binding,visibility:GPUShaderStage.COMPUTE,
    buffer:{type:binding===8?"uniform":binding===2||binding===3?"read-only-storage":"storage"}
  }))});
  const pipeLayout=device.createPipelineLayout({bindGroupLayouts:[layout]});
  const shaders={};
  await Promise.all(["start","pre","defect","restrictGrid","interpolate","post","even","copyZ","inner","stepD"].map(async entryPoint=>{
    shaders[entryPoint]=await device.createComputePipelineAsync({layout:pipeLayout,compute:{module,entryPoint}});
  }));
  const levels=[];
  const storage=size=>device.createBuffer({size,usage:U.STORAGE|U.COPY_DST});
  let dims=p.dims.map(v=>v+1);
  while(true){
    const n=dims.reduce((v,k)=>v*k,1);
    const level={dims,n,groups:Math.ceil(n/128),data:new Float32Array(2*n),
      nodes:storage(n*48),matrix:storage(n*8),fixed:new Uint8Array(n)};
    levels.push(level);
    if(Math.max(...dims)<=8)break;
    dims=dims.map(v=>1+Math.ceil((v-1)/2));
  }
  levels[0].fixed.set(p.fixed);
  const dummy=storage(48);
  for(const [k,l] of levels.entries()){
    const next=levels[k+1];
    const uniform=device.createBuffer({size:32,usage:U.UNIFORM|U.COPY_DST});
    device.queue.writeBuffer(uniform,0,new Uint32Array([...l.dims,0,...(next?.dims||l.dims),0]));
    const all=[l.nodes,next?.nodes||dummy,l.matrix,...buffers.slice(3),uniform];
    l.bind=device.createBindGroup({layout,entries:all.map((buffer,binding)=>({binding,resource:{buffer}}))});
    if(!next)continue;
    const [nx,ny,nz]=l.dims,[cx,cy]=next.dims;
    l.parent=new Uint32Array(l.n);
    for(let z=0,i=0;z<nz;z++)for(let y=0;y<ny;y++)for(let x=0;x<nx;x++,i++){
      l.parent[i]=(x>>1)+cx*((y>>1)+cy*(z>>1));
      if(l.fixed[i]){
        for(let c=z>>1;c<=((z+1)>>1);c++)for(let b=y>>1;b<=((y+1)>>1);b++)
          for(let a=x>>1;a<=((x+1)>>1);a++)next.fixed[a+cx*(b+cy*c)]=1;
      }
    }
  }
  function prepare(sys){
    const first=levels[0].data;
    first.fill(0);
    for(let i=0;i<p.n;i++)first[2*p.nodes[8*i]]=sys.weight[i];
    for(let i=0;i<p.nn;i++)first[2*i+1]=sys.inv[i];
    for(const [k,l] of levels.entries()){
      device.queue.writeBuffer(l.matrix,0,l.data);
      const next=levels[k+1];
      if(!next)break;
      const t=next.data,[x,y]=next.dims;
      t.fill(0);
      // Coarse brick stiffness scales with doubled edge and mean modulus.
      for(let j=0;j<l.n;j++)t[2*l.parent[j]]+=.25*l.data[2*j];
      const offsets=[0,1,x,x+1,x*y,x*y+1,x*y+x,x*y+x+1];
      for(let j=0;j<next.n;j++)if(t[2*j])
        for(const off of offsets)t[2*(j+off)+1]+=p.K[0]*t[2*j];
      for(let j=0;j<next.n;j++)t[2*j+1]=next.fixed[j]||!t[2*j+1]?0:1/t[2*j+1];
    }
  }
  function cycle(pass){
    const run=(name,l)=>{pass.setPipeline(shaders[name]);pass.dispatchWorkgroups(l.groups);};
    for(const [i,l] of levels.entries()){
      pass.setBindGroup(0,l.bind);
      if(!i)run("start",l);
      run("pre",l);
      if(i+1<levels.length){
        run("defect",l);run("restrictGrid",levels[i+1]);
      }else for(let j=0;j<5;j++){run("post",l);run("even",l);}
    }
    for(let i=levels.length-2;i>=0;i--){
      const l=levels[i];
      pass.setBindGroup(0,l.bind);
      run("interpolate",l);run("post",l);run("copyZ",l);
    }
    run("inner",levels[0]);
  }
  return {cycle,prepare,levels:levels.length,stepD:shaders.stepD,bind:levels[0].bind};
}

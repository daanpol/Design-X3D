// Original D3Q19 BGK implementation. Distributions are deviations from rest,
// packed by lattice direction. No state is shared between design revisions.
import { dimensions, lattice } from './model.mjs';
export const U = 0.075,
  nu = 0.006; // numerical lattice units, deliberately viscous
const dirs = [[0, 0, 0]];
for (const v of [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
  [1, 1, 0],
  [1, -1, 0],
  [1, 0, 1],
  [1, 0, -1],
  [0, 1, 1],
  [0, 1, -1],
])
  dirs.push(
    v,
    v.map((x) => -x),
  );
function source([nx, ny, nz]) {
  const N = nx * ny * nz;
  const lines = (fn) =>
    dirs
      .map((e, i) =>
        fn(
          i,
          'vec3f(' + e.join(',') + ')',
          i === 0 ? '(1./3.)' : i < 7 ? '(1./18.)' : '(1./36.)',
          i ? (i % 2 ? i + 1 : i - 1) : 0,
          e[0] + nx * (e[1] + ny * e[2]),
        ),
      )
      .join('\n');
  return `
 const N=${N}u;
 const X=${nx}u;const Y=${ny}u;const Z=${nz}u;
 const U=${U};
 const far=vec3f(U,0.,0.);
 @group(0) @binding(0) var<storage,read> a:array<f32>;
 @group(0) @binding(1) var<storage,read_write> b:array<f32>;
 @group(0) @binding(2) var<storage,read> solid:array<u32>;
 @group(0) @binding(3) var<storage,read_write> sums:array<vec4f>;
 @group(0) @binding(4) var<storage,read_write> image:array<u32>;
 @group(0) @binding(5) var<storage,read_write> average:array<vec4f>;
 @group(0) @binding(6) var<uniform> count:vec4f;
 fn eq(w:f32,e:vec3f,d:f32,v:vec3f)->f32{
   let s=dot(e,v);
   return w*(d+(1.+d)*(3.*s+4.5*s*s-1.5*dot(v,v)));
 }
 @compute @workgroup_size(64)
 fn init(@builtin(global_invocation_id) id:vec3u){
   let i=id.x;if(i>=N){return;}
   ${lines((k, e, w) => 'b[i+' + k + 'u*N]=eq(' + w + ',' + e + ',0.,far);')}
 }
 @compute @workgroup_size(64)
 fn step(@builtin(global_invocation_id) id:vec3u){
   let i=id.x;if(i>=N||solid[i]!=0u){return;}
   let x=i%X;let y=(i/X)%Y;let z=i/(X*Y);
   let rim=min(min(y,Y-1u-y),min(z,Z-1u-z));
   if(x==0u||rim==0u||x==X-1u){
     ${lines((k, e, w) => 'b[i+' + k + 'u*N]=eq(' + w + ',' + e + ',0.,far);')}
     return;
   }
   var d=0.;var m=vec3f(0.);
   ${lines((k, e, w, r, off) => 'let j' + k + '=u32(i32(i)-(' + off + '));let f' + k + '=select(a[j' + k + '+' + k + 'u*N],a[i+' + r + 'u*N],solid[j' + k + ']!=0u);d+=f' + k + ';m+=f' + k + '*' + e + ';')}
   let v=m/(1.+d);
   // Smooth relaxation to freestream at the lateral rim and behind the test region.
   let sponge=0.16*pow(1.-smoothstep(0.,1.,min(f32(rim)/6.,f32(X-1u-x)/14.)),2.);
   ${lines((k, e, w) => 'b[i+' + k + 'u*N]=mix(mix(f' + k + ',eq(' + w + ',' + e + ',d,v),' + 1 / (0.5 + 3 * nu) + '),eq(' + w + ',' + e + ',0.,far),sponge);')}
 }
 var<workgroup> work:array<vec4f,64>;
 @compute @workgroup_size(64)
 fn measure(@builtin(global_invocation_id) id:vec3u,@builtin(local_invocation_index) lane:u32){
   let i=id.x;var f=vec3f(0.);var err=0.;
   if(i<N && solid[i]==0u){
     var d=0.;var m=vec3f(0.);
     ${lines((k, e, w, r, off) => 'let f' + k + '=a[i+' + k + 'u*N];d+=f' + k + ';m+=f' + k + '*' + e + ';' + (k ? 'if(solid[clamp(i32(i)+(' + off + '),0,i32(N)-1)]!=0u){f+=2.*f' + k + '*' + e + ';}' : ''))}
     let v=m/(1.+d);
     if(!(abs(d)<.15 && length(v)<.40)){err=1.;}
     let data=vec4f(v/U,d*(2./(3.*U*U)));
     let mean=mix(average[i],data,1./max(1.,count.x));
     average[i]=mean;
     // Encode transverse zero and Cp = 0 exactly at byte 128. Reserve all-zero for solids.
     let encoded=mean*vec4f(85,127,127,127./3.)+vec4f(85,128,128,128);
     image[i]=pack4x8unorm(clamp(encoded/255.,vec4f(1./255.),vec4f(1.)));
   }
   work[lane]=vec4f(f,err);workgroupBarrier();
   for(var s=32u;s>0u;s=s/2u){
     if(lane<s){work[lane]+=work[lane+s];}
     workgroupBarrier();
   }
   if(lane==0u){sums[i/64u]=work[0];}
 }`;
}
export function forces(result, speed) {
  const factor = (1.225 * (speed / U) ** 2) / result.cfg.grid ** 2;
  const series = result.history.slice(-Math.ceil(result.history.length / 4));
  const mean = (key) => series.reduce((s, v) => s + v[key], 0) / series.length;
  return { drag: mean(0) * factor, lift: mean(1) * factor, side: mean(2) * factor };
}
export async function solve(cfg, custom, onUpdate = () => {}, signal, options = {}) {
  return withGrid(cfg.grid, (run) => run(cfg, custom, onUpdate, signal, options));
}
// Reuse compiled pipelines and buffers across a serial search. Every trial
// starts with a fresh solid mask, uniform inlet and zero field accumulators.
export async function withGrid(grid, task) {
  const dims = dimensions(grid),
    n = dims.reduce((a, b) => a * b),
    g = Math.ceil(n / 64);
  if (!navigator.gpu) throw Error('Live mode needs WebGPU on localhost in Chrome or Edge.');
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw Error('No WebGPU adapter available. Enable hardware acceleration.');
  const size = 19 * n * 4;
  if (size > Math.min(adapter.limits.maxStorageBufferBindingSize, adapter.limits.maxBufferSize))
    throw Error('Select a smaller grid for this GPU.');
  const device = await adapter.requestDevice({
    requiredLimits: {
      maxStorageBufferBindingSize: Math.max(size, 134217728),
      maxBufferSize: Math.max(size, 268435456),
    },
  });
  let lost = false;
  device.lost.then(() => (lost = true));
  try {
    const { STORAGE, COPY_SRC, COPY_DST, MAP_READ, UNIFORM } = GPUBufferUsage;
    const alloc = (size, usage = STORAGE) => device.createBuffer({ size, usage });
    const buffers = [
      alloc(size),
      alloc(size),
      alloc(n * 4, STORAGE | COPY_DST),
      alloc(g * 16, STORAGE | COPY_SRC),
      alloc(n * 4, STORAGE | COPY_SRC | COPY_DST),
      alloc(16 * n, STORAGE | COPY_DST),
      alloc(16, UNIFORM | COPY_DST),
    ];

    const read = alloc(g * 16 + n * 4, MAP_READ | COPY_DST);
    const code = source(dims);
    const module = device.createShaderModule({ code });
    const messages = (await module.getCompilationInfo()).messages.filter((m) => m.type === 'error');
    if (messages.length) throw Error(messages.map((m) => m.lineNum + ' ' + m.message).join(' '));

    const resources = [...buffers];
    async function program(entryPoint, ids) {
      const pipeline = await device.createComputePipelineAsync({
        layout: 'auto',
        compute: { module, entryPoint },
      });
      const sets = [0, 1].map((p) =>
        device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: ids.map((binding) => ({
            binding,
            resource: { buffer: resources[binding < 2 ? binding ^ p : binding] },
          })),
        }),
      );
      return (pass, p) => {
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, sets[p]);
        pass.dispatchWorkgroups(g);
      };
    }
    const [init, advance, measure] = await Promise.all([
      program('init', [1]),
      program('step', [0, 1, 2]),
      program('measure', [0, 2, 3, 4, 5, 6]),
    ]);
    return await task(async (cfg, custom = null, onUpdate = () => {}, signal, options = {}) => {
      if (cfg.grid !== grid) throw Error('Mismatched solver grid');
      const history = [];
      signal?.throwIfAborted();
      const mask = options.mask ?? lattice(cfg, custom);
      device.queue.writeBuffer(buffers[2], 0, mask);
      const batches = options.batches ?? 120,
        stride = options.stride ?? cfg.grid * 2;
      let frame;
      for (let i = 0; i < batches; i++) {
        signal?.throwIfAborted();
        if (lost) throw Error('GPU context lost. Try the smaller grid.');
        const encoder = device.createCommandEncoder();
        if (!i) {
          encoder.clearBuffer(buffers[4]);
          encoder.clearBuffer(buffers[5]);
        }
        const pass = encoder.beginComputePass();
        if (!i) init(pass, 1);
        for (let j = 0; j < stride; j++) advance(pass, (i * stride + j) % 2);
        device.queue.writeBuffer(
          buffers[6],
          0,
          new Float32Array([Math.max(1, 1 + i - Math.floor(batches * 0.75)), 0, 0, 0]),
        );
        measure(pass, ((i + 1) * stride) % 2);
        pass.end();
        const capture = i + 1 === batches || (!options.quiet && i % 12 === 5);
        encoder.copyBufferToBuffer(buffers[3], 0, read, 0, 16 * g);
        if (capture) encoder.copyBufferToBuffer(buffers[4], 0, read, 16 * g, n * 4);
        device.queue.submit([encoder.finish()]);
        await read.mapAsync(GPUMapMode.READ);
        const mapped = read.getMappedRange(),
          v = new Float32Array(mapped, 0, 4 * g);
        let x = 0,
          y = 0,
          z = 0,
          err = 0;
        for (let j = 0; j < v.length; j += 4) {
          x += v[j];
          y += v[j + 1];
          z += v[j + 2];
          err += v[j + 3];
        }
        if (err || !Number.isFinite(x + y + z))
          throw Error('Unstable field. Try a coarser grid or less incidence.');
        if (capture) frame = new Uint8Array(mapped.slice(16 * g));
        read.unmap();
        history.push([x, y, z]);
        signal?.throwIfAborted();
        onUpdate({
          cfg,
          dims,
          history,
          field: capture ? frame : null,
          steps: (i + 1) * stride,
          progress: (i + 1) / batches,
        });
      }
      return { cfg, dims, history, field: frame, steps: batches * stride, progress: 1, format: 1, U, nu };
    });
  } finally {
    device.destroy();
  }
}

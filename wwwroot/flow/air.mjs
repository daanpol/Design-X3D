import * as T from '../vendor/three/three.module.min.js';
import { origin } from './model.mjs';
import { disposeGroup } from './stage.mjs';

export const layers = ['lines', 'smoke', 'pressure', 'slice', 'wake', 'swirl'];
const shader = `
uniform highp sampler3D grid;
uniform float dx;
vec3 dims=vec3(3.6,1.8,3.);
vec3 coord(vec3 p){return (p+vec3(1.3,.9,1.5))/dims;}
vec4 decodeAir(vec4 v){
 return (v*255.-vec4(85.,128.,128.,128.))/vec4(85.,127.,127.,127./3.);
}
vec4 sampleAir(vec3 p){
 vec4 v=texture(grid,coord(p));
 if(v.r<.025)return vec4(0.);
 return decodeAir(v);
}
vec3 ramp(float t){
 t=clamp(t,0.,1.);
 vec3 a=mix(vec3(.08,.15,.55),vec3(.025,.68,1.),smoothstep(0.,.31,t));
 a=mix(a,vec3(.24,.96,.80),smoothstep(.31,.52,t));
 a=mix(a,vec3(1.,.79,.16),smoothstep(.52,.75,t));
 return mix(a,vec3(1.,.12,.025),smoothstep(.75,1.,t));
}
`;
const vertex = `
 varying vec3 point,dir;
 void main(){point=(modelMatrix*vec4(position,1.)).xyz;dir=mat3(modelMatrix)*normal;
 gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);}
`;
function material(uniforms, fragmentShader, extra = {}) {
  return new T.ShaderMaterial({
    uniforms,
    vertexShader: vertex,
    fragmentShader: 'varying vec3 point,dir;\n' + shader + fragmentShader,
    ...extra,
  });
}
// CPU interpolation for probes and stream integration. Zero-alpha cells are solid.
// Skip solid corners and renormalise weights so traces cannot sample solid velocity.
export function sampler(result) {
  const {
    dims: [nx, ny, nz],
    cfg: { grid: h },
    field,
  } = result;
  return (x, y, z, output) => {
    const X = (x - origin[0]) * h - 0.5,
      Y = (y - origin[1]) * h - 0.5,
      Z = (z - origin[2]) * h - 0.5;
    if (X < 0 || Y < 0 || Z < 0 || X >= nx - 1 || Y >= ny - 1 || Z >= nz - 1) return false;
    const i = Math.floor(X),
      j = Math.floor(Y),
      k = Math.floor(Z);
    const a = X - i,
      b = Y - j,
      c = Z - k;
    let u = 0,
      v = 0,
      w = 0,
      p = 0,
      t = 0;
    for (let dz = 0; dz < 2; dz++)
      for (let dy = 0; dy < 2; dy++)
        for (let dx = 0; dx < 2; dx++) {
          const f = 4 * (i + dx + nx * (j + dy + ny * (k + dz)));
          if (!field[f + 3]) continue;
          const wt = (dx ? a : 1 - a) * (dy ? b : 1 - b) * (dz ? c : 1 - c);
          u += field[f] * wt;
          v += field[f + 1] * wt;
          w += field[f + 2] * wt;
          p += field[f + 3] * wt;
          t += wt;
        }
    if (t < 0.48) return false;
    output[0] = (u * 3) / (255 * t) - 1;
    output[1] = (v / t - 128) / 127;
    output[2] = (w / t - 128) / 127;
    output[3] = ((p / t - 128) * 3) / 127;
    return true;
  };
}
function trails(result, smoke, density, seed, uniforms) {
  const sample = sampler(result);
  const vertices = [],
    tangent = [],
    speeds = [],
    ages = [],
    offsets = [],
    index = [];
  const value = new Float64Array(4),
    mid = new Float64Array(4);
  let rand = 3184;
  const random = () => {
    rand = (Math.imul(rand, 1664525) + 1013904223) >>> 0;
    return rand / 4294967296;
  };
  const count = smoke ? density * 16 : density * 4;
  for (let j = 0; j < count; j++) {
    const phase = random() * 3,
      spread = smoke ? 0.018 : 0;
    let x = -1.24,
      y = smoke
        ? seed + 0.24 * ((j % 5) - 2) + spread * (random() - 0.5)
        : -0.365 + ((j % density) / Math.max(1, density - 1)) * 0.84;
    let z = smoke ? 0.015 + (random() - 0.5) * 0.083 : [-0.82, -0.26, 0.32, 0.82][Math.floor(j / density)];
    let age = 0;
    for (let k = 0; k < 256; k++) {
      if (!sample(x, y, z, value)) break;
      const speed = Math.hypot(value[0], value[1], value[2]);
      if (speed < 0.035) break;
      const dt = 0.018 / Math.max(0.18, speed);
      if (!sample(x + value[0] * dt * 0.5, y + value[1] * dt * 0.5, z + value[2] * dt * 0.5, mid)) break;
      const n = vertices.length / 3;
      for (const side of [-1, 1]) {
        vertices.push(x, y, z);
        tangent.push(...mid.subarray(0, 3));
        ages.push(age + phase);
        speeds.push(speed);
        offsets.push(side);
      }
      if (k) index.push(n - 2, n - 1, n, n, n - 1, n + 1);
      x += mid[0] * dt;
      y += mid[1] * dt;
      z += mid[2] * dt;
      age += dt;
    }
  }
  const geo = new T.BufferGeometry();
  for (const [name, arr, sz] of [
    ['position', vertices, 3],
    ['flow', tangent, 3],
    ['age', ages, 1],
    ['speed', speeds, 1],
    ['edge', offsets, 1],
  ])
    geo.setAttribute(name, new T.Float32BufferAttribute(arr, sz));
  geo.setIndex(index);
  const mat = new T.ShaderMaterial({
    uniforms,
    transparent: true,
    side: T.DoubleSide,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexShader: `
   attribute vec3 flow;
   attribute float age,speed,edge;
   varying float phase,r,v,fade;
   void main(){
    vec3 n=normalize(cross(cameraPosition-position,flow));
    vec3 pos=position+n*edge*${smoke ? '.016' : '.0026'};
    gl_Position=projectionMatrix*modelViewMatrix*vec4(pos,1.);
    phase=age;r=edge;v=speed;
    fade=smoothstep(-1.25,-.85,position.x)*(1.-smoothstep(.9,2.25,position.x));
   }`,
    fragmentShader: `
   uniform float time;
   varying float phase,r,v,fade;
   void main(){
    float f=fract((phase-time)/${smoke ? '1.45' : '.84'});
    float glow=smoothstep(.04,.91,f)*(1.-smoothstep(.91,1.,f));
    vec3 ink=${smoke ? 'vec3(.71,.81,1.)' : 'mix(vec3(.075,.54,.97),vec3(.42,.91,1.),smoothstep(.65,1.32,v))'};
    float alpha=${smoke ? '(.008+.035*glow)*exp(-r*r*3.)' : '(.145+.63*pow(glow,2.))*(1.-r*r)'};
    gl_FragColor=vec4(ink,alpha*fade);
   }`,
  });
  const obj = new T.Mesh(geo, mat);
  obj.renderOrder = 4;
  return obj;
}
// Extend pressure one cell into the solid for sub-cell surface interpolation.
// Preserve the zero red sentinel for the mask and never use this copy for forces.
function extendPressure({ field, dims: [x, y] }) {
  const copy = field.slice(),
    offsets = [4, -4, 4 * x, -4 * x, 4 * x * y, -4 * x * y];
  for (let i = 3; i < field.length; i += 4)
    if (!field[i]) {
      let s = 0,
        n = 0;
      for (const off of offsets)
        if (field[i + off]) {
          s += field[i + off];
          n++;
        }
      if (n) copy[i] = Math.round(s / n);
    }
  return copy;
}
export function air(stage) {
  const uniforms = { grid: { value: null }, dx: { value: 0 }, time: { value: 0 }, kind: { value: 0 } };
  const pressure = material(
    uniforms,
    `
 void main(){
   vec3 n=normalize(dir)*(gl_FrontFacing?1.:-1.);
   vec3 p=point+n*dx*.95;
   vec4 raw=texture(grid,coord(p));
   if(raw.a<.05)raw=texture(grid,coord(p+n*dx));
   vec3 col=ramp(.5+decodeAir(raw).a*.25);
   float light=.7+.3*abs(dot(n,normalize(vec3(-.4,.74,.5))));
   gl_FragColor=vec4(col*light,1.);
 }`,
    { side: T.DoubleSide },
  );
  const slice = new T.Mesh(
    new T.PlaneGeometry(3.56, 1.76),
    material(
      uniforms,
      `
 void main(){
   vec4 air=texture(grid,coord(point));
   if(air.r<.025)discard;
   float t=length(decodeAir(air).rgb)/1.65;
   gl_FragColor=vec4(ramp(t),.44+.42*smoothstep(.035,.38,abs(t-.606)));
 }`,
      { side: T.DoubleSide, transparent: true, depthWrite: false },
    ),
  );
  slice.position.x = 0.5;
  slice.renderOrder = 2;
  // Depth-tested volume layers. Swirl displays the magnitude of the resolved
  // velocity curl. Wake displays the streamwise deficit relative to freestream.
  const volume = new T.Group();
  const fog = material(
    uniforms,
    `
 uniform float kind;
 void main(){
  vec3 p=point;
  vec4 a=texture(grid,coord(p));if(a.r<.025)discard;
  float t=1.-(a.r*3.-1.);
  if(kind>.5){
   vec3 x=vec3(dx,0,0),y=vec3(0,dx,0),z=vec3(0,0,dx);
   vec3 u=sampleAir(p+x).xyz-sampleAir(p-x).xyz;
   vec3 v=sampleAir(p+y).xyz-sampleAir(p-y).xyz;
   vec3 w=sampleAir(p+z).xyz-sampleAir(p-z).xyz;
   t=length(vec3(v.z-w.y,w.x-u.z,u.y-v.x))*.5;
  }
  float k=kind>.5?smoothstep(.11,.38,t):smoothstep(.19,1.,t);
  if(k<.005)discard;
  if(kind<.5 && p.x<.18)discard;
  gl_FragColor=vec4(ramp(.05+.92*k),k*(kind>.5?.072:.045));
 }`,
    { transparent: true, side: T.DoubleSide, depthWrite: false, blending: T.AdditiveBlending },
  );
  const plane = new T.PlaneGeometry(1, 1);
  const slices = 112;
  for (let i = 0; i < slices; i++) volume.add(new T.Mesh(plane, fog));
  let lastAxis = -1;
  function align() {
    const eye = stage.camera.position.clone().sub(stage.controls.target);
    const v = eye.toArray().map(Math.abs),
      axis = v.indexOf(Math.max(...v));
    if (lastAxis === axis) return;
    lastAxis = axis;
    const [w, h, depth] = [
      [2.9, 1.72, 3.54],
      [3.54, 2.9, 1.72],
      [3.54, 1.72, 2.9],
    ][axis];
    for (const [i, sheet] of volume.children.entries()) {
      sheet.scale.set(w, h, 1);
      sheet.rotation.set(axis === 1 ? Math.PI / 2 : 0, axis === 0 ? Math.PI / 2 : 0, 0);
      sheet.position.set(0.5, 0, 0);
      sheet.position.setComponent(
        axis,
        sheet.position.getComponent(axis) + depth * ((i + 0.5) / slices - 0.5),
      );
    }
  }
  stage.controls.addEventListener('change', () => {
    if (volume.visible) align();
  });
  align();
  const lines = new T.Group();
  stage.flow.add(lines, slice, volume);
  let result,
    mode = 'solid',
    density = 15,
    seed = 0.035,
    fieldProbe,
    playing = true;
  function apply() {
    disposeGroup(lines);
    stage.colour(mode === 'pressure' ? pressure : null);
    slice.visible = mode === 'slice';
    volume.visible = mode === 'swirl' || mode === 'wake';
    if (volume.visible) align();
    uniforms.kind.value = +(mode === 'swirl');
    if (result && (mode === 'lines' || mode === 'smoke'))
      lines.add(trails(result, mode === 'smoke', density, seed, uniforms));
    stage.changed();
  }
  apply();
  return {
    set(r) {
      result = r;
      fieldProbe = r ? sampler(r) : null;
      uniforms.grid.value?.dispose();
      uniforms.grid.value = null;
      if (!r) {
        mode = 'solid';
        apply();
        return;
      }
      const tex = new T.Data3DTexture(extendPressure(r), ...r.dims);
      tex.format = T.RGBAFormat;
      tex.magFilter = tex.minFilter = T.LinearFilter;
      tex.needsUpdate = true;
      uniforms.grid.value = tex;
      uniforms.dx.value = 1 / r.cfg.grid;
      apply();
    },
    display(next) {
      const target = result ? next : 'solid';
      if (mode === target) return;
      mode = target;
      apply();
    },
    count(n) {
      density = n;
      apply();
    },
    seed(v) {
      seed = v;
      apply();
    },
    plane(v) {
      slice.position.z = v;
      stage.changed();
    },
    play(on) {
      playing = on;
    },
    tick(dt) {
      if (!playing || !lines.children.length) return false;
      uniforms.time.value += dt * 0.66;
      return true;
    },
    probe(e, canvas) {
      if (!fieldProbe || mode === 'solid') return;
      const box = canvas.getBoundingClientRect(),
        ray = new T.Raycaster();
      ray.setFromCamera(
        new T.Vector2(
          ((e.clientX - box.left) * 2) / box.width - 1,
          1 - ((e.clientY - box.top) * 2) / box.height,
        ),
        stage.camera,
      );
      const hit = ray.intersectObjects(mode === 'slice' ? [slice] : stage.design.children, false)[0];
      if (!hit) return;
      const p = hit.point.clone(),
        v = [];
      if (mode !== 'slice') p.addScaledVector(hit.face.normal, 1.1 / result.cfg.grid);
      if (!fieldProbe(p.x, p.y, p.z, v)) return;
      return { speed: Math.hypot(v[0], v[1], v[2]), cp: v[3] };
    },
    get mode() {
      return mode;
    },
  };
}

import * as T from '../vendor/three/three.module.min.js';
import { OrbitControls } from '../vendor/three/OrbitControls.js';
import { sections } from './model.mjs';
import { skin, overlay } from './skin.mjs';

const V = (...xyz) => new T.Vector3(...xyz);
const coat = (color, metalness = 0.5, roughness = 0.32, extra = {}) =>
  new T.MeshStandardMaterial({ color, roughness, metalness, ...extra });
const lit = (color, extra = {}) => new T.MeshBasicMaterial({ color, ...extra });
function canvasMap(w, h, paint) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  paint(c.getContext('2d'), w, h);
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
function mesh(g, geo, mat, x = 0, y = 0, z = 0) {
  const o = new T.Mesh(geo, mat);
  o.position.set(x, y, z);
  g.add(o);
  return o;
}
function box(g, m, x, y, z, w, h, d) {
  return mesh(g, new T.BoxGeometry(w, h, d), m, x, y, z);
}
function environment(renderer) {
  const map = canvasMap(2048, 1024, (ctx, w, h) => {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    for (const [x, c] of [
      [0, '#e6f4ff'],
      [0.47, '#586b82'],
      [0.52, '#1b2431'],
      [0.58, '#05080c'],
      [1, '#4c5460'],
    ])
      bg.addColorStop(x, c);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    for (const [x, y, a, b] of [
      [30, 290, 380, 112],
      [590, 240, 290, 155],
      [1010, 350, 490, 50],
      [1740, 210, 210, 250],
      [510, 570, 370, 15],
      [1200, 530, 350, 13],
    ]) {
      ctx.fillStyle = '#f9ffff';
      ctx.fillRect(x, y, a, b);
    }
  });
  map.mapping = T.EquirectangularReflectionMapping;
  const gen = new T.PMREMGenerator(renderer),
    target = gen.fromEquirectangular(map);
  map.dispose();
  gen.dispose();
  return target.texture;
}
function chamber() {
  const g = new T.Group();
  const floor = canvasMap(2048, 2048, (c, w, h) => {
    c.fillStyle = '#1a202a';
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 200000; i++) {
      c.fillStyle = i % 2 ? '#ffffff06' : '#00000012';
      c.fillRect(Math.random() * w, Math.random() * h, 3, 1);
    }
    for (let i = 0; i < 32; i++) {
      c.fillStyle = i % 4 ? '#272f39' : '#323c47';
      c.fillRect(64 * i, 0, 2, h);
      c.fillRect(0, 64 * i, w, 2);
      c.fillStyle = '#4b5864';
      c.fillRect(64 * i, h / 2 - 5, 1.8, 10);
    }
    for (const z of [-1, 1]) {
      c.fillStyle = '#57616d';
      c.fillRect(0, 1024 + z * 304, w, 2);
      c.fillStyle = '#ff623a';
      c.fillRect(0, 1024 + z * 307, w, 3);
      for (let i = 0; i < 128; i++) {
        c.fillStyle = '#525e6b';
        c.fillRect(16 * i, 1024 + z * 311, 2, z * (i % 4 ? 7 : 22));
      }
    }
  });
  floor.wrapS = floor.wrapT = T.RepeatWrapping;
  floor.repeat.set(3, 3);
  const deck = mesh(g, new T.PlaneGeometry(24, 24), coat(0xb9c6d9, 0.44, 0.49, { map: floor }), 0, -0.903);
  deck.rotation.x = -Math.PI / 2;
  const shadow = canvasMap(512, 512, (c) => {
    const a = c.createRadialGradient(256, 256, 5, 256, 256, 255);
    a.addColorStop(0, '#000000d6');
    a.addColorStop(0.52, '#0000008c');
    a.addColorStop(1, '#00000000');
    c.fillStyle = a;
    c.fillRect(0, 0, 512, 512);
  });
  const blob = mesh(
    g,
    new T.PlaneGeometry(2.4, 3.8),
    lit(0xffffff, { map: shadow, transparent: true, depthWrite: false }),
    0.12,
    -0.899,
  );
  blob.rotation.x = -Math.PI / 2;
  blob.name = 'Shadow';
  const panel = coat(0x161d27, 0.42, 0.56),
    trim = coat(0x283441, 0.55, 0.31),
    bulb = lit(0x92b7cc);
  for (const d of [-1, 1]) {
    const side = new T.Group();
    side.name = 'Wall' + d;
    g.add(side);
    const wall = mesh(side, new T.PlaneGeometry(14, 6), panel, 0, 2, d * 2.7);
    wall.rotation.y = d < 0 ? 0 : Math.PI;
    for (let i = -5; i < 5; i++) {
      box(side, trim, i * 1.1, 0.9, d * 2.66, 0.018, 3.6, 0.035);
      box(side, panel, i * 1.1 + 0.2, -0.48, d * 2.61, 0.39, 0.39, 0.032);
      for (let j = 0; j < 4; j++)
        box(side, trim, i * 1.1 + 0.2, -0.54 + j * 0.035, d * 2.58, 0.26, 0.008, 0.01);
    }
    for (const y of [-0.745, 1.45]) {
      box(side, trim, 0, y, d * 2.57, 12, 0.07, 0.07);
      box(side, bulb, 0, y, d * 2.525, 12, 0.017, 0.024);
    }
    box(g, trim, 0, -0.895, d * 1.65, 10, 0.025, 0.113);
    box(g, bulb, 0, -0.875, d * 1.65, 10, 0.009, 0.012);
  }
  // Background fan is presentation scenery. Its plane is outside the CFD box.
  const fan = new T.Group();
  fan.name = 'Fan';
  fan.position.set(3.14, 0.24, 0);
  g.add(fan);
  const rim = mesh(fan, new T.CircleGeometry(1.34, 96), lit(0x070b12));
  rim.rotation.y = -Math.PI / 2;
  for (const [r, t, m] of [
    [1.13, 0.09, panel],
    [1.21, 0.016, trim],
    [1.05, 0.014, trim],
    [1.135, 0.005, lit(0x587184)],
    [0.19, 0.04, trim],
  ]) {
    mesh(fan, new T.TorusGeometry(r, t, 12, 100), m, -0.07).rotation.y = Math.PI / 2;
  }
  for (let i = 0; i < 18; i++) {
    const theta = (i * Math.PI) / 9;
    const blade = box(fan, trim, -0.04, Math.cos(theta) * 0.6, Math.sin(theta) * 0.6, 0.02, 0.87, 0.135);
    blade.rotation.set(theta + 0.14, 0.29, 0);
  }
  mesh(fan, new T.SphereGeometry(0.215, 40, 18), panel, -0.09);
  return g;
}
function decal(g, z, side) {
  const tex = canvasMap(1024, 512, (c, w, h) => {
    c.translate(532, 250);
    c.transform(1, 0, -0.2, 1, 0, 0);
    c.textAlign = 'center';
    c.fillStyle = '#f2f4f6';
    c.font = '900 225px Arial';
    c.fillText('X3D', 0, -2);
    c.fillStyle = '#ff602a';
    c.fillRect(-215, 36, 430, 10);
    c.fillStyle = '#d5dadf';
    c.font = 'bold 43px Arial';
    c.fillText('A E R O    /    3 7', 0, 119);
  });
  const label = mesh(
    g,
    new T.PlaneGeometry(0.659, 0.33),
    lit(0xffffff, { transparent: true, map: tex, depthWrite: false }),
    0.044,
    0.035,
    z + side * 0.0025,
  );
  if (side < 0) label.rotation.y = Math.PI;
}
function wing(g, cfg, hardware) {
  const face = coat(0xbcc9d4, 0.75, 0.24),
    black = coat(0x202935, 0.61, 0.27),
    orange = coat(0xff511c, 0.23, 0.27, { emissive: 0x471101 });
  const hardwareMat = coat(0x70869b, 0.88, 0.18);
  for (const def of sections(cfg)) {
    const { poly, role, z, w, side } = def;
    const shape = new T.Shape(poly.map(([u, v]) => new T.Vector2(u, v)));
    shape.closePath();
    const thick = role === 'plate' ? 0.002 : 0.00045;
    const loft = cfg.shape && role !== 'plate';
    const geo = loft
      ? skin(def, cfg.shape)
      : new T.ExtrudeGeometry(shape, {
          depth: w - 2 * thick,
          bevelEnabled: true,
          bevelThickness: thick,
          bevelSize: thick,
          bevelSegments: 3,
          steps: 1,
        });
    const body = mesh(
      g,
      geo,
      role === 'plate' ? black : role === 'main' ? face : orange,
      0,
      0,
      loft ? 0 : z + thick,
    );
    body.userData.finish = body.material;
    body.userData.role = role;
    if (role === 'plate') {
      const outer = side > 0 ? z + w : z;
      decal(hardware, outer, side);
      for (const [x, y] of [
        [-0.35, -0.055],
        [-0.26, -0.033],
        [0.09, 0.025],
        [0.19, 0.121],
        [0.34, 0.19],
        [-0.327, 0.095],
        [0.377, 0.288],
      ]) {
        const bolt = mesh(
          hardware,
          new T.CylinderGeometry(0.01, 0.012, 0.006, 16),
          hardwareMat,
          x,
          y,
          outer + 0.003 * side,
        );
        bolt.rotation.x = Math.PI / 2;
        mesh(
          hardware,
          new T.CylinderGeometry(0.0048, 0.0048, 0.0065, 6),
          black,
          x,
          y,
          outer + 0.0035 * side,
        ).rotation.x = Math.PI / 2;
      }
      const stripe = new T.Shape(
        [
          [-0.385, 0.106],
          [-0.318, 0.138],
          [0.112, 0.226],
          [0.316, 0.356],
          [0.41, 0.356],
          [0.41, 0.328],
          [0.317, 0.328],
          [0.116, 0.212],
          [-0.318, 0.127],
        ].map((a) => new T.Vector2(...a)),
      );
      mesh(
        hardware,
        new T.ShapeGeometry(stripe),
        new T.MeshBasicMaterial({ color: 0xff5824, side: T.DoubleSide }),
        0,
        0,
        outer + 0.002 * side,
      );
    } else if (role === 'main' && !loft) {
      // A narrow contrast stripe follows both skins.
      for (const s of [-1, 1]) {
        const strip = new T.ExtrudeGeometry(shape, {
          depth: 0.021,
          bevelEnabled: true,
          bevelThickness: 0.0002,
          bevelSize: 0.001,
          bevelSegments: 1,
        });
        mesh(hardware, strip, black, 0, 0, s * cfg.span * 0.391 - 0.0105);
      }
    }
  }
}
export function disposeGroup(group) {
  const mats = new Set();
  group.traverse((o) => {
    o.geometry?.dispose();
    if (o.material) mats.add(o.material);
    if (o.userData.finish) mats.add(o.userData.finish);
  });
  group.clear();
  for (const m of mats) {
    m.map?.dispose();
    m.dispose();
  }
}
export function stage(canvas) {
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(2, Math.max(canvas.clientWidth < 600 ? 1.5 : 1, window.devicePixelRatio)));
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(33, 1, 0.025, 32);
  scene.background = new T.Color(0x101822);
  scene.fog = new T.FogExp2(0x111c29, 0.137);
  scene.environment = environment(renderer);
  scene.environmentIntensity = 0.62;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  camera.position.set(-2.23, 1.15, 1.95);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.12;
  controls.minDistance = 0.28;
  controls.maxDistance = 7;
  controls.zoomSpeed = 0.84;
  controls.rotateSpeed = 0.79;
  const booth = chamber(),
    design = new T.Group(),
    hardware = new T.Group(),
    flow = new T.Group();
  const cage = new T.Group(),
    ghost = new T.Group();
  cage.visible = ghost.visible = false;
  scene.add(booth, design, hardware, flow, cage, ghost);
  scene.add(new T.HemisphereLight(0xcbe4ff, 0x787581, 0.86));
  for (const [x, y, z, c, strength] of [
    [-1.6, 3, 1.2, 0xfffcf4, 2.4],
    [2.5, 1.3, -1.7, 0xa0d4ff, 3.2],
    [-1.4, 0.15, 2.8, 0xffd5a5, 0.7],
  ]) {
    const l = new T.DirectionalLight(c, strength);
    l.position.set(x, y, z);
    scene.add(l);
  }
  let paint = 'works',
    wire = false,
    view = 'angle',
    dirty = true,
    tween = null;
  function resize() {
    const w = Math.max(2, canvas.clientWidth),
      h = Math.max(2, canvas.clientHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    dirty = true;
  }
  resize();
  new ResizeObserver(resize).observe(canvas);
  const aim = {
    angle: [-2.23, 1.15, 1.95],
    pod: [-1.12, 0.85, 2.12],
    side: [0, 0.016, 3.15],
    front: [-3.15, 0.016, 0],
    top: [0, 3.15, 0.001],
    rear: [3.15, 0.016, 0],
  };
  function setView(key, instant = false, fit = 1) {
    view = key;
    const dest = V(...aim[key]).multiplyScalar(Math.max(1.145, 1.37 / camera.aspect) * fit);
    tween = {
      from: camera.position.clone(),
      to: dest,
      at: controls.target.clone(),
      start: performance.now() - (instant ? 640 : 0),
    };
    dirty = true;
  }
  controls.addEventListener('start', () => {
    tween = null;
    onOrbit?.();
  });
  controls.addEventListener('change', () => (dirty = true));
  let onOrbit;
  // Geometry-only tween. A clamped bicubic displacement is linear in its
  // coefficients. Matching sampled points follow that exact interpolation.
  let animation;
  function finishMotion() {
    if (animation) {
      animation.update(1);
      animation = null;
      dirty = true;
    }
  }
  function interpolate(prev, next, scale) {
    const from = { ...prev, shape: prev.shape.map((v) => v * scale) };
    const changes = [],
      nodes = [];
    function pair(obj, source, attrs) {
      for (const key of attrs) {
        const attr = obj.geometry.getAttribute(key);
        const old = source.getAttribute(key).array;
        if (old.length !== attr.array.length) continue;
        changes.push({ old, attr, end: attr.array.slice() });
      }
    }
    const defs = sections(from);
    for (const [i, obj] of design.children.slice(0, 2).entries()) {
      const prior = skin(defs[i], from.shape);
      pair(obj, prior, ['position', 'normal']);
      prior.dispose();
    }
    const a = new T.Group(),
      b = new T.Group();
    overlay(a, b, from);
    for (const [i, obj] of cage.children.entries()) {
      const old = a.children[i];
      if (obj.isLineSegments) pair(obj, old.geometry, ['position']);
      else nodes.push({ obj, p: old.position.clone(), q: obj.position.clone() });
    }
    disposeGroup(a);
    disposeGroup(b);
    animation = {
      start: performance.now(),
      update: (t) => {
        for (const { old, attr, end } of changes) {
          const arr = attr.array;
          if (t === 1) arr.set(end);
          else for (let j = 0; j < arr.length; j++) arr[j] = old[j] + (end[j] - old[j]) * t;
          attr.needsUpdate = true;
        }
        for (const { obj, p, q } of nodes) obj.position.lerpVectors(p, q, t);
        if (ghost.children[1]) ghost.children[1].visible = t === 1;
      },
    };
    animation.update(0);
    dirty = true;
  }
  function draw(now = performance.now(), force = false) {
    if (animation) {
      const t = T.MathUtils.clamp((now - animation.start) / 830, 0, 1);
      animation.update(t * t * (3 - 2 * t));
      dirty = true;
      if (t === 1) animation = null;
    }
    if (tween) {
      const t = Math.min(1, Math.max(0, (now - tween.start) / 570)),
        s = t * t * (3 - 2 * t);
      const start = tween.from.clone().normalize(),
        end = tween.to.clone().normalize();
      const q = new T.Quaternion().setFromUnitVectors(start, end);
      camera.position
        .copy(start.applyQuaternion(new T.Quaternion().slerp(q, s)))
        .multiplyScalar(T.MathUtils.lerp(tween.from.length(), tween.to.length(), s));
      controls.target.lerpVectors(tween.at, V(0.02, 0.005, 0), s);
      dirty = true;
      if (t === 1) tween = null;
    }
    controls.update();
    if (dirty || force) {
      booth.getObjectByName('Fan').visible = camera.position.x < 2.64;
      for (const d of [-1, 1]) booth.getObjectByName('Wall' + d).visible = d * camera.position.z < 2.4;
      booth.getObjectByName('Shadow').visible = camera.position.y > -0.89;
      renderer.render(scene, camera);
      dirty = false;
    }
  }
  setView(view, true);
  draw();
  function appearance() {
    hardware.visible = paint === 'works' && !wire;
    for (const obj of design.children) {
      const m = obj.material;
      m.wireframe = wire;
      if (m.color && !m.vertexColors)
        m.color.set(paint === 'works' ? obj.userData.base : paint === 'alloy' ? 0xc9d2db : 0x28313c);
      m.needsUpdate = true;
    }
    dirty = true;
  }
  function rebuild(cfg, custom) {
    finishMotion();
    disposeGroup(design);
    disposeGroup(hardware);
    disposeGroup(cage);
    disposeGroup(ghost);
    if (!custom && cfg.shape) overlay(cage, ghost, cfg);
    if (custom) {
      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.BufferAttribute(custom, 3));
      geo.computeVertexNormals();
      const obj = mesh(design, geo, coat(0xc4ccd6, 0.56, 0.27, { side: T.DoubleSide }));
      obj.userData.finish = obj.material;
      obj.userData.role = 'STL';
    } else wing(design, cfg, hardware);
    for (const o of design.children) o.userData.base = o.material.color.getHex();
    appearance();
  }
  return {
    renderer,
    scene,
    design,
    hardware,
    flow,
    camera,
    controls,
    draw,
    rebuild,
    setView,
    nodeAt(e) {
      if (!cage.visible) return;
      const rect = canvas.getBoundingClientRect();
      const ray = new T.Raycaster();
      ray.setFromCamera(
        new T.Vector2(
          ((e.clientX - rect.left) * 2) / rect.width - 1,
          1 - ((e.clientY - rect.top) * 2) / rect.height,
        ),
        camera,
      );
      const hit = ray.intersectObjects(
        cage.children.filter((o) => o.userData.control),
        false,
      )[0];
      return hit?.object.userData.control;
    },
    interpolate,
    motion(update) {
      finishMotion();
      animation = { start: performance.now(), update };
      update(0);
      dirty = true;
    },
    finishMotion,
    get animating() {
      return !!animation;
    },
    guides(show, original) {
      cage.visible = show;
      ghost.visible = original;
      dirty = true;
    },
    changed: () => (dirty = true),
    orbit: (f) => (onOrbit = f),
    finish(name) {
      paint = name;
      appearance();
    },
    wire(on) {
      wire = on;
      appearance();
    },
    booth(on) {
      booth.visible = on;
      dirty = true;
    },
    colour(mat) {
      for (const o of design.children) o.material = mat || o.userData.finish;
      appearance();
      if (mat) hardware.visible = false;
    },
    get paint() {
      return paint;
    },
  };
}

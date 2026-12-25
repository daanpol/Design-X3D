import * as T from '../vendor/three/three.module.min.js';
import { OrbitControls } from '../vendor/three/OrbitControls.js';
import { point, plus, times, mean, controls, subdivide } from './geometry.mjs';

const palette = ['#2443ac', '#148fed', '#21cbb3', '#fee476', '#fb863d', '#e63453'].map((c) => new T.Color(c));
const ramp = (x) => {
  const a = Math.max(0, Math.min(1, x)) * 4.999,
    i = Math.floor(a);
  return palette[i].clone().lerp(palette[i + 1], a - i);
};
const v = (p) => new T.Vector3(...p);
export function createViewer(canvas, action) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(32, 1, 0.005, 100);
  camera.up.set(0, 0, 1);
  const orbit = new OrbitControls(camera, canvas);
  orbit.enableDamping = true;
  orbit.minDistance = 0.18;
  orbit.maxDistance = 14;
  scene.add(new T.HemisphereLight(0xe4f6ff, 0x44455b, 1.22));
  for (const [color, strength, xyz] of [
    [0xfff4e3, 2.1, [2, -3, 5]],
    [0x82c9ff, 2.65, [0, 3, 2]],
    [0xb0cfff, 0.8, [-4, -3, 1]],
  ]) {
    const l = new T.DirectionalLight(color, strength);
    l.position.copy(v(xyz));
    scene.add(l);
  }
  const floor = new T.GridHelper(6, 60, 0x486074, 0x32465b);
  floor.rotation.x = Math.PI / 2;
  floor.material.transparent = true;
  floor.material.opacity = 0.27;
  scene.add(floor);
  const group = new T.Group();
  scene.add(group);
  const ray = new T.Raycaster();
  let box,
    body,
    pickMesh,
    activeTool = 'orbit',
    painting = false,
    dirty = true;
  const layout = () => {
    const { clientWidth: w, clientHeight: h } = canvas;
    renderer.setSize(Math.max(1, w), Math.max(1, h), false);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
    dirty = true;
  };
  new ResizeObserver(layout).observe(canvas);
  layout();
  function fit(top = false) {
    const r = Math.max(2.18, 2.18 / camera.aspect);
    orbit.target.set(0, 0, 0);
    camera.position.copy(
      v(top ? [0, -0.00001, 1] : [-0.6, -1, 0.59])
        .normalize()
        .multiplyScalar(r),
    );
    orbit.update();
    dirty = true;
  }
  fit();
  orbit.addEventListener('change', () => (dirty = true));
  renderer.setAnimationLoop(() => {
    orbit.update();
    if (dirty) {
      renderer.render(scene, camera);
      dirty = false;
    }
  });
  function clear() {
    for (const item of [...group.children]) {
      group.remove(item);
      item.geometry.dispose();
      item.material.dispose();
    }
    pickMesh = null;
    body = null;
  }
  function triangles(cage) {
    return {
      positions: new Float32Array(cage.vertices.flat()),
      indices: new Uint32Array(cage.quads.flatMap(([a, b, c, d]) => [a, b, c, a, c, d])),
    };
  }
  function geom(mesh) {
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(mesh.positions, 3));
    geo.setIndex(new T.BufferAttribute(mesh.indices, 1));
    geo.computeVertexNormals();
    return geo;
  }
  function lines(list, color, opacity = 1, through = false) {
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(list.flat(), 3));
    const obj = new T.LineSegments(
      geo,
      new T.LineBasicMaterial({ color, opacity, transparent: true, depthWrite: false, depthTest: !through }),
    );
    group.add(obj);
    return obj;
  }
  // Preserve hard joins without faceting gently curving cylinder walls.
  function sharpNormals(indexed) {
    const g = indexed.toNonIndexed(),
      ids = indexed.index.array;
    g.computeVertexNormals();
    const a = g.attributes.normal.array,
      groups = new Map();
    // Average only neighbouring normals on the same side of each crease.
    for (let j = 0; j < ids.length; j++) {
      const i = 3 * j,
        at = ids[j];
      if (!groups.has(at)) groups.set(at, []);
      const cluster = groups.get(at);
      let entry = cluster.find((k) => a[i] * k.x + a[i + 1] * k.y + a[i + 2] * k.z > 0.94);
      if (!entry) {
        entry = { x: a[i], y: a[i + 1], z: a[i + 2], indices: [], normal: new T.Vector3() };
        cluster.push(entry);
      }
      entry.indices.push(i);
      entry.normal.add(new T.Vector3(a[i], a[i + 1], a[i + 2]));
    }
    for (const list of groups.values())
      for (const entry of list) {
        entry.normal.normalize();
        for (const i of entry.indices) entry.normal.toArray(a, i);
      }
    indexed.dispose();
    return g;
  }
  function show({
    state,
    mode,
    stud,
    locks,
    selected,
    overlay,
    wire,
    field,
    low,
    high,
    activePatch,
    showLocks = true,
  }) {
    clear();
    box = stud.mesh.box;
    group.scale.setScalar(1 / box.span);
    group.position.copy(v(times(box.center, -1 / box.span)));
    floor.position.z = (-0.5 * box.size[2]) / box.span - 0.035;
    const cage = state.cage,
      source = mode === 'source' || mode === 'delta';
    const surface =
      mode === 'step'
        ? stud.cad
        : mode === 'subd'
          ? triangles(subdivide(subdivide(cage)))
          : source
            ? stud.mesh
            : state.mesh;
    const g = geom(surface),
      values = mode === 'delta' ? stud.distance : mode === 'field' ? field : null;
    const colors = new Float32Array(surface.positions.length),
      metal = new T.Color('#b6c8d8'),
      gold = new T.Color('#ff8027');
    for (let i = 0; i < colors.length / 3; i++) {
      const c = values
        ? ramp((values[i] - low) / Math.max(high - low, 1e-8))
        : showLocks && mode !== 'step' && mode !== 'subd' && locks[i]
          ? gold
          : metal;
      c.toArray(colors, 3 * i);
    }
    g.setAttribute('color', new T.BufferAttribute(colors, 3));
    const mat = values
      ? new T.MeshBasicMaterial({ side: T.DoubleSide, vertexColors: true })
      : new T.MeshStandardMaterial({
          side: T.DoubleSide,
          vertexColors: true,
          metalness: 0.22,
          roughness: 0.36,
          polygonOffset: true,
          polygonOffsetFactor: 1,
          polygonOffsetUnits: 1,
        });
    const hard =
      stud.meta.mode === 'prismatic' && mode !== 'subd' && !values && surface.indices.length < 300000;
    if (mode === 'step' && hard)
      group.add(new T.LineSegments(new T.EdgesGeometry(g, 32), new T.LineBasicMaterial({ color: 0x254557 })));
    body = new T.Mesh(hard ? sharpNormals(g) : g, mat);
    group.add(body);
    if (mode === 'source' && surface.faults) {
      for (const [name, color] of [['open', 0xff653f], ['winding', 0xff65d8], ['multiple', 0xffda46]]) {
        const ids = surface.faults[name];
        if (!ids.length) continue;
        const geo = new T.BufferGeometry();
        geo.setAttribute('position', new T.BufferAttribute(surface.positions, 3));
        geo.setIndex(ids);
        const outline = new T.LineSegments(geo, new T.LineBasicMaterial({ color }));
        group.add(outline);
        const dots = new T.Points(geo, new T.PointsMaterial({ color, size: 3, sizeAttenuation: false }));
        group.add(dots);
      }
    }
    if (wire) {
      const wireObj = new T.LineSegments(
        new T.WireframeGeometry(g),
        new T.LineBasicMaterial({ color: 0x07121b, transparent: true, opacity: 0.32, depthWrite: false }),
      );
      group.add(wireObj);
    }
    if (mode === 'cage' || overlay) {
      const path = [],
        creases = [],
        seen = new Set(),
        verts = cage.vertices;
      const sharp = new Set(cage.creases.map(([a, b]) => Math.min(a, b) * verts.length + Math.max(a, b)));
      for (const q of cage.quads)
        for (let k = 0; k < 4; k++) {
          const a = q[k],
            b = q[(k + 1) % 4],
            key = Math.min(a, b) * verts.length + Math.max(a, b);
          if (seen.has(key)) continue;
          seen.add(key);
          (sharp.has(key) ? creases : path).push(verts[a], verts[b]);
        }
      lines(path, 0x31a7bc, 0.24, true);
      lines(path, 0x21d8f6, 0.95);
      lines(creases, 0xffac55, 0.95);
      pickMesh = new T.Mesh(
        geom(triangles(cage)),
        new T.MeshBasicMaterial({ side: T.DoubleSide, colorWrite: false, depthWrite: false }),
      );
      group.add(pickMesh);
      const geo = new T.BufferGeometry().setFromPoints(verts.map(v));
      group.add(
        new T.Points(geo, new T.PointsMaterial({ color: 0xa8faff, size: 3, sizeAttenuation: false })),
      );
      const ops = activePatch
        ? [activePatch]
        : selected == null
          ? []
          : [{ face: selected, level: 1, child: 0 }];
      for (const op of ops) {
        const refined =
          activePatch && state.handle !== undefined && cage.quads[op.face].includes(state.handle);
        const cells = refined
            ? [cage.quads[op.face], ...cage.quads.slice(-4)].map((q) => q.map((i) => cage.vertices[i]))
            : controls(cage, op.face, op.level),
          outline = [];
        cells.forEach((q, i) => {
          for (let j = 0; j < 4; j++) outline.push(q[j], q[(j + 1) % 4]);
        });
        lines(outline, 0xffad43, 1, true);
        const dot = new T.Points(
          new T.BufferGeometry().setFromPoints([
            v(refined ? cage.vertices[state.handle] : mean(cells[op.child])),
          ]),
          new T.PointsMaterial({
            color: 0xff7034,
            size: 10,
            sizeAttenuation: false,
            depthTest: false,
            transparent: true,
          }),
        );
        group.add(dot);
      }
    }
    group.updateMatrixWorld(true);
    dirty = true;
  }
  function pick(e) {
    const b = canvas.getBoundingClientRect();
    ray.setFromCamera(
      new T.Vector2(((e.clientX - b.left) * 2) / b.width - 1, 1 - (2 * (e.clientY - b.top)) / b.height),
      camera,
    );
    const object = activeTool === 'patch' ? pickMesh : body;
    if (!object) return;
    const hit = ray.intersectObject(object, false)[0];
    if (hit) action(activeTool, hit.faceIndex, group.worldToLocal(hit.point).toArray());
  }
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (activeTool === 'orbit' || e.button !== 0 || !body) return;
      e.stopImmediatePropagation();
      canvas.setPointerCapture(e.pointerId);
      painting = true;
      pick(e);
    },
    true,
  );
  canvas.addEventListener('pointermove', (e) => {
    if (painting && activeTool !== 'patch') pick(e);
  });
  for (const t of ['pointerup', 'lostpointercapture', 'pointercancel'])
    canvas.addEventListener(t, () => (painting = false));
  return {
    fit,
    show,
    clear,
    spin: () => (orbit.autoRotate = !orbit.autoRotate),
    tool(t) {
      activeTool = t;
      orbit.enabled = t === 'orbit';
      canvas.style.cursor = orbit.enabled ? 'grab' : 'crosshair';
      if (!orbit.enabled) orbit.autoRotate = false;
    },
  };
}

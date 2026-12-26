import { patchMesh } from './patch-mesh.mjs';
import { sectionPlane } from './section.mjs';
import { types } from './surfaces.mjs';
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
export function createViewer(canvas, action, { sections = false } = {}) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, stencil: sections, preserveDrawingBuffer: true });
  renderer.localClippingEnabled = sections;
  let patches, section, cutAxis = 1, reversed = false;
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(32, 1, 0.005, 100);
  camera.up.set(0, 0, 1);
  const orbit = new OrbitControls(camera, canvas);
  orbit.enableDamping = true;
  orbit.minDistance = 0.018;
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
    if (section && w && h) camera.setViewOffset(w,h,0,Math.min(54,h*.1),w,h);
    camera.updateProjectionMatrix();
    dirty = true;
  };
  new ResizeObserver(layout).observe(canvas);
  layout();
  function fit(top = false) {
    const h = canvas.clientHeight;
    const reserve = section ? Math.min(.38, 184 / Math.max(1,h)) : 0;
    const r = Math.max(2.18 / (1 - reserve), 2.18 / camera.aspect);
    const directions = [[-1,-.48,.46],[-.6,-1,.59],[-.25,-.54,1]];
    const direction = top ? [0,-.00001,1] : directions[section ? cutAxis : 1];
    if (section && reversed) direction[cutAxis] *= -1;
    orbit.target.set(0, 0, 0);
    camera.position.copy(
      v(direction)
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
  let reviewPoints;
  function clear() {
    if (section) camera.clearViewOffset();
    patches = null;
    section = null;
    segmentView = null;
    regionPick = null;
    reviewItems = null;
    reviewPoints = null;
    for (const item of [...group.children]) {
      group.remove(item);
      if (item === body || item.geometry !== body?.geometry) item.geometry.dispose();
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
    inspection,
    scanOverlay = false,
    cutaway = false,
    review,
    treatments = [],
    showLocks = true,
  }) {
    clear();
    box = stud.mesh.box;
    group.scale.setScalar(1 / box.span);
    group.position.copy(v(times(box.center, -1 / box.span)));
    floor.position.z = (-0.5 * box.size[2]) / box.span - 0.035;
    if (stud.assembly && ['segments','parts','support'].includes(mode)) {
      regionPick = stud.assembly.draw(group,wire,mode);
      group.updateMatrixWorld(true);
      dirty = true;
      return;
    }
    if (mode === 'features') {
      patches = patchMesh(group,geom(stud.cleaned),review,wire);
      group.updateMatrixWorld(true);
      dirty = true;
      return;
    }
    if (mode === 'regions') return showRegions(stud, inspection, wire);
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
    if (mode === 'review') reviewPoints = surface.positions;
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
      ['prismatic', 'multi', 'history'].includes(stud.meta.mode) &&
      mode !== 'subd' &&
      !values &&
      (surface.indices.length < 300000 || (stud.meta.mode === 'history' && mode === 'step' && surface.indices.length < 750000));
    if (mode === 'step' && hard && surface.indices.length < 300000)
      group.add(new T.LineSegments(new T.EdgesGeometry(g, 32), new T.LineBasicMaterial({ color: 0x254557 })));
    body = new T.Mesh(hard ? sharpNormals(g) : g, mat);
    if (treatments.length && hard) {
      // Ranges address non-indexed triangles on the reimported STEP.
      const colors = body.geometry.attributes.color;
      for (const g of treatments) {
        const color = new T.Color(g.finish === 'fillet' ? '#ff803d' : '#2de2ce');
        for (const [lo, hi] of g.ranges)
          for (let j = lo * 3; j < hi * 3; j++) colors.setXYZ(j, color.r, color.g, color.b);
      }
    }
    group.add(body);
    if (scanOverlay) {
      group.add(new T.Mesh(geom(stud.mesh), new T.MeshBasicMaterial({
        color: 0xff8c4a, transparent: true, opacity: .38, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, side: T.DoubleSide,
      })));
    }
    if (mode === 'source' && surface.faults) {
      for (const [name, color] of [
        ['open', 0xff653f],
        ['winding', 0xff65d8],
        ['multiple', 0xffda46],
      ]) {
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
    if (sections && cutaway) section = sectionPlane(group, body, stud.cad.box, stud.mesh);
    group.updateMatrixWorld(true);
    dirty = true;
  }
  // Face ranges refer to the triangle order of the independently tessellated
  // STEP file. Offsets and highlights never change the exported geometry.
  let regionPick, press;
  function showRegions(study, settings, wire) {
    const { faces, joins } = study.meta.audit.regions;
    const { input } = settings;
    const { positions, indices } = input ? study.mesh : study.cad;
    const { face, seam, isolated, spread, pick } = settings;
    const chosen = joins[seam]?.faces || (face >= 0 ? [face] : []);
    group.scale.multiplyScalar(0.94 - 0.00065 * spread);
    group.position.copy(v(times(box.center, -group.scale.x)));
    const parts = [],
      paths = [],
      offsets = [];
    for (const [id, f] of faces.entries()) {
      const active = chosen.includes(id);
      if (!active && isolated) continue;
      const offset = v(f.center)
        .sub(v(box.center))
        .multiplyScalar(spread * 0.0034);
      offsets[id] = offset;
      // Use a per-face index map. Smooth normals only inside the same CAD face.
      const table = new Map(),
        vertices = [],
        tri = [];
      const range = input ? input[id] : indices.subarray(f.start * 3, (f.start + f.triangles) * 3);
      for (const key of range) {
        if (!table.has(key)) {
          table.set(key, table.size);
          vertices.push(...point(positions, key));
        }
        tri.push(table.get(key));
      }
      const geo = geom({ positions: new Float32Array(vertices), indices: new Uint32Array(tri) });
      const color = new T.Color(types[f.kind][1]);
      if (chosen.length && !active) color.lerp(new T.Color('#243947'), 0.85);
      const material = new T.MeshStandardMaterial({
        color,
        side: T.DoubleSide,
        roughness: 0.43,
        metalness: 0.27,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      });
      const patch = new T.Mesh(geo, material);
      patch.position.copy(offset);
      patch.userData.face = id;
      group.add(patch);
      parts.push(patch);
      const edge = new T.LineSegments(
        wire || input ? new T.WireframeGeometry(geo) : new T.EdgesGeometry(geo, 50),
        new T.LineBasicMaterial({
          color: active ? 0xb7f3ff : 0x122431,
          transparent: true,
          opacity: wire ? 0.36 : input ? 0.21 : 0.9,
        }),
      );
      edge.position.copy(offset);
      group.add(edge);
    }
    for (const [id, j] of joins.entries()) {
      const active = id === seam || j.faces.includes(face);
      const connected = j.faces.filter((k) => offsets[k]);
      if (!spread) connected.splice(1);
      for (const index of connected) {
        const path = new T.BufferGeometry().setFromPoints(j.path.map(v));
        const color = !j.passed
          ? 0xff3545
          : active
            ? 0xffffff
            : j.grade === 2
              ? 0x35ffc7
              : j.grade === 1
                ? 0x15354a
                : 0x081d2b;
        const line = new T.Line(
          path,
          new T.LineBasicMaterial({
            color,
            depthTest: !active,
            transparent: true,
            opacity: active ? 1 : 0.86,
          }),
        );
        line.userData.seam = id;
        line.position.copy(offsets[index]);
        line.renderOrder = active ? 3 : 1;
        group.add(line);
        paths.push(line);
        if (id === seam) {
          const marker = new T.Points(
            new T.BufferGeometry().setFromPoints([v(j.path[0]), v(j.path.at(-1))]),
            new T.PointsMaterial({
              color: 0xffffff,
              size: 7,
              sizeAttenuation: false,
              depthTest: false,
              transparent: true,
            }),
          );
          marker.position.copy(offsets[index]);
          marker.renderOrder = 4;
          group.add(marker);
        }
      }
    }
    regionPick = pick ? { parts, paths, pick } : null;
    group.updateMatrixWorld(true);
    dirty = true;
  }
  canvas.addEventListener('pointerdown', (e) => {
    press = (patches || regionPick) && e.button === 0 ? [e.clientX, e.clientY] : null;
  });
  canvas.addEventListener('pointerup', (e) => {
    if ((!regionPick && !patches) || !press || Math.hypot(e.clientX - press[0], e.clientY - press[1]) > 4) return;
    const rect = canvas.getBoundingClientRect();
    ray.setFromCamera(
      new T.Vector2(
        ((e.clientX - rect.left) * 2) / rect.width - 1,
        1 - ((e.clientY - rect.top) * 2) / rect.height,
      ),
      camera,
    );
    if (patches) {
      const hit = ray.intersectObject(patches.surface,false)[0];
      patches.select(hit?.faceIndex);
      return;
    }
    ray.params.Line.threshold = (camera.position.distanceTo(orbit.target) * 3) / rect.height;
    const surface = ray.intersectObjects(regionPick.parts.filter(o=>o.visible), false)[0];
    if (regionPick.editHit && regionPick.editHit(surface,camera.getWorldDirection(new T.Vector3()))) return;
    const join = ray.intersectObjects(regionPick.paths, false)[0];
    if (join && (!surface || join.distance <= surface.distance + ray.params.Line.threshold * 2))
      regionPick.pick(-1, join.object.userData.seam);
    else regionPick.pick(surface?.object.userData.face ?? -1);
  });

  // Geometry is built once per view or isolation change. During painting we
  // only update the non-indexed colour buffer so adjacent faces stay distinct.
  let segmentView;
  function showSegments({
    mesh,
    labels,
    seeds,
    palette,
    active,
    rim,
    cutEdges,
    anchor,
    isolated,
    cad,
    wire,
    deviation,
    limit,
  }) {
    clear();
    box = mesh.box;
    group.scale.setScalar(1 / box.span);
    group.position.copy(v(times(box.center, -1 / box.span)));
    floor.position.z = (-0.5 * box.size[2]) / box.span - 0.035;
    const base = geom(mesh);
    const geo = base.toNonIndexed();
    const ink = new T.BufferAttribute(new Float32Array(geo.attributes.position.count * 3), 3);
    geo.setAttribute('color', ink);
    const paintColors = palette.map((c) => new T.Color(c)),
      marks = paintColors.map((c) => c.clone().lerp(new T.Color('#ffffff'), 0.48));
    const neutral = new T.Color('#516477');
    const shade = (owners, strokes) => {
      const table = paintColors.map((c, i) =>
        i === active ? c : c.clone().lerp(neutral, cad ? 0.78 : 0.22),
      );
      for (let i = 0; i < owners.length; i++) {
        const color = strokes[i] && !cad && !deviation ? marks[strokes[i]] : table[owners[i]];
        for (let k = 0; k < 3; k++) {
          const fill =
            deviation && owners[i] === active ? ramp(deviation[mesh.indices[3 * i + k]] / limit) : color;
          fill.toArray(ink.array, i * 9 + 3 * k);
        }
      }
      ink.needsUpdate = true;
      dirty = true;
    };
    segmentView = { shade };
    shade(labels, seeds);
    if (isolated || cad) {
      const ids = [];
      for (let i = 0; i < labels.length; i++) {
        if ((!isolated || labels[i] === active) && !cad?.has(labels[i]))
          ids.push(i * 3, i * 3 + 1, i * 3 + 2);
      }
      geo.setIndex(ids);
      if (!ids.length) geo.setDrawRange(0, 0);
    }
    const mat = (color) =>
      new T.MeshStandardMaterial({
        side: T.DoubleSide,
        roughness: 0.48,
        metalness: 0.18,
        ...(color ? { color } : { vertexColors: true }),
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      });
    body = new T.Mesh(
      geo,
      deviation
        ? new T.MeshBasicMaterial({
            side: T.DoubleSide,
            vertexColors: true,
            polygonOffset: true,
            polygonOffsetFactor: 1,
            polygonOffsetUnits: 1,
          })
        : mat(),
    );
    group.add(body);
    const frame = (g) =>
      group.add(
        new T.LineSegments(
          new T.WireframeGeometry(g),
          new T.LineBasicMaterial({ color: 0x06121b, transparent: true, opacity: 0.27, depthWrite: false }),
        ),
      );
    if (wire) frame(geo);
    for (const [id, part] of cad || []) {
      if (isolated && id !== active) continue;
      const patch = geom(part);
      group.add(new T.Mesh(patch, mat(id === active ? '#48e5c7' : palette[id])));
      if (wire) frame(patch);
    }
    const overlay = (indices, color, dots) => {
      if (!indices.length) return;
      const path = new T.BufferGeometry();
      path.setAttribute('position', base.attributes.position);
      path.setIndex(indices);
      const outline = new T.LineSegments(
        path,
        new T.LineBasicMaterial({ color, transparent: true, depthWrite: false }),
      );
      outline.renderOrder = 2;
      group.add(outline);
      if (dots) {
        const marker = new T.Points(
          path,
          new T.PointsMaterial({
            color,
            size: dots,
            sizeAttenuation: false,
            transparent: true,
            depthWrite: false,
          }),
        );
        marker.renderOrder = 3;
        group.add(marker);
      }
    };
    overlay(rim, 0xceffff, 2);
    overlay(cutEdges, 0xff8840, 4);
    if (anchor !== null) overlay([anchor, anchor], 0xffffff, 11);
    base.dispose();
    group.updateMatrixWorld(true);
    dirty = true;
  }
  function shadeSegments(labels, seeds) {
    segmentView?.shade(labels, seeds);
  }
  function brushPixels(radius) {
    return (
      (radius * canvas.clientHeight) /
      (box.span * camera.position.distanceTo(orbit.target) * Math.tan((camera.fov * Math.PI) / 360))
    );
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
    if (painting && !['patch', 'cut'].includes(activeTool)) pick(e);
  });
  for (const t of ['pointerup', 'lostpointercapture', 'pointercancel'])
    canvas.addEventListener(t, () => (painting = false));
  // Geometry uses input millimetres. Project the cursor onto the boundary
  // segments so a click can select a tiny opening without losing orbit.
  let reviewItems, selectGroup, down;
  function plotReview(items, current, lens, onSelect) {
    reviewItems = items;
    selectGroup = onSelect;
    for (const g of items) {
      const chosen = g === current;
      const filled = g.choice === 'fill' && lens !== 'input';
      const preview = g.patch && chosen && lens === 'preview' && !g.choice;
      const color = filled ? 0x4af0a9 : g.tint;
      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.BufferAttribute(reviewPoints, 3));
      geo.setIndex(g.segments);
      const outline = new T.LineSegments(
        geo,
        new T.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity: chosen ? 1 : 0.83 }),
      );
      group.add(outline);
      group.add(
        new T.Points(
          geo,
          new T.PointsMaterial({
            color,
            size: chosen ? 5 : 3,
            sizeAttenuation: false,
            depthTest: false,
            transparent: true,
          }),
        ),
      );
      if (filled || preview) {
        const patch = {
          positions: new Float32Array(g.patch.vertices.flat()),
          indices: new Uint32Array(g.patch.faces.flat()),
        };
        const face = new T.Mesh(
          geom(patch),
          new T.MeshStandardMaterial({
            color: preview ? 0xff7c32 : 0x28d9a1,
            roughness: 0.5,
            side: T.DoubleSide,
            polygonOffset: true,
            polygonOffsetFactor: 1,
            polygonOffsetUnits: 1,
          }),
        );
        group.add(face);
        group.add(
          new T.LineSegments(
            new T.WireframeGeometry(face.geometry),
            new T.LineBasicMaterial({ color: 0x341e10, transparent: true, opacity: 0.32 }),
          ),
        );
      }
      if (chosen) {
        const around = new T.Box3().setFromPoints(g.ids.map((i) => v(point(reviewPoints, i))));
        around.expandByScalar(g.span * 0.11);
        const boxLines = new T.Box3Helper(around, 0xffffff);
        boxLines.material.transparent = true;
        boxLines.material.opacity = 0.6;
        boxLines.material.depthTest = false;
        group.add(boxLines);
      }
    }
    group.updateMatrixWorld(true);
    dirty = true;
  }
  canvas.addEventListener('pointerdown', (e) => {
    down = reviewItems && e.button === 0 ? [e.clientX, e.clientY] : null;
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!reviewItems || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
    const rect = canvas.getBoundingClientRect();
    const screen = (i) => {
      const q = group.localToWorld(v(point(reviewPoints, i))).project(camera);
      return [((q.x + 1) * rect.width) / 2 + rect.left, ((1 - q.y) * rect.height) / 2 + rect.top, q.z];
    };
    let best = 13,
      index;
    for (const g of reviewItems) {
      for (let j = 0; j < g.segments.length; j += 2) {
        const [ax, ay, z] = screen(g.segments[j]),
          [bx, by] = screen(g.segments[j + 1]);
        if (z < -1 || z > 1) continue;
        const x = bx - ax,
          y = by - ay,
          dx = e.clientX - ax,
          dy = e.clientY - ay;
        const t = Math.max(0, Math.min(1, (dx * x + dy * y) / (x * x + y * y || 1)));
        const d = Math.hypot(dx - x * t, dy - y * t);
        if (d < best) {
          best = d;
          index = g.id;
        }
      }
    }
    if (index) selectGroup(index);
  });
  function focusBoundary(g) {
    const previous = orbit.target.clone();
    orbit.target.copy(group.localToWorld(v(g.center)));
    const from = g.normal ? v(g.normal) : camera.position.clone().sub(g.keepDirection ? previous : orbit.target).normalize();
    if (Math.abs(from.z) > 0.999) from.y -= 0.02;
    camera.position
      .copy(orbit.target)
      .addScaledVector(from, Math.max(0.026, (3.8 * g.span) / box.span / Math.min(1, camera.aspect)));
    orbit.update();
    dirty = true;
  }
  return {
    showSegments,
    shadeSegments,
    brushPixels,
    plotReview,
    focusBoundary,
    invalidate() { dirty = true; },
    updateFeatures(...args) {
      patches?.update(...args);
      dirty = true;
    },
    cut(axis, position, flipped, trace) {
      const { clientWidth: w, clientHeight: h } = canvas;
      if (section && w && h) camera.setViewOffset(w,h,0,Math.min(54,h*.1),w,h);
      cutAxis = axis;
      reversed = flipped;
      section?.(axis, position, flipped, trace);
      dirty = true;
    },
    fit,
    show,
    clear,
    spin: () => (orbit.autoRotate = !orbit.autoRotate),
    tool(t) {
      if (t !== activeTool) painting = false;
      activeTool = t;
      orbit.enabled = t === 'orbit';
      canvas.style.cursor = orbit.enabled ? 'grab' : 'crosshair';
      if (!orbit.enabled) orbit.autoRotate = false;
    },
  };
}

import * as T from '../vendor/three/three.module.min.js';
import { controlPoint, sides } from './wrap-core.mjs';
import { disposeGroup } from './stage.mjs';

export function wrapView(editor) {
  const group = new T.Group(),
    cage = new T.Group(),
    ghost = new T.Group(),
    ray = new T.Raycaster();
  group.add(cage, ghost);
  editor.scene.add(group);
  function edges(target, list, color, opacity, drawThrough = false) {
    const geo = new T.BufferGeometry().setFromPoints(list);
    const mat = new T.LineBasicMaterial({
      color,
      toneMapped: false,
      transparent: true,
      opacity,
      depthTest: !drawThrough,
      depthWrite: false,
    });
    const lines = new T.LineSegments(geo, mat);
    lines.renderOrder = 5;
    target.add(lines);
  }
  // Use welded normals for shading within smooth patches. Sharp joins
  // retain their face normals. The triangle positions stay untouched.
  function shade(body, geo) {
    const normals = geo.getAttribute('normal'),
      a = normals.array,
      sum = new Float32Array(body.n * 3);
    for (let j = 0; j < body.indices.length; j++) {
      const v = body.indices[j] * 3;
      for (let k = 0; k < 3; k++) sum[v + k] += a[3 * j + k];
    }
    for (let i = 0; i < sum.length; i += 3) {
      const len = Math.hypot(sum[i], sum[i + 1], sum[i + 2]) || 1;
      for (let k = 0; k < 3; k++) sum[i + k] /= len;
    }
    for (let j = 0; j < body.indices.length; j++) {
      const v = 3 * body.indices[j],
        x = sum[v],
        y = sum[v + 1],
        z = sum[v + 2],
        i = j * 3;
      if (a[i] * x + a[i + 1] * y + a[i + 2] * z > 0.93) normals.setXYZ(j, x, y, z);
    }
    normals.needsUpdate = true;
  }
  function tint(body, locks, show) {
    const obj = editor.design.children[0],
      geo = obj.geometry;
    const silver = new T.Color(0xc3cfda),
      amber = new T.Color(0xff6725);
    let attr = geo.getAttribute('color');
    if (!attr) {
      shade(body, geo);
      attr = new T.BufferAttribute(new Float32Array(body.indices.length * 3), 3);
      geo.setAttribute('color', attr);
    }
    for (let j = 0; j < body.indices.length; j++) {
      const c = show && locks[body.indices[j]] ? amber : silver;
      attr.setXYZ(j, c.r, c.g, c.b);
    }
    const m = obj.userData.finish;
    if (!m.vertexColors) {
      m.color.set(0xffffff);
      m.vertexColors = true;
      m.needsUpdate = true;
    }
    attr.needsUpdate = true;
    editor.changed();
  }
  function redraw(body, params, pins, active, showCage, showBase) {
    group.visible = true;
    disposeGroup(cage);
    disposeGroup(ghost);
    const blue = [],
      yellow = [],
      pinned = [],
      length = [],
      past = [];
    const mat = new Map(),
      dot = new T.SphereGeometry(Math.min(0.01, Math.max(...body.size) * 0.0053), 9, 7);
    const pts = body.net.map(({ points }, i) =>
      points.map((p) => new T.Vector3(...controlPoint(body, params, i, p))),
    );
    for (const [i, row] of pts.entries())
      for (const [j, p] of row.entries()) {
        if (i > 0 && j % 2 === 0) length.push(pts[i - 1][j], p);
        const col = i === active ? yellow : pins[i] ? pinned : blue;
        col.push(p, row[(j + 1) % sides]);
        if (showBase) {
          past.push(
            new T.Vector3(...body.net[i].points[j]),
            new T.Vector3(...body.net[i].points[(j + 1) % sides]),
          );
        }
        if (!showCage) continue;
        const c = i === active ? 0xffeb93 : pins[i] ? 0xff8641 : 0x5de6f8;
        if (!mat.has(c)) mat.set(c, new T.MeshBasicMaterial({ color: c, toneMapped: false }));
        const sphere = new T.Mesh(dot, mat.get(c));
        sphere.position.copy(p);
        if (i === active) sphere.scale.setScalar(1.38);
        sphere.userData.station = i;
        cage.add(sphere);
      }
    if (!showCage) dot.dispose();
    edges(cage, blue, 0x52d5ef, 0.9);
    edges(cage, length, 0x57cde4, 0.55);
    edges(cage, pinned, 0xff8844, 1);
    edges(cage, yellow, 0xffdf7c, 1);
    if (showBase) edges(ghost, past, 0xf5f8ff, 0.42, true);
    cage.visible = showCage;
    editor.changed();
  }
  function pick(e, nodes = false) {
    const box = editor.renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(
      new T.Vector2(
        ((e.clientX - box.left) * 2) / box.width - 1,
        1 - ((e.clientY - box.top) * 2) / box.height,
      ),
      editor.camera,
    );
    if (nodes && !cage.visible) return;
    const hit = ray.intersectObjects(
      nodes ? cage.children.filter((o) => o.isMesh) : editor.design.children,
      false,
    )[0];
    return hit;
  }
  function clear() {
    disposeGroup(cage);
    disposeGroup(ghost);
    group.visible = false;
    editor.changed();
  }
  function capture() {
    editor.finishMotion();
    const geometry = editor.design.children[0].geometry;
    return { geometry, cage: cage.children.slice() };
  }
  function blend(before) {
    if (!before) return;
    const attrs = [],
      nodes = [];
    function pair(geom, old, key) {
      const attr = geom.getAttribute(key),
        start = old.getAttribute(key).array;
      if (attr.array.length !== start.length) return;
      const end = attr.array;
      // The display owns the interpolated copy. Export and CFD retain the endpoint.
      attr.array = end.slice();
      attrs.push({ start, attr, end });
    }
    const now = editor.design.children[0].geometry;
    pair(now, before.geometry, 'position');
    pair(now, before.geometry, 'normal');
    if (cage.children.length === before.cage.length)
      cage.children.forEach((obj, i) => {
        const old = before.cage[i];
        if (obj.isMesh) nodes.push([obj.position, old.position, obj.position.clone()]);
        else pair(obj.geometry, old.geometry, 'position');
      });
    editor.motion((t) => {
      for (const { start, attr, end } of attrs) {
        if (t === 1) attr.array = end;
        else for (let j = 0; j < end.length; j++) attr.array[j] = start[j] + (end[j] - start[j]) * t;
        attr.needsUpdate = true;
      }
      for (const [p, a, b] of nodes) p.lerpVectors(a, b, t);
    });
  }
  return { redraw, tint, pick, clear, capture, blend };
}

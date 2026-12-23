import * as T from '../vendor/three/three.module.min.js';
import { net, profiles, stations, flat } from './cage.mjs';
import { sections } from './model.mjs';

// Loft corresponding points on the same closed sections used in the mask.
// End faces duplicate perimeter vertices only to keep the cap normals sharp.
export function skin(def, shape) {
  const slices = 48;
  const rows = profiles(
    def,
    shape,
    Array.from({ length: slices + 1 }, (_, i) => i / slices),
  );
  const pts = [],
    index = [],
    n = def.poly.length;
  for (let i = 0; i <= slices; i++) {
    for (let j = 0; j < n; j++) {
      pts.push(...rows[i][j], def.z + (def.w * i) / slices);
      if (i === slices) continue;
      const a = i * n + j,
        b = i * n + ((j + 1) % n);
      index.push(a, a + n, b, b, a + n, b + n);
    }
  }
  for (const i of [0, slices]) {
    const offset = pts.length / 3,
      poly = rows[i].map(([x, y]) => new T.Vector2(x, y));
    for (const p of poly) pts.push(p.x, p.y, def.z + (i ? def.w : 0));
    for (let [a, b, c] of T.ShapeUtils.triangulateShape(poly, [])) {
      const up = poly[b].clone().sub(poly[a]).cross(poly[c].clone().sub(poly[a])) > 0;
      if (up !== !!i) [b, c] = [c, b];
      index.push(offset + a, offset + b, offset + c);
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pts, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  const flatGeo = geo.toNonIndexed();
  geo.dispose();
  return flatGeo;
}

function segments(group, vertices, color, opacity, dashed = false) {
  const geo = new T.BufferGeometry().setFromPoints(vertices);
  const style = { color, transparent: true, opacity, depthTest: false, depthWrite: false, toneMapped: false };
  const mat = dashed
    ? new T.LineDashedMaterial({ ...style, dashSize: 0.015, gapSize: 0.01 })
    : new T.LineBasicMaterial(style);
  const lines = new T.LineSegments(geo, mat);
  if (dashed) lines.computeLineDistances();
  lines.renderOrder = 10;
  group.add(lines);
}
function markers(group, points, color, scale) {
  const geometry = new T.SphereGeometry(scale, 10, 8);
  const material = new T.MeshBasicMaterial({
    color,
    toneMapped: false,
    depthTest: false,
    depthWrite: false,
    transparent: true,
  });
  for (const p of points) {
    const sphere = new T.Mesh(geometry, material);
    sphere.position.copy(p);
    sphere.userData.control = p.control;
    sphere.renderOrder = scale > 0.01 ? 12 : 13;
    group.add(sphere);
  }
}
export function overlay(group, original, cfg) {
  const lines = [],
    ghost = [],
    fixed = [],
    free = [],
    delta = [];
  for (const def of sections(cfg).slice(0, 2)) {
    const current = net(def.role, cfg.shape || flat);
    const pts = [];
    current.points.forEach(([u, d, t], index) => {
      // The displacement cage is drawn on the nominal upper skin for legibility.
      const j = Math.round((96 * Math.acos(1 - 2 * u)) / Math.PI);
      const [x, y] = def.poly[j];
      const p = new T.Vector3(x, y + 0.005, def.z + t * def.w),
        q = p.clone();
      q.y += d / 1000;
      q.control = { role: def.role, index, locked: t === 0 || t === 1 };
      pts.push(q);
      if (index % 4) lines.push(pts[index - 1], q);
      if (index >= 4) lines.push(pts[index - 4], q);
      if (t === 0 || t === 1) fixed.push(q);
      else free.push(q);
      if (Math.abs(d) > 1) delta.push(p, q);
    });
    for (const t of stations.slice(1, -1)) {
      const ring = def.poly.map(([x, y]) => new T.Vector3(x, y, def.z + def.w * t));
      ring.forEach((v, i) => ghost.push(v, ring[(i + 1) % ring.length]));
    }
    for (const [x, y] of [def.poly[0], def.poly[96]])
      ghost.push(new T.Vector3(x, y, def.z), new T.Vector3(x, y, def.z + def.w));
  }
  segments(original, ghost, 0xecf3ff, 0.5, true);
  segments(original, delta, 0xffcb70, 1);
  segments(group, lines, 0x08131e, 0.8);
  segments(group, lines, 0x60edff, 0.94);
  markers(group, free, 0x101d29, 0.014);
  markers(group, fixed, 0x101d29, 0.014);
  markers(group, free, 0x51e6ff, 0.009);
  markers(group, fixed, 0xff985b, 0.009);
}

import { readStl } from '../mesh.js';
import { detect } from '../interfaces.mjs';

export const point = (p, i) => [p[3 * i], p[3 * i + 1], p[3 * i + 2]];
export const plus = (a, b, s = 1) => a.map((v, k) => v + b[k] * s);
export const times = (a, s) => a.map((v) => v * s);
export const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
export const len = (v) => Math.hypot(...v);
export const unit = (a) => times(a, 1 / (len(a) || 1));
export const mean = (pts) =>
  times(
    pts.reduce((a, b) => plus(a, b), [0, 0, 0]),
    1 / pts.length,
  );
export const cross = ([x, y, z], [u, v, w]) => [y * w - z * v, z * u - x * w, x * v - y * u];
const key = (a, b) => (a < b ? a + ',' + b : b + ',' + a);
export async function hash(bytes) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}
export function bounds(p) {
  const lo = [Infinity, Infinity, Infinity],
    hi = lo.map((v) => -v);
  for (let i = 0; i < p.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3], p[i]);
    hi[i % 3] = Math.max(hi[i % 3], p[i]);
  }
  const size = plus(hi, lo, -1);
  return { lo, hi, size, span: Math.max(...size), center: mean([lo, hi]) };
}
function merge(parts) {
  const vertices = [],
    quads = [],
    creases = [];
  for (const p of parts) {
    const n = vertices.length;
    vertices.push(...p.vertices);
    for (const q of p.quads) quads.push(q.map((i) => i + n));
    for (const q of p.creases) creases.push(q.map((i) => i + n));
  }
  return { vertices, quads, creases };
}
// Catmull-Clark preview with sharp edges and open boundaries.
export function subdivide(cage) {
  const { vertices: v, quads: q, creases } = cage;
  const face = q.map((row) => mean(row.map((i) => v[i]))),
    edges = new Map();
  const incident = v.map(() => []),
    adj = v.map(() => []),
    sharp = new Set(creases.map((e) => key(...e)));
  q.forEach((row, i) =>
    row.forEach((a, k) => {
      const b = row[(k + 1) % 4],
        id = key(a, b);
      if (!edges.has(id)) {
        const e = { a, b, faces: [], mid: mean([v[a], v[b]]) };
        edges.set(id, e);
        adj[a].push(e);
        adj[b].push(e);
      }
      edges.get(id).faces.push(i);
      incident[a].push(face[i]);
    }),
  );
  const out = { vertices: v.slice(), quads: [], creases: [] };
  for (const [id, e] of edges) {
    e.sharp = e.faces.length !== 2 || sharp.has(id);
    e.index = out.vertices.push(e.sharp ? e.mid : mean([v[e.a], v[e.b], ...e.faces.map((i) => face[i])])) - 1;
    if (e.sharp) out.creases.push([e.a, e.index], [e.index, e.b]);
  }
  v.forEach((p, i) => {
    const list = adj[i],
      n = list.length,
      hard = list.filter((e) => e.sharp);
    if (!n || hard.length > 2) return;
    if (hard.length === 2) {
      const [a, b] = hard.map((e) => v[e.a === i ? e.b : e.a]);
      out.vertices[i] = times(plus(times(p, 6), plus(a, b)), 1 / 8);
    } else if (incident[i].length === n) {
      const f = mean(incident[i]),
        r = mean(list.map((e) => e.mid));
      out.vertices[i] = times(plus(plus(f, r, 2), p, n - 3), 1 / n);
    }
  });
  q.forEach((row, i) => {
    const center = out.vertices.push(face[i]) - 1;
    row.forEach((a, k) =>
      out.quads.push([
        a,
        edges.get(key(a, row[(k + 1) % 4])).index,
        center,
        edges.get(key(a, row[(k + 3) % 4])).index,
      ]),
    );
  });
  return out;
}
export function controls(cage, id, level = 1) {
  const face = cage.quads[id].map((i) => cage.vertices[i]);
  let cells = [face];
  for (let k = 0; k < level; k++) {
    const next = [];
    for (const q of cells) {
      const m = mean(q);
      for (let j = 0; j < 4; j++)
        next.push([q[j], mean([q[j], q[(j + 1) % 4]]), m, mean([q[j], q[(j + 3) % 4]])]);
    }
    cells = next;
  }
  return cells;
}
export function normal(q) {
  return unit(cross(plus(q[2], q[0], -1), plus(q[3], q[1], -1)));
}
// Classify edge incidence in the original indexed mesh. A signed first use
// records direction, 0 means a good pair, 2 a reversed pair, 3 a crowded edge.
export function edgeFaults({ positions, indices }) {
  const size = positions.length / 3;
  const seen = new Map();
  for (let i = 0; i < indices.length; i += 3) {
    for (let j = 0; j < 3; j++) {
      const a = indices[i + j], b = indices[i + ((j + 1) % 3)];
      const key = Math.min(a, b) * size + Math.max(a, b);
      const dir = a <= b ? 1 : -1;
      const prev = seen.get(key);
      if (prev === undefined) seen.set(key, dir);
      else if (Math.abs(prev) === 1) seen.set(key, prev === dir ? 2 : 0);
      else seen.set(key, 3);
    }
  }
  const open = [], winding = [], multiple = [];
  for (const [key, state] of seen) {
    if (!state) continue;
    const dest = state === 2 ? winding : state === 3 ? multiple : open;
    dest.push(Math.floor(key / size), key % size);
  }
  return { open, winding, multiple };
}
export function inspect(mesh) {
  const { positions: p, indices: f } = mesh,
    box = bounds(p),
    near = Array.from({ length: p.length / 3 }, () => []);
  for (let i = 0; i < f.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const a = f[i + k],
        b = f[i + ((k + 1) % 3)];
      near[a].push(b);
      near[b].push(a);
    }
  return { ...mesh, box, near };
}
export async function loadStudy(url, signal) {
  const get = async (file, json = false) => {
    const r = await fetch(url + '/' + file, { signal });
    if (!r.ok) throw Error('Missing local study file ' + file);
    return json ? r.json() : r.arrayBuffer();
  };
  const [meta, bytes, cadBytes, pieces, dist] = await Promise.all([
    get('report.json', true),
    get('source.stl'),
    get('cad.stl'),
    get('cage.json', true),
    get('distance.bin'),
  ]);
  if (meta.sourceHash !== (await hash(bytes)) || meta.audit.meshHash !== (await hash(cadBytes)))
    throw Error('Revision hashes disagree. Rebuild this study.');
  const mesh = inspect(readStl(bytes)),
    cad = readStl(cadBytes),
    cage = merge(pieces),
    distance = new Float32Array(dist);
  if (distance.length !== mesh.positions.length / 3 || cage.quads.length !== meta.quads)
    throw Error('Inconsistent cage or deviation data.');
  if (meta.badEdges) mesh.faults = edgeFaults(mesh);
  const features = detect(mesh);
  return { meta, bytes, cadBytes, mesh, cad, cage, distance, features, url };
}
export function featureMask(mesh, features) {
  const { positions: p, box } = mesh,
    m = new Uint8Array(p.length / 3);
  const eps = box.span * 0.0005;
  for (const f of features)
    if (f.on)
      for (let i = 0; i < m.length; i++) {
        const off = plus(point(p, i), f.center, -1),
          h = dot(off, f.axis);
        const r2 = dot(off, off) - h * h;
        if (
          f.type === 'plane'
            ? Math.abs(h) <= eps
            : h >= f.low - eps && h <= f.high + eps && r2 <= (f.radius + eps) ** 2
        )
          m[i] = 1;
      }
  return m;
}
export function closest(p, xyz) {
  const [x, y, z] = xyz;
  let best = Infinity,
    index = 0;
  for (let j = 0; j < p.length; j += 3) {
    const d = (p[j] - x) ** 2 + (p[j + 1] - y) ** 2 + (p[j + 2] - z) ** 2;
    if (d < best) {
      best = d;
      index = j / 3;
    }
  }
  return index;
}
// Stay on the picked connected patch. An adjacent shell must never receive a stroke.
export function flood(mesh, center, radius, callback, start = closest(mesh.positions, center)) {
  const stack = [start],
    seen = new Set(stack),
    [x, y, z] = center,
    p = mesh.positions;
  while (stack.length) {
    const i = stack.pop(),
      j = 3 * i;
    const r2 = ((p[j] - x) ** 2 + (p[j + 1] - y) ** 2 + (p[j + 2] - z) ** 2) / (radius * radius);
    if (r2 >= 1) continue;
    callback(i, r2);
    for (const n of mesh.near[i])
      if (!seen.has(n)) {
        stack.push(n);
        seen.add(n);
      }
  }
}
export function operation(cage, face, child, level, radius, mm, flow = false) {
  const q = controls(cage, face, level)[child],
    center = mean(q),
    n = normal(q);
  if (flow) n[0] = 0;
  return { face, child, level, center, delta: times(n, mm), radius, mm };
}
function meanBilinear([a, b, c, d], u, v) {
  return a.map((x, k) => (x * (1 - u) + b[k] * u) * (1 - v) + (d[k] * (1 - u) + c[k] * u) * v);
}
export function move(state, op, locks) {
  const { mesh, cage } = state,
    positions = mesh.positions.slice();
  const strength = new Float32Array(locks.length),
    local = [];
  flood(mesh, op.center, op.radius, (i, s) => {
    if (!locks[i]) {
      strength[i] = (1 - s) ** 3;
      local.push(i);
    }
  });
  // Feather into a painted boundary while keeping all locked copies exact.
  for (const i of local) {
    if (mesh.near[i].some((j) => locks[j])) strength[i] *= 0.35;
    for (let k = 0; k < 3; k++) positions[i * 3 + k] += op.delta[k] * strength[i];
  }
  // Keep coarse edges conforming. Four interior handles split only the
  // selected face into a centre and four transition quads. The locator
  // follows the chosen subcell at the requested refinement depth.
  const unitFace = {
    vertices: [
      [0, 0, 0],
      [1, 0, 0],
      [1, 1, 0],
      [0, 1, 0],
    ],
    quads: [[0, 1, 2, 3]],
  };
  const [u, v] = mean(controls(unitFace, 0, op.level)[op.child]);
  const row = cage.quads[op.face],
    start = cage.vertices.length;
  const s = Math.min(u, 1 - u),
    t = Math.min(v, 1 - v);
  const sample = (x, y) =>
    meanBilinear(
      row.map((i) => cage.vertices[i]),
      x,
      y,
    );
  const inside = [sample(s, t), sample(1 - s, t), sample(1 - s, 1 - t), sample(s, 1 - t)];
  const quads = cage.quads.slice(),
    inner = inside.map((_, i) => start + i);
  quads[op.face] = inner;
  row.forEach((a, i) => {
    const j = (i + 1) % 4;
    quads.push([a, row[j], inner[j], inner[i]]);
  });
  const vertices = cage.vertices.concat(inside).map((p) => {
    const offset = plus(p, op.center, -1),
      r = dot(offset, offset) / (op.radius * op.radius);
    if (r >= 1) return p;
    const j = closest(mesh.positions, p);
    return strength[j] > 0 ? plus(p, op.delta, (1 - r) ** 3) : p;
  });
  return {
    mesh: { ...mesh, positions },
    cage: { ...cage, vertices, quads },
    handle: start + (v < 0.5 ? (u < 0.5 ? 0 : 1) : u < 0.5 ? 3 : 2),
  };
}
export function volume(mesh, before = null) {
  const { positions: p, indices: f } = mesh;
  let v = 0;
  for (let i = 0; i < f.length; i += 3) {
    const a = 3 * f[i],
      b = 3 * f[i + 1],
      c = 3 * f[i + 2];
    const u = p[b] - p[a],
      w = p[b + 1] - p[a + 1],
      t = p[b + 2] - p[a + 2],
      x = p[c] - p[a],
      y = p[c + 1] - p[a + 1],
      z = p[c + 2] - p[a + 2];
    const nx = w * z - t * y,
      ny = t * x - u * z,
      nz = u * y - w * x;
    if (before) {
      const d = before.positions,
        U = d[b] - d[a],
        W = d[b + 1] - d[a + 1],
        T = d[b + 2] - d[a + 2],
        X = d[c] - d[a],
        Y = d[c + 1] - d[a + 1],
        Z = d[c + 2] - d[a + 2];
      const A = W * Z - T * Y,
        B = T * X - U * Z,
        C = U * Y - W * X;
      if (A * nx + B * ny + C * nz <= 0.06 * (A * A + B * B + C * C))
        throw Error('Folded or collapsed source triangle.');
    }
    v += p[a] * nx + p[a + 1] * ny + p[a + 2] * nz;
  }
  return Math.abs(v / 6);
}
export function exportStl(bytes, mesh, source) {
  const copy = bytes.slice(0),
    d = new DataView(copy),
    p = mesh.positions,
    f = mesh.indices;
  for (let i = 0; i < f.length; i += 3) {
    const off = 84 + (50 * i) / 3;
    let changed = false;
    for (let j = 0; j < 9; j++) {
      const m = 3 * f[i + Math.floor(j / 3)] + (j % 3);
      if (p[m] !== source.positions[m]) {
        d.setFloat32(off + 12 + 4 * j, p[m], true);
        changed = true;
      }
    }
    if (changed) {
      const [a, b, c] = [0, 1, 2].map((j) => point(p, f[i + j]));
      const n = unit(cross(plus(b, a, -1), plus(c, a, -1)));
      for (let j = 0; j < 3; j++) d.setFloat32(off + j * 4, n[j], true);
    }
  }
  return copy;
}
export function obj(cage) {
  return (
    [
      '# Design X3D / mm / Z up',
      ...cage.vertices.map((p) => 'v ' + p.join(' ')),
      ...cage.quads.map((q) => 'f ' + q.map((i) => i + 1).join(' ')),
    ].join('\n') + '\n'
  );
}

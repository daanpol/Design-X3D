// Work on exact STL vertex identities. Every proposed patch winds against the
// existing boundary and appends faces without replacing the input triangles.
import { ShapeUtils, Vector2 } from '../vendor/three/three.module.min.js';
import { readStl } from '../mesh.js';
import { detect } from '../interfaces.mjs';
import {
  point,
  plus,
  mean,
  cross,
  dot,
  len,
  times,
  unit,
  inspect,
  edgeFaults,
  hash,
  bounds,
} from './geometry.mjs';

const sub = (a, b) => plus(a, b, -1);
const orient = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const pairs = (ids, callback) => {
  for (let i = 0; i < ids.length; i++) callback(ids[i], ids[(i + 1) % ids.length], i);
};
const requireOK = (ok, why) => {
  if (!ok) throw Error(why);
};
export const countFaults = (f) => (f.open.length + f.winding.length + f.multiple.length) / 2;
export async function rawStudy(bytes, url) {
  requireOK(
    bytes.byteLength >= 134 && bytes.byteLength <= 25000084,
    'Use a binary STL with up to 500,000 triangles.',
  );
  const mesh = readStl(bytes);
  requireOK(
    mesh.positions.every((v) => Number.isFinite(v) && Math.abs(v) <= 1e7),
    'Invalid coordinates.',
  );
  const source = inspect(mesh);
  requireOK(source.box.span > 1e-5, 'No surface in this STL.');
  source.faults = edgeFaults(source);
  const meta = {
    mode: 'raw',
    badEdges: countFaults(source.faults),
    triangles: mesh.indices.length / 3,
    vertices: mesh.positions.length / 3,
    span: source.box.size,
    sourceHash: await hash(bytes),
    quads: 0,
    requestedQuads: 1200,
  };
  return {
    bytes,
    url,
    mesh: source,
    meta,
    cage: { vertices: [], quads: [], creases: [] },
    features: detect(source),
  };
}

// Find the triangle on the material side of every exposed edge and partition
// the undirected graph. A branch is always a single unresolved group.
function groups(mesh) {
  const { indices: f, positions: p, faults } = mesh;
  const n = p.length / 3,
    key = (a, b) => Math.min(a, b) * n + Math.max(a, b);
  const links = new Map(),
    edges = new Map();
  for (let i = 0; i < faults.open.length; i += 2) {
    const a = faults.open[i],
      b = faults.open[i + 1];
    if (!links.has(a)) links.set(a, []);
    if (!links.has(b)) links.set(b, []);
    links.get(a).push(b);
    links.get(b).push(a);
    edges.set(key(a, b), null);
  }
  for (let i = 0; i < f.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const a = f[i + k],
        b = f[i + ((k + 1) % 3)],
        k0 = key(a, b);
      if (edges.has(k0)) edges.set(k0, [b, a, f[i + ((k + 2) % 3)]]);
    }
  const done = new Set(),
    out = [];
  for (const start of links.keys()) {
    if (done.has(start)) continue;
    const queue = [start],
      segments = [],
      next = new Map();
    done.add(start);
    for (let i = 0; i < queue.length; i++) {
      const a = queue[i];
      for (const b of links.get(a)) {
        if (a <= b) {
          const [u, v, w] = edges.get(key(a, b));
          segments.push(u, v);
          next.set(u, [v, w]);
        }
        if (!done.has(b)) {
          done.add(b);
          queue.push(b);
        }
      }
    }
    const ids = [],
      outer = [],
      used = new Set();
    let j = start;
    while (next.has(j) && !used.has(j)) {
      used.add(j);
      ids.push(j);
      const [v, w] = next.get(j);
      outer.push(w);
      j = v;
    }
    const simple =
      ids.length >= 3 &&
      j === start &&
      used.size === queue.length &&
      queue.every((k) => links.get(k).length === 2);
    out.push({ ids: simple ? ids : queue, outer, segments, simple });
  }
  return out;
}

// Fit a circle or a quadratic height graph in a dimensionless local frame.
function fit(rows, targets) {
  const n = rows[0].length;
  const a = Array.from({ length: n }, () => Array(n + 1).fill(0));
  rows.forEach((v, k) => {
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) a[i][j] += v[i] * v[j];
      a[i][n] += v[i] * targets[k];
    }
  });
  for (let k = 0; k < n; k++) {
    let t = k;
    for (let i = k + 1; i < n; i++) if (Math.abs(a[i][k]) > Math.abs(a[t][k])) t = i;
    [a[t], a[k]] = [a[k], a[t]];
    const d = a[k][k];
    if (Math.abs(d) < 1e-10) return null;
    for (let j = k; j <= n; j++) a[k][j] /= d;
    for (let i = 0; i < n; i++)
      if (i !== k) {
        const m = a[i][k];
        for (let j = k; j <= n; j++) a[i][j] -= m * a[k][j];
      }
  }
  return a.map((row) => row[n]);
}

function measure(g, mesh, locks) {
  const p = mesh.positions,
    xyz = g.ids.map((i) => point(p, i)),
    c = mean(xyz);
  const span = len(bounds(xyz.flat()).size);
  Object.assign(g, { center: c, span, kind: 'review', pins: g.ids.filter((i) => locks?.[i]).length });
  const keep = (kind, why) => Object.assign(g, { kind, why });
  if (!g.simple || !span)
    return keep(
      'complex',
      'This boundary branches or has inconsistent direction. Separate its edges by hand.',
    );
  let area = [0, 0, 0],
    perimeter = 0;
  pairs(xyz, (a, b) => {
    area = plus(area, cross(sub(a, c), sub(b, c)));
    perimeter += len(sub(a, b));
  });
  const normal = unit(area),
    u = unit(cross(normal, Math.abs(normal[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0])),
    v = cross(normal, u);
  const local = (pt) => [u, v, normal].map((axis) => dot(sub(pt, c), axis) / span);
  const world = ([x, y, z]) => plus(plus(plus(c, u, x * span), v, y * span), normal, z * span);
  const ring = xyz.map(local);
  let outside = 0;
  pairs(ring, (a, b, i) => {
    if (orient(a, b, local(point(p, g.outer[i]))) > 1e-9) outside++;
  });
  const radiusFit = fit(
    ring.map(([x, y]) => [2 * x, 2 * y, 1]),
    ring.map(([x, y]) => x * x + y * y),
  );
  let radial = Infinity;
  if (radiusFit) {
    const [x, y] = radiusFit;
    const radii = ring.map((q) => Math.hypot(q[0] - x, q[1] - y)),
      r = radii.reduce((s, t) => s + t, 0) / radii.length;
    radial = Math.sqrt(radii.reduce((s, t) => s + (t - r) ** 2, 0) / radii.length) / r;
    g.diameter = 2 * r * span;
  }
  const compact = (2 * Math.PI * len(area)) / (perimeter * perimeter);
  const depth = ring.reduce((s, q) => Math.max(s, Math.abs(q[2])), 0);
  Object.assign(g, { perimeter, area: len(area) / 2, normal, ring, local, world });
  if (g.pins)
    return keep(
      'locked',
      'This boundary touches a pinned interface or a hand edit. Its opening is protected.',
    );
  if (span > mesh.box.span * 0.35 || outside > ring.length * 0.7)
    return keep('rim', 'A large perimeter or material on the inside suggests a panel edge. Keep it open.');
  if (ring.length >= 8 && radial < 0.045 && compact > 0.86 && depth < 0.035)
    return keep('round', 'The rim fits a circle. It may be a mounting hole or a port.');
  if (g.ids.length > 384 || compact < 0.035 || outside || depth > 0.12)
    return keep('complex', 'The opening is too folded, narrow or complex for a reliable local patch.');
  if (mesh.faults.winding.length || mesh.faults.multiple.length)
    return keep('complex', 'Resolve winding or non-manifold faults before adding material.');
  // A regular four-sided cut is also plausibly intentional.
  let corners = 0;
  pairs(ring, (a, b, i) => {
    const d = ring[(i + ring.length - 1) % ring.length];
    if (dot(unit(sub(b, a)), unit(sub(a, d))) < 0.34) corners++;
  });
  if (corners === 4 && compact > 0.45 && depth < 0.035 && ring.length >= 4)
    return keep('review', 'Four sharp corners suggest a deliberate cut. Check the original before patching.');
  if (span < mesh.box.span * 0.16 && depth < 0.075 && compact > 0.16 && radial >= 0.045)
    return keep(
      'gap',
      'An irregular, locally shallow gap. Compare the proposed surface with its neighbours.',
    );
  return keep(
    'review',
    'The boundary is simple but its purpose is uncertain. Check the original before patching.',
  );
}

const labels = {
  gap: 'Likely gap',
  review: 'Uncertain',
  round: 'Round opening',
  locked: 'Pinned interface',
  rim: 'Panel edge',
  complex: 'Manual review',
};
export function openings(mesh, locks) {
  const list = groups(mesh).map((g) => measure(g, mesh, locks));
  for (const g of list) {
    if (g.kind === 'round') {
      const similar = list.filter((h) => h.kind === 'round' && Math.abs(h.diameter / g.diameter - 1) < 0.04);
      if (similar.length > 1)
        g.why = similar.length + ' rims share this diameter. Preserve as possible mounting holes.';
    }
    g.label = labels[g.kind];
  }
  const order = Object.keys(labels);
  list.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || b.span - a.span);
  list.forEach((g, i) => (g.id = i + 1));
  return list;
}

// Preserve each boundary segment, even on a straight run. Improve internal
// diagonals and bisect only interior edges. New points follow a local fit.
function triangulate(g, mesh, short) {
  const ring = g.ring,
    n = ring.length,
    xy = ring.map((q) => q.slice());
  const error = 'The projected rim overlaps or collapses. Review manually.';
  for (let i = 0; i < n; i++)
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const a = ring[i],
        b = ring[(i + 1) % n],
        c = ring[j],
        d = ring[(j + 1) % n];
      const overlaps = [0, 1].every(
        (k) => Math.min(a[k], b[k]) <= Math.max(c[k], d[k]) && Math.min(c[k], d[k]) <= Math.max(a[k], b[k]),
      );
      requireOK(
        !overlaps || orient(a, b, c) * orient(a, b, d) > 0 || orient(c, d, a) * orient(c, d, b) > 0,
        error,
      );
    }
  const faces = ShapeUtils.triangulateShape(
    ring.map((q) => new Vector2(q[0], q[1])),
    [],
  );
  requireOK(faces.length === n - 2, error);
  const orientFace = ([a, b, c]) => orient(xy[a], xy[b], xy[c]);
  const size = (a, b) => Math.hypot(xy[a][0] - xy[b][0], xy[a][1] - xy[b][1]);
  const pitch = Math.max(1 / 14, (1.7 * g.perimeter) / (g.span * n));
  function adjacent() {
    // Record opposite corners for each pair of touching triangles.
    const side = new Map(),
      edges = [];
    faces.forEach((f, i) =>
      pairs(f, (a, b, k) => {
        const c = f[(k + 2) % 3],
          opp = side.get(b * 4096 + a);
        if (opp) edges.push({ a, b, c, i, d: opp.c, j: opp.i });
        else side.set(a * 4096 + b, { i, c });
      }),
    );
    return edges;
  }
  for (let it = 0; it < 32; it++) {
    const touched = new Set();
    const edges = adjacent().sort((e, f) => size(f.a, f.b) - size(e.a, e.b));
    for (const { a, b, c, d, i, j } of edges) {
      if (touched.has(i) || touched.has(j)) continue;
      const one = [c, d, b],
        two = [d, c, a];
      const quality = ([l, m, o]) =>
        orient(xy[l], xy[m], xy[o]) / (size(l, m) ** 2 + size(m, o) ** 2 + size(o, l) ** 2);
      const old = Math.min(quality(faces[i]), quality(faces[j]));
      if (
        (short ? size(c, d) < size(a, b) * 0.999 : Math.min(quality(one), quality(two)) > old + 1e-8) &&
        orientFace(one) > 1e-8 &&
        orientFace(two) > 1e-8
      ) {
        faces[i] = one;
        faces[j] = two;
      } else if (size(a, b) > pitch) {
        const m = xy.push(mean([xy[a], xy[b]])) - 1;
        faces[i] = [a, m, c];
        faces[j] = [b, m, d];
        faces.push([m, b, c], [m, a, d]);
        requireOK(xy.length < 900, 'Too many samples for this patch.');
      } else continue;
      touched.add(i);
      touched.add(j);
    }
    if (!touched.size) break;
  }
  const incidence = new Map();
  for (const f of faces) {
    requireOK(orientFace(f) > 1e-9, error);
    pairs(f, (a, b) => {
      if (a < n && b < n && (a + 1) % n !== b)
        requireOK(!mesh.near[g.ids[a]].includes(g.ids[b]), 'An existing edge crosses this patch.');
      const key = a * 4096 + b;
      requireOK(!incidence.has(key), error);
      incidence.set(key, 1);
    });
  }
  for (let i = 0; i < n; i++) requireOK(incidence.has(i * 4096 + ((i + 1) % n)), error);
  for (const k of incidence.keys()) {
    const a = Math.floor(k / 4096),
      b = k % 4096;
    if (a >= n || b !== (a + 1) % n) requireOK(incidence.has(b * 4096 + a), error);
  }
  return { xy, faces };
}

function heights(g, mesh, xy) {
  const n = g.ids.length;
  const nearby = new Set(g.ids);
  for (const id of g.ids) for (const j of mesh.near[id]) nearby.add(j);
  const pts = Array.from(nearby, (i) => g.local(point(mesh.positions, i)));
  const base = ([x, y]) => [1, x, y, x * x, x * y, y * y];
  const coeff = fit(
    pts.map(base),
    pts.map((q) => q[2]),
  );
  const predict = (q) => (coeff ? dot(base(q), coeff) : 0);
  const residual = g.ring.map((q) => q[2] - predict(q));
  const rms = Math.sqrt(pts.reduce((a, q) => a + (predict(q) - q[2]) ** 2, 0) / pts.length);
  requireOK(rms < 0.065, 'High curvature or a sharp crease meets this opening.');
  return xy.map((q, i) => {
    if (i < n) return point(mesh.positions, g.ids[i]);
    let bias = 0,
      sum = 0;
    for (let j = 0; j < n; j++) {
      const r = g.ring[j],
        w = 1 / Math.max(1e-12, (q[0] - r[0]) ** 2 + (q[1] - r[1]) ** 2);
      bias += w * residual[j];
      sum += w;
    }
    const z = predict(q) + bias / sum;
    requireOK(Math.abs(z) < 0.15, 'Extrapolation across this opening is unreliable.');
    return g.world([q[0], q[1], z]).map(Math.fround);
  });
}

// Clip a nearby triangle to the patch triangle's projected footprint. The
// height difference must not cross zero except at a shared rim vertex/edge.
function crosses(tri, patch) {
  let poly = tri;
  const eps = 1e-9;
  for (let k = 0; k < 3; k++) {
    const a = patch[k],
      b = patch[(k + 1) % 3],
      cut = [];
    pairs(poly, (p, q) => {
      const h = orient(a, b, p),
        t = orient(a, b, q);
      if (h >= -eps) cut.push(p);
      if ((h < -eps && t > eps) || (t < -eps && h > eps)) cut.push(plus(p, sub(q, p), h / (h - t)));
    });
    if (!cut.length) return false;
    poly = cut;
  }
  const [a, b, c] = patch,
    n = unit(cross(sub(b, a), sub(c, a)));
  let pos = false,
    neg = false;
  for (const p of poly) {
    const d = dot(n, sub(p, a));
    if (Math.abs(d) < 1e-8) {
      if (!patch.some((v) => len(sub(p, v)) < 1e-7 && tri.some((t) => len(sub(t, v)) < 1e-7))) return true;
    } else if (d > 0) pos = true;
    else neg = true;
  }
  return pos && neg;
}
function collisionCheck(g, vertices, faces, mesh) {
  const local = vertices.map(g.local),
    triangles = faces.map((f) => f.map((k) => local[k]));
  const r = bounds(vertices.flat()),
    { positions: p, indices: f } = mesh;
  for (let i = 0; i < f.length; i += 3) {
    const a = 3 * f[i],
      b = 3 * f[i + 1],
      c = 3 * f[i + 2];
    let near = true;
    for (let k = 0; k < 3; k++)
      if (
        Math.max(p[a + k], p[b + k], p[c + k]) < r.lo[k] ||
        Math.min(p[a + k], p[b + k], p[c + k]) > r.hi[k]
      ) {
        near = false;
        break;
      }
    if (!near) continue;
    const tri = [a, b, c].map((k) => g.local(point(p, k / 3)));
    for (const t of triangles)
      requireOK(!crosses(tri, t), 'Another surface touches or crosses the proposed patch.');
  }
}
export function propose(g, mesh) {
  requireOK(['gap', 'review'].includes(g.kind), 'This opening is protected or too complex.');
  // A different internal diagonal can remove a sliver on a curved boundary.
  try {
    return build(g, mesh, false);
  } catch (e) {
    if (!e.message.includes('folds too steeply')) throw e;
    return build(g, mesh, true);
  }
}
function build(g, mesh, short) {
  const { xy, faces } = triangulate(g, mesh, short);
  const vertices = heights(g, mesh, xy);
  let minCos = 1;
  for (const row of faces) {
    const [a, b, c] = row.map((j) => vertices[j]);
    minCos = Math.min(minCos, dot(g.normal, unit(cross(sub(b, a), sub(c, a)))));
  }
  requireOK(minCos > 0.54, 'A patch face folds too steeply relative to the rim.');
  collisionCheck(g, vertices, faces, mesh);
  return { vertices, faces };
}

export function asMesh(patch) {
  return { positions: new Float32Array(patch.vertices.flat()), indices: new Uint32Array(patch.faces.flat()) };
}
export function append(bytes, mesh, selected) {
  const total = selected.reduce((sum, g) => sum + g.patch.faces.length, 0);
  requireOK(total + mesh.indices.length / 3 <= 500000, 'The repaired mesh would exceed 500,000 triangles.');
  const output = new ArrayBuffer(bytes.byteLength + 50 * total),
    d = new DataView(output);
  new Uint8Array(output).set(new Uint8Array(bytes));
  d.setUint32(80, d.getUint32(80, true) + total, true);
  let offset = bytes.byteLength;
  const closed = new Set();
  for (const [i, g] of selected.entries()) {
    requireOK(g.patch && !closed.has(g.id), 'Duplicate or unchecked patch.');
    closed.add(g.id);
    const { vertices, faces } = g.patch;
    for (let j = 0; j < i; j++) collisionCheck(g, vertices, faces, asMesh(selected[j].patch));
    for (const row of faces) {
      const [a, b, c] = row.map((k) => vertices[k]);
      const normal = unit(cross(sub(b, a), sub(c, a)));
      [...normal, ...a, ...b, ...c].forEach((value, k) => d.setFloat32(offset + 4 * k, value, true));
      offset += 50;
    }
  }
  const out = readStl(output),
    faults = edgeFaults(out);
  const expected = mesh.faults.open.length - selected.reduce((s, g) => s + g.segments.length, 0);
  requireOK(
    !faults.winding.length && !faults.multiple.length && faults.open.length === expected,
    'Edge verification failed. Export cancelled.',
  );
  requireOK(
    mesh.positions.every((v, i) => out.positions[i] === v),
    'The original vertex ordering changed. Export cancelled.',
  );
  return { bytes: output, remaining: expected / 2, added: total, triangles: out.indices.length / 3 };
}

// Directed vertex and edge midpoint distances on actual open boundaries.
// A near-zero nearest *surface* distance alone cannot detect a sealed port.
function rimDistance(src, from, dst, to) {
  if (!from.length) return 0;
  if (!to.length || from.length * to.length > 100000000) return null;
  let max = 0;
  for (let i = 0; i < from.length; i += 2) {
    const u = point(src, from[i]),
      v = point(src, from[i + 1]);
    for (const [x, y, z] of [u, v, mean([u, v])]) {
      let m = Infinity;
      for (let j = 0; j < to.length; j += 2) {
        const a = 3 * to[j],
          b = 3 * to[j + 1];
        const ex = dst[b] - dst[a],
          ey = dst[b + 1] - dst[a + 1],
          ez = dst[b + 2] - dst[a + 2];
        const dx = x - dst[a],
          dy = y - dst[a + 1],
          dz = z - dst[a + 2];
        const t = Math.max(
          0,
          Math.min(1, (dx * ex + dy * ey + dz * ez) / (ex * ex + ey * ey + ez * ez || 1)),
        );
        m = Math.min(m, (dx - t * ex) ** 2 + (dy - t * ey) ** 2 + (dz - t * ez) ** 2);
      }
      max = Math.max(max, m);
    }
  }
  return Math.sqrt(max);
}
function rimCounts(edges) {
  const graph = new Map();
  for (let i = 0; i < edges.length; i++) {
    const id = edges[i];
    if (!graph.has(id)) graph.set(id, []);
    graph.get(id).push(edges[i ^ 1]);
  }
  let count = 0,
    branches = 0;
  for (const start of graph.keys()) {
    count++;
    const stack = [start];
    while (stack.length) {
      const k = stack.pop(),
        next = graph.get(k);
      if (!next) continue;
      if (next.length !== 2) branches++;
      graph.delete(k);
      for (const x of next) stack.push(x);
    }
  }
  return { count, branches };
}
export function checkFit(model, locks, limit) {
  const { mesh, cad, meta, distance } = model;
  const src = mesh.faults || edgeFaults(mesh),
    dst = edgeFaults(cad);
  let max = 0;
  for (let i = 0; i < locks.length; i++) if (locks[i]) max = Math.max(max, distance[i]);
  const a = rimCounts(src.open),
    b = rimCounts(dst.open);
  const toCad = rimDistance(mesh.positions, src.open, cad.positions, dst.open);
  const toMesh = rimDistance(cad.positions, dst.open, mesh.positions, src.open);
  const reasons = [];
  if (
    !meta.audit.valid ||
    dst.winding.length ||
    dst.multiple.length ||
    src.winding.length ||
    src.multiple.length
  )
    reasons.push('Invalid CAD or inconsistent edges.');
  if (meta.mode === 'multi' && (!meta.audit.regions?.passed || meta.status === 'review'))
    reasons.push('The stitched faces failed the continuity or closure check.');
  if (a.count !== b.count || a.branches !== b.branches) reasons.push('The boundary topology changed.');
  if (!src.open.length && (meta.status !== 'solid' || meta.audit.badEdges))
    reasons.push('Expected one valid closed solid.');
  if (src.open.length && meta.audit.solids) reasons.push('Expected an open shell.');
  if (!(max <= limit)) reasons.push('Protected points moved beyond tolerance.');
  if (toCad === null || toMesh === null) reasons.push('Missing boundary or comparison too large.');
  else if (Math.max(toCad, toMesh) > limit) reasons.push('Rim drift exceeds tolerance.');
  if (!(Math.max(meta.audit.forward.maximum, meta.audit.reverse.maximum) <= limit))
    reasons.push('Surface drift exceeds tolerance.');
  return {
    pass: !reasons.length,
    limit,
    max,
    toCad,
    toMesh,
    source: a,
    step: b,
    reasons,
    points: locks.reduce((a, b) => a + b, 0),
  };
}

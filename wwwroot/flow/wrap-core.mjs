// Air flows along X. Each control ring transforms its local Y/Z plane.
// Cubic weights along X are clamped at both ends. Triangle storage stays in
// input order so the exact STL, face selection and CFD mask share vertices.
export const rings = 9,
  sides = 16;
export const stations = [0, 1 / 18, 1 / 6, 2 / 6, 0.5, 4 / 6, 5 / 6, 17 / 18, 1];
const seq = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
export const neutral = () => seq(rings, () => [0, 0, 0]);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const knot = (i) => clamp((i - 3) / (rings - 3), 0, 1);
function basis(u) {
  const i = 3 + clamp(Math.floor(u * (rings - 3)), 0, rings - 4);
  const w = [1, 0, 0, 0];
  for (let d = 1; d <= 3; d++) {
    let carry = 0;
    for (let k = 0; k < d; k++) {
      const a = knot(i + 1 + k - d),
        b = knot(i + 1 + k),
        r = w[k] / (b - a);
      w[k] = carry + (b - u) * r;
      carry = (u - a) * r;
    }
    w[d] = carry;
  }
  return [i - 3, ...w];
}
export function volume(p) {
  let sum = 0;
  for (let j = 0; j < p.length; j += 9) {
    sum +=
      p[j] * (p[j + 4] * p[j + 8] - p[j + 5] * p[j + 7]) +
      p[j + 1] * (p[j + 5] * p[j + 6] - p[j + 3] * p[j + 8]) +
      p[j + 2] * (p[j + 3] * p[j + 7] - p[j + 4] * p[j + 6]);
  }
  return Math.abs(sum / 6);
}
const normals = seq(sides, (k) => [Math.cos((2 * Math.PI * k) / sides), Math.sin((2 * Math.PI * k) / sides)]);
// Bound each slab by supporting planes. Both ends contain all points in
// the slab, including crossings where no input vertex lies in that slab.
function envelope(points, indices, lo, size) {
  const xs = stations.map((t) => lo[0] + size[0] * t);
  const limits = seq(rings, () => Array(sides).fill(-Infinity));
  function include(i, y, z) {
    const h = limits[i];
    for (let k = 0; k < sides; k++) h[k] = Math.max(h[k], normals[k][0] * y + normals[k][1] * z);
  }
  function slab(i, y, z) {
    include(i, y, z);
    include(i + 1, y, z);
  }
  for (let i = 0; i < points.length; i += 3) {
    let j = 0;
    while (j < rings - 2 && points[i] > xs[j + 1]) j++;
    slab(j, points[i + 1], points[i + 2]);
  }
  for (let i = 0; i < indices.length; i++) {
    const a = 3 * indices[i],
      b = 3 * indices[i % 3 === 2 ? i - 2 : i + 1];
    if (points[a] >= points[b]) continue;
    for (let j = 1; j < rings - 1; j++) {
      if (points[a] > xs[j] || points[b] < xs[j]) continue;
      const t = (xs[j] - points[a]) / (points[b] - points[a]);
      const y = points[a + 1] + t * (points[b + 1] - points[a + 1]),
        z = points[a + 2] + t * (points[b + 2] - points[a + 2]);
      slab(j - 1, y, z);
      slab(j, y, z);
    }
  }
  const margin = Math.max(...size) * 0.011;
  return limits.map((h, i) => {
    if (!Number.isFinite(h[0])) {
      // Empty gap between disconnected shells.
      const before = limits
        .slice(0, i)
        .reverse()
        .find((a) => Number.isFinite(a[0]));
      const after = limits.slice(i + 1).find((a) => Number.isFinite(a[0]));
      h = h.map((_, k) => Math.max(before?.[k] ?? -Infinity, after?.[k] ?? -Infinity));
    }
    const centre = [(h[0] - h[8]) / 2, (h[4] - h[12]) / 2];
    return {
      centre,
      points: h.map((a, k) => {
        const l = (k + 1) % sides,
          [y, z] = normals[k],
          [v, w] = normals[l],
          d = y * w - z * v;
        return [
          xs[i] + (i === 0 ? -margin : i === rings - 1 ? margin : 0),
          ((a + margin) * w - (h[l] + margin) * z) / d,
          ((h[l] + margin) * y - (a + margin) * v) / d,
        ];
      }),
    };
  });
}
export function fit(tris) {
  const indices = new Uint32Array(tris.length / 3),
    points = [],
    lookup = new Map();
  const lo = [Infinity, Infinity, Infinity],
    hi = lo.map((x) => -x);
  // Weld exact copies only. Never merge intentionally narrow gaps.
  for (let i = 0; i < tris.length; i += 3) {
    const key = tris[i] + '/' + tris[i + 1] + '/' + tris[i + 2];
    if (!lookup.has(key)) {
      lookup.set(key, points.length / 3);
      for (let k = 0; k < 3; k++) {
        const v = tris[i + k];
        points.push(v);
        lo[k] = Math.min(lo[k], v);
        hi[k] = Math.max(hi[k], v);
      }
    }
    indices[i / 3] = lookup.get(key);
  }
  const n = points.length / 3;
  lookup.clear();
  const size = hi.map((v, k) => v - lo[k]);
  if (size.some((x) => x <= 0)) throw Error('Use a closed, three-dimensional STL.');
  const edges = new Map(),
    counts = new Uint32Array(n + 1);
  for (let i = 0; i < indices.length; i++) {
    const a = indices[i],
      b = indices[i % 3 === 2 ? i - 2 : i + 1],
      key = Math.min(a, b) * n + Math.max(a, b);
    const v = edges.get(key) || 0,
      dir = a < b ? 1 : -1;
    if (a === b || v === 2 || v === dir)
      throw Error('Degenerate, non-manifold or inconsistently wound STL. Repair the source mesh.');
    edges.set(key, v ? 2 : dir);
    counts[a + 1]++;
  }
  for (const v of edges.values())
    if (v !== 2) throw Error('Open boundary. Use a closed solid for cage search.');
  edges.clear();
  for (let i = 1; i <= n; i++) counts[i] += counts[i - 1];
  const cur = counts.slice(),
    adj = new Uint32Array(indices.length);
  for (let j = 0; j < indices.length; j++) adj[cur[indices[j]]++] = indices[j % 3 === 2 ? j - 2 : j + 1];
  // Reuse the now redundant offsets to find a displayed copy during picking.
  for (let i = 0; i < indices.length; i++) cur[indices[i]] = i;
  const net = envelope(points, indices, lo, size);
  const weights = new Float32Array(n * 5);
  for (let i = 0; i < n; i++) weights.set(basis((points[3 * i] - lo[0]) / size[0]), 5 * i);
  const vol = volume(tris);
  if (!(vol > 1e-10)) throw Error('The enclosed volume is too small to optimise.');
  return {
    indices,
    points: new Float32Array(points),
    triangles: tris,
    lo,
    size,
    n,
    net,
    adj,
    counts,
    weights,
    vol,
    corners: cur,
  };
}
// Connected surface brush. A hit always covers the entire picked triangle,
// and grows only along its shell. All copies of each vertex share a lock.
export function stroke(body, mask, face, centre, radius, value, displayed = body.triangles) {
  const { indices, corners, adj, counts } = body,
    stack = [],
    visited = new Set();
  for (let j = 0; j < 3; j++) {
    const v = indices[3 * face + j];
    stack.push(v);
    visited.add(v);
  }
  let changed = false;
  while (stack.length) {
    const v = stack.pop();
    if (mask[v] !== value) {
      changed = true;
      mask[v] = value;
    }
    for (let j = counts[v]; j < counts[v + 1]; j++) {
      const u = adj[j];
      if (visited.has(u)) continue;
      visited.add(u);
      const j3 = 3 * corners[u];
      if (
        (displayed[j3] - centre[0]) ** 2 +
          (displayed[j3 + 1] - centre[1]) ** 2 +
          (displayed[j3 + 2] - centre[2]) ** 2 <=
        radius ** 2
      )
        stack.push(u);
    }
  }
  return changed;
}
// Smooth attenuation over neighbouring edges. Pins have zero displacement.
export function freedom(body, mask) {
  const { n, adj, counts } = body;
  let a = Float32Array.from(mask, (v) => 1 - v),
    b = new Float32Array(n);
  if (mask.includes(1))
    for (let k = 0; k < 12; k++) {
      for (let i = 0; i < n; i++) {
        if (mask[i]) {
          b[i] = 0;
          continue;
        }
        let s = 0;
        for (let j = counts[i]; j < counts[i + 1]; j++) s += a[adj[j]];
        b[i] = 0.4 * a[i] + (0.6 * s) / (counts[i + 1] - counts[i]);
      }
      [a, b] = [b, a];
    }
  return a;
}
export function deform(body, params, free) {
  const { n, indices, points, weights, net, size } = body;
  const vertices = points.slice(),
    tris = new Float32Array(indices.length * 3);
  for (let i = 0; i < n; i++) {
    if (!free[i]) continue;
    const off = 5 * i,
      j = weights[off],
      p = 3 * i;
    let dy = 0,
      dz = 0;
    for (let k = 0; k < 4; k++) {
      const t = weights[off + 1 + k],
        r = j + k,
        [w, h, rise] = params[r],
        c = net[r].centre;
      dy += t * ((points[p + 1] - c[0]) * h + size[1] * rise);
      dz += t * (points[p + 2] - c[1]) * w;
    }
    vertices[p + 1] += (dy * free[i]) / 100;
    vertices[p + 2] += (dz * free[i]) / 100;
  }
  for (let j = 0; j < indices.length; j++) {
    const i = 3 * indices[j];
    tris[3 * j] = vertices[i];
    tris[3 * j + 1] = vertices[i + 1];
    tris[3 * j + 2] = vertices[i + 2];
  }
  return tris;
}
export function controlPoint(body, params, i, p) {
  const [x, y, z] = p,
    [w, h, rise] = params[i],
    [a, b] = body.net[i].centre;
  return [x, y + ((y - a) * h + body.size[1] * rise) / 100, z + ((z - b) * w) / 100];
}
function normal(p, j) {
  const x = p[j + 3] - p[j],
    y = p[j + 4] - p[j + 1],
    z = p[j + 5] - p[j + 2];
  const a = p[j + 6] - p[j],
    b = p[j + 7] - p[j + 1],
    c = p[j + 8] - p[j + 2];
  return [y * c - z * b, z * a - x * c, x * b - y * a];
}
export function check(body, tris) {
  const ratio = volume(tris) / body.vol;
  for (let j = 0; j < tris.length; j += 9) {
    const [a, b, c] = normal(body.triangles, j),
      [x, y, z] = normal(tris, j);
    if (a * x + b * y + c * z <= 0.08 * (a * a + b * b + c * c))
      return { ratio, error: 'Folded or collapsed triangle' };
    for (let k = j; k < j + 9; k += 3)
      if (Math.abs(tris[k + 1]) > 0.72 || Math.abs(tris[k + 2]) > 1.3)
        return { ratio, error: 'Outside usable tunnel' };
  }
  return { ratio };
}
// Keep the source translation, orientation, header and attributes. An unchanged
// triangle (including any fully painted face) is copied byte for byte.
export function exportMesh(source, tris) {
  const bytes = source.original.slice(0),
    d = new DataView(bytes);
  for (let j = 0; j < tris.length; j += 9) {
    const offset = 84 + (50 * j) / 9;
    let changed = false;
    for (let v = j; v < j + 9; v += 3)
      for (let k = 1; k <= 2; k++) {
        const delta = tris[v + k] - source.tris[v + k];
        if (!delta) continue;
        const a = offset + 12 + (v - j + 3 - k) * 4;
        d.setFloat32(a, d.getFloat32(a, true) + ((k === 1 ? 1 : -1) * 1000 * delta) / source.scale, true);
        changed = true;
      }
    if (changed) {
      const [x, y, z] = normal(tris, j),
        len = Math.hypot(x, y, z);
      for (const [k, v] of [x, -z, y].entries()) d.setFloat32(offset + 4 * k, v / len, true);
    }
  }
  return bytes;
}

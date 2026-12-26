// Mesh segmentation works in the input triangle order. A shared vertex alone
// never gives the brush, or the region grower, permission to cross a seam.
import { cross, dot, len, plus, point, unit, exportStl, hash, edgeFaults } from './geometry.mjs';

export const palette = ['#657689', '#31d7ce', '#a094ff', '#ff9d51', '#ec729d'];
export const letter = (id) => ' ABCD'[id];
const next = (i) => (i % 3 === 2 ? i - 2 : i + 1);
const face = (i) => Math.floor(i / 3);
const square = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
const cosine = (angle) => (angle === 90 ? 0 : Math.cos((angle * Math.PI) / 180));
function check(ok, msg) {
  if (!ok) throw Error(msg);
}

export function topology(mesh) {
  const { indices: f, positions: p } = mesh;
  const n = p.length / 3,
    count = f.length / 3;
  const key = (a, b) => Math.min(a, b) * n + Math.max(a, b);
  const pair = new Int32Array(f.length).fill(-1);
  const edges = new Map(),
    normal = new Float64Array(f.length);
  const center = new Float64Array(f.length),
    area = new Float64Array(count);
  const bend = new Float32Array(f.length).fill(-2);
  for (let i = 0; i < f.length; i += 3) {
    const a = point(p, f[i]),
      b = point(p, f[i + 1]),
      c = point(p, f[i + 2]);
    const v = cross(plus(b, a, -1), plus(c, a, -1));
    area[i / 3] = len(v) / 2;
    normal.set(unit(v), i);
    for (let k = 0; k < 3; k++) {
      center[i + k] = (a[k] + b[k] + c[k]) / 3;
      const j = i + k,
        code = key(f[j], f[next(j)]),
        prev = edges.get(code);
      if (prev === undefined) edges.set(code, j);
      else if (prev >= 0) {
        if (pair[prev] >= 0 || f[j] === f[prev]) {
          // A third use also invalidates the first pair.
          if (pair[prev] >= 0) pair[pair[prev]] = -1;
          pair[prev] = -1;
          edges.set(code, -1);
        } else {
          pair[j] = prev;
          pair[prev] = j;
        }
      }
    }
  }
  for (let j = 0; j < f.length; j++) {
    const k = pair[j];
    if (k < j) continue;
    if (area[face(j)] && area[face(k)])
      bend[j] = bend[k] = Math.min(1, dot(point(normal, face(j)), point(normal, face(k))));
  }
  function barriers(cuts) {
    const mask = new Uint8Array(f.length);
    for (const code of cuts) {
      const j = edges.get(code);
      check(j >= 0 && pair[j] >= 0, 'Choose an interior edge with two consistently wound triangles.');
      mask[j] = mask[pair[j]] = 1;
    }
    return mask;
  }
  return { mesh, count, pair, bend, center, area, edges, key, barriers };
}

// Dijkstra for the competing paint marks, A* for a user-drawn edge path.
class Queue {
  data = [];
  push(i, priority) {
    const a = this.data;
    let j = a.length;
    while (j > 0) {
      const parent = (j - 1) >> 1;
      if (a[parent][1] <= priority) break;
      a[j] = a[parent];
      j = parent;
    }
    a[j] = [i, priority];
  }
  pop() {
    const a = this.data,
      best = a[0][0],
      tail = a.pop();
    if (a.length) {
      let j = 0;
      while (2 * j + 1 < a.length) {
        let k = 2 * j + 1;
        if (k + 1 < a.length && a[k + 1][1] < a[k][1]) k++;
        if (a[k][1] >= tail[1]) break;
        a[j] = a[k];
        j = k;
      }
      a[j] = tail;
    }
    return best;
  }
}

export function pathBetween(g, from, to) {
  const {
    mesh: { positions: p, near },
    pair,
    edges,
    key,
  } = g;
  check(from !== to, 'Pick a different end vertex.');
  const q = new Queue(),
    cost = new Float64Array(near.length).fill(Infinity);
  const prev = new Int32Array(near.length).fill(-1),
    done = new Uint8Array(near.length);
  const target = point(p, to);
  cost[from] = 0;
  q.push(from, 0);
  while (q.data.length) {
    const i = q.pop();
    if (done[i]) continue;
    if (i === to) {
      const path = [];
      for (let j = to; j !== from; j = prev[j]) path.push(key(j, prev[j]));
      return path.reverse();
    }
    done[i] = 1;
    const a = point(p, i);
    for (const k of near[i]) {
      const e = edges.get(key(i, k));
      if (done[k] || !(pair[e] >= 0)) continue;
      const b = point(p, k),
        d = cost[i] + Math.sqrt(square(a, b));
      if (d < cost[k]) {
        cost[k] = d;
        prev[k] = i;
        q.push(k, d + Math.sqrt(square(b, target)));
      }
    }
  }
  throw Error('There is no continuous interior edge path between those vertices.');
}

export function anchor(g, triangle, hit, radius) {
  const {
    mesh: { indices: f, positions: p },
    pair,
  } = g;
  let best = -1,
    d = Infinity;
  // Snap a near miss to an open rim so a cut can run right to the edge.
  const seen = new Set([triangle]);
  for (const i of seen) {
    for (let j = i * 3; j < i * 3 + 3; j++) {
      if (pair[j] < 0) {
        for (const v of [f[j], f[next(j)]]) {
          const r = square(point(p, v), hit);
          if (r <= radius ** 2 && r < d) {
            d = r;
            best = v;
          }
        }
      } else {
        const k = face(pair[j]);
        if (!seen.has(k) && square(point(g.center, k), hit) <= radius ** 2) seen.add(k);
      }
    }
  }
  if (best < 0)
    for (let j = 3 * triangle; j < 3 * triangle + 3; j++) {
      const r = square(point(p, f[j]), hit);
      if (r < d) {
        best = f[j];
        d = r;
      }
    }
  return best;
}

export function paint(g, mask, angle, seeds, id, triangle, hit, radius) {
  const threshold = cosine(angle),
    seen = new Set([triangle]);
  let changed = false;
  for (const i of seen) {
    if (id && seeds[i] && seeds[i] !== id) continue;
    if (seeds[i] !== id) {
      seeds[i] = id;
      changed = true;
    }
    for (let j = 3 * i; j < 3 * i + 3; j++) {
      if (mask[j] || g.bend[j] < threshold) continue;
      const k = face(g.pair[j]);
      if (!seen.has(k) && square(point(g.center, k), hit) <= radius ** 2) seen.add(k);
    }
  }
  return changed;
}

export function grow(g, mask, angle, seeds) {
  const labels = seeds.slice(),
    dist = new Float64Array(g.count).fill(Infinity);
  const q = new Queue(),
    done = new Uint8Array(g.count);
  const threshold = cosine(angle);
  for (let i = 0; i < g.count; i++)
    if (labels[i]) {
      dist[i] = 0;
      q.push(i, 0);
    }
  while (q.data.length) {
    const i = q.pop();
    if (done[i]) continue;
    done[i] = 1;
    for (let j = i * 3; j < i * 3 + 3; j++) {
      if (mask[j] || g.bend[j] < threshold) continue;
      const k = face(g.pair[j]);
      if (done[k] || seeds[k]) continue;
      // Penalise crossing a bend, independent of global part orientation.
      const d =
        dist[i] + Math.sqrt(square(point(g.center, i), point(g.center, k))) * (1 + 60 * (1 - g.bend[j]));
      if (d < dist[k]) {
        dist[k] = d;
        labels[k] = labels[i];
        q.push(k, d);
      }
    }
  }
  return labels;
}

export function selection(g, labels, id, mask) {
  const {
    mesh: { indices: f },
    area,
    pair,
  } = g;
  const counts = new Uint32Array(palette.length);
  const seen = new Uint8Array(g.count),
    stack = [],
    rim = [];
  let total = 0,
    parts = 0,
    conflict = 0,
    invalid = false;
  for (let i = 0; i < g.count; i++) {
    counts[labels[i]]++;
    if (labels[i] !== id || seen[i]) continue;
    parts++;
    stack.push(i);
    seen[i] = 1;
    while (stack.length) {
      const k = stack.pop();
      total += area[k];
      if (!area[k]) invalid = true;
      for (let j = k * 3; j < k * 3 + 3; j++) {
        const adj = face(pair[j]);
        if (adj < 0 || labels[adj] !== id) rim.push(f[j], f[next(j)]);
        else if (mask[j]) conflict++;
        else if (!seen[adj]) {
          seen[adj] = 1;
          stack.push(adj);
        }
      }
    }
  }
  const problem = !counts[id]
    ? 'Paint a seed for region ' + letter(id) + '.'
    : conflict
      ? 'A marked edge is inside this region. Extend the cut to a rim or paint the other side a different colour.'
      : parts > 1
        ? 'This region contains separate islands. Use a different colour for each.'
        : invalid
          ? 'The selection contains a collapsed triangle.'
          : !rim.length
            ? 'This is a closed selection. Choose an open surface patch.'
            : rim.length > 8192
              ? 'Select a smaller patch with at most 4,096 boundary edges.'
              : '';
  return { counts, rim, area: total, problem, parts };
}

export function extract(g, labels, id, source, draft, locks, rim) {
  const base = exportStl(source.bytes, draft.mesh, source.mesh);
  const bytes = new ArrayBuffer(84 + 50 * labels.reduce((n, k) => n + (k === id), 0)),
    stl = new Uint8Array(bytes);
  const data = new Uint8Array(base),
    f = g.mesh.indices,
    marked = locks.slice();
  for (const k of rim) marked[k] = 1;
  const map = new Map(),
    pins = [];
  let n = 0;
  for (let i = 0; i < labels.length; i++) {
    if (labels[i] !== id) continue;
    stl.set(data.subarray(84 + 50 * i, 134 + 50 * i), 84 + 50 * n++);
    for (let j = i * 3; j < i * 3 + 3; j++) {
      if (!map.has(f[j])) {
        map.set(f[j], map.size);
        pins.push(marked[f[j]]);
      }
    }
  }
  new DataView(bytes).setUint32(80, n, true);
  return { bytes, pins: Uint8Array.from(pins), vertices: Uint32Array.from(map.keys()) };
}

// Compare adjacent fits at corresponding input-edge endpoints and midpoints.
// The two STEP tessellations need not have the same number of rim vertices.
function nearestRim(model) {
  const { positions: p } = model.cad,
    border = edgeFaults(model.cad).open;
  return (q) => {
    let best = Infinity,
      at;
    for (let i = 0; i < border.length; i += 2) {
      const a = 3 * border[i],
        b = 3 * border[i + 1];
      const u = p[b] - p[a],
        v = p[b + 1] - p[a + 1],
        w = p[b + 2] - p[a + 2];
      const x = q[0] - p[a],
        y = q[1] - p[a + 1],
        z = q[2] - p[a + 2];
      const t = Math.max(0, Math.min(1, (x * u + y * v + z * w) / (u * u + v * v + w * w || 1)));
      const d = (x - u * t) ** 2 + (y - v * t) ** 2 + (z - w * t) ** 2;
      if (d < best) {
        best = d;
        at = [p[a] + t * u, p[a + 1] + t * v, p[a + 2] + t * w];
      }
    }
    return at;
  };
}
export function compareEdges(g, rim, previous, model) {
  const edges = new Set();
  for (let i = 0; i < previous.rim.length; i += 2) edges.add(g.key(previous.rim[i], previous.rim[i + 1]));
  const shared = [];
  for (let i = 0; i < rim.length; i += 2)
    if (edges.has(g.key(rim[i], rim[i + 1]))) shared.push(rim[i], rim[i + 1]);
  if (!shared.length) return null;
  const left = nearestRim(previous.model),
    right = nearestRim(model);
  let gap = 0;
  for (let i = 0; i < shared.length; i += 2) {
    const a = point(g.mesh.positions, shared[i]),
      b = point(g.mesh.positions, shared[i + 1]);
    for (const q of [a, b, a.map((x, k) => (x + b[k]) / 2)]) {
      gap = Math.max(gap, Math.sqrt(square(left(q), right(q))));
    }
  }
  return { edges: shared.length / 2, gap };
}
export async function plan(g, s, bytes) {
  const ranges = [];
  for (let i = 0; i < s.seeds.length; ) {
    const value = s.seeds[i];
    let j = i + 1;
    while (s.seeds[j] === value) j++;
    if (value) ranges.push([i, j, value]);
    i = j;
  }
  return {
    schema: 'design-x3d/segment-1',
    mesh: await hash(bytes),
    faces: g.count,
    angle: s.angle,
    active: s.active,
    expanded: s.expanded,
    cuts: [...s.cuts],
    ranges,
  };
}

export async function restore(g, d, bytes) {
  check(
    d?.schema === 'design-x3d/segment-1' && d.faces === g.count && d.mesh === (await hash(bytes)),
    'This plan belongs to a different mesh revision.',
  );
  const valid = (k) => Number.isInteger(k) && k > 0 && k < palette.length;
  const bad = 'Invalid region plan.';
  check(
    valid(d.active) &&
      Number.isInteger(d.angle) &&
      d.angle >= 1 &&
      d.angle <= 90 &&
      typeof d.expanded === 'boolean' &&
      Array.isArray(d.ranges) &&
      d.ranges.length <= g.count &&
      Array.isArray(d.cuts) &&
      d.cuts.length <= 3 * g.count &&
      d.cuts.every(Number.isSafeInteger),
    bad,
  );
  const seeds = new Uint8Array(g.count),
    cuts = new Set(d.cuts);
  g.barriers(cuts);
  let stop = 0;
  for (const r of d.ranges) {
    check(
      Array.isArray(r) &&
        r.length === 3 &&
        valid(r[2]) &&
        Number.isInteger(r[0]) &&
        Number.isInteger(r[1]) &&
        r[0] >= stop &&
        r[1] > r[0] &&
        r[1] <= g.count,
      bad,
    );
    seeds.fill(r[2], r[0], r[1]);
    stop = r[1];
  }
  return { seeds, cuts, active: d.active, angle: d.angle, expanded: d.expanded };
}
// Four brush dabs and two endpoints for the bundled synthetic bonnet.
// Use the same picking, shortest-path and growth functions as manual input.
export function exampleMarks(g) {
  const {
    mesh: { positions: p },
    center,
  } = g;
  const near = (points, x, y, z) => {
    let best = -1,
      d = Infinity;
    for (let i = 0; i < points.length / 3; i++) {
      const r = square(point(points, i), [x, y, z]);
      if (r < d) {
        best = i;
        d = r;
      }
    }
    return best;
  };
  const path = pathBetween(g, near(p, -210, 0, 43), near(p, 210, 0, 98));
  const cuts = new Set(path),
    mask = g.barriers(cuts),
    seeds = new Uint8Array(g.count);
  const marks = [
    [-125, -61, 56],
    [-48, 48, 70],
    [0, -83, 55],
    [0, 83, 55],
  ];
  // Choose only triangles on the two inner vent returns for the last two marks.
  for (const [k, [x, y, z]] of marks.entries()) {
    let id = near(center, x, y, z);
    if (k > 1) {
      let min = Infinity;
      for (let j = 0; j < g.count; j++) {
        const d = square(point(center, j), [x, y, z]);
        if (g.area[j] > 15 && d < min) {
          min = d;
          id = j;
        }
      }
    }
    paint(g, mask, 22, seeds, k + 1, id, point(center, id), k < 2 ? 16 : 9);
  }
  return { active: 1, seeds, cuts, angle: 22, expanded: true };
}

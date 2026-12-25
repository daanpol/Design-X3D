import { problem } from '../elastic.mjs';
import { gpuSolver } from '../elastic-gpu.mjs';
import { voxelise, lookup } from '../volume.mjs';
import { defaults, origin, dimensions } from '../flow/model.mjs';
import { withGrid, forces } from '../flow/solver.mjs';
import {
  point,
  plus,
  len,
  mean,
  bounds,
  controls,
  operation,
  normal,
  closest,
  move,
  volume,
} from './geometry.mjs';

export const objective = (mode) => (mode === 'flow' ? 'Drag' : 'Compliance');
export function conditions(mesh, mode, force = 100, keepLoad = false) {
  const box = bounds(mesh.positions);
  const [x, y, z] = box.size;
  return {
    box,
    mode,
    force,
    keepLoad,
    scale: Math.min(1650 / x, 2150 / y, 1200 / z),
    frames: {},
    contacts: {},
  };
}
export function lockEnds(mesh, c, locks) {
  if (c.mode === 'flow') return locks.slice();
  return Uint8Array.from(locks, (v, i) => {
    const x = (mesh.positions[3 * i] - c.box.lo[0]) / c.box.size[0];
    return +(v || x < 0.1 || x > 0.9);
  });
}
function feaGrid(mesh, c, res) {
  const grid = voxelise(mesh, res, 1500000, false, c.frames[res]);
  const { h, origin: o, xyz } = grid;
  if (!c.frames[res]) c.frames[res] = { h, origin: o };
  const supports = [],
    loads = [],
    keys = [];
  // Exposed -X and +X faces within the two end bands. Match the exact
  // global grid keys on every re-solve, including the delivered STEP.
  const x0 = c.box.lo[0] + c.box.size[0] * 0.05,
    x1 = c.box.hi[0] - c.box.size[0] * 0.05;
  for (const [i, [x, y, z]] of xyz.entries()) {
    for (const side of [0, 1]) {
      const a = o[0] + (x + side) * h;
      if ((side ? a < x1 : a > x0) || lookup(grid, x + 2 * side - 1, y, z) >= 0) continue;
      (side ? loads : supports).push([i, side]);
      keys.push(
        [side, ...[x, y, z].map((v, k) => v + Math.round((o[k] - c.frames[res].origin[k]) / h))].join(','),
      );
    }
  }
  const signature = keys.sort().join('/');
  if (c.contacts[res] != null && c.contacts[res] !== signature)
    throw Error('The reconstructed load or support footprint moved.');
  c.contacts[res] = signature;
  return { grid, supports, loads };
}
async function elastic(mesh, c, res, signal) {
  signal?.throwIfAborted();
  const { grid: g, supports, loads } = feaGrid(mesh, c, res);
  const s = { E: 69000, nu: 0.33, force: c.force, direction: 4, density: 2.7 };
  const p = problem(g, s, { supports, loads, cases: [], zones: new Uint8Array(g.xyz.length) });
  const gpu = await gpuSolver(p, true);
  try {
    const sys = p.system(new Uint8Array(p.n).fill(1), true);
    const u = await gpu.solve(sys),
      r = p.measure(u, sys);
    signal?.throwIfAborted();
    const field = (xyz) => {
      const [x, y, z] = xyz.map((v, k) => Math.floor((v - g.origin[k]) / g.h));
      let peak = 0;
      for (let i = x - 1; i <= x + 1; i++)
        for (let j = y - 1; j <= y + 1; j++)
          for (let k = z - 1; k <= z + 1; k++) {
            const cell = lookup(g, i, j, k);
            if (cell >= 0) peak = Math.max(peak, r.stress[cell]);
          }
      return peak;
    };
    return {
      field,
      metrics: {
        score: r.work,
        stress: r.peak,
        motion: r.maxMove,
        residual: r.relative,
        cells: p.n,
        pitch: g.h,
        loadFaces: loads.length,
        supportFaces: supports.length,
        grid: res,
      },
    };
  } finally {
    gpu.close();
  }
}
function inTunnel(p, c) {
  const m = c.scale / 1000,
    b = c.box.center;
  return [(p[0] - b[0]) * m, (p[2] - b[2]) * m, (b[1] - p[1]) * m];
}
async function fluid(run, mesh, c, grid, signal, fast) {
  const { positions: p, indices: f } = mesh,
    verts = new Float32Array(p.length),
    tri = new Float32Array(f.length * 3);
  for (let i = 0; i < p.length; i += 3) {
    const pos = inTunnel([p[i], p[i + 1], p[i + 2]], c);
    if (Math.abs(pos[0]) > 1.02 || Math.abs(pos[1]) > 0.72 || Math.abs(pos[2]) > 1.3)
      throw Error('Change outside tunnel limits.');
    verts.set(pos, i);
  }
  for (let i = 0; i < f.length; i++) for (let k = 0; k < 3; k++) tri[i * 3 + k] = verts[f[i] * 3 + k];
  const cfg = { ...defaults, grid, speed: 32 };
  const r = await run(cfg, tri, undefined, signal, { quiet: true, batches: fast ? 48 : 120 });
  const { drag, lift, side } = forces(r, cfg.speed);
  if (!(drag > 0)) throw Error('Invalid drag estimate.');
  const [nx, ny, nz] = dimensions(grid);
  const field = (xyz) => {
    const [x, y, z] = inTunnel(xyz, c).map((v, k) => Math.floor((v - origin[k]) * grid));
    let value = 0,
      sum = 0;
    for (let i = x - 1; i <= x + 1; i++)
      for (let j = y - 1; j <= y + 1; j++)
        for (let k = z - 1; k <= z + 1; k++) {
          const alpha = r.field[(i + nx * (j + ny * k)) * 4 + 3];
          if (alpha) {
            value += ((alpha - 128) * 3) / 127;
            sum++;
          }
        }
    return sum ? value / sum : 0;
  };
  return {
    field,
    metrics: { score: drag, lift, side, grid, steps: r.steps, cells: nx * ny * nz, scale: c.scale },
  };
}
function cycle(c, fine, signal, task) {
  if (c.mode === 'fea') return task((m) => elastic(m, c, fine ? 48 : 36, signal));
  const grid = fine ? 50 : 40;
  return withGrid(grid, (run) => task((m, fast = false) => fluid(run, m, c, grid, signal, fast)));
}
export function paintValues(mesh, field) {
  return Float32Array.from({ length: mesh.positions.length / 3 }, (_, i) => field(point(mesh.positions, i)));
}
// Rank actual fitted faces by sampled stress or estimated pressure drag.
// Refine the most promising faces into local subquads before picking a handle.
function proposals(state, locks, result, c, round) {
  const { mesh, cage } = state,
    flow = c.mode === 'flow',
    box = c.box;
  const radius = box.span * (round === 1 ? 0.186 : 0.135),
    level = round;
  const score = (q) => {
    const xyz = mean(q),
      v = result.field(xyz),
      n = normal(q);
    if (flow) return Math.max(0, -v * n[0]) * Math.hypot(n[1], n[2]);
    return v;
  };
  const order = cage.quads
    .map((ids, i) => [i, score(ids.map((j) => cage.vertices[j]))])
    .sort((a, b) => b[1] - a[1]);
  const picks = [];
  for (const [face, value] of order) {
    if (!(value > 0)) break;
    const cells = controls(cage, face, level);
    const child = cells.map((q, j) => [j, score(q)]).sort((a, b) => b[1] - a[1])[0][0];
    const center = mean(cells[child]);
    if (picks.some((p) => len(plus(center, p.center, -1)) < radius * 0.92)) continue;
    const hit = closest(mesh.positions, center);
    if (locks[hit] || len(plus(point(mesh.positions, hit), center, -1)) > radius * 0.55) continue;
    picks.push({ face, child, center });
    if (picks.length === 3) break;
  }
  if (!picks.length) throw Error('No movable patches near the measured field. Review locks or mesh density.');
  const size = (box.span * (flow ? 0.029 : 0.019)) / (round === 1 ? 1 : 1.55);
  return picks.flatMap(({ face, child }) =>
    [size, -size].map((mm) => operation(cage, face, child, level, radius, mm, flow)),
  );
}
function loadOK(c, m, b) {
  return !c.keepLoad || c.mode !== 'flow' || (b.lift < 0 && m.lift <= b.lift && m.lift >= 1.01 * b.lift);
}
function pass(c, m, b) {
  return m.score < b.score * (1 - 1e-6) && loadOK(c, m, b);
}
export async function search(start, locks, c, signal, progress = () => {}) {
  const frames = [],
    trials = [],
    v0 = volume(start.mesh);
  if (!(v0 > 0)) throw Error('Expected a closed input volume.');
  const fixed = lockEnds(start.mesh, c, locks);
  const record = (state, r, ops, ratio) => ({
    state,
    ops,
    ratio,
    standard: r.metrics,
    values: paintValues(state.mesh, r.field),
  });
  await cycle(c, false, signal, async (solve) => {
    progress('Solving the baseline');
    let current = start,
      baseline = await solve(start.mesh),
      result = baseline,
      sequence = [];
    frames.push(record(start, baseline, [], 1));
    if (c.keepLoad && c.mode === 'flow' && baseline.metrics.lift >= 0)
      throw Error('No starting downforce. Choose drag alone.');
    for (let round = 1; round <= 2; round++) {
      const plans = proposals(current, fixed, result, c, round);
      let winner;
      for (const [j, op] of plans.entries()) {
        signal?.throwIfAborted();
        progress('Generation ' + round + ' · trial ' + (j + 1) + ' / ' + plans.length);
        const entry = { round, op };
        trials.push(entry);
        const state = move(current, op, fixed);
        try {
          const ratio = volume(state.mesh, start.mesh) / v0;
          entry.ratio = ratio;
          if (ratio < 0.99 || ratio > 1.01) throw Error('Volume outside 99–101%.');
          const r = await solve(state.mesh, true);
          entry.screen = r.metrics;
          const cost = r.metrics.score + (loadOK(c, r.metrics, baseline.metrics) ? 0 : 1e9);
          if (!winner || cost < winner.cost) winner = { cost, state, op, ratio, r };
        } catch (e) {
          signal?.throwIfAborted();
          entry.error = e.message;
        }
      }
      if (!winner) continue;
      progress('Rechecking generation ' + round);
      const r = c.mode === 'flow' ? await solve(winner.state.mesh) : winner.r;
      const frame = record(winner.state, r, [...sequence, winner.op], winner.ratio);
      frames.push(frame);
      if (pass(c, r.metrics, baseline.metrics) && r.metrics.score < result.metrics.score) {
        sequence = frame.ops;
        current = winner.state;
        result = r;
      }
    }
  });
  if (frames.length === 1) throw Error('No geometrically admissible trials with the current constraints.');
  let best = 0;
  await cycle(c, true, signal, async (solve) => {
    for (const [i, f] of frames.entries()) {
      progress('Fine check ' + (i + 1) + ' / ' + frames.length);
      const r = await solve(f.state.mesh);
      f.fine = r.metrics;
      f.pass = pass(c, f.standard, frames[0].standard) && pass(c, f.fine, frames[0].fine);
      if (f.pass && f.standard.score < frames[best].standard.score) best = i;
    }
  });
  return { frames, trials, best, conditions: c };
}
export async function verify(mesh, c, signal, progress) {
  const metrics = {};
  for (const k of ['standard', 'fine']) {
    progress('Re-solving STEP · ' + k);
    await cycle(c, k === 'fine', signal, async (solve) => (metrics[k] = (await solve(mesh)).metrics));
  }
  return metrics;
}
export function verdict(search, metrics, ratio) {
  const b = search.frames[0],
    c = search.conditions;
  return ratio >= 0.99 && ratio <= 1.01 && ['standard', 'fine'].every((k) => pass(c, metrics[k], b[k]));
}

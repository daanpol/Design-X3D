import { flat, movement } from './cage.mjs';
import { defaults } from './model.mjs';
import { forces, withGrid } from './solver.mjs';
export const inBand = (load, base) => load >= base && load <= base * 1.01;
export function metrics(r) {
  const { drag, lift, side } = forces(r, r.cfg.speed);
  return { shape: r.cfg.shape, drag, down: -lift, side, steps: r.steps };
}
const clamp = (v, l, h) => Math.max(l, Math.min(h, v));
const start = [
  [0, 0, 0, -18],
  [0, 0, 0, -28],
  [0, 0, 0, -40],
  [0, 0, 0, 12],
  [10, -10, 0, -18],
  [-10, 10, 0, -28],
  [10, -10, -10, -18],
  [-10, 10, 10, -18],
  [0, 0, 0, -18, 0, 0, 0, -15],
  [0, 0, 0, -35, 0, 0, 0, 24],
  [0, 0, 0, -10, 0, 0, 0, -20],
  [0, 0, 0, -22, 0, 0, 0, 0, -6],
  [-8, 8, 2, -25, 0, 0, 0, 8, -4],
  [12, -12, 0, -12, 0, 0, 0, -16, 3],
  [-15, 15, 12, -32, 0, 0, 0, 6, -3],
  [0, 0, 0, -28, 0, 0, 0, 8, 5],
];
export function breeder(seed = 38) {
  let state = seed;
  const rand = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  const seen = new Set([flat.join('/')]);
  return function propose(generation, history, target, count) {
    const pool = history
      .slice()
      .sort(
        (a, b) =>
          a.drag -
          0.43 * a.down +
          Math.abs(a.down - target) * 0.23 -
          (b.drag - 0.43 * b.down + Math.abs(b.down - target) * 0.23),
      );
    const proposals = [];
    for (let i = 0; i < 500 && proposals.length < count; i++) {
      let shape, parent;
      if (generation === 1 && i < start.length) {
        shape = flat.map((_, j) => start[i][j] || 0);
        parent = 0;
      } else {
        const elite = pool[Math.floor(rand() ** 2 * Math.min(pool.length, 10))] || {
          shape: flat,
          down: target,
          id: 0,
        };
        parent = elite.id;
        shape = elite.shape.slice();
        const scale = Math.max(0.24, 1.3 / generation);
        const change = (j, r) => (shape[j] += (rand() * 2 - 1) * r * scale);
        if (i % 3 === 0) {
          const prev = shape[0];
          change(0, 20);
          shape[1] -= shape[0] - prev;
          change(2, 12);
        }
        if (i % 4 === 1) {
          change(4, 16);
          shape[5] = -shape[4];
        }
        if (i % 5 === 3) change(6, 15);
        change(3, 14);
        change(7, 28);
        if (i % 2) change(8, 9);
        // Trim the flap in response to the parent's measured vertical load.
        shape[3] += clamp((target * 1.004 - elite.down) / 3.3, -16, 16);
      }
      shape = shape.map(
        (x, j) =>
          Math.round(
            clamp(
              x,
              [-35, -35, -25, -62, -24, -24, -18, -44, -13][j],
              [35, 35, 25, 15, 24, 24, 20, 44, 13][j],
            ) * 10,
          ) / 10,
      );
      const key = shape.join('/');
      if (seen.has(key) || movement(shape) > 85 || Math.abs(shape[3] + shape[7]) > 75) continue;
      seen.add(key);
      proposals.push({ shape, parent });
    }
    return proposals;
  };
}
// A generation contains a population, its best new trial and a retained incumbent.
// Short passes only select candidates. Only complete 9,600-step solves can win.
export async function evolve({
  rounds = 6,
  count = 16,
  seed = 38,
  signal,
  notify = () => {},
  emit = () => {},
} = {}) {
  return withGrid(defaults.grid, async (run) => {
    const history = [],
      generations = [],
      breed = breeder(seed);
    async function trial(shape, full = true) {
      return run({ ...defaults, shape }, null, undefined, signal, { batches: full ? 120 : 50, quiet: true });
    }
    const first = await trial(flat),
      base = { id: 0, ...metrics(first) };
    let champion = base;
    const frames = [first];
    const archive = { seed, count, base, generations };
    await emit(0, first, archive);
    const target = base.down;
    const miss = (r) => Math.max(0, target - r.down, r.down - 1.01 * target);
    for (let g = 1; g <= rounds; g++) {
      const candidates = [];
      const props = breed(g, history, target, count);
      for (const [i, p] of props.entries()) {
        notify(g, i + 1, props.length, p.shape);
        const result = metrics(await trial(p.shape, false));
        const row = { ...result, id: history.length + 1, parent: p.parent };
        history.push(row);
        candidates.push(row);
      }
      function score(a) {
        return a.drag + 0.9 * miss(a) + (!(inBand(a.down, target) && a.drag < champion.drag) ? 80 : 0);
      }
      const ranked = [...candidates].sort((a, b) => score(a) - score(b));
      let selected, record;
      for (const row of ranked.slice(0, 3)) {
        const r = await trial(row.shape),
          full = { ...row, ...metrics(r) };
        row.verified = { drag: full.drag, down: full.down, steps: r.steps };
        if (!selected || score(full) < score(selected)) {
          selected = full;
          record = r;
        }
        if (inBand(full.down, target) && full.drag < champion.drag) break;
        if (ranked[0].down < target - 1 || ranked[0].down > target * 1.01 + 1) break;
      }
      const accepted = inBand(selected.down, target) && selected.drag < champion.drag;
      if (accepted) champion = selected;
      generations.push({ index: g, selected, accepted, champion: champion.id, candidates });
      frames.push(record);
      await emit(g, record, archive);
    }
    return { archive, frames };
  });
}

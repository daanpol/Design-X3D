import { deform, freedom, check, stations } from './wrap-core.mjs';
import { withGrid, forces } from './solver.mjs';
import { defaults, lattice } from './model.mjs';
export const config = (grid, speed) => ({ ...defaults, grid, speed });
export function presetMask(body) {
  return Uint8Array.from({ length: body.n }, (_, i) => +(Math.abs(body.points[i * 3]) < 0.069));
}
export function measures(r) {
  const { drag, lift, side } = forces(r, r.cfg.speed);
  return { drag, lift, side, steps: r.steps };
}
export function passes(r, base, objective) {
  return !!r && !!base && r.drag > 0 && r.drag < base.drag && loadPasses(r, base, objective);
}
export function loadPasses(r, base, objective) {
  if (objective === 'downforce') return base.lift < 0 && r.lift <= base.lift && r.lift >= 1.01 * base.lift;
  if (objective === 'load') return Math.abs(r.lift - base.lift) <= Math.max(1, 0.05 * Math.abs(base.lift));
  if (objective === 'balance') return Math.abs(r.lift) <= Math.max(1, Math.abs(base.lift));
  return true;
}
function proposal(parent, pins, j, g) {
  // Symmetric taper, forward and aft load transfer, and a vertical bend.
  const templates = [
    [-12, -8, 2, 6, 6, 5, -2, -18, -27],
    [-28, -19, -5, 4, 8, 7, 3, -7, -15],
    [-4, 0, 6, 9, 7, 0, -12, -23, -29],
    [2, 6, 2, -7, -9, -5, 5, 8, 4],
    [-12, -8, 4, 7, 5, 4, 1, -7, -16],
    [3, 0, -5, -4, 4, 6, 1, -16, -25],
    [-20, -10, 2, 5, 3, -1, 0, -10, -20],
    [0, 5, 4, -3, 0, -2, -8, -18, -25],
  ];
  const t = templates[j],
    step = 1 / Math.pow(g, 0.85);
  const clip = (x) => Math.round(100 * Math.max(-35, Math.min(28, x))) / 100;
  return parent.map(([w, h, r], i) =>
    pins[i]
      ? [w, h, r]
      : [
          clip(w + step * t[i] * (j === 4 ? 1.18 : j === 5 ? 0.48 : 1)),
          clip(h + step * t[i] * (j === 4 ? 0.5 : j === 5 ? 1.2 : 1)),
          clip(r + (j >= 6 ? (j === 6 ? 1 : -1) * step * (i - 4) : 0)),
        ],
  );
}
// Correlate width and height to approximately preserve volume, then shear
// vertically about the mid-chord. Correct for each ring's local centre.
// With no locks and symmetric span this gives a single affine transform,
// which is much gentler on long, thin triangles than a local taper.
function trim(body, parent, pins, j, g) {
  const modes = [
    [0, 1.2],
    [0, -1.2],
    [1, 0],
    [-1, 0],
    [1, 0.5],
    [-1, -0.5],
    [1, 1],
    [-1, -1],
  ];
  const [width, pitch] = modes[j].map((v) => v / g);
  return parent.map(([w, h, r], i) =>
    pins[i]
      ? [w, h, r]
      : [
          w + width,
          h - width,
          r - (width * body.net[i].centre[0]) / body.size[1] + pitch * (stations[i] - 0.5),
        ],
  );
}
export function candidate(body, free, parent, pins, j, g, minRatio, trimming = false) {
  const params = trimming ? trim(body, parent, pins, j, g) : proposal(parent, pins, j, g);
  // Return volume near its starting value by distributing a common size
  // correction only among unpinned sections.
  const scale = check(body, deform(body, parent, free)).ratio;
  for (let k = 0; k < 4; k++) {
    const tris = deform(body, params, free),
      quality = check(body, tris);
    if (quality.error) {
      if (!trimming) return candidate(body, free, parent, pins, j, g, minRatio, true);
      return { ...quality, params };
    }
    if (quality.ratio >= minRatio && quality.ratio <= Math.max(scale, 1) * 1.025)
      return { tris, params, ...quality };
    const amount = 100 * (Math.sqrt(Math.max(minRatio + 0.003, scale * 0.999) / quality.ratio) - 1);
    params.forEach((v, i) => {
      if (!pins[i])
        for (let q = 0; q < 2; q++)
          v[q] = Math.max(-35, Math.min(28, Math.round((v[q] + amount) * 100) / 100));
    });
  }
  return { params, error: 'Outside volume limits' };
}
export async function search({
  body,
  locks,
  pins,
  params,
  speed = 32,
  minRatio = 0.99,
  objective = 'drag',
  signal,
  notify = () => {},
  emit = () => {},
  rounds = 3,
}) {
  const free = freedom(body, locks);
  const initial = deform(body, params, free),
    quality = check(body, initial);
  if (quality.error || quality.ratio < minRatio)
    throw Error(quality.error || 'Starting volume is below the limit.');
  if (locks.every(Boolean) || pins.every(Boolean)) throw Error('All vertices or sections are locked.');
  const report = { speed, minRatio, objective, frames: [], trials: [], best: 0 };
  const cfg = config(40, speed);
  await withGrid(40, async (run) => {
    let parent = params;
    const full = async (p, tris, ratio, g) => {
      const r = await run(cfg, tris, undefined, signal, { quiet: true });
      const info = { params: p, ratio, standard: measures(r), generation: g };
      const index = report.frames.length;
      const best = report.frames[report.best];
      if (
        index &&
        passes(info.standard, report.frames[0].standard, objective) &&
        info.standard.drag < best.standard.drag
      ) {
        parent = p;
        report.best = index;
      }
      report.frames.push(info);
      await emit(index, r, report);
    };
    notify('Solving the starting mesh…');
    await full(params, initial, quality.ratio, 0);
    if (objective === 'downforce' && report.frames[0].standard.lift >= 0)
      throw Error('No starting downforce on Standard. Choose the vertical load objective.');
    for (let g = 1; g <= rounds; g++) {
      let bestTrial;
      for (let j = 0; j < 8; j++) {
        signal?.throwIfAborted();
        notify('Generation ' + g + ' / ' + rounds + ' · trial ' + (j + 1) + ' / 8');
        const proposal = candidate(body, free, parent, pins, j, g, minRatio, objective === 'downforce'),
          { tris, ...row } = proposal;
        report.trials.push({ ...row, generation: g });
        if (!tris) continue;
        let mask;
        try {
          mask = lattice(cfg, tris);
        } catch (e) {
          report.trials.at(-1).error = e.message;
          continue;
        }
        const res = await run(cfg, tris, undefined, signal, { mask, batches: 48, quiet: true });
        const s = measures(res);
        report.trials.at(-1).screen = s;
        const base = report.frames[0].standard;
        const miss =
          objective === 'downforce' ? Math.max(0, s.lift - base.lift, 1.01 * base.lift - s.lift) : 0;
        const score = s.drag + 2 * miss + (passes(s, base, objective) ? 0 : 100000);
        if (!bestTrial || score < bestTrial.score) bestTrial = { score, ...proposal };
      }
      if (!bestTrial) break;
      notify('Verifying generation ' + g + ' · Standard');
      await full(bestTrial.params, bestTrial.tris, bestTrial.ratio, g);
    }
  });
  if (report.frames.length < 2) throw Error('No valid changes with these locks and volume limits.');
  report.best = 0;
  await withGrid(50, async (run) => {
    for (const [i, row] of report.frames.entries()) {
      notify('Fine check · ' + (i + 1) + ' / ' + report.frames.length);
      const r = await run(config(50, speed), deform(body, row.params, free), undefined, signal, {
        quiet: true,
      });
      row.fine = measures(r);
      const ref = report.frames[0];
      if (
        passes(row.standard, ref.standard, objective) &&
        passes(row.fine, ref.fine, objective) &&
        row.standard.drag < report.frames[report.best].standard.drag
      )
        report.best = i;
    }
  });
  report.complete = true;
  return report;
}

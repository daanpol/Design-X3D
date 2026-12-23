import { defaults } from './model.mjs';
import { metrics, inBand } from './search.mjs';
import { withGrid } from './solver.mjs';
export const qualifies = (r, base) => inBand(r.down, base.down) && r.drag < base.drag;
export async function verify(data, signal, notify = () => {}) {
  const cases = [data.base, ...data.generations.map((g) => g.selected)];
  return withGrid(50, async (run) => {
    const checks = [];
    for (const { shape, id } of cases) {
      notify(checks.length + 1, cases.length);
      const result = await run({ ...defaults, grid: 50, shape }, null, undefined, signal, { quiet: true });
      checks.push({ ...metrics(result), id, grid: 50 });
    }
    return checks;
  });
}
// Local search about the Standard-grid finalist closest to the Fine constraint.
export function localShapes(p, scale = 1) {
  const trials = [];
  for (const j of [3, 0, 2, 7, 8, 6, 4]) {
    for (const v of [-1, 1, -0.4, 0.4, -2, 2, -0.2, 0.2]) {
      const a = p.slice();
      a[j] += v * scale;
      if (j === 0 || j === 4) a[j + 1] -= v * scale;
      trials.push(a.map((x) => Math.round(x * 100) / 100));
    }
  }
  return trials;
}
export async function refine({ data, fine, signal, emit, notify = () => {}, scale = 1, retry = true }) {
  const all = [data.base, ...data.generations.map((g) => g.selected)];
  const penalty = (r, b) =>
    Math.max(0, b.down - r.down, r.down - 1.01 * b.down) + Math.max(0, r.drag - b.drag);
  const eligible = fine.filter((r, i) => i > 0 && qualifies(all[i], data.base));
  const parent = eligible.sort((a, b) => penalty(a, fine[0]) - penalty(b, fine[0]))[0] || fine[0];
  const shapes = localShapes(parent.shape, scale);
  const g = data.generations.length + 1,
    rows = [];
  let id = 1 + data.generations.reduce((s, g) => s + g.candidates.length, 0);
  const accepted = [],
    checked = [];
  await withGrid(40, async (std) =>
    withGrid(50, async (high) => {
      for (const [i, shape] of shapes.entries()) {
        notify(i + 1, shapes.length);

        const screen = metrics(
          await std({ ...defaults, shape }, null, undefined, signal, { batches: 48, quiet: true }),
        );
        const row = { ...screen, id: id++, parent: parent.id };
        rows.push(row);
        if (penalty(screen, data.base) < 0.4 && screen.drag < data.base.drag) {
          const f = metrics(
            await high({ ...defaults, shape, grid: 50 }, null, undefined, signal, {
              batches: 44,
              quiet: true,
            }),
          );
          row.fineScreen = f;
          if (penalty(f, fine[0]) < 0.6 && f.drag < fine[0].drag) {
            const r = await std({ ...defaults, shape }, null, undefined, signal, { quiet: true });
            const s = { ...metrics(r), id: row.id, parent: parent.id };
            row.verified = { drag: s.drag, down: s.down, steps: s.steps };
            if (qualifies(s, data.base)) {
              const check = {
                ...metrics(
                  await high({ ...defaults, shape, grid: 50 }, null, undefined, signal, { quiet: true }),
                ),
                id: row.id,
                grid: 50,
              };
              row.fineVerified = check;
              checked.push(row);
              if (qualifies(check, fine[0])) accepted.push({ s, check, r });
            }
          }
        }

        if (accepted.length >= 3) break;
      }
    }),
  );
  if (!accepted.length) {
    // Move the centre to the closest fully solved near miss once, preserving
    // the failed generation in the archive and recomputing its full field.
    if (retry && checked.length) {
      const row = checked.sort(
        (a, b) => penalty(a.fineVerified, fine[0]) - penalty(b.fineVerified, fine[0]),
      )[0];
      const record = await withGrid(40, (run) =>
        run({ ...defaults, shape: row.shape }, null, undefined, signal, { quiet: true }),
      );
      const selected = { ...metrics(record), id: row.id, parent: row.parent };
      const champion = data.generations.at(-1).champion;
      data.generations.push({
        index: g,
        selected,
        accepted: false,
        champion,
        candidates: rows,
        phase: 'two grids',
      });
      fine.push(row.fineVerified);
      await emit(g, record, data, fine);
      return refine({ data, fine, signal, emit, notify, scale, retry: false });
    }
    return { rows, success: false };
  }
  const { s, check, r } = accepted.sort((a, b) => a.s.drag - b.s.drag)[0];
  data.generations.push({
    index: g,
    selected: s,
    accepted: true,
    champion: s.id,
    candidates: rows,
    phase: 'two grids',
  });
  fine.push(check);
  await emit(g, r, data, fine);
  return { success: true };
}

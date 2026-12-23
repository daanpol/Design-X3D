// Bake a real replay on the same GPU path as the interactive studio.
const { gzipSync } = require('node:zlib');
const { chromium } = require('playwright'),
  fs = require('node:fs'),
  assert = require('node:assert/strict');
(async () => {
  const b = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await b.newPage();
    page.on('console', (m) => console.log(m.text().slice(0, 300)));
    await page.route('**/favicon.ico', (r) => r.fulfill({ status: 204 }));
    await page.goto('http://127.0.0.1:' + (process.argv[2] || 5230) + '/mark.svg');
    const mode = process.argv[3] || 'check';
    assert.ok(['check', 'bake', 'sensitivity'].includes(mode));
    for (const grid of mode === 'sensitivity' ? [30, 50] : [40])
      for (const flap of mode === 'check' ? [29] : [29, 18]) {
        const record = await page.evaluate(
          async ({ mode, flap, grid }) => {
            const { solve, forces } = await import('/flow/solver.mjs');
            const { defaults, lattice } = await import('/flow/model.mjs');
            const cfg = { ...defaults, flap, grid };
            if (mode === 'check') {
              cfg.grid = 30;
              const mask = lattice(cfg);
              mask.fill(0);
              const air = await solve(cfg, null, undefined, null, { mask, batches: 3, stride: 8 });
              if (
                air.history.some((a) => a.some((x) => x !== 0)) ||
                air.field.some((x, i) => Math.abs(x - [170, 128, 128, 128][i % 4]) > 1)
              )
                throw Error('Uniform air check failed.');
              console.log('Uniform inlet preserved');
            }

            const res = await solve(cfg, null, undefined, null, mode === 'check' ? { batches: 16 } : {});
            const f = forces(res, 32);
            if (!(f.drag > 0 && f.lift < 0 && Math.abs(f.side) < 0.001 * f.drag))
              throw Error('Unexpected symmetric wing forces.');
            console.log(JSON.stringify({ grid: cfg.grid, flap, steps: res.steps, ...f }));
            const { field, ...meta } = res;
            let str = '';
            for (let i = 0; i < field.length; i += 32000)
              str += String.fromCharCode(...field.subarray(i, i + 32000));
            return { meta, bytes: btoa(str) };
          },
          { mode, flap, grid },
        );
        const bytes = Buffer.from(record.bytes, 'base64');
        assert.equal(bytes.length, 4 * record.meta.dims.reduce((s, n) => s * n, 1));
        assert.ok(record.meta.history.every((v) => v.every(Number.isFinite)));
        if (mode === 'bake') {
          const path = 'wwwroot/flow/' + (flap === 29 ? 'replay' : 'flap18');
          fs.writeFileSync(path + '.bin', gzipSync(bytes, { level: 9 }));
          fs.writeFileSync(path + '.json', JSON.stringify(record.meta) + '\n');
        }
        console.log(mode, flap, bytes.length, 'bytes');
      }
  } finally {
    await b.close();
  }
})()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });

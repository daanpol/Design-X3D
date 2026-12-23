// Browser regression for the saved study, live search and export.
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  fs = require('node:fs/promises');
const base = 'http://127.0.0.1:' + (process.argv[2] || 5230) + '/flow/';
const shots = process.argv.includes('--shots');
function checkMesh(bytes) {
  const count = bytes.readUInt32LE(80),
    edges = new Map();
  assert.equal(bytes.length, 84 + 50 * count);
  for (let i = 0; i < count; i++) {
    const p = [0, 1, 2].map((j) =>
      [0, 4, 8].map((k) => bytes.readFloatLE(96 + 50 * i + 12 * j + k)).join(','),
    );
    for (let k = 0; k < 3; k++) {
      const a = p[k],
        b = p[(k + 1) % 3];
      assert.notEqual(a, b);
      const id = a < b ? a + '/' + b : b + '/' + a;
      const e = edges.get(id) || [0, 0];
      e[0]++;
      e[1] += a < b ? 1 : -1;
      edges.set(id, e);
    }
  }
  const bad = [...edges.values()].filter(([n, d]) => n !== 2 || d);
  assert.equal(bad.length, 0, 'Each exported shell must be closed and consistently wound');
  console.log('Closed shells', count, 'triangles');
}
(async () => {
  const b = await chromium.launch({ channel: 'chrome', headless: true });
  const p = await b.newPage({ viewport: { width: 1536, height: 960 } });
  p.setDefaultTimeout(18000);
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 200));
  });
  const click = (s) => p.locator(s).click(),
    val = (s) => p.textContent(s);
  const frame = (i) => click('#frames [data-generation="' + i + '"]');
  const shot = async (n) => {
    if (shots) {
      await p.waitForTimeout(1000);
      await p.screenshot({ path: 'docs/flow/' + n + '.png', fullPage: true });
    }
  };
  const grab = async (id) => {
    const [file] = await Promise.all([p.waitForEvent('download'), click(id)]);
    return fs.readFile(await file.path());
  };
  try {
    await p.goto(base + '?demo=evolve');
    await p.waitForSelector('#frames button');
    await shot('evolution');
    const data = JSON.parse(await grab('#saveStudy'));
    const all = [data.base, ...data.generations.map((g) => g.selected)];
    assert.equal(await p.locator('#frames button').count(), all.length);
    const ok = (v, base) => v.drag < base.drag && v.down >= base.down && v.down <= base.down * 1.01;
    const best = all.reduce(
      (j, r, i) => (ok(r, all[0]) && ok(data.fine[i], data.fine[0]) && r.drag < all[j].drag ? i : j),
      0,
    );
    assert.equal(data.generation, best);
    assert.ok(best > 0, 'Expected at least one co-qualified design');
    for (const [i, g] of data.generations.entries()) {
      assert.equal(g.index, i + 1);
      const item = g.candidates.find((c) => c.id === g.selected.id);
      assert.deepEqual(item.shape, g.selected.shape);
      assert.equal(item.verified.steps, 9600);
      assert.ok(Math.abs(item.verified.drag - g.selected.drag) < 0.002);
      assert.ok(Math.abs(item.verified.down - g.selected.down) < 0.002);
    }
    console.log('Best', best, all[best].drag, all[best].down);
    for (const [i, r] of all.entries()) {
      await frame(i);
      assert.equal(await val('#drag'), r.drag.toFixed(1));
      assert.equal(await val('#lift'), r.down.toFixed(1));
      assert.equal((await val('#verdict')) === 'BOTH PASS', ok(r, all[0]) && ok(data.fine[i], data.fine[0]));
      const g = await p.evaluate(async (shape) => {
        const { net, profiles } = await import('/flow/cage.mjs'),
          { defaults, lattice, sections } = await import('/flow/model.mjs');
        const mask = lattice({ ...defaults, shape }),
          n = 144 * 72;
        for (let k = 0; k < 60; k++)
          for (let j = 0; j < n; j++)
            if (mask[k * n + j] !== mask[(119 - k) * n + j]) throw Error('Asymmetric mask');
        for (const def of sections(defaults).slice(0, 2)) {
          const c = net(def.role, shape);
          if (c.points.some(([u, y, t]) => (t === 0 || t === 1) && Math.abs(y) > 1e-8))
            throw Error('Unlocked attachment');
          const rings = profiles(def, shape, [0, 1]);
          if (rings.some((poly) => poly.some(([x, y], j) => Math.abs(y - def.poly[j][1]) > 1e-8)))
            throw Error('Endpoint moved');
        }
        return true;
      }, r.shape);
      assert.ok(g);
    }
    await frame(3);
    await click('[data-mode=pressure]');
    await shot('fine-check');
    await click('#best');
    await click('#magnify');
    await shot('cage');
    const stl = await grab('#exportGen');
    checkMesh(stl);
    if (shots) {
      await fs.mkdir('.work/flow-export', { recursive: true });
      await fs.writeFile('.work/flow-export/wing.stl', stl);
      await fs.writeFile('.work/flow-export/study.json', JSON.stringify(data, null, 2));
    }
    await click('#magnify');
    assert.ok(stl.equals(await grab('#exportGen')));
    await click('#spin');
    assert.equal(await p.getAttribute('#spin', 'aria-pressed'), 'true');
    await click('#spin');
    await click('#home');
    await click('[data-mode=lines]');
    await shot('cage-flow');
    await click('#ghost');
    await click('#net');
    await click('[data-mode=wake]');
    await frame(1);
    assert.equal(await p.getAttribute('[data-mode=wake]', 'aria-pressed'), 'true');
    await click('[data-mode=solid]');
    await click('#net');
    await click('#ghost');
    await frame(0);
    await click('#playStudy');
    await p.waitForFunction(() => document.querySelector('#source').textContent.startsWith('G01'));
    await click('#playStudy');
    await p.keyboard.press('ArrowRight');
    assert.match(await val('#source'), /G02/);
    await click('#best');
    await p.setViewportSize({ width: 390, height: 844 });
    await click('#home');
    await shot('evolution-phone');
    assert.ok(
      await p.evaluate(
        () =>
          document.body.scrollWidth <= innerWidth &&
          document.querySelector('#best').getBoundingClientRect().right <= innerWidth,
      ),
    );
    await p.setViewportSize({ width: 1366, height: 810 });
    await click('[data-tab=tunnel]');
    await p.locator('#flap').press('ArrowLeft');
    assert.equal(await val('#source'), 'Unsolved');
    await click('[data-tab=evolve]');
    await click('[data-tab=tunnel]');
    assert.equal(await p.inputValue('#flap'), '28.5');
    assert.equal(await val('#source'), 'Unsolved');
    await click('#reset');
    await click('[data-tab=evolve]');
    if (process.argv.includes('--live')) {
      await click('#newSearch');
      await p.waitForFunction(
        () => document.querySelector('#jobStatus').textContent.includes('screening'),
        null,
        { timeout: 90000 },
      );
      await click('#newSearch');
      await p.waitForFunction(() => document.querySelector('#jobStatus').textContent.includes('Stopped'));
      await click('#recorded');
      await p.waitForSelector('#frames button[data-generation="3"]');
    }
    assert.deepEqual(errors, []);
    console.log(
      'Passed generation playback, solver records, locked tips, symmetry, export, orbit, layer persistence, mobile fit and edit preservation.',
    );
  } catch (e) {
    console.error(errors, await val('#jobStatus'));
    throw e;
  } finally {
    await b.close();
  }
})()
  .then(() => process.exit())
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });

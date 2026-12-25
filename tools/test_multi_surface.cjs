// End-to-end tests for the mixed analytic / freeform STEP workflow.
// Run against the local Design X3D host, optionally with --shots and --convert.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const origin = 'http://127.0.0.1:' + (process.argv[2] || 5230);
const url = origin + '/surface/';
const live = process.argv.includes('--convert');
const shots = process.argv.includes('--shots');

async function main() {
  const { loadStudy, hash, point, plus, len, dot } = await import('../wwwroot/surface/geometry.mjs');
  const { checkFit } = await import('../wwwroot/surface/repair.mjs');
  async function audit(path, name) {
    const m = await loadStudy(path);
    const a = m.meta.audit,
      r = a.regions;
    const housing = name === 'machined';
    assert.equal(m.meta.mode, 'multi');
    assert.equal(m.meta.status, housing ? 'solid' : 'shell');
    assert.equal(a.valid, true);
    assert.equal(a.solids, housing ? 1 : 0);
    assert.equal(r.faces.length, housing ? 15 : 9);
    const labels = Buffer.from(r.labels, 'base64');
    assert.equal(labels.length, m.meta.triangles);
    assert.equal(new Set(labels).size, r.faces.length);
    assert.equal(r.passed, true);
    assert.ok(r.maxGap <= 0.001);
    assert.ok(Math.max(a.forward.maximum, a.reverse.maximum) < 0.1);
    assert.equal(checkFit(m, new Uint8Array(m.meta.vertices), 0.1).pass, true);
    if (!housing) {
      assert.equal(r.ports.length, 4);
      assert.ok(r.ports.every((p) => Math.abs(p.diameter - 14) < 0.001));
      assert.deepEqual(
        r.faces
          .filter((f) => f.kind === 'bend')
          .map((f) => Math.round(f.radius))
          .sort(),
        [12, 12, 18, 18],
      );
      assert.ok(r.joins.every((j) => j.grade >= 1 && j.angle < 0.1));
      assert.equal(r.joins.filter((j) => j.grade === 2).length, name === 'blend' ? 2 : 0);
      assert.equal(r.joins.length, 8);
    } else {
      assert.equal(a.badEdges, 0);
      assert.equal(a.cylinders.length, 7);
      assert.equal(a.cylinders.filter((c) => Math.abs(c.radius - 4) < 0.001).length, 4);
      assert.ok(r.joins.every((j) => j.grade === 0 && Math.abs(j.angle - 90) < 0.01));
    }
    let triangleCount = 0;
    for (const [id, f] of r.faces.entries()) {
      assert.equal(f.start, triangleCount);
      triangleCount += f.triangles;
      assert.equal(labels.filter((x) => x === id).length, f.sourceTriangles);
      // Verify that the segment ranges index the actual downloaded CAD mesh.
      if (!['bend', 'cylinder'].includes(f.kind)) continue;
      const rings = a.cylinders.filter((c) => Math.abs(c.radius - f.radius) < 0.00001);
      const dist = (i, c) => {
        const off = plus(point(m.cad.positions, i), c.center, -1);
        return Math.abs(len(plus(off, c.axis, -dot(off, c.axis))) - c.radius);
      };
      assert.ok(
        rings.some((c) =>
          m.cad.indices.subarray(f.start * 3, (f.start + f.triangles) * 3).every((i) => dist(i, c) < 0.001),
        ),
      );
    }
    assert.equal(triangleCount, a.triangles);
    const step = await (await fetch(path + '/model.step')).arrayBuffer();
    assert.equal(await hash(step), a.sha256);
    return m;
  }
  const source = await audit(url + 'examples/cover', 'cover');
  await audit(url + 'examples/blend', 'blend');
  await audit(url + 'examples/machined', 'machined');
  console.log(
    'Passed mixed topology, triangle ranges, openings, continuity grades, deviation and STEP hashes.',
  );
  const browser = await chromium.launch({ channel: 'chrome', headless: true }),
    p = await browser.newPage({ viewport: { width: 1512, height: 960 } });
  p.setDefaultTimeout(18000);
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 200));
  });
  const click = (id) => p.click('#' + id),
    txt = (id) => p.textContent('#' + id);
  const done = () => p.waitForSelector('#stl:enabled', { state: 'attached', timeout: 360000 });
  const shot = async (n) => {
    if (!shots) return;
    await p.waitForTimeout(380);
    await p.screenshot({ path: 'docs/surface/' + n + '.png' });
  };
  const select = async (name) => {
    await p.selectOption('#sample', name);
    await done();
  };
  try {
    await p.goto(url + '?case=cover');
    await done();
    assert.match(await txt('metrics'), /CAD faces9/);
    await shot('cover');
    await click('inputRegions');
    assert.match(await txt('status'), /STL regions/);
    await shot('segmentation');
    await click('cadRegions');
    await p.mouse.click(528, 452);
    assert.match(await txt('surfaceStatus'), /B-spline/);
    await click('isolate');
    assert.equal(await p.getAttribute('#isolate', 'aria-pressed'), 'true');
    await click('resetPatch');
    await p.locator('#spread').fill('84');
    assert.match(await txt('status'), /Exploded/);
    await shot('exploded');
    await click('nextJoin');
    assert.equal(await p.inputValue('#spread'), '0');
    await p.keyboard.press('ArrowRight');
    assert.equal(await p.inputValue('#joint'), '1');
    await p.click('[data-view=delta]');
    assert.ok(await p.isHidden('#seamPanel'));
    await p.click('[data-view=regions]');
    assert.ok(await p.isVisible('#seamPanel'));
    await select('blend');
    assert.match(await txt('joinValues'), /Curvature2/);
    const g2 = await p
      .locator('#joint option')
      .evaluateAll((options) => options.find((o) => o.textContent.includes('G2')).value);
    await p.selectOption('#joint', g2);
    assert.match(await txt('surfaceStatus'), /G2/);
    await shot('continuity');
    await select('machined');
    assert.match(await txt('badge'), /1 CLOSED/);
    await shot('machined');
    await select('pod');
    assert.ok(await p.isHidden('#kindKey'));
    await p.keyboard.press('7');
    assert.ok(await p.isHidden('#seamPanel'));
    if (live) {
      await click('open');
      await p.setInputFiles('#file', {
        name: 'cover.stl',
        mimeType: 'model/stl',
        buffer: Buffer.from(source.bytes),
      });
      await p.selectOption('#fileMode', 'multi');
      assert.ok(await p.isDisabled('#fileDensity'));
      await click('fitButton');
      await done();
      const id = new URL(p.url()).searchParams.get('case');
      assert.match(id, /^[a-f0-9-]{36}$/, await txt('notice'));
      await audit(origin + '/surface-api/' + id, 'cover');
      await p.click('[data-tab=repair]');
      assert.equal(await p.inputValue('#repairFit'), 'multi');
      await click('repairCad');
      await done();
      assert.ok(await p.isVisible('#inspectRepair'), await txt('notice'));
      await click('inspectRepair');
      await p.reload();
      await done();
      await p.waitForSelector('#seamPanel');
      assert.match(await txt('lockCount'), /806/);
      await p.click('[data-tab=solve]');
      assert.ok(await p.isDisabled('#run'));
      console.log('Live input, reconstructed boundaries, saved pins and open-shell guard passed.');
    }
    await select('cover');
    await p.setViewportSize({ width: 390, height: 844 });
    await p.waitForTimeout(350);
    assert.equal(await p.evaluate(() => document.body.scrollWidth), 390);
    assert.deepEqual(errors, []);
    console.log('Surface selection, isolation, exploded view, seam stepping and narrow layout passed.');
  } catch (e) {
    console.error(errors, await txt('notice'));
    throw e;
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

// Node + Playwright. Run against a localhost Design X3D installation.
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  { chromium } = require('playwright');
const root = 'http://127.0.0.1:' + (process.argv[2] || 5230) + '/surface/';
const shots = process.argv.includes('--shots'),
  live = process.argv.includes('--live'),
  convert = process.argv.includes('--convert');
(async () => {
  const { loadStudy, hash, volume, featureMask, move, exportStl, subdivide, edgeFaults } = await import(
    '../wwwroot/surface/geometry.mjs'
  );
  const { lockEnds, conditions } = await import('../wwwroot/surface/solve.mjs');
  const pod = await loadStudy(root + 'examples/pod');
  assert.equal(pod.meta.status, 'solid');
  assert.equal(pod.meta.audit.badEdges, 0);
  assert.equal(pod.cage.quads.length, 675);
  assert.equal(subdivide(pod.cage).quads.length, 2700);
  const collar = Uint8Array.from(
    { length: pod.meta.vertices },
    (_, i) => +(Math.abs(pod.mesh.positions[3 * i] - 825) < 69),
  );
  assert.equal(collar.filter(Boolean).length, 640);
  const bearing = await loadStudy(root + 'examples/bearing');
  assert.equal(bearing.features.filter((f) => f.type === 'bore').length, 4);
  assert.ok(bearing.features.some((f) => f.type === 'seat'));
  assert.equal(bearing.meta.audit.cylinders.length, 7);
  assert.equal(bearing.meta.audit.solids, 1);
  assert.ok(featureMask(bearing.mesh, bearing.features).filter(Boolean).length > 1000);
  const skin = await loadStudy(root + 'examples/skin');
  assert.equal(skin.meta.status, 'shell');
  assert.equal(skin.mesh.faults.open.length / 2, skin.meta.badEdges);
  assert.deepEqual(edgeFaults(pod.mesh), { open: [], winding: [], multiple: [] });
  const defects = (indices) => edgeFaults({ indices, positions: new Float32Array(15) });
  assert.deepEqual(defects([0, 1, 2, 0, 1, 3]).winding, [0, 1]);
  assert.deepEqual(defects([0, 1, 2, 1, 0, 3, 0, 1, 4]).multiple, [0, 1]);
  for (const mode of ['flow', 'fea']) {
    const rec = await (await fetch(root + 'examples/pod/' + mode + '.json')).json();
    const mask = lockEnds(pod.mesh, conditions(pod.mesh, mode), collar);
    assert.equal(rec.frames.length, 3);
    assert.equal(rec.trials.length, 12);
    assert.equal(rec.best, 2);
    for (const f of rec.frames) {
      const s = f.ops.reduce((prev, op) => move(prev, op, mask), pod);
      const bytes = exportStl(pod.bytes, s.mesh, pod.mesh);
      assert.equal(f.hash, await hash(bytes));
      assert.equal(s.cage.quads.length, pod.cage.quads.length + 4 * f.ops.length);
      const edges = new Map();
      for (const q of s.cage.quads)
        for (let i = 0; i < 4; i++) {
          const a = q[i],
            b = q[(i + 1) % 4],
            key = Math.min(a, b) * s.cage.vertices.length + Math.max(a, b);
          const e = edges.get(key) || [0, 0];
          e[0]++;
          e[1] += Math.sign(a - b);
          edges.set(key, e);
        }
      assert.ok([...edges.values()].every(([n, d]) => n === 2 && !d));
      const ratio = volume(s.mesh, pod.mesh) / volume(pod.mesh);
      assert.ok(Math.abs(f.ratio - ratio) < 1e-6 && ratio >= 0.99 && ratio <= 1.01);
      for (const [j, i] of pod.mesh.indices.entries())
        if (mask[i]) {
          const off = 96 + 50 * Math.floor(j / 3) + 12 * (j % 3);
          assert.ok(Buffer.from(bytes, off, 12).equals(Buffer.from(pod.bytes, off, 12)));
        }
    }
    for (const k of ['standard', 'fine']) {
      const m = rec.facetedCheck.metrics[k];
      assert.ok(m.score < rec.frames[0][k].score);
      assert.ok(Math.abs(m.score / rec.frames[rec.best][k].score - 1) < 0.00001);
    }
    assert.ok(rec.facetedCheck.max < 0.000001);
  }
  console.log(
    'Passed both replay geometries, connected cages, lock bytes, volume, fitted analytic holes and readback comparisons.',
  );
  const b = await chromium.launch({ channel: 'chrome', headless: true }),
    p = await b.newPage({ viewport: { width: 1536, height: 960 } });
  p.setDefaultTimeout(20000);
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 200));
  });
  const click = (id) => p.click('#' + id),
    txt = (id) => p.textContent('#' + id);
  const tab = (k) => p.click('[data-tab=' + k + ']'),
    view = (k) => p.click('[data-view=' + k + ']');
  const done = () => p.waitForSelector('#stl:enabled', { timeout: 360000 });
  const shot = async (n) => {
    if (shots) {
      fs.mkdirSync('docs/surface', { recursive: true });
      await p.waitForTimeout(620);
      await p.screenshot({ path: 'docs/surface/' + n + '.png', fullPage: true });
    }
  };
  const grab = async (id) => {
    const [f] = await Promise.all([p.waitForEvent('download'), click(id)]);
    return fs.readFileSync(await f.path());
  };
  try {
    await p.goto(root);
    await done();
    await shot('cage');
    assert.match(await txt('metrics'), /675/);
    assert.match(await txt('metrics'), /640/);
    await view('source');
    await view('subd');
    assert.match(await txt('metrics'), /10,800/);
    await view('step');
    assert.match(await txt('metrics'), /125/);
    await view('delta');
    await shot('deviation');
    await tab('edit');
    await p.click('[data-tool=patch]');
    await p.mouse.click(410, 534);
    await p.locator('#offset').press('ArrowRight');
    await p.waitForSelector('#apply:enabled');
    await click('apply');
    assert.match(await txt('metrics'), /679/);
    const modified = await grab('stl');
    assert.ok(!modified.equals(Buffer.from(pod.bytes)));
    assert.equal((await grab('obj')).toString().split('\nf ').length - 1, 679);
    assert.ok(await p.isDisabled('#rebuild'));
    await p.selectOption('#sample', 'skin');
    await done();
    await p.selectOption('#sample', 'pod');
    await done();
    assert.ok((await grab('stl')).equals(modified), 'Switching cases must preserve pinned geometry');
    await tab('edit');
    await click('undo');
    assert.ok((await grab('stl')).equals(Buffer.from(pod.bytes)));
    await p.click('[data-tool=lock]');
    await p.mouse.click(420, 490);
    assert.notEqual(await txt('lockCount'), '640 vertices');
    await click('undo');
    assert.equal(await txt('lockCount'), '640 vertices');
    await tab('solve');
    for (const physics of ['flow', 'fea']) {
      await p.click('[data-physics=' + physics + ']');
      await click('replay');
      await done();
      assert.match(await txt('results'), /Both pass/);
      await shot(physics);
      await click('play');
      await p.waitForSelector('[data-frame="1"][aria-pressed=true]');
      await click('play');
      await p.click('[data-frame="2"]');
      const info = JSON.parse(await grab('report'));
      assert.equal(info.best, 2);
      assert.equal(info.frames.length, 3);
      if (live) {
        if (physics === 'fea') {
          await click('run');
          await done();
          assert.match(await txt('results'), /Both pass/);
        }
        await p.check('#faceted');
        await click('verify');
        await done();
        console.log(physics, await txt('decision'), await txt('notice'));
        assert.match(await txt('decision'), /Passed preview checks/);
        const final = JSON.parse(await grab('report'));
        assert.ok(final.final.pass && final.final.max < 1e-5);
        assert.equal(await hash(new Uint8Array(await grab('step'))), final.final.report.audit.sha256);
      }
    }
    await p.selectOption('#sample', 'skin');
    await done();
    await click('showEdges');
    assert.match(await txt('status'), /Original/);
    assert.ok((await txt('edgeStats')).includes(skin.meta.badEdges.toLocaleString('en-US')));
    await tab('solve');
    assert.ok(await p.isDisabled('#run'));
    assert.ok(await p.isDisabled('#verify'));
    await p.selectOption('#sample', 'bearing');
    await done();
    await view('step');
    await p.click('#measured summary');
    await shot('bearing');
    if (convert) {
      await click('open');
      await p.setInputFiles('#file', {
        name: 'test.stl',
        mimeType: 'model/stl',
        buffer: Buffer.from(bearing.bytes),
      });
      await p.selectOption('#fileMode', 'prismatic');
      await p.click('#fileForm button.primary');
      await done();
      assert.match(p.url(), /case=[a-f0-9-]{36}/);
      assert.match(await txt('badge'), /CLOSED/);
      assert.ok((await grab('origin')).equals(Buffer.from(bearing.bytes)));
      assert.match(await txt('measured'), /7 cylindrical/);
    }
    await p.goto(root + '?run=flow');
    await done();
    await p.waitForSelector('#play');
    await p.setViewportSize({ width: 390, height: 844 });
    await click('home');
    await p.waitForTimeout(300);
    assert.equal(await p.evaluate(() => document.body.scrollWidth), 390);
    assert.deepEqual(errors, []);
    console.log('Surface Lab browser checks passed.');
  } finally {
    await b.close();
  }
})()
  .then(() => process.exit())
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });

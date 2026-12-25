// Run from the repository root with Node and Playwright installed.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright');
const root = 'http://127.0.0.1:' + (process.argv[2] || 5230) + '/surface/';
const live = process.argv.includes('--convert'),
  shots = process.argv.includes('--shots');

async function main() {
  const { panel, height, binary } = await import('./repair_fixture.mjs');
  const { rawStudy, openings, propose, append, checkFit } = await import('../wwwroot/surface/repair.mjs');
  const { hash, featureMask, cross, plus, point, len, mean } = await import(
    '../wwwroot/surface/geometry.mjs'
  );
  const src = panel(),
    source = await rawStudy(src, 'raw/panel');
  assert.deepEqual(Buffer.from(src), fs.readFileSync('wwwroot/surface/examples/panel.stl'));
  const list = openings(source.mesh),
    gaps = list.filter((g) => ['gap', 'review'].includes(g.kind));
  assert.deepEqual(
    list.map((g) => g.kind),
    ['gap', 'review', 'round', 'round', 'round', 'round', 'rim'],
  );
  assert.throws(() => propose(list[2], source.mesh), /protected/);
  const pins = new Uint8Array(source.meta.vertices);
  pins[gaps[0].ids[0]] = 1;
  const locked = openings(source.mesh, pins).find((g) => g.pins > 0);
  assert.equal(locked.kind, 'locked');
  assert.throws(() => propose(locked, source.mesh), /protected/);
  let peak = 0;
  for (const g of gaps) {
    g.patch = propose(g, source.mesh);
    for (const [x, y, z] of g.patch.vertices) peak = Math.max(peak, Math.abs(z - height(x, y)));
  }
  console.log('Peak patch vertex error against analytic height (mm)', peak);
  assert.ok(peak < 0.1);
  const repair = append(src, source.mesh, gaps);
  assert.equal(repair.remaining, 424);
  assert.deepEqual(Buffer.from(repair.bytes).subarray(84, src.byteLength), Buffer.from(src).subarray(84));
  assert.throws(() => append(src, source.mesh, [gaps[0], gaps[0]]), /Duplicate/);
  const repaired = await rawStudy(repair.bytes, '');
  assert.equal(openings(repaired.mesh).length, 5);
  const candidate = {
    mesh: source.mesh,
    cad: repaired.mesh,
    meta: { audit: { valid: true, solids: 0, forward: { maximum: 0 }, reverse: { maximum: 0 } } },
    distance: new Float32Array(source.meta.vertices),
  };
  assert.equal(
    checkFit(candidate, pins, 100).pass,
    false,
    'Blocked a missing boundary despite good distances',
  );
  const origin = [0, 0, 0];
  const touching = await rawStudy(
    binary([
      [origin, [1, 0, 0], [0, 1, 0]],
      [origin, [-1, 0, 0], [0, -1, 0]],
    ]),
    '',
  );
  assert.equal(openings(touching.mesh)[0].kind, 'complex');

  // Open a small triangular gap in the housing, away from recognised bores.
  const stock = fs.readFileSync('wwwroot/surface/examples/bearing/source.stl');
  const housing = await rawStudy(new Uint8Array(stock).buffer, ''),
    fixed = featureMask(housing.mesh, housing.features);
  const { indices, positions } = housing.mesh;
  let face = -1,
    area = 0;
  for (let j = 0; j < indices.length; j += 3) {
    const ids = indices.slice(j, j + 3);
    if (ids.some((i) => fixed[i])) continue;
    const [a, b, c] = Array.from(ids, (i) => point(positions, i));
    if (a[0] !== -55 || b[0] !== -55 || c[0] !== -55) continue;
    const score = len(cross(plus(b, a, -1), plus(c, a, -1)));
    if (score > area) {
      face = j / 3;
      area = score;
    }
  }
  assert.ok(face >= 0);
  const tri = Array.from(indices.slice(face * 3, face * 3 + 3), (i) => point(positions, i)),
    mid = mean(tri);
  const small = tri.map((q) => plus(mid, plus(q, mid, -1), 0.15)),
    ring = [];
  for (let i = 0; i < 3; i++) {
    const j = (i + 1) % 3;
    ring.push([tri[i], tri[j], small[j]], [tri[i], small[j], small[i]]);
  }
  const start = 84 + 50 * face,
    broken = Buffer.concat([
      stock.subarray(0, start),
      stock.subarray(start + 50),
      Buffer.from(binary(ring)).subarray(84),
    ]);
  broken.writeUInt32LE(housing.meta.triangles + 5, 80);
  const part = await rawStudy(new Uint8Array(broken).buffer, '');
  const [hole] = openings(part.mesh, featureMask(part.mesh, part.features));
  hole.patch = propose(hole, part.mesh);
  const closed = append(part.bytes, part.mesh, [hole]);
  assert.equal(closed.remaining, 0);
  const check = await rawStudy(closed.bytes, '');
  assert.equal(check.meta.badEdges, 0);
  assert.equal(check.features.filter((f) => f.type === 'bore').length, 4);
  console.log('Topology, pins, protected holes, curved patches and closed housing passed.');
  if (process.argv.includes('--unit')) return;

  const b = await chromium.launch({ channel: 'chrome', headless: true }),
    p = await b.newPage({ viewport: { width: 1500, height: 960 } });
  p.setDefaultTimeout(16000);
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  const txt = (id) => p.textContent('#' + id),
    click = (id) => p.click('#' + id);
  const done = () => p.waitForSelector('#stl:enabled', { state: 'attached', timeout: 360000 });
  const shot = async (n) => {
    if (!shots) return;
    await p.waitForTimeout(450);
    await p.screenshot({ path: 'docs/surface/' + n + '.png' });
  };
  const download = async (id) => {
    const [f] = await Promise.all([p.waitForEvent('download'), click(id)]);
    await done();
    return fs.readFileSync(await f.path());
  };
  const convert = async () => {
    await click('repairCad');
    await done();
    console.log('Reconstruction', await txt('notice'), await txt('repairAudit'));
    assert.ok(await p.isVisible('#inspectRepair'));
  };
  try {
    await p.goto(root + '?case=panel');
    await done();
    assert.equal(await txt('groupCount'), '7 / 7');
    assert.ok(await p.isDisabled('#repairStl'));
    await p.click('[data-group="3"]');
    assert.ok(await p.isHidden('#choices'));
    await p.click('[data-group="1"]');
    await click('fillGap');
    await p.click('[data-group="2"]');
    await click('keepGap');
    assert.match(await txt('approvedCount'), /1 approved/);
    await click('repairUndo');
    await shot('repair');
    await click('focusGap');
    await shot('patch');
    await click('home');
    await click('fillGap');
    await p.click('[data-lens=input]');
    assert.match(await txt('status'), /original/);
    await p.click('[data-lens=approved]');
    assert.match(await txt('approvedCount'), /424 open/);
    assert.deepEqual(await download('repairStl'), Buffer.from(repair.bytes));
    assert.deepEqual(await download('rawSource'), Buffer.from(src));
    await p.selectOption('#sample', 'skin');
    await done();
    await click('reviewEdges');
    assert.equal(await txt('groupCount'), '1 / 1');
    await p.selectOption('#sample', 'panel');
    await done();
    assert.match(await txt('approvedCount'), /2 approved/);
    if (live) {
      await p.fill('#repairLimit', '0.001');
      await click('repairCad');
      await done();
      assert.match(await txt('repairAudit'), /Revision withheld/);
      assert.ok(await p.isHidden('#inspectRepair'));
      await p.fill('#repairLimit', '0.1');
      await convert();
      await shot('trimmed');
      const info = JSON.parse(await download('repairReport'));
      assert.equal(info.audit.pass, true);
      assert.equal(info.audit.step.count, 5);
      assert.equal(info.audit.sourceHash, await hash(repair.bytes));
      await click('inspectRepair');
      await p.locator('aside').evaluate((el) => (el.scrollTop = 0));
      await shot('panel-step');
      assert.match(await txt('badge'), /OPEN SHELL/);
      assert.match(await txt('summary'), /CAD faces1Solid/);
      assert.equal(await hash(new Uint8Array(await download('step'))), info.audit.stepHash);
      assert.match(await txt('lockCount'), /506/);
      await p.reload();
      await done();
      assert.match(await txt('lockCount'), /506/, 'Rim pins retained after reload');
      console.log('Checked panel', p.url());
      await p.click('[data-tab=solve]');
      assert.ok(await p.isDisabled('#run'));
    }
    await click('open');
    await p.setInputFiles('#file', { name: 'housing.stl', mimeType: 'model/stl', buffer: broken });
    await click('rawButton');
    await done();
    await click('fillGap');
    assert.match(await txt('approvedCount'), /1 approved · 0 open/);
    if (live) {
      await p.selectOption('#repairFit', 'prismatic');
      await convert();
      await click('inspectRepair');
      assert.match(await txt('badge'), /1 CLOSED SOLID/);
      assert.match(await txt('measured'), /7 cylindrical/);
      await p.click('[data-tab=solve]');
      assert.ok(await p.isEnabled('#run'));
      console.log('Checked housing', p.url());
    }
    await p.selectOption('#sample', 'panel');
    await done();
    await p.setViewportSize({ width: 390, height: 844 });
    await p.waitForTimeout(300);
    assert.equal(await p.evaluate(() => document.body.scrollWidth), 390);
    assert.deepEqual(errors, []);
    console.log('Repair browser checks passed.');
  } catch (e) {
    console.error(errors, await txt('notice'), await txt('status'));
    throw e;
  } finally {
    await b.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

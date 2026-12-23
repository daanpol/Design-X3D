// Run from the repository root. --unit requires only Node. --full adds a live shroud search.
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  ring = require('./flow-ring.cjs');
const dir = 'wwwroot/flow/pod/',
  study = JSON.parse(fs.readFileSync(dir + 'study.json'));
const bytes = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const input = (name, buffer) => ({ name, buffer, mimeType: 'model/stl' });
const read = (id) => fs.readFileSync(dir + id);
async function test() {
  const { fit, neutral, stroke, freedom, check, deform, exportMesh } = await import(
    '../wwwroot/flow/wrap-core.mjs'
  );
  const { importGeometry, lattice } = await import('../wwwroot/flow/model.mjs');
  const { candidate, passes, presetMask, config, search } = await import('../wwwroot/flow/wrap-search.mjs');
  function source(buf) {
    const original = bytes(buf);
    return { ...importGeometry(original), original };
  }
  function verify(src, b, params, locks) {
    const tris = deform(b, params, freedom(b, locks));
    const start = Buffer.from(src.original),
      end = Buffer.from(exportMesh(src, tris));
    assert.ok(start.subarray(0, 84).equals(end.subarray(0, 84)));
    let frozen = 0;
    for (let i = 0; i < b.indices.length; i++) {
      const p = 96 + 50 * Math.floor(i / 3) + 12 * (i % 3);
      assert.equal(end.readFloatLE(p), start.readFloatLE(p));
      if (locks[b.indices[i]]) {
        assert.ok(end.subarray(p, p + 12).equals(start.subarray(p, p + 12)));
        frozen++;
        if (i % 3 === 0 && locks[b.indices[i + 1]] && locks[b.indices[i + 2]])
          assert.ok(end.subarray(p - 12, p + 38).equals(start.subarray(p - 12, p + 38)));
      }
    }
    assert.ok(frozen > 0);
    const reopened = fit(source(end).tris);
    assert.equal(reopened.n, b.n);
    assert.deepEqual(reopened.indices, b.indices);
    assert.ok(!check(b, tris).error);
    return { tris, end, ratio: check(b, tris).ratio };
  }
  const orig = read('survey.stl'),
    src = source(orig),
    pod = fit(src.tris),
    mask = presetMask(pod);
  assert.equal(pod.n, 6722);
  assert.equal(mask.filter(Boolean).length, 640);
  assert.equal(study.trials.length, 24);
  assert.equal(study.frames.length, 4);
  const baseline = study.frames[0],
    wins = (row, k) => passes(row[k], baseline[k], study.objective);
  const best = study.frames[study.best];
  assert.equal(study.best, 3);
  assert.equal(
    best.standard.drag,
    Math.min(
      ...study.frames.filter((r) => wins(r, 'standard') && wins(r, 'fine')).map((r) => r.standard.drag),
    ),
  );
  const outputs = study.frames.map((row, i) => {
    const { tris, end, ratio } = verify(src, pod, row.params, mask);
    assert.equal(row.ratio, ratio);
    assert.ok(ratio >= study.minRatio);
    assert.equal(row.standard.steps, 9600);
    assert.equal(row.fine.steps, 12000);
    const occ = lattice(config(40, study.speed), tris),
      field = require('node:zlib').gunzipSync(read('m' + i + '.bin'));
    assert.equal(field.length, 4 * occ.length);
    assert.ok(occ.every((x, j) => !!x === (field[j * 4 + 3] === 0)));
    return end;
  });
  assert.ok(outputs[0].equals(orig));
  assert.ok(!outputs[study.best].equals(orig));
  const base = { drag: 110, lift: -20 };
  assert.ok(passes({ drag: 107, lift: -20.1 }, base, 'downforce'));
  assert.ok(!passes({ drag: 107, lift: -19.99 }, base, 'downforce'));
  assert.ok(!passes({ drag: 107, lift: -20.21 }, base, 'downforce'));
  assert.ok(passes({ drag: 107, lift: -19 }, base, 'load'));
  assert.ok(!passes({ drag: 107, lift: 20 }, base, 'load'));
  assert.ok(!passes({ drag: 107, lift: -21 }, base, 'balance'));
  assert.ok(!passes(base, base, 'drag'));
  const buf = ring(),
    shell = source(buf),
    b = fit(shell.tris),
    locks = new Uint8Array(b.n);
  const params = neutral(),
    pins = params.map(() => false);
  params[4][0] = 0.5;
  pins[4] = true;
  stroke(b, locks, 15, [0, 0, 0], 0, 1);
  assert.equal(locks.filter(Boolean).length, 3);
  const free = freedom(b, locks);
  const proposals = Array.from({ length: 8 }, (_, j) => candidate(b, free, params, pins, j, 1, 0.99));
  for (const p of proposals) assert.deepEqual(p.params[4], params[4]);
  const trial = proposals.find((p) => p.tris);
  assert.ok(trial);
  for (let j = 0; j < 8; j++) {
    const proposal = candidate(b, free, params, pins, j, 1, 0.99, true);
    assert.deepEqual(proposal.params[4], params[4]);
  }
  const exported = verify(shell, b, trial.params, locks).end;
  assert.ok(!buf.equals(exported));
  for (let i = 0; i < b.indices.length; i++) {
    const off = 96 + 50 * Math.floor(i / 3) + 12 * (i % 3);
    assert.ok(
      Math.hypot(exported.readFloatLE(off + 4) + 90, exported.readFloatLE(off + 8) - 200) > 100,
      'Through-hole stays open',
    );
  }
  const multi = new Float32Array([...shell.tris, ...shell.tris.map((v, i) => (i % 3 ? v : v + 3))]);
  const two = fit(multi),
    paint = new Uint8Array(two.n);
  stroke(two, paint, 0, [0, 0, 0], 100, 1);
  assert.equal(paint.filter(Boolean).length, b.n, 'Brush respects disconnected shells');
  assert.throws(() => fit(shell.tris.slice(9)), /Open boundary/);
  const broken = shell.tris.slice();
  broken.set(shell.tris.slice(0, 3), 3);
  assert.throws(() => fit(broken), /Degenerate/);
  await assert.rejects(search({ body: b, locks, pins: pins.map(() => true), params }), /locked/);
  console.log('Geometry, field occupancy, volume, pin, brush, constraint and STL round-trip checks passed.');
  if (process.argv.includes('--unit')) return;
  const port = process.argv[2] || 5230,
    shots = process.argv.includes('--shots'),
    full = process.argv.includes('--full');
  const { chromium } = require('playwright');
  const browser = await chromium.launch({ channel: 'chrome', headless: true }),
    p = await browser.newPage({ viewport: { width: 1536, height: 960 } });
  p.setDefaultTimeout(16000);
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 180));
  });
  const shot = async (name) => {
    if (shots) {
      await p.waitForTimeout(1100);
      await p.screenshot({ path: 'docs/flow/mesh-' + name + '.png', fullPage: true });
    }
  };
  const download = async (id) => {
    const [file] = await Promise.all([p.waitForEvent('download'), p.click('#' + id)]);
    return fs.readFileSync(await file.path());
  };
  const active = async (i) => p.waitForSelector('[data-sample="' + i + '"][aria-pressed=true]');
  const enter = async (name, buffer) => {
    await p.setInputFiles('#file', input(name, buffer));
    await p.waitForFunction((n) => document.querySelector('#wrapName').textContent === n, name);
  };
  const setup = (buffer) =>
    p.setInputFiles('#wFile', { name: 'settings.json', mimeType: 'application/json', buffer });
  const readout = (id) => p.textContent('#' + id);
  try {
    await p.goto('http://127.0.0.1:' + port + '/flow/?demo=wrap');
    await p.waitForSelector('#wBest:enabled');
    await active(study.best);
    assert.equal(await readout('wPass'), 'BOTH PASS');
    assert.match(await readout('wWhy'), /G01 leads on Fine/);
    assert.equal(await readout('wVolume'), '99.11%');
    assert.equal(await readout('wDelta'), '-4.22%');
    await shot('cage');
    await p.click('#wPlay');
    await active(0);
    await active(1);
    await p.click('#wPlay');
    assert.equal(await readout('wHeading'), 'Generation 1 / 3');
    await p.keyboard.press('ArrowLeft');
    await active(0);
    assert.ok((await download('wMesh')).equals(orig));
    await p.click('#wBest');
    const stl = await download('wMesh');
    assert.ok(stl.equals(outputs[study.best]), 'Animation must never affect STL bytes');
    const settings = await download('wData');
    assert.deepEqual(JSON.parse(settings).report, study);
    assert.ok((await download('wSource')).equals(orig));
    if (shots) {
      fs.mkdirSync('.work/studio39', { recursive: true });
      fs.writeFileSync('.work/studio39/final.stl', stl);
      fs.writeFileSync('.work/studio39/final.json', settings);
    }
    await p.click('[data-mode=lines]');
    await shot('lines');
    for (const mode of ['pressure', 'slice', 'wake', 'swirl', 'smoke', 'solid'])
      await p.click('[data-mode=' + mode + ']');
    await p.click('#showBase');
    await p.click('#showBase');
    await p.click('#wSend');
    await p.waitForSelector('#wGo');
    assert.equal(Number(await readout('drag')), Number(best.standard.drag.toFixed(1)));
    await p.click('#wGo');
    await p.waitForSelector('#wAdjust');
    assert.equal(await readout('wVolume'), '100.00%');
    await enter('Annular shroud.stl', buf);
    await p.click('[data-ring="4"]');
    await p.locator('#ring0').press('ArrowRight');
    assert.equal(await readout('wPointCount'), '1 pinned rings');
    await p.click('[data-brush=lock]');
    await p.waitForTimeout(900);
    await p.mouse.move(450, 360);
    await p.mouse.down();
    await p.mouse.move(530, 380, { steps: 10 });
    await p.mouse.up();
    const painted = await readout('wCount');
    console.log(painted);
    assert.ok(parseInt(painted) > 3);
    await shot('paint');
    await p.click('[data-brush=orbit]');
    const manual = await download('wData'),
      d = JSON.parse(manual);
    assert.ok((await download('wMesh')).equals(verify(shell, b, d.params, d.locks).end));
    await p.click('#wClear');
    assert.equal(await readout('wCount'), '0 locked vertices');
    await p.click('#undoWrap');
    assert.equal(await readout('wCount'), painted);
    await p.click('[data-tab=model]');
    await p.click('[data-tab=wrap]');
    assert.equal(await readout('wCount'), painted);
    assert.equal(await p.inputValue('#ring0'), '0.5');
    await setup(settings);
    await p.waitForFunction(() =>
      document.querySelector('#wProgress').textContent.includes('does not match'),
    );
    await p.selectOption('#wObjective', 'load');
    await p.click('#wClear');
    await setup(manual);
    await p.waitForFunction(() => document.querySelector('#wObjective').value === 'drag');
    assert.equal(await readout('wCount'), painted);
    await p.click('#wRun');
    await p.waitForFunction(() => document.querySelector('#wRun').textContent.includes('Stop search'));
    if (!full) await p.click('#wRun');
    await p.waitForFunction(() => document.querySelector('#wRun').textContent.includes('Run search'), null, {
      timeout: 420000,
    });
    if (full) {
      const solved = JSON.parse(await download('wData'));
      assert.ok(solved.report.complete);
      assert.equal(solved.report.trials.length, 24);
      for (const row of solved.report.frames) {
        assert.deepEqual(row.params[4], d.params[4]);
        assert.ok(row.fine);
      }
      const selected = solved.report.frames[solved.report.best];
      assert.ok((await download('wMesh')).equals(verify(shell, b, selected.params, d.locks).end));
      console.log(
        'Shroud',
        solved.report.best,
        solved.report.frames.map((v) => [v.standard.drag, v.fine.drag, v.ratio]),
      );
    } else assert.match(await readout('wProgress'), /Stopped/);
    if (process.argv.includes('--wing')) {
      await p.goto('http://127.0.0.1:' + port + '/flow/?demo=evolve');
      await p.click('#frames [data-generation="0"]');
      const wing = await download('exportGen');
      await p.setInputFiles('#file', input('Two-element wing.stl', wing));
      await p.click('#wGo');
      await p.selectOption('#wObjective', 'downforce');
      await p.click('#wRun');
      await p.waitForFunction(
        () => document.querySelector('#wRun').textContent.includes('Run search'),
        null,
        { timeout: 420000 },
      );
      const { report } = JSON.parse(await download('wData'));
      assert.equal(report.objective, 'downforce');
      assert.ok(report.complete);
      assert.equal(report.frames.length, 4);
      let winner = 0;
      for (const [i, row] of report.frames.entries()) {
        const ok = ['standard', 'fine'].every((k) => {
          const candidate = row[k],
            base = report.frames[0][k];
          return (
            candidate.drag < base.drag && candidate.lift <= base.lift && candidate.lift >= 1.01 * base.lift
          );
        });
        if (ok && row.standard.drag < report.frames[winner].standard.drag) winner = i;
      }
      assert.equal(winner, report.best);
      await active(winner);
      if (!winner) assert.ok((await download('wMesh')).equals(wing));
      console.log('Imported wing retained G0' + winner);
    }
    const open = buf.subarray(0, buf.length - 50);
    open.writeUInt32LE(buf.readUInt32LE(80) - 1, 80);
    await p.setInputFiles('#file', input('open.stl', open));
    await p.waitForFunction(() => document.querySelector('#wProgress').textContent.includes('Open boundary'));
    assert.ok(await p.isHidden('#wResults'));
    assert.ok(await p.isDisabled('#wRun'));
    await p.click('#sampleWrap');
    await active(study.best);
    await p.setViewportSize({ width: 390, height: 844 });
    await p.click('#home');
    assert.equal(await p.evaluate(() => document.body.scrollWidth), 390);
    assert.deepEqual(errors, []);
    console.log(
      'Cage replay, animation, editing, import, persistence, search, downloads, tunnel handoff and mobile layout passed.',
    );
  } finally {
    await browser.close();
  }
}
test()
  .then(() => process.exit())
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });

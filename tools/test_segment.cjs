// Browser checks with the synthetic vented bonnet. Supply --convert for live FreeCAD.
const fs = require('node:fs');
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const host = 'http://127.0.0.1:' + (process.argv[2] || 5230);
const live = process.argv.includes('--convert'),
  shots = process.argv.includes('--shots');

async function main() {
  const { loadStudy, hash } = await import('../wwwroot/surface/geometry.mjs');
  const { checkFit } = await import('../wwwroot/surface/repair.mjs');
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const p = await browser.newPage({ viewport: { width: 1512, height: 960 } }),
    errors = [];
  p.setDefaultTimeout(18000);
  p.on('pageerror', (err) => errors.push(err.message));
  p.on('request', (req) => {
    if (req.url().startsWith('http') && !req.url().startsWith(host + '/')) errors.push('External request.');
  });
  const shot = async (key) => {
    if (!shots) return;
    await p.waitForTimeout(330);
    await p.screenshot({ path: 'docs/surface/' + key + '.png' });
  };
  const click = (key) => p.click('#' + key);
  const text = (key) => p.locator('#' + key).innerText();
  const count = async () => Number((await p.locator('#metrics b').first().textContent()).replaceAll(',', ''));
  const region = async (id) => p.getByRole('button', { name: 'Region ' + id, exact: true }).click();
  const pen = async (key) => p.click('[data-pen=' + key + ']');
  async function download(button) {
    const event = p.waitForEvent('download');
    await click(button);
    return fs.readFileSync(await (await event).path());
  }
  async function waitSeg() {
    await p.waitForSelector('#segClear:not([disabled])');
  }
  try {
    await p.goto(host + '/surface/?case=hood');
    await waitSeg();
    assert.equal(await count(), 16824);
    await shot('paint-regions');
    const saved = await download('segSave'),
      doc = JSON.parse(saved);
    assert.equal(doc.cuts.length, 120);
    const stl = await download('segExtract');
    assert.equal(stl.length, 84 + 16824 * 50);
    await click('segGrow');
    await shot('paint-seeds');
    assert.ok((await count()) < 300);
    await click('segClear');
    assert.equal(await count(), 0);
    await p.mouse.move(436, 548);
    await p.mouse.down();
    await p.mouse.move(490, 527, { steps: 8 });
    await p.mouse.up();
    const n = await count();
    assert.ok(n > 150 && n < 800, 'Unexpected brush count ' + n);
    await click('segUndo');
    assert.equal(await count(), 0);
    await click('segRedo');
    assert.equal(await count(), n);
    await pen('erase');
    await p.mouse.click(436, 548);
    assert.ok((await count()) < n);
    await click('segUndo');
    assert.equal(await count(), n);
    await pen('cut');
    await p.mouse.click(455, 548);
    await p.mouse.click(503, 523);
    assert.ok(JSON.parse(await download('segSave')).cuts.length > 2);
    await click('segUndo');
    await click('segGrow');
    assert.equal(await count(), 33648);
    await click('segIsolate');
    await click('segIsolate');
    await click('segClear');
    const load = async (buffer) =>
      p.setInputFiles('#segFile', { name: 'regions.json', mimeType: 'application/json', buffer });
    await load(Buffer.from(JSON.stringify({ ...doc, mesh: 'wrong' })));
    await p.waitForFunction(() => document.querySelector('#notice').textContent.includes('different mesh'));
    assert.equal(await count(), 0);
    await load(saved);
    await waitSeg();
    assert.equal(await count(), 16824);
    assert.deepEqual(await download('segExtract'), stl);
    await p.click('[data-tab=repair]');
    await p.click('[data-tab=segment]');
    assert.equal(await count(), 16824);
    console.log(
      'Paint, erase, edge path, undo, redo, grow, isolate, revision binding and plan restore passed.',
    );
    if (live) {
      const fit = async (expectPass) => {
        const response = p.waitForResponse((r) => r.url().includes('convert?mode=guided'));
        await click('segFit');
        const r = await response;
        assert.ok(r.ok(), await r.text());
        const { id } = await r.json();
        await p.waitForSelector('#segResult');
        const m = await loadStudy(host + '/surface-api/' + id);
        const a = m.meta.audit,
          pins = new Uint8Array(m.meta.vertices);
        for (const k of m.meta.protectedVertices) pins[k] = 1;
        assert.equal(a.faces, 1);
        assert.equal(a.valid, true);
        assert.equal(m.meta.status, 'shell');
        assert.equal(
          pins.reduce((x, y) => x + y),
          552,
        );
        const report = checkFit(m, pins, Number(await p.inputValue('#segLimit')));
        assert.equal(report.pass, expectPass);
        assert.equal(report.source.count, 2);
        assert.equal(report.step.count, 2);
        assert.equal(await p.isVisible('#segStep'), expectPass);
        assert.equal(await p.isVisible('#segOpen'), expectPass);
        console.log(
          await text('segTitle'),
          await text('segState'),
          a.forward.maximum,
          a.reverse.maximum,
          report.max,
        );
        if (expectPass) assert.equal(await hash(await download('segStep')), a.sha256);
        return { id, m };
      };
      await p.fill('#segLimit', '0.01');
      await fit(false);
      await click('segError');
      assert.ok(await p.isVisible('#legend'));
      await p.fill('#segLimit', '0.1');
      const first = await fit(true);
      assert.equal(await hash(stl), first.m.meta.sourceHash);
      await click('segCompare');
      assert.match(await text('status'), /grown selection/i);
      await click('segError');
      await shot('paint-deviation');
      await region('B');
      const second = await fit(true);
      assert.notEqual(first.m.meta.sourceHash, second.m.meta.sourceHash);
      assert.match(await text('segAudit'), /Rim separation.*120 edges/);
      console.log(await text('segAudit'));
      await shot('paint-checked');
      await click('segOpen');
      assert.ok(p.url().includes(second.id));
      await p.waitForSelector('[data-view=step][aria-pressed=true]');
      await p.reload();
      await p.waitForFunction(() => document.querySelector('#lockCount').textContent === '552 vertices');
      assert.ok(await p.isDisabled('#run'));
      console.log('STEP download, withheld fit, readback, shared rims and persisted pins passed.');
    }
    await p.goto(host + '/surface/?case=cover&view=segment');
    await p.waitForSelector('#segSave');
    assert.equal(await count(), 0);
    await p.click('[data-tab=inspect]');
    await p.waitForSelector('#seamPanel');
    await p.setViewportSize({ width: 390, height: 844 });
    await p.goto(host + '/surface/?case=hood');
    await waitSeg();
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Mobile overflow');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});

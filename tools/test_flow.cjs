// End-to-end test against a running local Design X3D. Requires Playwright and WebGPU Chrome.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const base = 'http://127.0.0.1:' + (process.argv[2] || 5230) + '/flow/';
const shots = process.argv.includes('--shots');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1536, height: 960 } });
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 200));
  });
  page.setDefaultTimeout(18000);
  const click = (s) => page.locator(s).click(),
    value = (s) => page.textContent(s);
  const tab = (name) => click('[data-tab=' + name + ']'),
    layer = (name) => click('[data-mode=' + name + ']');
  const source = async (name) =>
    page.waitForFunction((n) => document.querySelector('#source').textContent === n, name);
  async function shot(name) {
    if (!shots) return;
    await page.waitForTimeout(500);
    await page.screenshot({ path: 'docs/flow/' + name + '.png', fullPage: true });
  }
  async function set(name, v) {
    const el = page.getByLabel(name + ' value', { exact: true });
    await el.fill(String(v));
    await el.press('Enter');
  }
  async function live() {
    await click('#run');
    await page.waitForFunction(() => document.querySelector('#source').textContent !== 'Computing', null, {
      timeout: 90000,
    });
    assert.equal(await value('#source'), 'WebGPU solve', await value('#status'));
    const d = Number(await value('#drag'));
    assert.ok(d > 0 && Number.isFinite(d));
    console.log('Live drag', d);
    return d;
  }
  try {
    await page.goto(base);
    await source('Saved solve');
    const drag = Number(await value('#drag'));
    assert.ok(drag > 0);
    await shot('overview');
    await click('#motion');
    assert.equal(await page.getAttribute('#motion', 'aria-label'), 'Resume traces');
    await click('#motion');
    for (const name of ['smoke', 'pressure', 'slice', 'wake', 'swirl', 'solid', 'lines']) {
      await layer(name);
      assert.equal(await page.getAttribute('[data-mode=' + name + ']', 'aria-pressed'), 'true');
      if (['pressure', 'slice', 'wake'].includes(name)) await shot(name);
    }
    await set('Airspeed', 16);
    await source('Scaled preview');
    assert.ok(Math.abs(Number(await value('#drag')) - drag * 0.25) < 0.2);
    await click('#undo');
    await source('Saved solve');
    await click('#save');
    await set('Flap angle', 18);
    await source('Unsolved');
    assert.equal(await value('#drag'), '—');
    assert.ok(await page.isDisabled('#save'));
    assert.ok(await page.isDisabled('[data-mode=lines]'));
    const edited = await live();
    assert.notEqual(edited, drag);
    await click('#save');
    await layer('pressure');
    await tab('compare');
    assert.match(await value('#compareText'), /Same airspeed/);
    assert.match(await value('#deltaDrag'), /vs A/);
    await shot('compare');
    const rows = page.locator('#saves>div button:first-child');
    for (const [i, d] of [
      [0, drag],
      [1, edited],
      [0, drag],
    ]) {
      await rows.nth(i).click();
      assert.equal(Number(await value('#drag')), d);
      assert.equal(await page.getAttribute('[data-mode=pressure]', 'aria-pressed'), 'true');
      assert.equal(Number(await page.inputValue('#flap')), i ? 18 : 29);
    }
    await tab('tunnel');
    await click('#run');
    await source('Computing');
    await click('#run');
    await source('Saved solve');
    assert.match(await value('#status'), /Stopped/);
    await tab('model');
    const [file] = await Promise.all([page.waitForEvent('download'), click('#stl')]);
    const bytes = await fs.readFile(await file.path());
    assert.equal(bytes.length, 84 + 50 * bytes.readUInt32LE(80));
    const [image] = await Promise.all([page.waitForEvent('download'), click('#shot')]);
    assert.ok((await fs.stat(await image.path())).size > 8000);
    await page.setInputFiles('#file', { name: 'example.stl', mimeType: 'model/stl', buffer: bytes });
    await source('Unsolved');
    assert.equal(await value('#name'), 'example.stl');
    await tab('model');
    const [original] = await Promise.all([page.waitForEvent('download'), click('#stl')]);
    assert.ok(bytes.equals(await fs.readFile(await original.path())));
    await tab('tunnel');
    await click('[data-grid="30"]');
    await live();
    await click('#save');
    await tab('compare');
    assert.match(await value('#compareText'), /unpaired/);
    await tab('tunnel');
    await click('#reset');
    await source('Saved solve');
    await layer('lines');
    await page.setViewportSize({ width: 390, height: 844 });
    await click('#home');
    await shot('mobile');
    assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
    await page.setViewportSize({ width: 1366, height: 840 });
    if (process.argv.includes('--fine')) {
      await click('[data-grid="50"]');
      await live();
    }
    // Serve the exported wing as a local geometry fixture. Check both revision routes.
    const key = '1'.repeat(32);
    for (const [kind, path] of [
      ['source', 'preview.stl'],
      ['cad', 'recovered.stl'],
    ]) {
      const url = '/geometry/' + key + '/' + path;
      await page.route('**' + url, (r) => r.fulfill({ body: bytes, contentType: 'model/stl' }));
      await page.goto(base + '?geometry=' + key + '&mesh=' + kind);
      await page.waitForFunction(() => !document.querySelector('#custom').hidden);
      assert.ok((await page.getAttribute('#native', 'href')).endsWith(key + '&geometry=' + kind));
      assert.equal(await value('#source'), 'Unsolved');
      await click('#reset');
      await source('Saved solve');
    }
    await page.addInitScript(() => Object.defineProperty(navigator, 'gpu', { value: undefined }));
    await page.goto(base + '?demo=flap');
    await rows.nth(1).waitFor();
    assert.equal(Number(await value('#drag')), edited);
    await rows.first().click();
    assert.equal(Number(await value('#drag')), drag);
    await tab('tunnel');
    await click('#run');
    await source('Saved solve');
    assert.match(await value('#status'), /WebGPU/);
    console.log('Passed both geometry routes and replay without WebGPU.');
    assert.deepEqual(errors, []);
    console.log(
      'Passed layers, speed scaling, edits, comparison, cancellation, exports, STL solve and mobile layout.',
    );
  } catch (err) {
    console.error(
      errors,
      await page
        .locator('#status')
        .textContent({ timeout: 500 })
        .catch(() => ''),
    );
    throw err;
  } finally {
    await browser.close();
  }
})()
  .then(() => process.exit())
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });

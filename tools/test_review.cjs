// Browser regression for the synthetic open fixture. No user scans are required.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const base = 'http://127.0.0.1:' + (process.argv[2] || 5230);
const sample = path.join(root,'.work','open-fixture.stl');
const python = process.env.DESIGNX3D_FEA_PYTHON || path.join(root,'.work/fea/Scripts/python.exe');
execFileSync(python,[path.join(__dirname,'surface/open_fixture.py'),sample]);

(async () => {
  const b = await chromium.launch({channel:'chrome'});
  try {
    const p = await b.newPage({viewport:{width:1440,height:940}});
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    const settle = async () => {
      await p.waitForSelector('#busy',{state:'hidden',timeout:240000});
      assert.equal(await p.innerText('#alert'),'');
    };
    await p.goto(base+'/scan/');
    await settle();
    await p.uncheck('#library');
    await p.setInputFiles('#file',sample);
    await settle();
    const parent = p.url();
    assert.match(parent,/view=features/);
    assert.equal(await p.locator('.patchRow').count(),4);
    assert.equal(await p.isVisible('[data-view=step]'),false);
    await p.click('[data-patch="4"]');
    await p.click('#zoomPatch');
    await p.click('#isolate');
    assert.equal(await p.getAttribute('#isolate','aria-pressed'),'true');
    await p.uncheck('[aria-label="Include Cylinder 02"]');
    assert.ok(await p.isDisabled('[aria-label="Include Saddle 01"]'));
    assert.equal(await p.isChecked('[aria-label="Include Saddle 01"]'),false);
    await p.check('[aria-label="Include Cylinder 02"]');
    await p.check('[aria-label="Include Saddle 01"]');
    const r = p.locator('[name=Saddle1Radius]');
    const original = await r.inputValue();
    assert.ok(Math.abs(+original-2.2)<.05);
    await r.fill('13');
    assert.ok(await p.isDisabled('#buildRefs'));
    await r.fill('2.5');
    assert.ok(await p.isEnabled('#buildRefs'));
    await p.click('#buildRefs');
    await settle();
    assert.notEqual(p.url(),parent);
    assert.equal(await r.inputValue(),'2.5');
    assert.ok(await p.isDisabled('#buildRefs'));
    await p.click('[data-view=step]');
    await p.click('[data-view=compare]');
    await p.click('[data-view=features]');
    await p.reload();
    await settle();
    assert.equal(await r.inputValue(),'2.5');
    await p.click('#restoreFit');
    assert.equal(await r.inputValue(),original);
    assert.ok(await p.isEnabled('#buildRefs'));
    await p.click('#proposal');
    await settle();
    assert.equal(p.url(),parent);
    assert.deepEqual(errors,[]);
    console.log('Feature review, reference build, reset and parent checks passed.');
  } finally { await b.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });

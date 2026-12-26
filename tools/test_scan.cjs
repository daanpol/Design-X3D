// Point at a local Design X3D server. The only test asset is the generated mount.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const base = 'http://127.0.0.1:' + (process.argv[2] || 5230);
const bytes = fs.readFileSync(path.join(root, 'wwwroot/scan/mount.stl'));
const digest = data => crypto.createHash('sha256').update(data).digest('hex');
const shot = name => path.join(root,'.work',name+'.png');

(async () => {
  const b = await chromium.launch({channel: 'chrome'});
  try {
    const p = await b.newPage({viewport:{width:1460,height:990}});
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    const settle = async () => {
      await p.waitForSelector('#busy',{state:'hidden',timeout:240000});
      await p.waitForTimeout(300);
    };
    const capture = async name => p.screenshot({path:shot(name)});
    const read = async () => {
      const url = await p.locator('#report').getAttribute('href');
      const report = await p.request.get(new URL(url,base).href);
      return report.json();
    };
    await p.goto(base+'/scan/');
    await settle();
    await capture('scan-entry');
    // Simulate a real file drop without exposing any fixture paths to the worker.
    await p.evaluate(async () => {
      const file = await (await fetch('mount.stl')).blob();
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([file],'anonymous.stl'));
      window.dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer}));
    });
    await settle();
    console.log(p.url(),await p.innerText('aside'));
    await capture('scan-edges');
    const original = await read();
    assert.equal(original.sourceHash,digest(bytes));
    assert.equal(original.status,'solid');
    assert.equal(original.history.groups.filter(g=>g.ranges?.length).length,7);
    assert.ok(original.audit.forward.p95<.01);
    assert.ok(Math.abs(original.history.fields.Fillet1.value-9)<.03);
    assert.ok(Math.abs(original.history.fields.Chamfer2.value-1.6)<.03);
    for(const [text,hash] of [['FreeCAD',original.history.nativeHash],['STEP',original.audit.sha256],
                                ['Clean STL',original.cleanHash],['SolidCraft',original.history.scHash]]){
      if(!hash && text==='SolidCraft' && original.history.solidcraft==='unavailable') continue;
      const wait = p.waitForEvent('download');
      await p.locator('#downloads a').filter({hasText:text}).click();
      assert.equal(digest(fs.readFileSync(await (await wait).path())),hash);
    }
    for (const mode of ['delta','source','cleaned','compare','step','edges']) {
      await p.click('[data-view='+mode+']');
      assert.equal(await p.getAttribute('[data-view='+mode+']','aria-pressed'),'true');
    }
    await p.fill('[name=Fillet1]','7');
    await p.fill('[name=Chamfer2]','2.1');
    await p.click('#revise');
    await settle();
    await capture('scan-iteration');
    console.log(p.url(),await p.innerText('#alert'));
    const next = await read();
    assert.equal(next.status,'edited');
    assert.equal(next.history.fields.Fillet1.value,7);
    assert.equal(next.history.fields.Chamfer2.value,2.1);
    assert.notEqual(next.audit.sha256,original.audit.sha256);
    assert.equal(next.sourceHash,original.sourceHash);
    await p.reload();
    await settle();
    assert.equal(await p.inputValue('[name=Fillet1]'),'7');
    await p.click('#parent');
    await settle();
    assert.equal((await read()).audit.sha256,original.audit.sha256);
    await p.setViewportSize({width:390,height:844});
    await p.waitForTimeout(500);
    await capture('scan-mobile');
    assert.ok(await p.evaluate(()=>document.body.scrollWidth<=window.innerWidth));
    await p.click('#inspect');
    await p.waitForSelector('#badge');
    await p.waitForTimeout(1800);
    await capture('scan-lab');
    assert.deepEqual(errors,[]);
    console.log('Scan browser checks passed.');
  }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1;});

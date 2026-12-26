// Reconstruct, split and rejoin the bundled mount through the browser.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');

const base = 'http://127.0.0.1:'+Number(process.argv[2]||5230);
(async()=>{
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const p = await browser.newPage({viewport:{width:1490,height:1010}});
    const errors = [];
    p.on('pageerror', e=>errors.push(e.message));
    const settle = async()=>{
      await p.waitForSelector('#busy',{state:'hidden',timeout:330000});
      assert.equal(await p.innerText('#alert'),'');
    };
    const id = ()=>new URL(p.url()).searchParams.get('case');
    const read = async()=> (await p.request.get(base+'/surface-api/'+id()+'/report.json')).json();
    const click = async target=>{
      await p.click('#'+target);
      await settle();
    };
    await p.goto(base+'/scan/');
    await settle();
    await click('example');
    const initial = await read(), original = id();
    assert.equal(initial.status,'solid');
    await click('openWorkshop');
    const single = id();
    assert.equal((await read()).history.parent,original);
    assert.equal(await p.innerText('#bodyCount'),'1 watertight solid');
    await click('editBodies');
    assert.ok(await p.isDisabled('[data-operation=merge]'));
    await p.click('[data-cut-axis="3"]');
    assert.ok(await p.isDisabled('#applyEdit'));
    await p.mouse.click(403,526);
    await p.mouse.click(675,526);
    assert.equal(await p.innerText('#pickState'),'2 / 2 points');
    assert.ok(await p.isEnabled('#applyEdit'));
    await click('clearPicks');
    assert.ok(await p.isDisabled('#applyEdit'));
    await p.click('[data-cut-axis="0"]');
    await p.fill('#offset','0');
    await click('applyEdit');
    const split = await read(), halves = id();
    assert.equal(split.audit.solids,2);
    assert.equal(split.audit.pairs,1);
    assert.equal(split.history.parent,single);
    assert.equal(split.history.operations.at(-1).command.offset,0);
    assert.ok(split.audit.volume<initial.audit.volume);
    await click('editBodies');
    await p.click('[data-operation=merge]');
    await p.selectOption('#mate','2');
    await click('applyEdit');
    const joined = await read();
    assert.equal(joined.audit.solids,1);
    assert.equal(joined.audit.badEdges,0);
    assert.equal(joined.history.parent,halves);
    assert.equal(joined.history.operations.at(-1).patches,2);
    assert.ok(Math.abs(joined.audit.volume/initial.audit.volume-1)<1e-5);
    await p.reload();
    await settle();
    assert.equal(await p.innerText('#opIndex'),'Edit 3');
    await p.click('#editHistory summary');
    assert.equal(await p.locator('#revisionList a').count(),3);
    const prior = await p.locator('#revisionList a').first().getAttribute('href');
    assert.equal(new URL(prior,base).searchParams.get('case'),halves);
    await click('assemblyParent');
    assert.equal(id(),halves);
    assert.equal((await read()).audit.archiveHash,split.audit.archiveHash);
    assert.deepEqual(errors,[]);
    console.log('Mount passed. Rejoined both mating patches. Volume change in mm³',joined.audit.volume-initial.audit.volume);
  } finally {await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

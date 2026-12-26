// Repeatable local integration test on a completed component revision.
// Usage: node tools/test_components.cjs PORT REVISION
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const {readFile} = require('node:fs/promises');
const {createHash} = require('node:crypto');

const port = Number(process.argv[2] || 5230);
const id = process.argv[3];
assert.match(id,/^[a-f0-9-]{36}$/i);
const base = 'http://127.0.0.1:'+port;
const revision = base+'/scan/?case='+id;
const endpoint = base+'/surface-api/'+id+'/';

(async()=>{
  const b = await chromium.launch({channel:'chrome'});
  try {
    const p = await b.newPage({viewport:{width:1440,height:940}});
    const errors = [];
    p.on('pageerror', e=>errors.push(e.message));
    const settle = async()=>{
      await p.waitForSelector('#busy',{state:'hidden',timeout:60000});
      assert.equal(await p.innerText('#alert'),'');
    };
    const download = async selector=>{
      const result = p.waitForEvent('download');
      await p.click(selector);
      return readFile(await (await result).path());
    };
    const report = await (await p.request.get(endpoint+'report.json')).json();
    assert.equal(report.status,'components');
    const {parts,archiveHash,pairs} = report.audit;
    assert.equal(pairs,parts.length*(parts.length-1)/2);
    await p.goto(revision+'&view=parts&play=1');
    await settle();
    assert.match(await p.innerText('#bodyCount'),/scan regions/);
    await p.waitForSelector('[data-view="parts"][aria-pressed="true"]');
    assert.equal(await p.inputValue('#spread'),'100');
    assert.equal(await p.locator('[data-component]').count(),parts.length);
    assert.equal(await p.innerText('#bodyCount'),parts.length+' watertight solids');
    const i = parts.findIndex(part=>part.name.includes('elbow'));
    await p.click('[data-component="'+(i+1)+'"]');
    await p.click('#isolatePart');
    await p.click('[data-view="segments"]');
    await p.reload();
    await settle();
    assert.equal(await p.innerText('#partTitle'),parts[i].name);
    assert.equal(await p.innerText('#amount'),'Isolated');
    await p.click('[data-view="support"]');
    assert.ok(await p.isVisible('#distanceKey'));
    const bytes = await download('#partDownload');
    const whole = await (await p.request.get(endpoint+'cad.stl')).body();
    const part = parts[i], start = 84+50*part.start;
    assert.equal(bytes.readUInt32LE(80),part.count);
    assert.ok(bytes.subarray(84).equals(whole.subarray(start,start+50*part.count)));
    const archive = await download('a[href$="parts.zip"]');
    assert.equal(createHash('sha256').update(archive).digest('hex'),archiveHash);
    await p.click('#allParts');
    await p.click('#together');
    await p.click('[data-view="section"]');
    assert.ok(await p.isVisible('#section'));
    await p.click('[data-view="parts"]');
    assert.equal(await p.inputValue('#spread'),'0');
    await p.click('#assemblyParent');
    await settle();
    assert.ok(await p.isVisible('#assemble'));
    assert.deepEqual(errors,[]);
    console.log('Replay, part isolation, reload, downloads, section and parent revision passed.');
  } finally { await b.close(); }
})().catch(err=>{console.error(err);process.exitCode=1;});

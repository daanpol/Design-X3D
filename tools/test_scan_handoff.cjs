// Local integration. No supplied files, scans, or existing cases required.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {createHash}=require('node:crypto');
const base='http://127.0.0.1:'+Number(process.argv[2]||5230);
const digest=b=>createHash('sha256').update(b).digest('hex');
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try {
    const p=await browser.newPage({viewport:{width:1460,height:1090}});
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    const settle=async()=>{
      await p.waitForSelector('#busy',{state:'hidden',timeout:330000});
      assert.equal(await p.innerText('#alert'),'');
    };
    const download=async selector=>{
      const saved=p.waitForEvent('download');
      await p.click(selector);
      return readFile(await (await saved).path());
    };
    const id=()=>new URL(p.url()).searchParams.get('case');
    const transfer=async key=>{
      await p.click('#'+key);
      await p.waitForURL(/structure\.html/);
      await p.waitForFunction(()=>document.querySelector('#name').textContent||document.querySelector('#feedback.alert'));
      assert.equal(await p.locator('#feedback.alert').count(),0,await p.innerText('#feedback'));
      assert.equal(await p.inputValue('#fixed'),'-1');
      assert.equal(await p.inputValue('#loaded'),'-1');
      assert.ok(await p.isDisabled('#run') && await p.isDisabled('#workspace'));
    };
    await p.goto(base+'/scan/');
    await settle();
    await p.click('#example'); await settle();
    const original=id();
    await transfer('studySolid');
    assert.match(await p.innerText('#scanDims'),/100.00 × 64.00 × 16.00/);
    await p.click('#scanReturn'); await settle();
    assert.equal(id(),original);
    for(const key of ['openWorkshop','editBodies','applyEdit']){
      await p.click('#'+key);
      await settle();
    }
    const split=id();
    await p.click('#apart');
    await p.click('[data-component="2"]');
    const bytes=await download('#partDownload');
    await transfer('studyPart');
    assert.match(await p.innerText('#scanRevision'),/Part 2 of 2/);
    assert.ok(await p.isChecked('#featureList input:disabled'));
    await p.setInputFiles('#file',{name:'bad.stl',mimeType:'model/stl',buffer:Buffer.alloc(87)});
    await p.waitForSelector('#feedback.alert');
    assert.ok(await p.isChecked('#featureList input:disabled'));
    assert.equal(new URL(p.url()).searchParams.get('scan'),split);
    await p.selectOption('#fixed','0');
    await p.selectOption('#loaded','0');
    assert.ok(await p.isDisabled('#scanConfirmed'));
    await p.selectOption('#loaded','1');
    await p.check('#scanConfirmed');
    assert.ok(await p.isEnabled('#workspace'));
    await p.fill('#force','20');
    assert.ok(await p.isDisabled('#workspace'));
    await p.check('#scanConfirmed');
    await p.click('#workspace');
    await p.waitForURL(/studio\.html\?project=/);
    await p.waitForSelector('#origin');
    await p.reload();
    await p.waitForSelector('#origin');
    assert.deepEqual(await download('#originalFile'),bytes);
    const {source}=JSON.parse((await download('#report')).toString());
    assert.equal(source.scan.revision,split);
    assert.equal(source.scan.part,2);
    assert.equal(source.scan.coordinates,'scanner');
    assert.equal(source.scan.meshHash,digest(bytes));
    assert.equal(source.s.force,20);
    assert.ok(source.features.some(f=>f.manual && f.type==='plane' && f.on));
    await p.click('#origin');await settle();
    assert.equal(id(),split);
    assert.equal(await p.innerText('#partTitle'),'Scan body B');
    for(const query of ['scan='+split,'scan='+split+'&part=3','scan='+original+'&part=1','scan=broken']){
      await p.goto(base+'/structure.html?'+query);
      await p.waitForSelector('#feedback.alert');
      assert.ok(await p.isDisabled('#workspace'));
    }
    assert.deepEqual(errors,[]);
    console.log('Scan handoff passed for single and exploded bodies, saved project, reviewed loads, lock, input bytes and invalid requests.');
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

// Usage: node tools/test_scan_challenge.cjs PORT /path/to/challenge/inputs
// Only the two synthetic scan files are posted. Run the independent scorer afterwards.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs/promises');
const base='http://127.0.0.1:'+Number(process.argv[2]||5230);
const input=process.argv[3];
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try {
    const p=await browser.newPage({viewport:{width:1490,height:1010}});
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    const download=async()=>{
      const saved=p.waitForEvent('download');
      await p.click('#report');
      return JSON.parse(await fs.readFile(await (await saved).path(),'utf8'));
    };
    async function drop(name){
      await p.goto(base+'/scan/');
      await p.waitForSelector('#busy',{state:'hidden'});
      await p.setInputFiles('#file',path.join(input,name+'.stl'));
      await p.waitForSelector('#busy',{state:'hidden',timeout:330000});
      assert.equal(await p.innerText('#alert'),'');
      const id=new URL(p.url()).searchParams.get('case');
      assert.ok(id);
      console.log(name,id);
      return (await p.request.get(base+'/surface-api/'+id+'/report.json')).json();
    }
    const bolted=await drop('bolted');
    assert.equal(bolted.history.baseKind,'shells');
    assert.equal(bolted.audit.solids,3);
    assert.equal(bolted.audit.pairs,3);
    assert.ok(!await p.isVisible('#assemblyParent'));
    await p.click('[data-component="1"]');
    assert.match(await p.innerText('#partNote'),/radial gap/);
    await p.click('#studyPart');
    await p.waitForSelector('#featureList input');
    assert.equal(await p.locator('#featureList input:checked').count(),3);
    assert.equal((await p.innerText('#featureList')).match(/radial gap/g).length,2);
    assert.ok(!await p.isVisible('#padDepth'));
    const boom=await drop('boom');
    assert.equal(boom.status,'solid');
    await p.click('#studySolid');
    await p.waitForSelector('#featureList input');
    await p.selectOption('#res','80');
    await p.waitForSelector('#stop',{state:'hidden',timeout:30000});
    await p.selectOption('#fixed','0');
    await p.selectOption('#loaded','1');
    await p.fill('#force','200');
    await p.selectOption('#direction','4');
    await p.click('#addCase');
    await p.fill('.amount','120');
    await p.selectOption('.vector','3');
    await p.fill('#padDepth','6');
    assert.equal(await p.locator('#featureList input:checked:disabled').count(),2);
    assert.match(await p.innerText('#padInfo'),/7\.50%/);
    await p.check('#scanConfirmed');
    await p.click('#workspace');
    await p.waitForSelector('#origin');
    let solvers=0;
    p.on('worker',()=>solvers++);
    await p.fill('#save','95');
    await p.press('#save','Tab');
    await p.waitForFunction(()=>document.querySelector('#feedback').textContent.includes('Infeasible'));
    for(const level of ['Home','End']){
      await p.press('#autonomy',level);
      await p.waitForFunction(()=>document.querySelector('#saved').textContent.includes('Saved'));
      await p.click('#run');
      await p.waitForFunction(()=>document.querySelector('#feedback').textContent.includes('Infeasible'));
      assert.match(await p.innerText('#feedback'),/7\.50%.*5%/);
      const r=await download();
      assert.equal(r.source.s.endPads.depth,6);
      assert.equal(r.project.brief.autonomy,level==='Home'?0:2);
      assert.equal(r.project.brief.save,95);
      assert.equal(r.project.brief.loads.length,2);
      assert.equal(r.project.runs.length,0);
      assert.equal(r.project.accepted,null);
    }
    assert.equal(solvers,0);
    assert.deepEqual(errors,[]);
    console.log('Reconstructed both scans. Locked pads rejected the infeasible target before any solver worker launched.');
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

// Usage: node tools/test_redesign.cjs PORT BOOM_REVISION ASSEMBLY_REVISION
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const [port,boom,bolted]=process.argv.slice(2);
const host='http://127.0.0.1:'+port;
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const p=await browser.newPage({viewport:{width:1490,height:1010}});
    const errors=[];
    p.on('pageerror',e=>errors.push(String(e)));
    let workers=0;
    p.on('worker',()=>workers++);
    async function run(){
      await p.check('#confirmed');
      await p.click('#run');
      await p.waitForSelector('#fields:enabled',{timeout:360000});
    }
    for(const id of [boom,bolted]){
      const assembly=id===bolted;
      await p.goto(host+'/scan/?case='+id+(assembly?'&view=parts&part=1':''));
      await p.waitForSelector('#busy',{state:'hidden',timeout:45000});
      await p.click(assembly?'#explorePart':'#exploreSolid');
      await p.waitForSelector('#fields:enabled');
      if(!assembly){
        await p.fill('#saving','95');
        for(const level of ['manual','auto']){
          await p.selectOption('#autonomy',level);
          const count=workers;
          await run();
          assert.match(await p.innerText('#status'),/7\.50%/);
          assert.equal(workers,count);
          assert.equal(await p.inputValue('#lock'),'6');
        }
        await p.fill('#saving','30');
        await p.selectOption('#autonomy','guided');
      }
      await run();
      const saved=p.waitForEvent('download');
      await p.click('#report');
      const report=JSON.parse(await fs.readFile(await (await saved).path(),'utf8'));
      assert.equal(report.scan.revision,id);
      assert.equal(report.rows.length,assembly?5:4);
      const sols=report.rows.slice(1);
      assert.equal(new Set(sols.map(r=>r.stepHash)).size,sols.length);
      for(const row of sols){
        assert.ok(row.closed&&row.lockLossMm3.every(v=>v<.001));
        assert.ok(row.fea.solver.includes('WebGPU'));
        assert.equal(row.fea.cases.length,2);
        assert.ok(row.fea.cases.every(c=>c.imbalance<.01&&c.relative<=.001));
        assert.ok(['Rejected','Needs verification'].includes(row.status));
      }
      assert.equal(sols.filter(r=>r.status==='Needs verification').length,assembly?1:0);
      assert.ok(new URL(p.url()).searchParams.has('replay'));
      console.log(p.url());
      const another=await browser.newPage();
      await another.goto(p.url());
      await another.waitForSelector('#rows tr');
      await another.waitForSelector('#exports a');
      assert.equal(await another.locator('#rows tr').count(),report.rows.length);
      await another.click('#cut');
      await another.click('#play');
      await another.waitForFunction(()=>document.querySelector('#rows tr:nth-child(2)').classList.contains('active'));
      await another.waitForSelector('#exports a');
      assert.equal(await another.locator('#exports a').count(),3);
      await another.close();
    }
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

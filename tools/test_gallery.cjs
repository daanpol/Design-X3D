const assert=require("node:assert/strict");
const fs=require("node:fs");
const {chromium}=require("playwright");

(async()=>{
  fs.mkdirSync(".work",{recursive:true});
  const browser=await chromium.launch({channel:"chrome"});
  const p=await browser.newPage({viewport:{width:1680,height:1110}});
  const stem=".work/"+(process.argv[3]||"gallery")+"-";
  const errors=[];
  p.on("pageerror",e=>{errors.push(e.message);console.log(e.message);});
  const idle=()=>p.waitForFunction(()=>document.querySelector("#run:not([hidden]):enabled"),null,{timeout:480000});
  const shot=async label=>{await p.evaluate(()=>scrollTo(0,0));await p.screenshot({path:stem+label+".png"});};
  const sheet=async label=>{
    await p.locator("#cards img").evaluateAll(els=>Promise.all(els.map(img=>img.decode())));
    await p.locator("#gallery").screenshot({path:stem+label+".png"});
  };
  const save=async(button,name)=>{
    const d=p.waitForEvent("download");
    await p.click(button);
    await(await d).saveAs(stem+name);
  };
  const report=async name=>{
    await save("#report",name+".json");
    return JSON.parse(fs.readFileSync(stem+name+".json")).project;
  };
  const cards=p.locator("#cards button");
  async function inspect(i){
    await cards.nth(i).click();
    await p.locator("#gallery").waitFor({state:"hidden"});
    await p.locator("#stage").waitFor();
  }
  async function exportSet(study){
    const checked=study.items.filter(x=>x.checked);
    if(!process.argv.includes("--stls"))return;
    for(const [i,item] of checked.entries()){
      await inspect(i);
      await save("#stl",item.recipe.name.replace(/[^a-zA-Z0-9]+/g,"-")+".stl");
      await p.click("#browse");
    }
  }
  function check(run,count){
    const raw=run.items.filter(x=>x.kind==="voxel"),smooth=run.items.filter(x=>x.checked);
    assert.equal(raw.length,count);
    assert.equal(smooth.length,count,JSON.stringify(run.items.filter(i=>i.error).map(i=>i.error)));
    for(const [i,row] of raw.entries()){
      assert.equal(row.keep,48);
      assert.ok(!row.error&&!row.duplicate);
      if(i)assert.ok(row.nearest>=(run.from ? .05 : .15));
      if(run.from)assert.ok(row.fromParent>=.04);
      assert.ok(row.checks.every(c=>c.relative<=.001));
      const solid=smooth.find(s=>s.parent===row.id);
      assert.equal(solid.checks.length,2);
      assert.ok(solid.checks.every(c=>c.relative<=.001));
      assert.equal(solid.verification.missing,0);
      const anchor=run.anchor||smooth[0];
      assert.deepEqual(solid.verification.frame,anchor.verification.frame);
      if(i||run.anchor){
        assert.equal(solid.verification.contactReference,anchor.id);
        if(!solid.reasons.length)assert.ok(solid.verification.comparison.every(c=>!c.added&&!c.removed));
      }
      assert.equal(solid.verification.surface.bores.length,3);
      assert.ok(solid.verification.surface.bores.every(h=>h.count===240&&h.error<.03));
      console.log(row.recipe.name,solid.mass.toFixed(2),solid.move.toFixed(5),solid.reasons.join(" "));
    }
    const good=smooth.filter(i=>!i.reasons.length);
    assert.ok(good.length>0);
    return good;
  }
  try{
    await p.goto("http://127.0.0.1:"+process.argv[2]+"/studio.html?gallery=1");
    await cards.first().waitFor({timeout:30000});
    await cards.nth(19).waitFor({timeout:240000});await sheet("coarse");
    console.log("20 distinct masks, running solid checks.");
    await idle();await sheet("gallery");await shot("review");
    const project=await report("study"),run=project.runs[0];
    const good=check(run,20);
    const best=good.slice().sort((a,b)=>a.mass-b.mass)[0];
    assert.equal(project.selected.itemId,best.id);
    assert.equal(project.accepted,null);
    await p.click("#inspect");await shot("best");await save("#stl","best.stl");
    await p.selectOption("#field","motion");await shot("motion");await save("#ply","motion.ply");
    await p.click("#browse");
    await p.check("#pass");assert.equal(await cards.count(),good.length);
    await p.selectOption("#ordering","move");
    assert.equal(await cards.first().getAttribute("data-id"),good.slice().sort((a,b)=>a.move-b.move)[0].id);
    await p.uncheck("#pass");await p.selectOption("#ordering","family");
    await p.selectOption("#group","2");assert.equal(await cards.count(),4);
    await p.selectOption("#group","");
    await exportSet(run);
    await inspect(2);
    await p.click("#develop");await idle();await sheet("children");
    const branch=(await report("family")).runs[1];
    assert.equal(branch.from.run,run.id);
    assert.equal(branch.from.id,run.items[2].id);
    assert.equal(branch.anchor.id,run.items[20].id);
    check(branch,4);
    await exportSet(branch);
    await inspect(2);assert.match(await p.innerText("#labels"),/PARENT/);
    await p.locator("#stage").screenshot({path:stem+"compare.png"});
    await p.click("#back");await p.waitForFunction(()=>document.querySelector("#back").hidden);
    await p.click("#browse");await p.setViewportSize({width:390,height:844});
    assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth));
    await p.reload();await idle();await p.click("#browse");assert.equal(await cards.count(),20);
    assert.deepEqual(errors,[]);
    console.log("Passed gallery ranking, 20 solid rechecks, four descendants, parent comparison and reload.");
  }catch(e){await shot("failure");console.log(await p.innerText("#feedback"));throw e;}
  finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

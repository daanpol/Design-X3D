const assert=require("node:assert/strict");
const fs=require("node:fs");
const {chromium}=require("playwright");

(async()=>{
  fs.mkdirSync(".work",{recursive:true});
  const browser=await chromium.launch({channel:"chrome"});
  try{
    const p=await browser.newPage({viewport:{width:1660,height:1090}});
    const root="http://127.0.0.1:"+process.argv[2]+"/",stem=".work/"+(process.argv[3]||"refine");
    const errors=[];
    p.on("pageerror",e=>{errors.push(e.message);console.log(e.message);});
    const idle=()=>p.waitForFunction(()=>document.querySelector("#run:not([hidden]):enabled"),null,{timeout:120000});
    const shot=async label=>{await p.evaluate(()=>scrollTo(0,0));await p.screenshot({path:stem+"-"+label+".png",fullPage:true});};
    async function download(button,name){
      const f=p.waitForEvent("download");
      await p.click(button);
      await (await f).saveAs(stem+"-"+name);
    }
    await p.goto(root+"studio.html?refine=1");
    await idle();
    console.log(await p.innerText("#feedback"),await p.innerText("#results"));
    await shot("review");
    await p.locator("#stage").screenshot({path:stem+"-compare.png"});
    await download("#report","study.json");
    const {project}=JSON.parse(fs.readFileSync(stem+"-study.json"));
    const run=project.runs[0],items=run.items;
    assert.equal(run.brief.goal,"surface");
    assert.equal(items.length,5);
    const [voxel,base,...variants]=items;
    assert.equal(voxel.keep,43);
    assert.deepEqual(variants.map(x=>x.radius),[2.5,5,7.5]);
    const best=variants.filter(x=>!x.reasons.length).sort((a,b)=>a.verification.surface.turn-b.verification.surface.turn)[0];
    assert.equal(project.selected.itemId,best.id);
    assert.equal(project.accepted,null);
    assert.equal(await p.getAttribute("#compare","aria-pressed"),"true");
    assert.match(await p.innerText("#labels"),/BASE SOLID/);
    await download("#stl","best.stl");
    for(const mode of ["zebra","stress","motion"]){
      await p.selectOption("#field",mode);
      if(mode==="zebra")assert.ok(await p.isHidden("#ply"));
      await shot(mode);
    }
    await download("#ply","motion.ply");
    await p.selectOption("#against","source");
    assert.match(await p.innerText("#labels"),/ORIGINAL/);
    await p.selectOption("#against","base");
    await p.selectOption("#field","plain");
    await p.locator("#cut").evaluate(el=>{el.value=46;el.dispatchEvent(new Event("input"));});
    await shot("section");
    await p.click("#accept");await p.waitForFunction(()=>document.querySelector("#accept").innerText.includes("Accepted"));
    await p.reload();await idle();
    assert.equal(await p.innerText("#accept"),"Accepted ✓");
    for(const item of [base,...variants]){
      assert.ok(item.checked,item.error);
      assert.equal(item.parent,voxel.id);
      if(item.radius)assert.equal(item.reference,base.id);
      assert.equal(item.checks.length,2);
      assert.ok(item.checks.every(c=>c.relative<=.001));
      const v=item.verification;
      assert.equal(v.missing,0);
      assert.equal(v.surface.bores.length,3);
      assert.ok(v.surface.bores.every(h=>h.count===240&&h.error<.03));
      assert.ok(v.areaRatios.every(r=>Math.abs(r-1)<.02));
      assert.equal(v.frame.h,base.verification.frame.h);
      if(item.radius)assert.ok(v.areaDrift<1e-6);
      if(item.radius)assert.ok(v.comparison.every(c=>!c.added&&!c.removed));
      assert.ok(v.surface.turn<=base.verification.surface.turn);
      await p.locator("#results tr").nth(items.indexOf(item)).click();
      await p.waitForFunction(i=>document.querySelectorAll("#results tr")[i].getAttribute("aria-selected")==="true",items.indexOf(item));
      await download("#stl","r"+(item.radius||0)+".stl");
    }
    await p.fill("#blend","8");
    assert.equal(await p.locator("#blend").evaluate(el=>el.checkValidity()),false);
    await p.fill("#blend","3.75");await p.click("#refine");await idle();
    assert.match(await p.innerText("#title"),/3.75 mm/);
    assert.equal(await p.locator("#results tr").count(),6);
    await p.fill("#blend","2.5");await p.click("#refine");
    await p.waitForFunction(()=>document.querySelector("#title").innerText.includes("2.5 mm"));
    assert.equal(await p.locator("#results tr").count(),6);
    // Verify that a new study with a manually added pad also retains the
    // marked centres after blending. Use Manual to exercise single runs.
    await p.locator("#tree button").first().click();
    await p.click("[data-tool=pad]");
    await p.click("#part");await idle();
    assert.match(await p.innerText("#feedback"),/cells added/);
    await p.locator("#autonomy").focus();await p.keyboard.press("Home");
    await p.waitForFunction(()=>document.querySelector("#run").innerText.includes("one topology"));
    await p.click("#run");await idle();
    await p.click("#smooth");await idle();
    await p.fill("#blend","2.5");await p.click("#refine");await idle();
    assert.match(await p.innerText("#title"),/2.5 mm/);
    assert.match(await p.textContent("#checks"),/· 0 missing marked centres/);
    assert.match(await p.innerText("#surfaceStats"),/Contact faces unchanged/);
    await p.setViewportSize({width:390,height:844});
    assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth));
    assert.deepEqual(errors,[]);
    console.log("Passed radius sweep, bore probes, WebGPU FEA, cached comparison, overlays and custom refinement.");
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

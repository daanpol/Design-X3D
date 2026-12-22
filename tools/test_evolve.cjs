const assert=require("node:assert/strict"),crypto=require("node:crypto"),fs=require("node:fs");
const {chromium}=require("playwright");
(async()=>{
  fs.mkdirSync(".work",{recursive:true});
  const stem=".work/"+(process.argv[3]||"test29")+"-";
  const browser=await chromium.launchPersistentContext(process.env.DX_TEST_PROFILE||"",{channel:"chrome",viewport:{width:1700,height:1160}});
  const p=await browser.newPage();
  const errors=[];
  p.on("pageerror",e=>{errors.push(e.message);console.error(e.message);});
  await p.route("**/*",route=>route.continue());
  const shot=async label=>{await p.screenshot({path:stem+label+".png"});};
  const save=async(button,name)=>{
    const event=p.waitForEvent("download");
    await p.click("#"+button);await(await event).saveAs(stem+name);
  };
  const idle=()=>p.waitForFunction(()=>document.querySelector("#run:not([hidden]):enabled")&&document.querySelector("#tree button"),null,{timeout:850000});
  try{
    await p.goto("http://127.0.0.1:"+Number(process.argv[2])+"/studio.html?evolve=1");
    await idle();
    console.log(await p.innerText("#feedback"));
    if(await p.isVisible("#sequence button:last-child")&&await p.getAttribute("#sequence button:last-child","aria-pressed")!=="true"){
      await p.click("#sequence button:last-child");
      await p.waitForFunction(()=>document.querySelector("#sequence button:last-child")?.getAttribute("aria-pressed")==="true");
    }
    await p.selectOption("#field","stress");
    if(await p.isVisible("#labels"))await p.click("#compare");
    await p.evaluate(()=>scrollTo(0,0));
    await shot("app");
    await save("report","study.json");
    const study=JSON.parse(fs.readFileSync(stem+"study.json")).project;
    const run=study.runs[0],root=run.items.find(i=>i.wrap),end=run.items.find(i=>i.id===study.selected.itemId);
    console.log(run.polishNote,run.cageTrials?.map(t=>[t.strategy,!!t.to,t.reasons]),end?.independent?.cells);
    assert.ok(run.completed&&end?.cageStep);
    assert.equal(study.accepted,null);
    assert.equal(root.independent?.checks?.length,2);
    assert.equal(end.independent?.checks?.length,2);
    for(const result of [root.independent,end.independent]){
      assert.ok(result.convergence?.levels.length>=3);
      assert.equal(result.convergence.levels.at(-1).cells,result.cells);
      assert.ok(result.meshKey&&!result.layers);
    }
    await p.locator("#meshPanel .mr-marker").waitFor();
    assert.equal(await p.locator("#meshPanel tbody tr").count(),end.independent.convergence.levels.length);
    await p.locator("#meshPanel").screenshot({path:stem+"adapt.png"});
    assert.equal(await p.locator("#evoCompare tr").count(),4);
    const {cautions}=await import("../wwwroot/trade-study.mjs");
    assert.equal(await p.isDisabled("#accept"),cautions(end,run.brief,run).length>0);
    assert.ok(end.mass<root.mass&&end.move<=root.move);
    let id=root.id;
    for(const t of run.cageTrials){
      assert.equal(t.from,id);
      if(!t.to){assert.ok(t.reasons.length);continue;}
      assert.equal(t.grids.length,2);
      assert.ok(t.contacts.every(c=>!c.added&&!c.removed));
      assert.ok(t.audit.paired&&t.audit.grow&&t.audit.trim&&t.audit.frozen);
      assert.ok(t.grids.every(g=>g.after.comparison.every(c=>!c.added&&!c.removed)));
      id=t.to;
    }
    assert.equal(end.id,id);
    assert.equal(end.verification.shell.boundaryEdges,0);
    assert.equal(end.verification.missing,0);
    assert.equal(end.verification.surface.bores.length,3);
    assert.deepEqual(end.verification.surface.bores,root.verification.surface.bores);
    if(run.cageTrials.slice(-4).every(t=>!t.to)){
      assert.ok(await p.isDisabled("#evolve"));
      await p.selectOption("#bend","0");assert.ok(await p.isEnabled("#evolve"));
      await p.selectOption("#bend","0.7");assert.ok(await p.isDisabled("#evolve"));
    }
    await save("stl","final.stl");
    await save("cageFile","final.obj");
    const hash=name=>crypto.createHash("sha256").update(fs.readFileSync(stem+name)).digest("hex");
    assert.equal(hash("final.stl"),end.independent.hash);
    await p.locator("#evolution").screenshot({path:stem+"evolution.png"});
    await p.locator("#trades").screenshot({path:stem+"front.png"});
    await p.click("#evoWire");
    const ticks=p.locator("#evoTicks button");
    assert.equal(await ticks.count(),run.cageTrials.length+1);
    const rejected=run.cageTrials.findIndex(t=>!t.to&&t.trace);
    assert.ok(rejected>=0);
    await ticks.nth(rejected+1).click();
    assert.ok(await p.isHidden("#evoOpen"));
    assert.match(await p.innerText("#evoReason"),/Rejected/);
    await p.locator("#evolution").screenshot({path:stem+"reject.png"});
    await p.click("#evoPlay");
    await p.waitForFunction(()=>document.getElementById("evoPlay").innerText.includes("Replay"),null,{timeout:45000});
    assert.equal(await p.inputValue("#evoSeek"),String(run.cageTrials.findLastIndex(t=>t.to)+1));
    await p.reload();await idle();
    await p.locator("#meshPanel .mr-marker").waitFor();
    await p.locator("#evoSeek").waitFor();
    assert.equal(await ticks.count(),run.cageTrials.length+1);
    await ticks.first().click();
    await p.click("#evoOpen");
    await p.waitForFunction(()=>document.querySelector("#sequence button")?.getAttribute("aria-pressed")==="true");
    await save("stl","start.stl");
    assert.equal(hash("start.stl"),root.independent.hash);
    await p.setViewportSize({width:390,height:844});
    await p.locator("#evolution").screenshot({path:stem+"phone.png"});
    assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth));
    assert.deepEqual(errors,[]);
    console.log("Shape evolution, rollback, replay, independent meshes, exports, persistence and mobile passed");
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

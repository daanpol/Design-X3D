const {chromium}=require("playwright");
const fs=require("node:fs"),assert=require("node:assert/strict");

(async()=>{
  fs.mkdirSync(".work",{recursive:true});
  const browser=await chromium.launch({channel:"chrome"});
  const p=await browser.newPage({viewport:{width:1700,height:1170}});
  const stem=".work/"+(process.argv[3]||"cage-search")+"-";
  const errors=[];
  p.on("pageerror",e=>{errors.push(e.message);console.log(e.message);});
  const idle=()=>p.waitForSelector("#run:visible:enabled",{timeout:320000});
  const shot=async label=>{await p.evaluate(()=>scrollTo(0,0));await p.screenshot({path:stem+label+".png"});};
  const stage=label=>p.locator("#stage").screenshot({path:stem+label+".png"});
  async function save(button,key){
    const d=p.waitForEvent("download");
    await p.click(button);
    await(await d).saveAs(stem+key);
  }
  try{
    await p.goto("http://127.0.0.1:"+process.argv[2]+"/studio.html?optimise=1");
    await p.waitForSelector("#stop:visible");
    await idle();
    console.log(await p.innerText("#feedback"),await p.innerText("#gains"));
    await shot("workspace");
    await save("#report","study.json");
    const {project}=JSON.parse(fs.readFileSync(stem+"study.json"));
    const [run]=project.runs;
    assert.equal(project.accepted,null);
    const steps=run.items.filter(i=>i.cageStep),root=run.items.find(i=>i.wrap);
    console.log(run.cageTrials?.map(t=>[t.depth,t.mass,t.move,t.peak,t.reasons]));
    assert.ok(steps.length&&run.cageTrials.length<=6);
    let last=root;
    for(const step of steps){
      assert.equal(step.reference,root.id);
      assert.equal(step.cageStep.from,last.id);
      assert.ok(step.mass<last.mass&&step.cageStep.score<(last.cageStep?.score??1));
      assert.ok(!step.reasons.length&&step.checked&&step.cageStep.audit.frozen>0);
      assert.equal(step.verification.contactReference,root.id);
      assert.equal(step.verification.shell.boundaryEdges,0);
      assert.equal(step.verification.shell.nonManifoldVertices,0);
      assert.ok(step.verification.comparison.every(c=>!c.added&&!c.removed));
      const record=run.cageTrials.find(t=>t.to===step.id);
      assert.equal(record.grids.length,2);
      for(const {before,after} of record.grids){
        assert.ok(after.comparison.every(c=>!c.added&&!c.removed));
        after.checks.forEach((b,i)=>{
          const a=before.checks[i];
          assert.ok(b.work<=a.work&&b.maxMove<=a.maxMove&&b.peak<=a.peak*1.02);
        });
      }
      for(const [i,c] of step.checks.entries()){
        const a=root.checks[i];
        assert.ok(c.work<=a.work&&c.peak<=a.peak*1.02&&c.maxMove<=a.maxMove);
      }
      last=step;
    }
    assert.equal(await p.inputValue("#field"),"change");
    await p.selectOption("#field","plain");await stage("comparison");
    assert.match(await p.innerText("#stat"),/CLOSED/);
    await save("#cageFile","cage.obj");
    await save("#stl","wrapped.stl");
    await p.selectOption("#field","stress");await stage("stress");
    await p.selectOption("#field","motion");await stage("motion");
    await p.selectOption("#field","change");await stage("change");await shot("map");
    assert.ok(await p.isDisabled("#compare"));
    await p.click("#wire");await stage("wire");
    await p.click("#trialCount");
    await p.locator("#cagePanel").screenshot({path:stem+"log.png"});
    await p.reload();await idle();
    await save("#cageFile","reloaded.obj");
    assert.ok(fs.readFileSync(stem+"cage.obj").equals(fs.readFileSync(stem+"reloaded.obj")));
    for(let i=0;i<=steps.length;i++){
      await p.locator("#sequence button").nth(i).click();
      await p.waitForFunction(k=>document.querySelectorAll("#sequence button")[k].ariaPressed==="true",i);
      await save("#cageFile",i?"step"+i+".obj":"start.obj");
      await save("#stl",i?"step"+i+".stl":"parent.stl");
      if(i<steps.length)assert.ok(await p.isDisabled("#optimise"));
    }
    await p.setViewportSize({width:390,height:844});
    assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth));
    assert.deepEqual(errors,[]);
    console.log("Passed iterative FEA, measurements, inspection, selection, exports and reload.");
  }catch(e){console.error(await p.innerText("#feedback"));throw e;}
  finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

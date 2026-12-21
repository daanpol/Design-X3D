const {chromium}=require("playwright");
const fs=require("node:fs"),assert=require("node:assert/strict");
(async()=>{
  fs.mkdirSync(".work",{recursive:true});
  const browser=await chromium.launch({channel:"chrome"});
  const p=await browser.newPage({viewport:{width:1700,height:1130}});
  const stem=".work/"+(process.argv[3]||"bench")+"-";
  const errors=[];
  p.on("pageerror",e=>{errors.push(e.message);console.log(e.message);});
  p.on("console",e=>{if(e.type()==="error")console.log(e.text());});
  const idle=()=>p.waitForFunction(()=>document.querySelector("#run:not([hidden]):enabled"),null,{timeout:120000});
  const shot=async label=>{await p.evaluate(()=>scrollTo(0,0));await p.screenshot({path:stem+label+".png"});};
  const stage=async label=>p.locator("#stage").screenshot({path:stem+label+".png"});
  async function save(button,key){
    const d=p.waitForEvent("download");
    await p.click(button);
    await(await d).saveAs(stem+key);
  }
  const done=async()=>{
    await p.waitForFunction(()=>document.querySelector("#commitEdit:enabled")||document.querySelector("#feedback.warn"),null,{timeout:90000});
    console.log(await p.innerText("#feedback"),await p.innerText("#benchStats"));
    assert.ok(await p.isEnabled("#commitEdit"));
    assert.ok(await p.isDisabled("#verify"));
  };
  const display=async mode=>p.selectOption("#display",mode);
  async function stroke(type,radius,pts){
    await p.click("[data-brush="+type+"]");
    await p.fill("#dabSize",String(radius));
    const box=await p.locator("#part").boundingBox();
    const c=Math.cos(.46),s=Math.sin(.46),a=Math.cos(.42),b=Math.sin(.42);
    const k=.5*Math.min(box.width*1.74/(120*c+30*s),box.height*1.51/(120*s*b+30*c*b+65*a));
    for(const [i,[x,y,z]] of pts.entries()){
      await p.mouse.move(box.x+box.width/2+k*(c*(x-60)-s*(y-15)),
        box.y+box.height/2-k*(s*b*(x-60)+c*b*(y-15)+a*(z-32.5)),{steps:i?6:1});
      if(!i)await p.mouse.down();
    }
    await p.mouse.up();
  }
  try{
    await p.goto("http://127.0.0.1:"+process.argv[2]+"/studio.html?wrap=1");
    await p.waitForSelector("#workbench",{timeout:90000});await done();
    await shot("wrap");await stage("comparison");
    await display("cage");await stage("cage");await save("#obj","cage.obj");
    await display("surface");await stage("subdivision");
    await display("final");await p.click("#commitEdit");await idle();
    await save("#stl","wrapped.stl");
    await p.selectOption("#field","motion");await stage("motion");
    await p.selectOption("#field","zebra");await stage("zebra");
    await save("#report","wrapped.json");
    await p.reload();await idle();
    assert.ok(await p.isVisible("#cageFile"));await save("#cageFile","reloaded.obj");
    assert.ok(fs.readFileSync(stem+"cage.obj").equals(fs.readFileSync(stem+"reloaded.obj")));
    await p.locator("#results tr").nth(1).click();await p.waitForSelector("#sculpt");
    await save("#stl","parent.stl");
    await p.click("#sculpt");await p.waitForSelector("#brushPanel");
    await stroke("cut",6,[[13,0,50]]);
    await p.waitForSelector("#feedback.warn",{timeout:12000});
    assert.match(await p.innerText("#feedback"),/protected/);
    await p.click("#undo");
    await stroke("lock",6.5,[[33,5,17]]);
    await stroke("grow",7,[[35,5,24],[41,5,23]]);
    await stroke("cut",5,[[49,5,50]]);
    await stroke("smooth",7,[[30,5,48],[36,5,52]]);
    await stroke("preserve",7,[[67,5,18],[76,5,19]]);
    await p.click("#undo");await p.click("#redo");
    await p.waitForFunction(()=>document.querySelector("#feedback").innerText.includes("cells added")||document.querySelector("#feedback.warn"),null,{timeout:60000});
    console.log(await p.innerText("#feedback"));
    await shot("brushes");await stage("strokes");
    await display("voxel");await stage("coarse");
    await p.click("#verify");await done();await shot("painted");await stage("change");
    await p.click("#commitEdit");await idle();
    await save("#stl","painted.stl");
    await p.selectOption("#field","stress");await stage("stress");
    await save("#report","study.json");
    const {project}=JSON.parse(fs.readFileSync(stem+"study.json"));
    const [root,branch]=project.runs;
    assert.equal(project.accepted,null);
    assert.equal(project.edits.length,1);
    assert.equal(project.edits[0].strokes.length,5);
    assert.equal(root.items.length,3);assert.ok(root.items[2].wrap.quads>100);
    assert.equal(branch.from.item,root.items[1].id);
    const [coarse,solid]=branch.items;
    assert.ok(coarse.change.added>0);assert.equal(coarse.change.removed,coarse.change.added);
    assert.ok(solid.verification.locks[0].vertices>0);
    for(const item of [solid,root.items[2]]){
      assert.ok(item.checked);
      assert.equal(item.checks.length,2);
      assert.ok(item.checks.every(c=>c.relative<=.001));
      assert.ok(item.verification.comparison.every(c=>!c.added&&!c.removed));
      assert.equal(item.verification.missing,0);
    }
    await p.reload();await idle();
    await p.click("#sculpt");await p.waitForSelector("#brushPanel");
    await stroke("cut",5,[[33,5,17]]);
    await p.waitForSelector("#feedback.warn",{timeout:15000});
    assert.match(await p.innerText("#feedback"),/lock|protected/);
    await p.click("#dismiss");await idle();
    await p.click("#wrap");await p.waitForSelector("#workbench");
    await p.click("#verify");await done();
    assert.match(await p.innerText("#feedback"),/locked vertices unchanged/);
    await stage("combined");
    await save("#obj","combined.obj");
    await p.click("#commitEdit");await idle();
    await save("#stl","combined.stl");await save("#report","combined.json");
    await p.selectOption("#attempts","1");
    await p.click("#optimise");await p.click("#stop");await idle();
    assert.match(await p.innerText("#feedback"),/Stopped/);
    await save("#report","cancelled.json");
    assert.equal(JSON.parse(fs.readFileSync(stem+"cancelled.json")).project.runs[1].cageTrials,undefined);
    await p.click("#optimise");await idle();
    console.log(await p.innerText("#feedback"));
    await save("#report","locked.json");
    const after=JSON.parse(fs.readFileSync(stem+"locked.json")).project;
    assert.equal(after.accepted,null);
    const study=after.runs[1];
    assert.equal(study.cageTrials.length,1);
    const attempt=study.cageTrials[0];
    assert.deepEqual(attempt.locks,solid.verification.locks);
    assert.equal(study.items.length,attempt.to?4:3);
    if(attempt.to){
      await save("#cageFile","locked.obj");
      await save("#stl","locked.stl");
      await p.selectOption("#field","change");await stage("locked");
    }
    await p.locator("#results tr").nth(1).click();await p.waitForSelector("#wrap");
    await p.setViewportSize({width:390,height:844});await p.click("#wrap");
    await p.waitForSelector("#workbench");
    assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth));
    assert.deepEqual(errors,[]);
    console.log("Passed wrap, quad export, painting, live FEA, surface lock, save, reload and conflict checks.");
  }catch(e){await shot("failure");console.log(await p.innerText("#feedback"));throw e;}
  finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

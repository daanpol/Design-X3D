const assert=require("node:assert/strict"),fs=require("node:fs");
const {chromium}=require("playwright");
(async()=>{
  fs.mkdirSync(".work",{recursive:true});
  const browser=await chromium.launch({channel:"chrome"});
  const p=await browser.newPage({viewport:{width:1540,height:1190}});
  const stem=".work/"+(process.argv[3]||"features")+"-";
  const errors=[];
  p.on("pageerror",e=>errors.push(e.message));
  const idle=()=>p.waitForSelector("#editor:enabled",{timeout:30000});
  const shot=async label=>{await p.evaluate(()=>scrollTo(0,0));await p.screenshot({path:stem+label+".png"});};
  const stage=label=>p.locator("#stage").screenshot({path:stem+label+".png"});
  const url="http://127.0.0.1:"+process.argv[2]+"/bores.html?features=";
  async function save(button,key){
    const d=p.waitForEvent("download");
    await p.click(button);
    await(await d).saveAs(stem+key);
  }
  try{
    for(const kind of ["mounts","thread"]){
      await p.goto(url+kind);await idle();
      assert.ok(await p.isEnabled("#solid"));
      await shot(kind+"-page");await stage(kind);
      await p.locator("#profile").screenshot({path:stem+kind+"-profile.png"});
      assert.match(await p.innerText("#profileTitle"),kind==="thread"?/Internal thread/:/Counterbore/);
      assert.ok((await p.getAttribute("#toolLine","d")).length>10);
      await save("#solid",kind+".stl");await save("#obj",kind+".obj");
      const plan=JSON.parse(fs.readFileSync(stem+kind+".obj","utf8").split("\n")[1].split("v2 ")[1]);
      assert.equal(plan[2].feature.kind,"seat");
      assert.equal(plan[1].feature.kind,kind==="thread"?"thread":"countersink");
      console.log(kind,await p.innerText("#feedback"),await p.innerText("#metrics"));
      await p.click("#axis");await stage(kind+"-front");
      await p.click("#fit");await p.fill("#cut","11");await stage(kind+"-section");
      await p.click("[data-mode=detail]");await stage(kind+"-detail");
      await p.click("#bores button:nth-child(2)");await stage(kind+"-second");
      assert.match(await p.innerText("#stat"),/BORE 2/);
      await p.click("#bores button:nth-child(3)");await stage(kind+"-seat");
      await p.click("[data-mode=after]");assert.equal(await p.inputValue("#cut"),"11");
    }
    await p.goto(url+"thread&view=cutaway");await idle();
    assert.match(await p.innerText("#stat"),/BORE 2 · AXIAL CUTAWAY/);
    await p.fill("#pitch","1.75");await p.click("#apply");await idle();
    assert.ok(await p.isEnabled("#solid"));
    assert.match(await p.innerText("#profileTitle"),/P1\.75/);
    await p.goto(url+"mounts");await idle();
    await p.fill("#diameter","26");assert.ok(await p.isDisabled("#solid"));
    await p.click("#apply");await idle();
    console.log("Oversize",await p.innerText("#feedback"));
    assert.ok(await p.isDisabled("#solid")&&await p.isDisabled("#obj"));
    assert.ok(await p.isEnabled("#undo"));
    await p.click("#undo");await idle();
    assert.ok(await p.isEnabled("#solid")&&await p.isEnabled("#redo"));
    await p.click("#redo");await idle();
    assert.ok(await p.isDisabled("#solid"));
    await p.click("#undo");await idle();
    await p.fill("#depth","35");await p.click("#apply");await idle();
    assert.match(await p.innerText("#feedback"),/too deep/);
    await p.click("#revert");assert.equal(await p.inputValue("#depth"),"5");
    await p.selectOption("#kind","spotface");
    await p.fill("#depth","2.5");await p.fill("#diameter","19");
    await p.selectOption("#side","high");
    await p.click("#apply");await idle();
    assert.ok(await p.isEnabled("#solid"));
    await p.click("#keep");await p.reload();await idle();
    assert.equal(await p.inputValue("#kind"),"spotface");
    assert.equal(await p.inputValue("#side"),"high");
    const saved=await p.evaluate(()=>localStorage.getItem("dx3d.features.v1/mounts"));
    await p.fill("#depth","2.7");await p.click("#apply");await idle();
    await p.evaluate(()=>localStorage.removeItem("dx3d.features.v1/mounts"));
    await p.click("#keep");assert.match(await p.innerText("#feedback"),/another tab/);
    assert.equal(await p.evaluate(()=>localStorage.getItem("dx3d.features.v1/mounts")),null);
    await p.evaluate(data=>localStorage.setItem("dx3d.features.v1/mounts",data),saved);
    await p.reload();await idle();
    assert.equal(await p.inputValue("#depth"),"2.5");
    await p.setViewportSize({width:390,height:844});await shot("mobile");
    assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth));
    assert.deepEqual(errors,[]);
    console.log("Passed profile edits, material guard, undo, persistence, exports and mobile sizing.");
  }catch(e){console.error(errors,await p.innerText("#feedback"));await shot("error");throw e;}
  finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

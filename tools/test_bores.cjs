const assert=require("node:assert/strict"),fs=require("node:fs");
const {chromium}=require("playwright");
(async()=>{
  fs.mkdirSync(".work",{recursive:true});
  const browser=await chromium.launch({channel:"chrome"});
  const p=await browser.newPage({viewport:{width:1540,height:956}});
  const stem=".work/"+(process.argv[3]||"bores")+"-";
  const errors=[];
  p.on("pageerror",e=>errors.push(e.message));
  p.on("console",e=>{if(e.type()==="error")console.error(e.text().slice(0,200));});
  async function save(button,key){
    const d=p.waitForEvent("download");
    await p.click(button);
    await(await d).saveAs(stem+key);
  }
  const stage=label=>p.locator("#stage").screenshot({path:stem+label+".png"});
  const address="http://127.0.0.1:"+process.argv[2]+"/";
  try{
    await p.goto(address+"bores.html");
    await p.waitForSelector("#solid:enabled,#feedback.warn");
    console.log(await p.innerText("#feedback"),await p.innerText("#metrics"));
    assert.ok(await p.isEnabled("#solid"));
    assert.match(await p.innerText("#metrics"),/720 \/ 720/);
    await p.screenshot({path:stem+"page.png"});
    await stage("pair");
    await p.click("#axis");await stage("front");
    await p.click("[data-mode=after]");await stage("holes");
    await p.click("#fit");await stage("finished");
    await p.fill("#cut","50");await stage("section");
    await save("#solid","bored.stl");await save("#obj","cage.obj");
    const plan=JSON.parse(fs.readFileSync(stem+"cage.obj","utf8").split("\n")[1].split("v1 ")[1]);
    assert.deepEqual(plan.map(b=>b.radius),[5.5,5.5,9]);
    await p.click("#fit");await p.click("[data-mode=cage]");await stage("cage");
    await p.click("[data-mode=before]");await stage("raw");
    await p.setViewportSize({width:390,height:844});await p.reload();
    await p.waitForSelector("#solid:enabled");
    assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth));
    await p.screenshot({path:stem+"mobile.png"});
    if(process.argv[4]==="project"){
      await p.setViewportSize({width:1540,height:956});
      await p.goto(address+"studio.html?wrap=1");
      await p.waitForSelector("#commitEdit:enabled",{timeout:120000});
      await save("#obj","draft.obj");
      await p.click("#commitEdit");await p.waitForSelector("#openBores:visible");
      await p.click("#openBores");await p.waitForSelector("#solid:enabled,#feedback.warn");
      console.log(await p.innerText("#feedback"));
      assert.ok(await p.isEnabled("#solid"));
      await save("#obj","saved.obj");await save("#solid","saved.stl");
      assert.ok(fs.readFileSync(stem+"draft.obj").equals(fs.readFileSync(stem+"saved.obj")));
      await p.click("#back");await p.waitForSelector("#openBores:visible");
    }
    assert.deepEqual(errors,[]);
    console.log("Passed boolean cuts, section, views, exports and mobile sizing.");
  }catch(e){console.error(errors,await p.innerText("#feedback"));throw e;}
  finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

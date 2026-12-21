const {chromium}=require("playwright"),fs=require("node:fs"),assert=require("node:assert/strict");
(async()=>{
  fs.mkdirSync(".work",{recursive:true});
  const browser=await chromium.launch({channel:"chrome"});
  const p=await browser.newPage({viewport:{width:1540,height:1040}});
  const stem=".work/"+(process.argv[3]||"seat")+"-";
  const errors=[];
  p.on("pageerror",e=>errors.push(e.message));
  const shot=async label=>{await p.evaluate(()=>scrollTo(0,0));await p.screenshot({path:stem+label+".png"});};
  const stage=label=>p.locator("#stage").screenshot({path:stem+label+".png"});
  const idle=()=>p.waitForSelector("#loading[hidden]",{state:"attached",timeout:35000});
  async function save(button,key){
    const d=p.waitForEvent("download");await p.click(button);await(await d).saveAs(stem+key);
  }
  const url="http://127.0.0.1:"+process.argv[2]+"/bearing.html";
  try{
    await p.goto(url);await idle();await p.waitForSelector("#stl:enabled",{timeout:8000});
    assert.equal(await p.innerText("#stress"),"11.80");
    await shot("app");await stage("drive");
    await save("#stl","final.stl");await save("#obj","cage.obj");await save("#json","report.json");
    await save("#ply","final.ply");
    assert.match(fs.readFileSync(stem+"final.ply").subarray(0,320).toString(),/stress_MPa/);
    await p.click("#steps button:first-child");await idle();
    assert.equal(await p.innerText("#stress"),"15.95");
    await save("#stl","start.stl");await save("#obj","start.obj");
    await p.click("#play");
    await p.waitForFunction(()=>document.getElementById("rightLabel").textContent.includes("MOVING TO PASS 1"));
    await p.waitForFunction(()=>document.getElementById("pass").textContent==="Pass 3",{timeout:20000});
    for(const mode of ["stress","solid","section","growth"]){
      await p.click("[data-mode="+mode+"]");await idle();await stage(mode);
      if(mode==="stress"){await shot("stress-page");await p.click("#whole");await stage("whole");await p.click("#focus");}
    }
    for(let i=0;i<4;i++){await p.click("#steps button:nth-child("+(i+1)+")");await idle();await stage("growth"+i);}
    await p.click("#whole");await stage("arm");await p.click("#focus");
    await p.click("#checks summary");assert.equal(await p.locator("#audit tbody tr").count(),6);
    await p.setViewportSize({width:390,height:844});await shot("mobile");
    assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth));
    if(process.argv[4]==="live"){
      await p.setViewportSize({width:1540,height:1040});
      await p.click("[data-mode=drive]");
      await p.selectOption("#direction","up");await p.click("#run");
      await p.waitForSelector("#run:enabled",{timeout:180000});
      console.log(await p.innerText("#feedback"));
      assert.match(await p.innerText("#feedback"),/Completed 3/);
      await stage("up");await save("#json","up.json");
      const up=JSON.parse(fs.readFileSync(stem+"up.json"));
      assert.ok(up.up&&up.steps[3].grids[0].checks[0].direction===5);
      await p.click("#run");await p.click("#stop");assert.ok(await p.isEnabled("#stl"));
      await p.goto(url.replace("bearing.html","bores.html?features=mounts"));
      await p.waitForSelector("#adapt:enabled");
      await p.click("#bores button:nth-child(3)");
      await p.fill("#diameter","23");await p.selectOption("#side","high");
      assert.ok(await p.isDisabled("#adapt"));
      await p.click("#apply");await p.waitForSelector("#adapt:enabled");
      const tab=p.context().waitForEvent("page");
      await p.click("#adapt");
      const custom=await tab;
      await custom.waitForSelector("#run:enabled",{timeout:180000});
      console.log(await custom.innerText("#lock"),await custom.innerText("#feedback"));
      assert.match(await custom.innerText("#lock"),/23 × 7 mm · High/);
      assert.ok(await custom.isEnabled("#stl"));
      assert.ok(await custom.locator("#steps button").count()>=2);
      await custom.close();
    }
    assert.deepEqual(errors,[]);
    console.log("Passed replay, inspection, geometry downloads and responsive layout.");
  }catch(e){console.error(errors,await p.innerText("#feedback"));await shot("error");throw e;}
  finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

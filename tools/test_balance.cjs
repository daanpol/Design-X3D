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
  const url="http://127.0.0.1:"+process.argv[2]+"/bearing.html?balance=1";
  try{
    await p.goto(url);await idle();await p.waitForSelector("#stl:enabled",{timeout:8000});
    assert.equal(await p.innerText("#stress"),"11.58");
    await shot("app");await stage("material");assert.match(await p.innerText("#account"),/3.90 g/);await p.click("[data-mode=drive]");await idle();await stage("drive");
    await save("#stl","final.stl");await save("#obj","cage.obj");await save("#json","report.json");
    await save("#ply","final.ply");
    await p.click("#verification summary");
    assert.equal(await p.locator("#proof tbody tr").count(),6);
    await p.locator("#verification").screenshot({path:stem+"proof.png"});
    if(process.argv[4]==="live"||process.argv[4]==="verify"){
      await p.click("#verify");
      await p.waitForSelector("#verify:enabled",{timeout:180000});
      assert.equal(await p.locator("#proof tbody tr").count(),4);
      await save("#saveProof","proof.json");
      const report=JSON.parse(fs.readFileSync(stem+"proof.json"));
      assert.ok(report.grids[1][1].p95<report.grids[1][0].p95);
      console.log("New 0.5 mm check",report.grids[1][1].cells,report.grids[1][1].p95);
    }
    await p.click("#verification summary");
    assert.match(fs.readFileSync(stem+"final.ply").subarray(0,320).toString(),/stress_MPa/);
    await p.click("#steps button:first-child");await idle();
    assert.equal(await p.innerText("#stress"),"15.95");
    await save("#stl","start.stl");await save("#obj","start.obj");
    await p.click("[data-mode=growth]");await p.click("#play");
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
      await p.click("[data-mode=pins]");await idle();
      const bounds=await p.locator("#stage").boundingBox();
      await p.mouse.click(bounds.x+.22*bounds.width,bounds.y+.5*bounds.height);
      assert.match(await p.innerText("#pinCount"),/^1 /);
      await stage("pins");
      await p.reload();await p.waitForSelector("#play:enabled");
      assert.ok(await p.isDisabled("#stl"));
      await p.click("[data-mode=pins]");await idle();
      assert.match(await p.innerText("#pinCount"),/^1 /);
      await p.selectOption("#direction","both");
      await p.selectOption("#passes","1");
      await p.click("#run");
      await p.waitForSelector("#run:enabled",{timeout:180000});
      console.log(await p.innerText("#feedback"));
      assert.match(await p.innerText("#feedback"),/Completed 1/);
      await save("#json","pinned.json");
      const pinned=JSON.parse(fs.readFileSync(stem+"pinned.json"));
      assert.ok(pinned.transfer.reverse&&pinned.steps[1].grids[0].checks.length===3);
      assert.ok(pinned.steps[1].inspection.locked>0);
      assert.equal(pinned.steps[1].inspection.locked,pinned.steps[0].inspection.locked);
      await p.click("[data-mode=pins]");await p.click("#popPin");
      assert.match(await p.innerText("#pinCount"),/^0 /);
      await p.fill("#budget","100");await p.click("#run");
      await p.waitForSelector("#run:enabled",{timeout:120000});
      const msg=await p.innerText("#feedback");console.log(msg);
      assert.match(msg,/mass cap/);
      assert.equal(await p.locator("#steps button").count(),1);
    }
    assert.deepEqual(errors,[]);
    console.log("Passed replay, inspection, geometry downloads and responsive layout.");
  }catch(e){console.error(errors,await p.innerText("#feedback"));await shot("error");throw e;}
  finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

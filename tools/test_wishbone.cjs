const {chromium}=require("playwright"),fs=require("node:fs"),assert=require("node:assert/strict"),crypto=require("node:crypto");
(async()=>{
  fs.mkdirSync(".work",{recursive:true});
  const report=JSON.parse(fs.readFileSync("wwwroot/examples/mx5/study.json"));
  const prefix=".work/"+(process.argv[3]||"test26")+"-";
  const browser=await chromium.launch({channel:"chrome"});
  const p=await browser.newPage({viewport:{width:1540,height:1010}});
  const shot=async label=>p.screenshot({path:prefix+label+".png"});
  const stage=async label=>p.locator("#stage").screenshot({path:prefix+label+".png"});
  const save=async(button,name)=>{
    const dl=p.waitForEvent("download");await p.click("#"+button);await(await dl).saveAs(prefix+name);
  };
  const errors=[];
  p.on("pageerror",e=>errors.push(e.message));
  try{
    await p.goto("http://127.0.0.1:"+Number(process.argv[2])+"/wishbone.html");
    await p.waitForFunction(()=>document.querySelector("#busy").hidden||!document.querySelector("#busy").innerText.startsWith("Checking"));
    if(await p.isVisible("#busy"))throw Error(await p.innerText("#busy"));
    await shot("app");await stage("loads");
    await p.selectOption("#cases","3");await stage("turn");
    const before=await p.innerHTML("#arrows");
    await p.click("#plan");
    assert.notEqual(before,await p.innerHTML("#arrows"));
    await p.click("#reset");
    for(const mode of ["shape","part","stress"]){
      await p.click("#modes [value="+mode+"]");await stage(mode);
    }
    await p.selectOption("#cases","1");await stage("bump");
    if(report.relief){
      await p.click("#hot");
      await stage("detail");
      assert.equal(await p.getAttribute("#modes [value=relief]","aria-pressed"),"true");
      await p.click("#modes [value=stress]");
    }
    for(const [i,s] of report.pair.entries()){
      await p.click("#which [value='"+i+"']");
      for(const [k,c] of report.cases.entries()){
        await p.selectOption("#cases",String(k));
        for(const [j,key] of ["p2","gpu"].entries()){
          const t=await p.locator("#results tbody tr").nth(j).innerText();
          assert.ok(t.includes(s[key].checks[k].move.toFixed(3)));
          assert.ok(t.includes(s[key].checks[k].peak.toFixed(1)));
        }
      }
      await save("download",i+".stl");
      assert.equal(crypto.createHash("sha256").update(fs.readFileSync(prefix+i+".stl")).digest("hex"),s.part.hash);
    }
    await save("csv","loads.csv");
    assert.equal(fs.readFileSync(prefix+"loads.csv","utf8").split("\n").length,57);
    await p.click("summary");
    for(const [j,btn] of (await p.locator("#rank button").all()).entries()){
      await btn.click();
      assert.equal(await p.isDisabled("#download"),!!report.rows[j].preview);
    }
    await p.click("#which [value='1']");await p.click("#modes [value=loads]");
    await p.selectOption("#cases","1");
    await p.evaluate(()=>scrollTo(0,0));await p.setViewportSize({width:390,height:844});await shot("mobile");
    assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth));
    assert.deepEqual(errors,[]);
    console.log(report.pair.length,"STLs, 7 events, 10 candidates, 2 solvers, projection, force export and mobile passed");
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

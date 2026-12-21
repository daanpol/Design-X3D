const {chromium}=require("playwright");
const fs=require("node:fs"),assert=require("node:assert/strict"),crypto=require("node:crypto");
(async()=>{
  fs.mkdirSync(".work",{recursive:true});
  const browser=await chromium.launch({channel:"chrome"});
  const p=await browser.newPage({viewport:{width:1500,height:940}});
  const stem=".work/"+(process.argv[3]||"dual")+"-";
  const errors=[];
  p.on("pageerror",e=>{errors.push(e.message);console.log(String(e));});
  const shot=async label=>p.screenshot({path:stem+label+".png"});
  const stages=async label=>p.locator("#stage").screenshot({path:stem+label+".png"});
  const run=JSON.parse(fs.readFileSync("wwwroot/examples/compare.json"));
  const idle=async()=>{
    await p.waitForFunction(()=>document.querySelector("#loading").hidden||
      !document.querySelector("#loading").textContent.startsWith("Checking"),null,{timeout:35000});
    if(await p.isVisible("#loading"))throw Error(await p.innerText("#loading"));
  };
  const save=async(button,name)=>{
    const dl=p.waitForEvent("download");await p.click("#"+button);await(await dl).saveAs(stem+name);
  };
  try{
    await p.goto("http://127.0.0.1:"+process.argv[2]+"/compare.html");
    await idle();
    await shot("app");await stages("arm");
    await p.click("#views button[value=seat]");await stages("seat");
    await p.click("#wire");await stages("mesh");
    await p.click("#locate");
    await p.waitForFunction(()=>document.querySelector("#hint").textContent.includes("Δ"));
    await stages("slice");await shot("slice-page");
    await p.click("#maximum");
    assert.ok((await p.innerText("#hint")).includes(run.parts[2].local.checks[0].matched.seatPeak.toFixed(2)));
    await stages("peak");await shot("peak-page");
    await p.click("#levels button[value=fine]");await idle();
    assert.equal(await p.innerText("#headline"),run.parts[2].fine.checks[0].matched.p95.toFixed(2));
    await p.focus("#plane");await p.keyboard.press("Home");
    await p.locator("#points").hover();assert.match(await p.innerText("#hint"),/H8/);
    await p.click("#views button[value=arm]");await p.click("#wire");
    await p.click("summary");
    for(const i of [0,1,2]){
      await p.click("#designs button[value='"+i+"']");await idle();
      const rec=run.parts[i];
      for(const k of [1,0]){
        await p.click("#cases button[value='"+k+"']");
        assert.equal(await p.innerText("#headline"),(rec.local||rec.fine).checks[k].matched.p95.toFixed(2));
        if(i===2 && k===1)await stages("axial");
      }
      await save("stl",i+".stl");
      assert.equal(crypto.createHash("sha256").update(fs.readFileSync(stem+i+".stl")).digest("hex"),rec.hash);
      await save("csv",i+".csv");
      assert.equal(fs.readFileSync(stem+i+".csv","utf8").split("\n").length,run.common+1);
    }
    await p.click("summary");await p.setViewportSize({width:390,height:844});await p.evaluate(()=>scrollTo(0,0));
    await shot("mobile");
    assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth));
    assert.deepEqual(errors,[]);
    console.log("Matched fields, loads, views, STL downloads, probe rows and mobile layout passed.");
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

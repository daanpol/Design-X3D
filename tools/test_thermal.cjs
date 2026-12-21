const {chromium}=require("playwright"),assert=require("node:assert/strict"),fs=require("node:fs");
(async()=>{
  const browser=await chromium.launch({channel:"chrome"});
  const p=await browser.newPage({viewport:{width:1460,height:1010}});
  const stem=".work/"+(process.argv[3]||"thermal")+"-";
  const errors=[];
  p.on("pageerror",e=>errors.push(String(e)));
  const results=JSON.parse(fs.readFileSync("wwwroot/examples/thermal.json")).cases;
  try{
    await p.goto("http://127.0.0.1:"+Number(process.argv[2])+"/thermal.html");
    await p.waitForFunction(()=>document.querySelector("#headline").textContent!=="—");
    for(const i of [2,0,1]){
      await p.click("#designs button[value='"+i+"']");
      assert.equal(await p.innerText("#headline"),results[i].hot.toFixed(3));
      await p.screenshot({path:stem+i+".png"});
      await p.locator("#thermal").hover();
      assert.match(await p.innerText("#cursor"),/T /);
      await p.click("#flow");await p.click("#vectors");
      await p.screenshot({path:stem+i+"-speed.png"});
      await p.click("#temp");await p.click("#vectors");
      const d=p.waitForEvent("download");await p.click("#csv");await(await d).saveAs(stem+i+".csv");
      const rows=fs.readFileSync(stem+i+".csv","utf8").split("\n").slice(1);
      assert.deepEqual(rows.flatMap(r=>r.split(",").slice(2).map(Number)),results[i].values);
    }
    await p.setViewportSize({width:390,height:844});await p.evaluate(()=>scrollTo(0,0));
    await p.screenshot({path:stem+"mobile.png"});
    assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth));
    assert.deepEqual(errors,[]);
    console.log("Passed thermal inspection, three recorded fields, CSV and mobile layout.");
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

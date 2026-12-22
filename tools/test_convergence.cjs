const assert=require("node:assert/strict"),fs=require("node:fs");
const {chromium}=require("playwright");

(async()=>{
  fs.mkdirSync(".work",{recursive:true});
  const browser=await chromium.launch({channel:"chrome"});
  const page=await browser.newPage({viewport:{width:1380,height:1150}});
  const errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  page.on("response",response=>{if(!response.ok())errors.push(response.status()+" "+response.url());});
  const shown=()=>page.waitForFunction(()=>document.querySelector(".mr-marker:not([hidden])")&&document.querySelector("canvas")?.width>300);
  const shot=async n=>page.screenshot({path:".work/convergence-"+n+".png",fullPage:true});
  try{
    await page.goto("http://127.0.0.1:"+Number(process.argv[2])+"/convergence.html");
    await shown();
    await shot("app");
    assert.equal(await page.locator("tbody tr").count(),4);
    assert.match(await page.innerText(".mr-status"),/Unresolved/);
    const arm=await page.innerText("#subtitle");
    await page.click("[data-wire]");await shown();
    await page.click("[data-focus]");await shown();
    await page.locator(".mr-view").screenshot({path:".work/convergence-detail.png"});
    await page.click("[data-focus]");await shown();
    await page.click("#start");await shown();
    assert.notEqual(await page.innerText("#subtitle"),arm);
    await page.selectOption("#meshPanel select","1");await shown();
    await page.locator("tbody button").first().click();await shown();
    assert.match(await page.innerText(".mr-info small"),/First P2/i);
    await shot("start");
    await page.setViewportSize({width:390,height:850});await shot("phone");
    assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
    assert.deepEqual(errors,[]);
    console.log("Passed recorded meshes, hotspot zoom, wire overlay, revision, level and load selection, and mobile layout.");
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

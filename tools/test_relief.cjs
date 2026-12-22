const assert=require("node:assert/strict"),fs=require("node:fs");
const {chromium}=require("playwright");

(async()=>{
  fs.mkdirSync(".work",{recursive:true});
  const browser=await chromium.launch({channel:"chrome"});
  const page=await browser.newPage({viewport:{width:1380,height:1200}});
  const errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  page.on("response",response=>{if(!response.ok())errors.push(response.status()+" "+response.url());});
  const shown=()=>page.waitForFunction(()=>document.querySelector(".mr-marker:not([hidden])")&&document.querySelector("canvas")?.width>300);
  try{
    await page.goto("http://127.0.0.1:"+Number(process.argv[2])+"/relief.html");
    await shown();
    const parts=page.locator("#reliefPanel button");
    assert.equal(await parts.count(),3);
    assert.match(await page.textContent(".mr-source"),/6df181c9/);
    for(const [index,hash] of [[1,/05c5a947/],[2,/a99bd2f7/]]){
      await parts.nth(index).click();await shown();
      assert.match(await page.textContent(".mr-source"),hash);
      assert.match(await page.innerText("#reliefPanel .issue"),/unresolved/);
      assert.equal(await page.locator("tbody tr").count(),4);
      await page.selectOption("#meshPanel select","1");await shown();
      await page.locator("tbody button").first().click();await shown();
      assert.match(await page.innerText(".mr-info small"),/First P2/i);
      await page.locator("tbody button").last().click();await shown();
      await page.selectOption("#meshPanel select","0");await shown();
    }
    await page.screenshot({path:".work/relief31.png",fullPage:true});
    await page.click("[data-focus]");await shown();
    await page.click("[data-wire]");await shown();
    await parts.first().click();await shown();
    assert.match(await page.textContent(".mr-source"),/6df181c9/);
    await page.setViewportSize({width:390,height:900});
    await shown();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    assert.deepEqual(errors,[]);
    console.log("Three mesh histories, load selection, refinements, focus, wire and mobile layout passed.");
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

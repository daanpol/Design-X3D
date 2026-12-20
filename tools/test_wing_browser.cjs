// Read-only Playwright replay with Chrome. node tools/test_wing_browser.cjs 5230 <study>
const {chromium}=require("playwright");
const assert=require("node:assert/strict");
(async()=>{
  const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
  try{
    const p=await browser.newPage({viewport:{width:1460,height:1800}});
    const errors=[];
    p.on("pageerror",e=>errors.push(e.message));
    p.on("response",r=>{if(r.status()>=400)errors.push(r.url());});
    const url="http://127.0.0.1:"+process.argv[2]+"/wing.html?study="+process.argv[3];
    await p.goto(url);
    await p.waitForLoadState("networkidle");
    if(await p.isVisible("#loading"))throw Error(await p.innerText("#loading"));
    const buttons=p.locator("#steps button");
    const count=await buttons.count();
    assert.ok(count>1);
    const shot=async label=>{if(process.argv[4])await p.screenshot({path:".work/"+process.argv[4]+"-"+label+".png"});};
    await shot("full");
    if(process.argv[4])await p.locator("#steps").screenshot({path:".work/"+process.argv[4]+"-steps.png"});
    const ref=await p.getAttribute("#stl","href");
    await p.click("#compare");
    assert.notEqual(await p.getAttribute("#stl","href"),ref);
    await p.click("#compare");await p.click("#home");await shot("top");
    let km=0;
    for(let i=0;i<count;i++){
      await buttons.nth(i).click();
      const value=Number(await p.innerText("#distance"));
      assert.ok(value>=km);km=value;
      await p.click('[data-view="3"]');await p.click('[data-view="2"]');await p.click('[data-view="1"]');
    }
    await p.click("#play");
    await p.waitForFunction(()=>document.querySelector("#play").textContent==="Play steps");
    assert.equal(await p.getAttribute("#stl","href"),ref);
    await p.setViewportSize({width:390,height:900});
    await shot("phone");
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),390);
    assert.deepEqual(errors,[]);
    console.log(count,"models, playback passed",km);
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

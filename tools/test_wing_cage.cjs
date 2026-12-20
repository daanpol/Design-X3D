// Playwright playback, cage editing and lock checks in an isolated browser.
const {chromium}=require("playwright");
const assert=require("node:assert/strict");
(async()=>{
  const b=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
  try{
    const p=await b.newPage({viewport:{width:1460,height:1550}});
    const url="http://127.0.0.1:"+process.argv[2]+"/wing-cage.html?study="+process.argv[3];
    const errors=[];
    p.on("pageerror",err=>errors.push(err.message));
    p.on("response",r=>{if(r.status()>=400)errors.push(r.url());});
    await p.goto(url);
    await p.waitForLoadState("networkidle");
    if(await p.isVisible("#loading"))throw Error(await p.innerText("#loading"));
    const shot=async(sel,key)=>{if(process.argv[4])await p.locator(sel).screenshot({path:".work/"+process.argv[4]+"-"+key+".png"});};
    console.log(await p.innerText("#decision"),await p.innerText("#cross"));
    await shot("main","whole");await shot("#steps","steps");await shot(".bench","bench");
    const count=await p.locator("#steps button").count();
    assert.ok(count===5||count===6);
    await p.click("#expand");
    await shot("#steps","compare");
    await p.click("#expand");
    if(count===6){
      for(const i of [2,3,4,5]){
        await p.locator("#steps button").nth(i).click();
        await shot("#viewport","shape-"+i);
        await shot("#shapeSection","profile-"+i);
      }
    }
    await p.click('[data-angle="front"]');
    await shot("#viewport","front");
    await p.click("#split");assert.equal(await p.innerText("#size"),"11 × 5");
    await p.click("#split");
    await p.click('[data-view="body"]');await p.click('[data-angle="iso"]');
    await shot("#viewport","finish");
    await p.click('[data-view="cage"]');
    const original=await p.innerText("#distance");
    await p.locator("#sliders input").last().press("ArrowLeft");
    assert.equal(await p.innerText("#distance"),"—");
    assert.ok(!await p.isVisible("#stl"));
    await p.click("#prev");await p.click("#next");
    await p.reload();await p.waitForSelector("#sliders input");
    assert.equal(await p.innerText("#distance"),"—");
    await p.click("#reset");assert.equal(await p.innerText("#distance"),original);
    await p.setViewportSize({width:390,height:900});
    await shot("main","phone");
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),390);
    await p.click("#play");
    await p.waitForFunction(()=>document.querySelector("#play").textContent==="Play steps");
    assert.equal(await p.innerText("#distance"),original);
    assert.deepEqual(errors,[]);
    console.log("Wing cage playback and edits passed.");
  }finally{await b.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

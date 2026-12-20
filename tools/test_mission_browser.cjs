const {chromium}=require("playwright");
const assert=require("node:assert/strict");
(async()=>{
  const b=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
  try{
    const p=await b.newPage({viewport:{width:1460,height:1800}});
    const url="http://127.0.0.1:"+process.argv[2]+"/wing-mission.html?study="+process.argv[3];
    const errors=[];
    p.on("pageerror",err=>errors.push(err.message));
    p.on("response",r=>{if(r.status()>=400)errors.push(r.url());});
    await p.goto(url);
    await p.waitForLoadState("networkidle");
    if(await p.isVisible("#loading"))throw Error(await p.innerText("#loading"));
    const shot=async(sel,key)=>{if(process.argv[4])await p.locator(sel).first().screenshot({path:".work/"+process.argv[4]+"-"+key+".png"});};
    console.log(await p.innerText("#headline"),await p.innerText("#threshold"));
    await shot(".bench","turn");await shot("#energy","energy");
    assert.equal(await p.locator("#steps button").count(),5);
    assert.equal(await p.locator("#rows tr").count(),5);
    await p.click("[data-view='4']");assert.ok(await p.isVisible("#rails"));
    await p.click("[data-angle='front']");await shot(".bench","cage");
    for(const mode of ["reference","light","active"]){
      await p.click("[data-model="+mode+"]");
      await p.waitForSelector("#workspace:not(.moving)");
      assert.ok((await p.getAttribute("#stl","download")).includes(mode));
    }
    const before=await p.innerText("#headline");
    await p.focus("#watts");await p.keyboard.press("Home");
    assert.notEqual(await p.innerText("#headline"),before);
    await p.click("#reset");assert.equal(await p.innerText("#headline"),before);
    await p.click("#play");await p.waitForTimeout(3300);await p.click("#play");
    assert.match(p.url(),/phase=cruise/);
    await p.click("#next");await p.waitForSelector("#workspace:not(.moving)");
    await p.click("[data-view='1']");
    await p.setViewportSize({width:390,height:840});
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    assert.deepEqual(errors,[]);
    console.log("Mission controls, animation and mobile layout passed.");
  }finally{await b.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

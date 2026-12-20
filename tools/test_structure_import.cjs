const assert=require("node:assert/strict");
const {chromium}=require("playwright");

// End-to-end local CAD recovery test. Creates a new immutable PLY import.
// Supply a closed PLY of the rotated reference flange from test_geometry.
(async()=>{
  const browser=await chromium.launch({channel:"chrome"});
  try{
    const p=await browser.newPage({viewport:{width:1460,height:1200}});
    const root="http://127.0.0.1:"+process.argv[2]+"/";
    const errors=[];
    p.on("pageerror",e=>errors.push(e.message));
    await p.goto(root+"import.html");
    await p.waitForSelector("#structure");
    const previous=await p.getAttribute("#structure","href");
    await p.setInputFiles("#file",process.argv[3]);
    await p.waitForFunction(old=>document.querySelector("#structure").getAttribute("href")!==old,previous);
    await p.click("[data-view=source]");
    await p.waitForFunction(()=>document.querySelector("#structure").href.includes("geometry=source"));
    const link=await p.getAttribute("#structure","href");
    const imported=root+link+"&res=40&force=10&view=compare";
    console.log(imported);
    await p.goto(imported);
    await p.waitForFunction(()=>document.querySelector("#feedback").textContent.length>0&&!document.querySelector("#run").hidden);
    assert.ok(await p.isEnabled("#run"),await p.innerText("#feedback"));
    await p.click("#run");
    await p.waitForFunction(()=>!document.querySelector("#run").hidden);
    assert.ok(await p.isVisible("#comparison"),await p.innerText("#feedback"));
    assert.ok(await p.isVisible("#pairLabels"));
    console.log(await p.innerText("#device"),await p.innerText("#results"));
    if(process.argv[4]){
      const stem=".work/"+process.argv[4]+"-ply";
      await p.selectOption("#display","plain");
      await p.locator(".view").screenshot({path:stem+".png"});
      for(const [id,extension] of [["export","stl"],["report","json"]]){
        const download=p.waitForEvent("download");
        await p.click("#"+id);
        await (await download).saveAs(stem+"."+extension);
      }
    }
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

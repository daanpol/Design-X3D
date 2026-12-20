const assert=require("node:assert/strict");
const {chromium}=require("playwright");
const fs=require("node:fs");
(async()=>{
  const browser=await chromium.launch({channel:"chrome"});
  try{
    const p=await browser.newPage({viewport:{width:1460,height:1520}});
    const root="http://127.0.0.1:"+process.argv[2]+"/";
    const stem=".work/"+(process.argv[3]||"generated");
    const errors=[];
    p.on("pageerror",e=>{errors.push(e.message);console.log(e.message);});
    p.on("console",m=>{if(m.type()==="error")console.log(m.text().slice(0,200));});
    const capture=(key,sel=".view")=>p.locator(sel).screenshot({path:stem+"-"+key+".png"});
    async function save(button,key){
      const f=p.waitForEvent("download");
      await p.click(button);
      await (await f).saveAs(stem+"-"+key);
    }
    const query="?demo=1&multi=1&view=compare&steps=16&precondition=mg";
    await p.goto(root+"structure.html"+query);
    await p.waitForFunction(()=>!document.querySelector("#run").hidden);
    console.log(await p.innerText("#feedback"));
    assert.ok(await p.isVisible("#comparison"));
    assert.match(await p.innerText("#device"),/levels/);
    console.log(await p.innerText("#results"),await p.innerText("#caseReview"));
    await capture("comparison",".bench");
    await save("#export","binary.stl");
    for(const mode of ["smooth","gyroid"]){
      await p.click("#"+mode);
      await p.waitForFunction(()=>!document.querySelector("#smooth").disabled);
      console.log(await p.innerText("#finishStatus"));
      assert.ok(!await p.locator("#finishStatus.alert").count());
      assert.ok(await p.isVisible("#finishBar"));
      await save("#saveFinish",mode+".stl");
      await capture(mode);
      await p.click("#verify");
      await p.waitForFunction(()=>!document.querySelector("#verify").disabled,null,{timeout:100000});
      console.log(mode,await p.innerText("#verification"));
      await save("#report",mode+".json");
      if(mode==="gyroid"){
        await p.locator("#cut").evaluate(el=>{el.value=46;el.dispatchEvent(new Event("input"));});
        await capture("section");
        await capture("studio",".bench");
        await save("#report","study.json");
      }
    }
    const data=JSON.parse(fs.readFileSync(stem+"-study.json"));
    assert.equal(data.final.checks.length,2);
    for(const mode of ["smooth","gyroid"]){
      const {finish}=JSON.parse(fs.readFileSync(stem+"-"+mode+".json"));
      assert.equal(finish.verification?.checks?.length,2);
      assert.ok(finish.verification.checks.every(c=>c.relative<.001));
    }
    assert.ok(data.final.checks.every(r=>r.relative<.001));
    assert.ok(data.zones.every((z,i)=>!z||data.final.mask[i]));
    assert.equal(data.features.filter(f=>f.on).length,3);
    await p.click("[data-model=original]");
    await p.selectOption("#display","zones");
    await p.click("summary");await capture("locks",".bench");
    await p.click("#cases button");
    assert.ok(!await p.isVisible("#comparison"));
    assert.ok(!await p.isVisible("#finishBar"));
    await p.setViewportSize({width:390,height:840});
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

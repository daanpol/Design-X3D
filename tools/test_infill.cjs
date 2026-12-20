const assert=require("node:assert/strict");
const fs=require("node:fs");
const {chromium}=require("playwright");
(async()=>{
  fs.mkdirSync(".work",{recursive:true});
  const browser=await chromium.launch({channel:"chrome"});
  try{
    const p=await browser.newPage({viewport:{width:1440,height:910}});
    const root="http://127.0.0.1:"+process.argv[2]+"/",stem=".work/"+(process.argv[3]||"fixed");
    const errors=[];
    p.on("pageerror",e=>errors.push(e.message));
    await p.goto(root+"infill.html");
    const request=p.waitForRequest(r=>r.url().includes("/infill?"));
    await p.click("#run");
    const source=(await request).postDataBuffer();
    await p.waitForFunction(()=>!document.querySelector("#inputs").disabled);
    console.log(await p.innerText("#feedback"));
    assert.ok(await p.isEnabled("#save"));
    const pending=p.waitForEvent("download");
    await p.click("#save");
    await (await pending).saveAs(stem+"-fixed.stl");
    const data=fs.readFileSync(stem+"-fixed.stl");
    assert.ok(data.length>source.length);
    assert.ok(data.subarray(84,source.length).equals(source.subarray(84)));
    assert.equal(data.length,data.readUInt32LE(80)*50+84);
    await p.screenshot({path:stem+"-fixed.png"});
    await p.fill("#shell","0.5");
    assert.ok(await p.isDisabled("#save"));
    await p.goto(root+"design.html");
    assert.equal(await p.locator("#gyroid").count(),0);
    await p.waitForFunction(()=>!document.querySelector("#save").disabled);
    console.log("2D",await p.innerText("#volume"));
    const status=await p.evaluate(async()=>{
      const headers={"Content-Type":"application/json","X-Design-Run":"1"};
      const legacy={mode:"gyroid",depth:12,cell:9,minWall:.8,maxWall:1.6,density:Array(48*24).fill(1),
        size:[2,2,2],h:1,pitch:.3,origin:[0,0,0],flags:btoa("11111111"),stress:Array(8).fill(1),thin:1,thick:1.2,period:8};
      const statuses=[];
      for(const url of ["/topology","/structure/finish"])
        statuses.push((await fetch(url,{headers,method:"POST",body:JSON.stringify(legacy)})).status);
      return statuses;
    });
    assert.deepEqual(status,[400,400]);
    assert.deepEqual(errors,[]);
    console.log("Passed unchanged exterior, interior triangles, solid extrusion and rejected generative infill.");
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

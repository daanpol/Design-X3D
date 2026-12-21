const {chromium}=require("playwright"),assert=require("node:assert/strict"),fs=require("node:fs"),crypto=require("node:crypto");
(async()=>{
  fs.mkdirSync(".work",{recursive:true});
  const data=JSON.parse(fs.readFileSync("wwwroot/examples/repair.json"));
  const prefix=".work/"+(process.argv[3]||"test25")+"-";
  const browser=await chromium.launch({channel:"chrome"});
  const p=await browser.newPage({viewport:{width:1540,height:1010}});
  const shot=async label=>p.screenshot({path:prefix+label+".png"});
  const stage=async label=>p.locator("#stage").screenshot({path:prefix+label+".png"});
  const save=async(button,name)=>{
    const dl=p.waitForEvent("download");await p.click("#"+button);await(await dl).saveAs(prefix+name);
  };
  const errors=[];
  p.on("pageerror",e=>{errors.push(e.message);console.log(String(e));});
  try{
    await p.goto("http://127.0.0.1:"+Number(process.argv[2])+"/repair.html");
    await p.waitForFunction(()=>document.querySelector("#loading").hidden||!document.querySelector("#loading").innerText.startsWith("Rebuilding"),null,{timeout:35000});
    if(await p.isVisible("#loading"))throw Error(await p.innerText("#loading"));
    await shot("app");await stage("growth");
    await p.click("#full");await stage("wide");await p.click("#full");
    for(const mode of ["section","solid","stress","slice"]){
      await p.click("#views [value="+mode+"]");await stage(mode);
      if(mode==="section")console.log(await p.innerText("#legends"));
      if(mode==="slice"){
        assert.match(await p.innerText("#hint"),/Original peak/);
        await p.click("#nextPeak");
        assert.ok((await p.innerText("#hint")).includes(data.pair[1].refine.checks[0].matched.seatPeak.toFixed(2)));
        await stage("next");await p.click("#prior");
      }
    }
    await p.click("#views [value=stress]");
    for(const level of ["gpu","refine"]){
      await p.click("#cases [value="+level+"]");
      for(const k of [1,0]){
        await p.click("#loads [value='"+k+"']");
        assert.equal(await p.innerText("#headline"),data.pair[1][level].checks[k].matched.seatPeak.toFixed(2));
        if(!k)await stage(level+"-radial");
      }
    }
    await p.click("#play");
    await p.waitForFunction(()=>document.querySelector("#hint").innerText.startsWith("Interpolating"));
    await p.waitForFunction(()=>document.querySelector("#play").textContent.startsWith("▶"),null,{timeout:20000});
    assert.equal(await p.getAttribute("#views [value=stress]","aria-pressed"),"true");
    assert.ok((await p.locator("#progress").boundingBox()).height>32);
    for(const btn of await p.locator("#trials button").all())await btn.click();
    await save("stl","final.stl");await save("obj","final.obj");await p.click("summary");
    await save("csv","samples.csv");await save("source","before.stl");
    for(const [i,name] of ["before","final"].entries()){
      assert.equal(crypto.createHash("sha256").update(fs.readFileSync(prefix+name+".stl")).digest("hex"),data.pair[i].gpu.hash);
    }
    const rows=fs.readFileSync(prefix+"samples.csv","utf8").split("\n").slice(1).map(s=>s.split(",").map(Number));
    assert.equal(rows.length,data.common);
    for(const [k,name] of ["gpu","refine"].entries())for(const [i,part] of data.pair.entries())for(const load of [0,1]){
      const peak=Math.max(...rows.map(v=>v[3+load*4+i*2+k]));
      assert.ok(Math.abs(peak-part[name].checks[load].matched.seatPeak)<.00001);
    }
    await p.click("summary");await p.click("#views [value=growth]");
    await p.evaluate(()=>scrollTo(0,0));await p.setViewportSize({width:390,height:844});await shot("mobile");
    assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth));
    assert.ok((await p.locator("#leftLabel").boundingBox()).x<(await p.locator("#rightLabel").boundingBox()).x);
    assert.deepEqual(errors,[]);
    console.log("Passed replay, trials, both solvers and loads, paired peaks, STL downloads and mobile layout.");
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

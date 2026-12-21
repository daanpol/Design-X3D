const {chromium}=require("playwright");
const fs=require("node:fs"),assert=require("node:assert/strict"),crypto=require("node:crypto");
(async()=>{
  fs.mkdirSync(".work",{recursive:true});
  const data=JSON.parse(fs.readFileSync("wwwroot/examples/titanium/study.json"));
  const prefix=".work/"+(process.argv[3]||"test27")+"-";
  const browser=await chromium.launch({channel:"chrome"});
  const p=await browser.newPage({viewport:{width:1540,height:1010}});
  const shot=async label=>p.screenshot({path:prefix+label+".png"});
  const errors=[];
  p.on("pageerror",e=>errors.push(e.message));
  const save=async(button,name)=>{
    const event=p.waitForEvent("download");await p.click("#"+button);
    await (await event).saveAs(prefix+name);
  };
  const mode=k=>p.click("#modes [value="+k+"]");
  const history=i=>p.click("#which [value='"+i+"']");
  try{
    await p.goto("http://127.0.0.1:"+Number(process.argv[2])+"/titanium.html");
    await p.waitForFunction(()=>document.querySelector("#busy").hidden||!document.querySelector("#busy").innerText.startsWith("Checking"));
    if(await p.isVisible("#busy"))throw Error(await p.innerText("#busy"));
    await shot("app");
    assert.equal(await p.locator("#envelope tbody tr").count(),10);
    for(const k of ["shape","detail","stress"]){await mode(k);await shot(k);}
    await p.selectOption("#cases","3");
    await shot("turn");
    const before=await p.innerHTML("#arrows");
    await p.click("#side");
    assert.notEqual(before,await p.innerHTML("#arrows"));
    await p.click("#top");await p.click("#reset");
    for(const [i,s] of data.models.entries()){
      await history(i);
      for(const [k,c] of data.cases.entries()){
        await p.selectOption("#cases",String(k));
        for(const [j,key] of ["gpu","p2"].entries()){
          const t=await p.locator("#results tbody tr").nth(j).innerText();
          for(const [q,d] of [["move",3],["p95",1],["peak",1]])assert.ok(t.includes(s[key].checks[k][q].toFixed(d)));
        }
      }
      await p.click("#worst");
      assert.equal(Number(await p.inputValue("#cases")),s.gpu.checks.concat(s.p2.checks).sort((a,b)=>b.move-a.move)[0].k);
      await save("download",i+".stl");
      assert.equal(crypto.createHash("sha256").update(fs.readFileSync(prefix+i+".stl")).digest("hex"),s.part.hash);
    }
    await save("csv","results.csv");
    assert.equal(fs.readFileSync(prefix+"results.csv","utf8").split("\n").length,71);
    await p.check("#bulk");assert.ok(await p.isDisabled("#inspect"));
    await p.uncheck("#bulk");
    await p.fill("#weight","2.8");
    await p.click("#inspect");
    assert.match(await p.innerText("#caption"),/Sprint/i);
    await p.fill("#travel","0.5");
    assert.ok(await p.isDisabled("#inspect"));
    await p.click("#defaults");
    assert.equal(await p.locator("#rank tbody button").count(),18);
    assert.equal(await p.locator("#rank tbody button").first().innerText(),"Gusset");
    for(const r of data.rows){
      await p.click('#rank button[value="'+r.id+'"]');
      assert.equal(await p.isDisabled("#download"),!!r.preview);
      if(r.intersections)assert.match(await p.innerText("#note"),/Rejected/);
    }
    await p.click("#inspect");await p.evaluate(()=>scrollTo(0,0));
    await p.setViewportSize({width:390,height:844});
    await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
    await shot("mobile");
    assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth));
    await mode("stress");
    assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth));
    assert.deepEqual(errors,[]);
    console.log("4 models, 7 events, 2 solvers, 18 screens, filter exclusions, SHA-256, CSV and mobile passed");
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

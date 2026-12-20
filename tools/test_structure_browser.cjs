const assert=require("node:assert/strict");
const {chromium}=require("playwright");
(async()=>{
  const browser=await chromium.launch({channel:"chrome"});
  try{
    const p=await browser.newPage({viewport:{width:1460,height:1550}});
    const url="http://127.0.0.1:"+process.argv[2]+"/structure.html";
    const errors=[];
    p.on("pageerror",err=>{errors.push(err.message);console.log(err.message);});
    p.on("response",r=>{if(r.status()>=400)errors.push(r.url());});
    const shot=async(sel,key)=>{if(process.argv[3])await p.locator(sel).screenshot({path:".work/"+process.argv[3]+"-"+key+".png"});};
    async function done(){
      await p.waitForFunction(()=>!document.querySelector("#run").hidden);
      if(!await p.isVisible("#comparison"))throw Error(await p.innerText("#feedback"));
      console.log(await p.innerText("#device"),await p.innerText("#results"));
    }
    await p.goto(url+"?demo=1");
    await done();
    const analytical=await p.evaluate(async()=>{
      const {grid}=await import("./volume.mjs");
      const {problem,cpuSolver}=await import("./elastic.mjs");
      const {gpuSolver}=await import("./elastic-gpu.mjs");
      const g=grid([8,3,2],[13,-7,31],5,()=>true);
      const s={E:70000,nu:0,force:900,fixed:0,loaded:1,direction:1,marks:[],density:2.7};
      const p=problem(g,s),gpu=await gpuSolver(p);
      const sys=p.system(new Uint8Array(p.n).fill(1),true);
      const u=await gpu.solve(sys),v=await cpuSolver(p)(sys);
      const {peak,maxMove,relative}=p.measure(u,sys);
      gpu.close();
      return {peak,maxMove,relative,delta:Math.max(...u.map((x,i)=>Math.abs(x-v[i])))};
    });
    console.log("GPU axial patch",analytical);
    assert.ok(Math.abs(analytical.peak-6)<.001);
    assert.ok(Math.abs(analytical.maxMove-40*6/70000)<1e-7);
    assert.ok(analytical.delta<1e-7&&analytical.relative<1e-4);
    await shot("main","whole");await shot(".bench","final");
    await p.selectOption("#display","stress");await shot(".view","stress");
    await p.click("[data-model=pair]");await shot(".view","pair");
    assert.ok(await p.isVisible("#pairLabels"));
    assert.equal(await p.innerText("#iteration"),"24 / 24");
    await p.click("[data-model=original]");await shot(".view","original");
    await p.click("#play");await p.waitForTimeout(650);
    await p.click("#play");
    assert.equal(await p.getAttribute("[data-model=density]","aria-pressed"),"true");
    const downloaded=p.waitForEvent("download");
    await p.click("#export");
    const saved=await downloaded,path=await saved.path();
    if(process.argv[3]){
      await saved.saveAs(".work/"+process.argv[3]+"-arm.stl");
      const report=p.waitForEvent("download");
      await p.click("#report");
      await (await report).saveAs(".work/"+process.argv[3]+"-arm.json");
    }
    const before=await p.innerText("#locked");
    await p.click("[data-mark='4']");
    const box=await p.locator("#part").boundingBox();
    await p.mouse.click(box.x+box.width*.5,box.y+box.height*.5);
    assert.ok(await p.isDisabled("#res"));
    assert.notEqual(await p.innerText("#locked"),before);
    await p.click("#undo");
    assert.equal(await p.innerText("#locked"),before);
    await p.setInputFiles("#file",path);
    await p.waitForFunction(()=>!document.querySelector("#run").hidden);
    assert.match(await p.innerText("#size"),/3,841 cells/);
    await p.click("#sample");
    await p.selectOption("#res","16");
    await p.selectOption("#steps","8");
    await p.selectOption("#engine","cpu");
    await p.click("#run");await done();
    assert.match(await p.innerText("#verdict"),/flexibility/);
    const reference=Number.parseFloat(await p.innerText("#results tr:first-child td:nth-child(4)"));
    const binary=Number.parseFloat(await p.innerText("#results tr:last-child td:nth-child(4)"));
    await p.selectOption("#engine","gpu");
    await p.click("#run");await done();
    const hardware=Number.parseFloat(await p.innerText("#results tr:first-child td:nth-child(4)"));
    assert.ok(Math.abs(reference-hardware)<1e-3);
    assert.ok(Math.abs(Number.parseFloat(await p.innerText("#results tr:last-child td:nth-child(4)"))-binary)<.1);
    await p.click("#run");await p.click("#stop");
    assert.match(await p.innerText("#feedback"),/Stopped/);
    await p.selectOption("#loaded","0");await p.click("#run");
    await p.waitForFunction(()=>document.querySelector("#feedback").classList.contains("alert"));
    assert.match(await p.innerText("#feedback"),/Separate/);
    await p.setViewportSize({width:390,height:840});
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    assert.deepEqual(errors,[]);
    console.log("Browser tests passed");
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

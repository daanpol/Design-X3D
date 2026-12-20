// Run against a dedicated test server with the optional FluidX3D worker.
// Creates new geometry, exercises the live GPU and releases it on completion.
const assert=require("node:assert/strict");
const { chromium }=require("playwright");

async function test(page){
  const base="http://127.0.0.1:"+(process.argv[2]||5231);
  const errors=[];
  page.on("pageerror",err=>errors.push(err.message));
  const read=id=>page.innerText("#"+id);
  const get=async path=>(await page.request.get(base+path)).json();
  const post=(path,data)=>page.request.post(base+path,{data,headers:{Origin:base,"X-Design-Run":"1"}});
  const wait=async()=>{
    await page.waitForSelector("#progress",{state:"hidden",timeout:180000});
    assert.equal(await read("feedback"),"");
    await page.waitForSelector("#run:enabled");
  };
  const state=await get("/tunnel/status");
  assert.ok(state.installed,"Build the OpenCL worker first.");
  assert.ok(["Idle","Ready"].includes(state.worker.phase));
  await page.goto(base+"/tunnel.html?demo=1");
  await wait();
  await page.waitForSelector("#solid:visible");
  await page.selectOption("#cycles","1");
  await page.click("#run");
  await page.waitForFunction(()=>document.querySelector("#status").textContent.includes("Solving"));
  assert.equal((await post("/tunnel/release",{})).status(),409);
  await wait();
  const saved=page.url();
  console.log(saved);
  const ids=new URL(saved).searchParams.get("runs").split(",");
  assert.equal(ids.length,3);
  const runs=await Promise.all(ids.map(id=>get("/tunnel/"+id+"/report.json")));
  const first=runs[0];
  assert.equal(new Set(runs.map(r=>r.session)).size,1);
  assert.equal(new Set(runs.map(r=>r.parent)).size,3);
  assert.ok(runs.slice(1).every(r=>r.reused));
  for(const r of runs){
    assert.ok(r.drag>0&&r.cd>0&&r.trace.length===256);
    assert.ok(Math.abs(r.mask.volumeChange)<1);
    const mean=r.trace.slice(-64).reduce((sum,t)=>sum+t.drag,0)/64;
    assert.ok(Math.abs(mean-r.drag)<1e-8);
  }
  const bytes=await (await page.request.get(base+"/tunnel/"+first.id+"/planes.bin")).body();
  assert.equal(bytes.length,64*128*128);
  const values=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4);
  assert.ok(values.every(Number.isFinite));
  for(const row of [64,192]){
    assert.ok(values[4*(row*256+80)]===-1);
    assert.ok(Math.abs(values[4*(row*256)]-1)<.01);
  }

  const path="/tunnel/"+first.parent;
  assert.equal((await page.request.post(base+path,{data:first.input})).status(),403);
  assert.equal((await post(path,{...first.input,width:20})).status(),400);
  assert.equal((await post(path,{...first.input,geometry:"cad"})).status(),400);
  const repeat=await (await post(path,first.input)).json();
  assert.equal(repeat.session,first.session);
  assert.ok(repeat.reused&&Math.abs(first.drag-repeat.drag)<1e-4);
  await page.locator("#rows button").nth(2).click();
  assert.match(await read("part"),/Aft/);
  await page.click("[data-field=mesh]");
  await page.waitForSelector("#solid:visible");
  assert.equal(await read("feedback"),"");
  await page.click("[data-field=pressure]");
  assert.match(await read("max"),/Pa/);
  await page.selectOption("#plane","1");
  await page.click("#zoom");
  await page.uncheck("#paths");
  await page.check("#fullTrace");
  assert.ok(await page.isVisible("#chart polyline"));
  await page.click("#release");
  await page.waitForSelector("#release",{state:"hidden"});
  await page.reload();
  await wait();
  assert.match(await read("part"),/Aft/);
  assert.equal((await get("/tunnel/status")).worker.phase,"Idle");
  await page.selectOption("#body","2");
  await page.check("#refine");
  await page.click("#run");
  await wait();
  const pair=await Promise.all(new URL(page.url()).searchParams.get("runs").split(",")
    .map(id=>get("/tunnel/"+id+"/report.json")));
  assert.deepEqual(pair.map(r=>r.input.width),[128,192]);
  assert.ok(pair.every(r=>r.parent===runs[2].parent));
  assert.notEqual(pair[0].session,pair[1].session);
  assert.ok(Math.abs(pair[0].time-pair[1].time)<1e-8);
  assert.match(await read("advice"),/Finer grid/);
  await page.click("#model");
  await page.waitForSelector("#tunnel:visible");
  assert.match(await page.getAttribute("#tunnel","href"),new RegExp("id="+runs[2].parent+"&geometry=source"));
  await page.click("#tunnel");
  await wait();
  assert.equal(await page.inputValue("#body"),"custom");
  await page.goto(base+"/import.html?example=curved");
  await page.waitForSelector("#tunnel:visible");
  const original=new URL(page.url()).searchParams.get("id");
  assert.match(await page.getAttribute("#tunnel","href"),/geometry=cad/);
  await page.click("#tunnel");
  await wait();
  await page.selectOption("#cycles","1");
  await page.selectOption("#axis","Z");
  await page.click("#run");
  await wait();
  const cad=await get(new URL(await page.getAttribute("#json","href"),base).pathname);
  assert.equal(cad.parent,original);
  assert.equal(cad.mask.meshFile,"recovered.stl");
  assert.equal(cad.input.axis,"Z");
  assert.equal(cad.input.geometry,"cad");
  assert.ok(Number.isFinite(cad.drag));
  await page.click("#run");
  await page.waitForFunction(()=>document.querySelector("#status").textContent.includes("Solving"));
  await page.click("#cancel");
  await page.waitForSelector("#progress",{state:"hidden"});
  assert.match(await read("feedback"),/stopped/);
  await page.waitForFunction(async()=>(await (await fetch("/tunnel/status")).json()).worker.phase==="Idle");
  assert.deepEqual(errors,[]);
  console.log("Passed mask, comparison, force, GPU reuse, replay, source, curved CAD, guard and cancellation checks.");
}

(async()=>{
  const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
  try{
    const page=await browser.newPage({viewport:{width:1390,height:1040}});
    page.setDefaultTimeout(45000);
    await test(page);
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

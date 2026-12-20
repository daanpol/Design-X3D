// Run with a dedicated local server, FreeCAD, Playwright, Chrome and the GPU worker.
const {chromium}=require("playwright");
const assert=require("node:assert/strict");

async function test(page){
  const host="http://127.0.0.1:"+(process.argv[2]||5231);
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  const read=id=>page.innerText("#"+id);
  const fetchDoc=async(id,file="report.json")=>(await page.request.get(host+"/geometry/"+id+"/"+file)).json();
  const current=()=>fetchDoc(new URL(page.url()).searchParams.get("study"));
  const go=async()=>{
    await page.click("#run");
    await page.waitForSelector("#working",{state:"hidden",timeout:300000});
    assert.equal(await read("feedback"),"");
    return current();
  };
  await page.goto(host+"/search.html?demo=1");
  await page.waitForSelector("#settings:enabled");
  assert.equal(await page.inputValue("#method"),"guided");
  await page.selectOption("#rounds","2");
  await page.selectOption("#cycles","1");
  await page.locator("#level").press("Home");
  let s=await go();
  assert.equal(s.rows.length,1);
  assert.equal(s.next.index,1);
  assert.equal(s.free,14);
  assert.deepEqual(s.pins,[17]);
  const firstUrl=page.url();
  await page.reload();
  await page.waitForSelector("#run:enabled");
  assert.equal(await page.inputValue("#level"),"0");
  assert.equal(await page.isDisabled("#speed"),true);
  const early=s;
  await page.locator("#level").press("ArrowRight");
  s=await go();
  assert.equal(s.rows.length,3);
  assert.equal(s.fine.length,0);
  assert.ok(s.rows.slice(1).every(t=>t.origin===0));
  assert.equal(s.next.forecast.samples,3);
  assert.ok(s.next.forecast.considered>1000);
  const forecast=s.next.forecast;
  assert.ok((await read("pending")).includes("Predicted drag"));
  const api=(id,body)=>page.request.post(host+"/geometry/"+id+"/edit",{
    headers:{Origin:host,"X-Design-Run":"1"},data:{mode:"evolve",...body}});
  const bad={previous:early.id,run:early.rows[0].run};
  assert.equal((await api(s.parent,bad)).status(),400);
  assert.equal((await api(s.next.geometry,{previous:s.id,run:s.rows[1].run})).status(),400);
  assert.equal((await api(s.rows[1].geometry,{previous:s.id,run:s.rows[0].run})).status(),400);
  const post=await page.request.post(host+"/tunnel/"+s.parent,{
    headers:{Origin:host,"X-Design-Run":"1"},data:{...s.next.flow,speed:45}});
  assert.equal(post.status(),400);
  await page.locator("#level").press("End");
  s=await go();
  assert.equal(s.next,null);
  assert.deepEqual(s.rows[3].forecast,forecast);
  assert.equal(s.rows[4].forecast.samples,4);
  assert.equal(await page.locator("#gallery button").count(),3);
  assert.equal(await page.locator("#predictionRows button").count(),2);
  await page.click("[data-width='128']");
  assert.equal(await page.locator("#gallery button").count(),5);
  await page.locator("#gallery button").nth(3).click();
  assert.match(await read("candidate"),/Refine/);
  await page.locator("#frontier g").first().press("Enter");
  assert.equal(await read("candidate"),"Original");
  await page.locator("#weight").press("End");
  assert.equal(await read("weightValue"),"100%");
  await page.click("#prefer");
  assert.equal((await current()).config.penalty,0);
  assert.equal(s.fine.length,3);
  assert.equal(s.verdict.leader,s.fine.reduce((a,b)=>a.drag<b.drag?a:b).index);
  assert.equal(new Set(s.rows.map(t=>t.session)).size,1);
  assert.equal(new Set(s.fine.map(t=>t.session)).size,1);
  assert.notEqual(s.rows[0].session,s.fine[0].session);
  const original=await fetchDoc(s.parent,"panel.json");
  for(const t of s.rows.slice(1)){
    const info=await fetchDoc(t.geometry),candidate=await fetchDoc(t.geometry,"panel.json");
    assert.equal(info.panel.parent,s.parent);
    assert.ok(Math.abs(info.panel.volume_mm3-s.volume)<1e-4);
    assert.deepEqual(candidate.pins,original.pins);
    assert.deepEqual(candidate.source,original.source);
    assert.equal(candidate.depth,original.depth);
    assert.ok(t.shift.some(x=>x!==0));
    original.points.forEach((p,k)=>{
      const q=candidate.points[k],u=k%original.cols,v=Math.floor(k/original.cols);
      if(!u||!v||u===original.cols-1||v===original.rows-1||original.pins.includes(k))
        assert.deepEqual(p,q);
      assert.ok(Math.hypot(...q.map((x,j)=>x-p[j]))<=s.config.limit+1e-8);
    });
  }
  await page.locator("#rows button").last().click();
  for(const mode of ["surface","change","speed","pressure"]){
    await page.click("[data-view="+mode+"]");
    if(mode!=="surface")await page.waitForSelector("#scale:visible");
  }
  await page.selectOption("#plane","1");
  await page.click("#compare");
  assert.equal(await read("candidate"),"Original");
  assert.match(await read("grid"),/Fine/);
  assert.equal(await read("saving"),"0.00%");
  await page.click("#compare");
  await page.waitForSelector("#scale:visible");
  assert.match(await read("high"),/Pa/);
  assert.equal(await read("feedback"),"");
  const selected=s.fine.at(-1);
  const step=await page.request.get(host+await page.getAttribute("#step","href"));
  assert.ok(step.ok()&&(await step.text()).includes("B_SPLINE_SURFACE"));
  await page.click("#edit");
  await page.waitForSelector("#saved");
  assert.ok(page.url().includes(selected.geometry));
  assert.equal(await page.isChecked("#pin"),true);
  await page.goto(host+"/search.html?study="+s.id);
  await page.click("#extend");
  await page.waitForSelector("#run:enabled");
  const prepared=await current();
  assert.equal(prepared.extension.inherited,8);
  assert.equal(prepared.next.forecast.pairs,3);
  const continuation=await go();
  assert.equal(continuation.rows.length,7);
  assert.equal(continuation.fine.length,4);
  assert.equal(continuation.next,null);
  assert.deepEqual(continuation.rows.slice(0,5),s.rows);
  assert.deepEqual(continuation.fine.slice(0,3),s.fine);
  assert.deepEqual(await fetchDoc(s.id),s);
  assert.equal(await read("count"),"11 / 11");
  assert.equal(await page.locator("#predictionRows button").count(),4);
  await page.click("#prior");
  await page.waitForSelector("#summary:visible");
  assert.equal((await current()).id,s.id);
  await page.goto(firstUrl);
  await page.waitForSelector("#run:enabled");
  assert.equal((await current()).rows.length,1);
  assert.deepEqual(errors,[]);
  console.log("Passed manual, round and automatic modes, replay, solver isolation, pins, volume, STEP and flow comparisons.",s.id);
}

(async()=>{
  const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
  try{
    const page=await browser.newPage({viewport:{width:1390,height:1040}});
    page.setDefaultTimeout(45000);
    await test(page);
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

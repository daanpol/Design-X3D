// Read-only playback test. Run with node tools/test_car_browser.cjs 5230 <completed-study-id>.
const {chromium}=require("playwright");
const assert=require("node:assert/strict");

async function test(page){
  const host="http://127.0.0.1:"+(process.argv[2]||5230),id=process.argv[3];
  assert.match(id,/^[a-f0-9]{32}$/);
  const study=await (await page.request.get(host+"/geometry/"+id+"/report.json")).json();
  assert.ok(study.complete && study.status==="car");
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(r.method()==="POST")errors.push("Unexpected write");});
  page.on("response",r=>{if(r.status()>=400)errors.push(r.url());});
  const repeat=process.argv[4];
  if(repeat)assert.match(repeat,/^[a-f0-9]{32}$/);
  await page.goto(host+"/car.html?study="+id+(repeat?"&repeat="+repeat:""));
  await page.waitForSelector("#profile path");
  const best=study.rows[study.leader];
  assert.equal(await page.getAttribute("#stl","href"),"/geometry/"+best.geometry+"/preview.stl");
  const steps=await page.locator("#steps button").evaluateAll(nodes=>nodes.map(n=>+n.dataset.index));
  assert.equal(steps[0],0);
  assert.equal(steps.at(-1),study.leader);
  const base=study.rows[0];
  for(const [i,index] of steps.entries()){
    const row=study.rows[index],run=row.runs[256];
    assert.ok(row.volume>=base.volume);
    assert.ok(run.frontalMm2>=base.runs[256].frontalMm2-1e-5);
    if(i)assert.ok(run.drag<study.rows[steps[i-1]].runs[256].drag);
    await page.click('#steps button[data-index="'+index+'"]');
    await page.waitForFunction(label=>document.querySelector("#change").textContent.startsWith(label),index?"D"+index+" ":"Original");
    assert.equal(await page.innerText("#drag"),run.drag.toFixed(2));
    assert.doesNotMatch(await page.innerHTML("#profile"),/NaN|Infinity/);
  }
  if(steps.length>1){
    await page.click("#compare");
    assert.match(await page.innerText("#candidate"),/Original/);
    await page.click("#compare");
    await page.click("#play");
    await page.waitForFunction(()=>document.querySelector("#play").textContent==="Play steps");
    assert.equal(await page.getAttribute("#stl","href"),"/geometry/"+best.geometry+"/preview.stl");
  }
  for(const width of [128,192,256]){
    if(!best.runs[width]){
      if(study.rejectedGrids?.[width])assert.ok(await page.isDisabled('[data-width="'+width+'"]'));
      continue;
    }
    await page.click('[data-width="'+width+'"]');
    assert.equal(await page.innerText("#drag"),best.runs[width].drag.toFixed(2));
  }
  for(const view of ["speed","pressure","body"])await page.click('[data-view="'+view+'"]');
  if(await page.isVisible("#all"))await page.click("#all");
  const count=study.rows.filter(r=>Object.keys(r.runs).length).length;
  assert.equal(await page.locator("#rows tr").count(),count);
  if(study.road){
    assert.match(await page.innerText("#subtitle"),/Moving road/);
    assert.match(await page.innerText("#quality"),/consecutive steps/);
    if(repeat){
      await page.click("#repeat");
      await page.waitForSelector("#profile path");
      assert.equal(new URL(page.url()).searchParams.get("study"),repeat);
      assert.equal(await page.getAttribute("#stl","href"),"/geometry/"+best.geometry+"/preview.stl");
    }
    await page.click("#otherStudy");
    await page.waitForSelector("#profile path");
    assert.match(await page.innerText("#subtitle"),/Free air/);
    await page.click("#otherStudy");
    await page.waitForSelector("#profile path");
    assert.match(await page.innerText("#subtitle"),/Moving road/);
  }
  await page.setViewportSize({width:390,height:900});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
  assert.ok(!await page.isVisible("#loading"));
  assert.deepEqual(errors,[]);
  console.log("Playback passed",steps,"/",count,"models");
}

(async()=>{
  const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
  try{await test(await browser.newPage());}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

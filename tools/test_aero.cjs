// Run against a Release server with Playwright, Chrome, SciPy and FreeCAD.
const assert=require("node:assert/strict");
const { chromium }=require("playwright");

async function test(page){
  const base="http://127.0.0.1:"+(process.argv[2]||5231);
  const errors=[];
  page.on("pageerror",err=>errors.push(err.message));
  const read=id=>page.innerText("#"+id);
  const get=async(id,file="report.json")=>(await page.request.get(base+"/geometry/"+id+"/"+file)).json();
  const url=()=>new URL(page.url()).searchParams;
  const wait=async()=>{
    await page.waitForSelector("#loading",{state:"hidden"});
    assert.equal(await read("feedback"),"");
  };
  await page.goto(base+"/aero.html?example=foil");
  await wait();
  await page.click("#run");
  await wait();
  assert.ok(await page.isVisible("#report"));
  const studyId=url().get("study"), result=await get(studyId);
  assert.equal(result.status,"aero");
  assert.equal(result.cases.length,4);
  assert.equal(result.pick,1);
  assert.equal(result.best,3);
  assert.ok(result.cases[1].saving_pct>9 && result.cases[1].saving_pct<11);
  const original=await get(result.parent,"panel.json");
  assert.deepEqual(original.pins,[31]);
  const range=await read("key");
  await page.locator("#cases button").nth(0).click();
  assert.ok(await page.isDisabled("#adopt"));
  assert.equal(await read("saving"),"0.00%");
  await page.locator("#cases button").nth(1).click();
  assert.equal(await read("key"),range);
  await page.click("[data-view=change]");
  assert.match(await read("key"),/mm/);
  const before=await page.locator("#sectionPlot polyline").last().getAttribute("points");
  await page.fill("#station","50");
  assert.notEqual(await page.locator("#sectionPlot polyline").last().getAttribute("points"),before);
  await page.selectOption("#quantity","pressure");
  assert.equal(await read("unit"),"Pressure in Pa");
  assert.equal((await page.locator("#sectionPlot polyline").last().getAttribute("points")).split(" ").length,20);
  await page.fill("#speed","28");
  assert.ok(await page.isDisabled("#adopt"));
  await page.fill("#speed","30");
  assert.ok(await page.isEnabled("#adopt"));
  await page.reload();
  await wait();
  assert.equal(url().get("pick"),"1");
  assert.match(await read("tag"),/Wing A/);
  for(const width of [1440,1024,840,390,320]){
    await page.setViewportSize({width,height:900});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
  }
  await page.setViewportSize({width:1390,height:1040});
  await page.click("#adopt");
  await page.waitForURL(/cage\.html\?id=/);
  await page.waitForSelector("#saved");
  const childId=url().get("id");
  const revision=await get(childId), child=await get(childId,"panel.json");
  assert.equal(revision.aero.study,studyId);
  assert.equal(revision.panel.parent,result.parent);
  assert.deepEqual(await get(result.parent,"panel.json"),original);
  assert.deepEqual(child.source,original.source);
  assert.deepEqual(child.pins,original.pins);
  for(let i=0;i<original.points.length;i++){
    assert.deepEqual(child.points[i].slice(0,2),original.points[i].slice(0,2));
    assert.equal(child.points[i][2],result.cases[1].z[i]);
    if(!result.free.includes(i))assert.deepEqual(child.points[i],original.points[i]);
  }
  await page.click("#inspect");
  await page.waitForSelector("#fieldTab:enabled");
  assert.equal(Number(await page.inputValue("#pitch")),.65);
  await page.click("#openPanel");
  await page.waitForSelector("#saved");
  await page.click("#study");
  await wait();
  assert.equal(url().get("study"),studyId);
  const status=await page.evaluate(async({childId,studyId})=>{
    const response=await fetch("/geometry/"+childId+"/edit",{method:"POST",
      headers:{"Content-Type":"application/json","X-Design-Run":"1"},
      body:JSON.stringify({mode:"adopt",study:studyId,index:1})});
    return response.status;
  },{childId,studyId});
  assert.equal(status,400);
  assert.deepEqual(errors,[]);
  console.log("Passed aero study, charts, controls, pin preservation, CAD save and cross-revision rejection.");
}
(async()=>{
  const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
  try{
    const page=await browser.newPage({viewport:{width:1390,height:1040}});
    page.setDefaultTimeout(45000);
    await test(page);
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

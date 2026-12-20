// node tools/test_engineering.cjs 5231 <completed study ID with fewer than four rounds>
// Reuses the local fine-grid CFD data. A successful extension builds one STEP but runs no new CFD.
const {chromium}=require("playwright");
const assert=require("node:assert/strict");

async function test(page){
  const origin="http://127.0.0.1:"+(process.argv[2]||5231);
  const study=process.argv[3];
  assert.match(study,/^[0-9a-f]{32}$/);
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(r.method()==="POST"&&r.url().includes("/tunnel/"))errors.push("Unexpected GPU solve");});
  const read=async id=>(await page.request.get(origin+"/geometry/"+id+"/report.json")).json();
  const id=k=>new URL(page.url()).searchParams.get(k);
  const recheck=async()=>{
    const old=id("check");
    await page.click("#run");
    await page.waitForURL(url=>url.searchParams.get("check")!==old);
    return read(id("check"));
  };
  await page.goto(origin+"/search.html?study="+study);
  await page.click("#check");
  await page.waitForSelector("#results");
  const original=await read(id("check")), state=await read(study);
  assert.equal(original.parent,study);
  assert.deepEqual(original.cases.map(r=>r.run),state.fine.map(r=>r.run));
  assert.equal(original.cases.length,state.fine.length);
  assert.ok(original.cases.every(r=>r.meshes.length===2&&r.field.stress.length===493));
  const saved=page.url();
  await page.click("#wire");
  assert.equal(await page.getAttribute("#wire","aria-pressed"),"true");
  for(const mode of ["stress","zone","cage","deflection"]){
    await page.click('[data-view="'+mode+'"]');
    assert.equal(id("view"),mode);
    await page.waitForTimeout(100);
  }
  await page.click("#choices button:last-child");
  const selected=id("case");
  await page.reload();
  await page.waitForSelector("#results");
  assert.equal(id("case"),selected);
  assert.equal(id("check"),original.id);
  await page.fill('input[name="allowance"]',"100");
  assert.ok(await page.isDisabled("#prepare"));
  const relaxed=await recheck();
  assert.ok(relaxed.passing>=original.passing);
  await page.fill('input[name="deflection"]',"0.000001");
  const conflict=await recheck();
  assert.equal(conflict.leader,null);
  assert.ok(conflict.cases.every(r=>r.failed.includes("deflection")));
  assert.match(await page.innerText("#decision"),/No fine case/);
  assert.deepEqual(await read(original.id),original);
  await page.goto(saved);
  await page.waitForSelector("#results");
  if(state.config.rounds<4){
    await page.click("#prepare");
    await page.waitForSelector("#screenNote",{timeout:90000});
    const fork=await read(id("study"));
    assert.deepEqual(fork.screen.settings,original.settings);
    assert.equal(fork.screen.id,original.id);
    assert.equal(fork.extension.parent,study);
    assert.ok(fork.next.forecast.rejected>=0);
    assert.equal(fork.rows.length,state.rows.length);
    assert.equal(await page.isVisible("#working"),false);
  }
  assert.deepEqual(errors,[]);
  console.log("Passed engineering review, CAD proposal gating, field views, replay and infeasible limits.",saved);
}

(async()=>{
  const browser=await chromium.launch({channel:"chrome",headless:true,args:["--enable-unsafe-swiftshader"]});
  try{await test(await browser.newPage({viewport:{width:1440,height:1040}}));}
  finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

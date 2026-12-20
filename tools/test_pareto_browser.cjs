// With the corrugated-cover review ID from test_pareto_studies.mjs, build two new fine cases.
// node tools/test_pareto_browser.cjs 5231 <engineering-id>
const {chromium}=require("playwright");
const assert=require("node:assert/strict");

async function test(p){
  const host="http://127.0.0.1:"+(process.argv[2]||5231);
  const review=process.argv[3];
  assert.match(review,/^[a-f0-9]{32}$/);
  const errors=[];
  let solves=0;
  p.on("pageerror",e=>errors.push(e.message));
  p.on("request",r=>{if(r.method()==="POST"&&r.url().includes("/tunnel/"))solves++;});
  const param=k=>new URL(p.url()).searchParams.get(k);
  const current=async()=>(await p.request.get(host+"/geometry/"+param("study")+"/report.json")).json();
  const ready=async()=>{
    await p.waitForSelector("#rows button",{timeout:20000});
    await p.waitForSelector("#run:visible",{timeout:180000});
    assert.equal(await p.locator("#feedback.bad").count(),0,await p.innerText("#feedback"));
  };
  await p.goto(host+"/engineering.html?check="+review);
  await p.click("#tradeoffs");
  await ready();
  const source=await current();
  assert.equal(source.review,review);
  assert.equal(source.cases.length,3);
  assert.equal(solves,0);
  await p.selectOption("#floor","75");
  await p.click(".criterion:nth-child(2) button");
  await p.click("#run");
  await ready();
  const pending=await current();
  assert.ok(pending.next);
  assert.equal(solves,0);
  console.log("preview",pending.id,pending.next.depth);
  await p.reload();
  await ready();
  assert.equal((await current()).next.geometry,pending.next.geometry);
  assert.equal(await p.isDisabled("#run"),true);
  assert.match(await p.innerText("#status"),/Awaiting/);
  await p.locator("#plot g.front .dot").first().click();
  await p.click("#pending");
  assert.equal(+param("case"),pending.next.index);
  await p.selectOption("#budget","2");
  await p.click("#run");
  await ready();
  const state=await current();
  assert.equal(state.next,null);
  assert.equal(state.cases.length,5);
  assert.equal(solves,2);
  assert.equal(state.trials,2);
  assert.equal(new Set(state.cases.map(r=>r.geometry)).size,5);
  console.log("measured",state.id,state.front,state.cases.map(r=>[r.index,r.mass,r.drag,r.failed]));
  await p.click("#balance");
  for(const mode of ["deflection","stress","cage","surface"])await p.click('[data-view="'+mode+'"]');
  await p.selectOption("#y","3");
  for(let i=1;i<=4;i++){
    await p.click(".criterion:nth-child("+i+") button");
    if(state.front.length>1&&await p.innerText("#pick")!=="Goals tied")
      assert.ok(state.front.includes(+param("case")));
  }
  await p.locator(".criterion input").first().press("End");
  assert.equal(param("weights").split(",")[0],"100");
  await p.setViewportSize({width:390,height:900});
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),390);
  assert.deepEqual(errors,[]);
  console.log("Passed staged preview, reload, two automatic CFD jobs, priorities, projections, fields and mobile width.");
}
(async()=>{
  const browser=await chromium.launch({channel:"chrome",headless:true,args:["--enable-unsafe-swiftshader"]});
  try{await test(await browser.newPage({viewport:{width:1440,height:1100}}));}
  finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

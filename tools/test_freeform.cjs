// Requires a local server, Chrome, Playwright, FreeCAD and SolidCraft CLI.
// Creates a fresh panel family and derivatives. Existing revisions are untouched.
const assert=require("node:assert/strict");
const { chromium }=require("playwright");

async function test(page){
  const base="http://127.0.0.1:"+(process.argv[2]||5231);
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  const read=id=>page.innerText("#"+id);
  const click=id=>page.click("#"+id);
  const select=mode=>page.click("[data-view="+mode+"]");
  const save=async()=>{
    const [res]=await Promise.all([
      page.waitForResponse(r=>r.url().includes("/geometry/panel")&&r.request().method()==="POST"),
      click("run")
    ]);
    const result=await res.json();
    assert.ok(res.ok(),JSON.stringify(result));
    await page.waitForSelector("#saved");
    assert.equal(new URL(page.url()).searchParams.get("id"),result.id);
    return result;
  };
  await page.goto(base+"/cage.html");
  await page.waitForSelector("#editor:enabled");
  assert.equal(await read("rms"),"0.386");
  for(const view of ["source","surface","zebra","error"]){
    await select(view);
    assert.equal(await page.getAttribute("[data-view="+view+"]","aria-pressed"),"true");
  }
  assert.equal(await read("peak"),"1.089 mm");
  await select("cage");
  const original=await save();
  const firstUrl=page.url();
  assert.equal(original.panel.revision,0);
  assert.ok(Math.abs(original.panel.rms_mm-.38615)<.00001);
  const step=await page.request.get(base+await page.getAttribute("#step","href"));
  assert.ok(step.ok() && (await step.text()).includes("B_SPLINE_SURFACE"));
  const doc=await (await page.request.get(base+"/geometry/"+original.id+"/panel.json")).json();
  assert.equal(doc.pins.length,0);
  await page.selectOption("#axis","2");
  const pt=await page.locator("#overlay").evaluate(c=>{
    const rect=c.getBoundingClientRect(),ctx=c.getContext("2d");
    const pixels=ctx.getImageData(0,0,c.width,c.height).data;
    let x=0,y=0,n=0;
    for(let i=0;i<pixels.length;i+=4)if(pixels[i]>225&&pixels[i+1]<110&&pixels[i+2]<50&&pixels[i+3]>200){
      x+=(i/4)%c.width;y+=Math.floor(i/4/c.width);n++;
    }
    return [rect.x+x/n*rect.width/c.width,rect.y+y/n*rect.height/c.height];
  });
  assert.ok(pt.every(Number.isFinite));
  await page.mouse.move(...pt);
  await page.mouse.down();
  await page.mouse.move(pt[0]+5,pt[1]-22,{steps:5});
  await page.mouse.up();
  assert.equal(await read("state"),"1 pinned");
  assert.equal(await page.inputValue("#x"),"0");
  assert.ok(+await page.inputValue("#z")>doc.points[17][2]+2);
  assert.ok(await page.isHidden("#saved"));
  await click("undo");
  assert.ok(await page.isVisible("#saved"));
  await click("redo");
  assert.equal(await read("state"),"1 pinned");
  await page.fill("#z","71.75");await page.locator("#z").blur();
  await click("fit");
  assert.equal(await page.inputValue("#z"),"71.75");
  const child=await save();
  assert.equal(child.panel.parent,original.id);
  assert.equal(child.revision,1);
  await page.reload();
  await page.waitForSelector("#saved");
  assert.equal(await page.inputValue("#z"),"71.75");
  assert.ok(await page.isChecked("#pin"));
  await click("parent");
  await page.waitForSelector("#saved");
  assert.equal(page.url(),firstUrl);
  assert.equal(await read("state"),"0 pinned");
  await click("split");
  assert.equal(await read("rms"),"0.386");
  await click("fit");
  assert.equal(await read("rms"),"0.013");
  await click("undo");await click("undo");
  await click("inspect");
  await page.waitForSelector("#fieldTab:enabled");
  assert.equal(await page.getAttribute("#openPanel","href"),"cage.html?id="+original.id);
  await click("fieldTab");
  await page.waitForSelector("#loading",{state:"hidden"});
  assert.equal(await read("feedback"),"");
  assert.equal(await page.getAttribute("#fieldTab","aria-pressed"),"true");
  assert.match(page.url(),/field=[a-f0-9]{32}/);
  const download=page.waitForEvent("download");
  await click("exportSc");
  await page.waitForSelector("#loading",{state:"hidden"});
  assert.equal(await read("feedback"),"");
  assert.equal((await download).suggestedFilename(),"Design-X3D.sc");
  await click("openPanel");
  await page.waitForSelector("#saved");
  const [obj]=await Promise.all([page.waitForEvent("download"),click("sourceObj")]);
  await page.setInputFiles("#file",{name:"panel.obj",mimeType:"text/plain",
    buffer:require("node:fs").readFileSync(await obj.path())});
  await page.waitForFunction(()=>document.querySelector("#sourceName").textContent.startsWith("panel.obj"));
  assert.equal(await read("rms"),"0.386");
  await page.setInputFiles("#file",{name:"cage.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(doc))});
  await page.waitForFunction(()=>document.querySelector("#sourceName").textContent.startsWith("Canopy"));
  for(const width of [320,390,768,1024,1440]){
    await page.setViewportSize({width,height:820});
    assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth),"Overflow at "+width);
  }
  assert.deepEqual(errors,[]);
  console.log("Freeform passed. Unedited panel",firstUrl);
}
(async()=>{
  const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
  try{
    const page=await browser.newPage({viewport:{width:1380,height:1010}});
    page.setDefaultTimeout(60000);
    await test(page);
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

// Launch against a local test instance. These tests only create new example revisions.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");

async function test(page) {
  const base = "http://127.0.0.1:" + (process.argv[2] || 5231) + "/import.html";
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  async function ready() {
    await page.waitForSelector("#loading", {state:"hidden"});
    assert.equal(await page.locator("#feedback").innerText(), "");
    assert.deepEqual(errors,[]);
  }
  async function click(selector) { await page.click(selector); await ready(); }
  async function shot(name) {
    if (process.env.DX_SCREENSHOTS) await page.screenshot({path:".work/"+name+".png",fullPage:true});
  }
  await page.goto(base);
  await ready();
  assert.equal(await page.inputValue("#dim_pcd_01"), "58");
  await click(".pattern button");
  await shot("pattern");
  await click('[data-pin="hole_03"]');
  await click("#build");
  const pinned = page.url();
  await page.reload();
  await ready();
  assert.ok(await page.isChecked('[data-pin="hole_03"]'));
  await page.fill("#dim_pcd_01","54");
  await click("#proposal");
  assert.match(await page.innerText("#conflict"),/Hole 03/);
  assert.equal(page.url(),pinned);
  await page.fill("#dim_pcd_01","58");
  await page.fill(".pattern input","7");
  await click("#proposal");
  assert.match(await page.innerText("#conflict"),/Hole 03/);
  assert.equal(await page.inputValue("#dim_hole_01"),"26");
  await click("#curved");
  assert.equal(await page.inputValue("#dim_middle_diameter"),"28");
  await shot("loft");
  await click('[data-view="profile"]');
  await shot("stations");
  await click('#profile [data-key="middle_diameter"]');
  assert.equal(await page.evaluate(()=>document.activeElement.name),"middle_diameter");
  await page.fill("#dim_middle_diameter","25");
  await page.fill("#dim_middle_x","6");
  await click("#build");
  assert.equal(await page.inputValue("#dim_middle_diameter"),"25");
  await shot("edited-loft");
  await page.fill("#dim_middle_x","8");
  await click("#proposal");
  assert.match(await page.innerText("#conflict"),/locked at 6/);
  await page.reload();
  await ready();
  await click("#fieldTab");
  assert.equal(await page.getAttribute("#fieldTab","aria-pressed"),"true");
  for (const width of [1150,995,780,430,375,320]) {
    await page.setViewportSize({width,height:900});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
    if(width===375)await shot("mobile-loft");
  }
  console.log("Passed pattern controls, hole protection, loft editing and voxels.");
}

(async () => {
  const browser = await chromium.launch({channel:"chrome",headless:true,args:["--enable-unsafe-swiftshader"]});
  const page = await browser.newPage({viewport:{width:1440,height:1040}});
  try {
    page.setDefaultTimeout(30000);
    await test(page);
  } catch(e) {
    console.error(e);
    if (process.env.DX_SCREENSHOTS) await page.screenshot({path:".work/v3-error.png",fullPage:true});
    process.exitCode = 1;
  } finally { await browser.close(); }
})();

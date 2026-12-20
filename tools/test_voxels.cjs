// Run against a local test server with Playwright and Chrome installed.
// All generated jobs use new IDs. No existing revision is edited.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");

async function test(page) {
  const base = "http://127.0.0.1:" + (process.argv[2] || 5231);
  const errors = [];
  let generationCount = 0;
  page.on("pageerror", e => errors.push(e.message));
  page.on("request", r => {
    if (r.url().endsWith("/edit") && r.postDataJSON().mode === "field") generationCount++;
  });
  const url = () => new URL(page.url()).searchParams;
  async function ready() {
    await page.waitForSelector("#loading", {state:"hidden"});
    assert.equal(await page.locator("#feedback").innerText(), "");
    assert.ok(await page.locator("#fieldTab").isVisible());
    assert.ok(await page.locator("#fieldTab").isEnabled());
  }
  async function click(id) {
    await page.click("#" + id);
    await ready();
  }
  async function activeField() {
    assert.equal(await page.getAttribute("#fieldTab","aria-pressed"), "true");
    const id = url().get("field");
    assert.ok(id);
    const data = await (await page.request.get(base+"/geometry/"+id+"/report.json")).json();
    assert.equal(data.parent, url().get("id"));
    assert.equal(await page.locator("#fieldFiles a").count(), 3);
    return data;
  }

  await page.goto(base+"/import.html");
  await ready();
  const original = page.url();
  await click("fieldTab");
  const field = await activeField();
  assert.equal(field.dimensions.hole_01, 26);
  assert.equal(generationCount, 1);
  await click("cadTab");
  await click("fieldTab");
  assert.equal((await activeField()).id,field.id);

  // A plain revision URL, even with no local cache, must find the same field.
  await page.evaluate(() => localStorage.clear());
  await page.goto(original);
  await ready();
  await click("fieldTab");
  assert.equal((await activeField()).id,field.id);
  assert.equal(generationCount, 1);
  await page.fill("#pitch","0.5");
  await click("generate");
  const second = await activeField();
  assert.equal(second.pitch_mm,.5);
  assert.ok(await page.locator("#savedFields").isVisible());
  await page.selectOption("#savedFields",field.id);
  await ready();
  assert.equal((await activeField()).id,field.id);
  await page.reload();
  await ready();
  assert.equal((await activeField()).id,field.id);
  assert.equal(generationCount, 2);

  await page.fill("input[name=height]", "11");
  await click("build");
  assert.equal(await page.locator("#fieldFiles a").count(), 0);
  assert.equal(url().get("field"), null);
  const edited = page.url();
  await click("fieldTab");
  assert.equal((await activeField()).dimensions.height,11);
  assert.equal(generationCount,3);
  await page.goto(edited+"&field="+field.id);
  await page.waitForSelector("#loading", {state:"hidden"});
  assert.match(await page.locator("#feedback").innerText(),/unavailable for this revision/);
  await click("fieldTab");
  assert.equal((await activeField()).dimensions.height,11);
  await click("openOriginal");
  await click("fieldTab");
  assert.equal((await activeField()).id,second.id);
  assert.equal(generationCount,3);

  await click("curved");
  await click("fieldTab");
  const loft = await activeField();
  assert.equal(loft.reference,"rebuild");
  assert.ok(loft.peak_error_mm > 0 && loft.peak_error_mm < loft.pitch_mm);
  assert.ok(Math.abs(loft.volume_delta_pct)<1);
  assert.deepEqual(errors,[]);
  console.log("Passed voxel creation, reuse, multiple pitches, revision isolation and curved STEP checks.");
}

(async () => {
  const browser = await chromium.launch({channel:"chrome", headless:true, args:["--enable-unsafe-swiftshader"]});
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(60000);
    await test(page);
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });

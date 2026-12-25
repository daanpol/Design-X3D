// Recompute the public pod replays with the same local WebGPU modules as the UI.
// Output stays outside the web root until explicitly reviewed and copied.
const fs = require('node:fs');
const { chromium } = require('playwright');

async function bake(mode) {
  const { loadStudy, featureMask, exportStl, volume, hash } = await import('/surface/geometry.mjs');
  const { search, verify, conditions, verdict } = await import('/surface/solve.mjs');
  const pod = await loadStudy('/surface/examples/pod');
  const mask = featureMask(pod.mesh, pod.features);
  for (let i = 0; i < mask.length; i++) {
    if (Math.abs(pod.mesh.positions[3 * i] - 825) < 69) mask[i] = 1;
  }
  const c = conditions(pod.mesh, mode);
  const signal = new AbortController().signal;
  const log = (msg) => console.log(mode, msg);
  const result = await search(pod, mask, c, signal, log);
  const { best, trials } = result;
  if (!best) throw Error('No two-grid improvement. Keep the existing study.');
  const frames = [];
  const values = [];
  for (const f of result.frames) {
    const { standard, fine, ops, ratio } = f;
    const bytes = exportStl(pod.bytes, f.state.mesh, pod.mesh);
    frames.push({ standard, fine, ops, ratio, hash: await hash(bytes) });
    values.push(Array.from(f.values, v => +v.toPrecision(5)));
  }
  const response = await fetch('/surface-api/convert?mode=faceted&quads=' + pod.meta.requestedQuads, {
    method: 'POST',
    headers: { 'X-Design-Run': '1' },
    body: exportStl(pod.bytes, result.frames[best].state.mesh, pod.mesh),
  });
  if (!response.ok) throw Error(await response.text());
  const { id } = await response.json();
  const part = await loadStudy('/surface-api/' + id);
  const { audit, sourceHash, status } = part.meta;
  const max = audit.forward.maximum;
  if (status !== 'solid' || audit.badEdges || sourceHash !== frames[best].hash || max > 0.000001)
    throw Error('STEP readback failed.');
  const metrics = await verify(part.cad, c, signal, log);
  const pass = verdict(result, metrics, audit.volume / volume(pod.mesh));
  if (!pass) throw Error('Reopened geometry missed a grid or volume target.');
  return { mode, hash: pod.meta.sourceHash, values, best, trials, frames, facetedCheck: { audit, metrics, pass, max } };
}

async function main() {
  const port = Number(process.argv[2] || 5230);
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage();
    page.on('console', m => { if (m.type() === 'log') console.log(m.text()); });
    await page.goto('http://127.0.0.1:' + port + '/mark.svg');
    fs.mkdirSync('.work/replays', { recursive: true });
    for (const mode of ['flow', 'fea']) {
      const data = await page.evaluate(bake, mode);
      fs.writeFileSync('.work/replays/' + mode + '.json', JSON.stringify(data) + '\n');
      console.log(mode, data.best, data.facetedCheck.metrics);
    }
  } finally {
    await browser.close();
  }
}
main().catch(e => { console.error(e); process.exitCode = 1; });

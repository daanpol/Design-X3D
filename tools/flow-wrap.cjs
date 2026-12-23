const { chromium } = require('playwright'),
  fs = require('fs'),
  { gzipSync } = require('zlib');
const path = process.argv.includes('--publish') ? 'wwwroot/flow/pod/' : '.work/wrap-replay/';
fs.mkdirSync(path, { recursive: true });
(async () => {
  const b = await chromium.launch({ channel: 'chrome', headless: true }),
    p = await b.newPage();
  try {
    await p.goto('http://127.0.0.1:' + (process.argv[2] || 5230) + '/mark.svg');
    await p.exposeFunction('storeFrame', ({ i, r, bytes, report }) => {
      fs.writeFileSync(path + 'm' + i + '.bin', gzipSync(Buffer.from(bytes, 'base64'), { level: 8 }));
      fs.writeFileSync(path + 'm' + i + '.json', JSON.stringify(r) + '\n');
      console.log(i, report.frames[i].standard, report.frames[i].ratio);
    });
    const data = await p.evaluate(async () => {
      const { search, presetMask } = await import('/flow/wrap-search.mjs');
      const { neutral, fit } = await import('/flow/wrap-core.mjs');
      const { importGeometry } = await import('/flow/model.mjs');
      const bytes = await (await fetch('/flow/pod/survey.stl')).arrayBuffer(),
        body = fit(importGeometry(bytes).tris);
      return search({
        body,
        params: neutral(),
        pins: Array(9).fill(false),
        locks: presetMask(body),
        emit: async (i, { field, ...r }, report) => {
          let s = '';
          for (let j = 0; j < field.length; j += 32000)
            s += String.fromCharCode(...field.subarray(j, j + 32000));
          await window.storeFrame({ i, r, report, bytes: btoa(s) });
        },
      });
    });
    console.log(
      'Best',
      data.best,
      data.frames.map((r) => [r.standard.drag, r.fine.drag, r.ratio]),
    );
    fs.writeFileSync(path + 'study.json', JSON.stringify(data, null, 2) + '\n');
  } finally {
    await b.close();
  }
})()
  .then(() => process.exit())
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });

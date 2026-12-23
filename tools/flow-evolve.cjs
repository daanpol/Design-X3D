// Regenerate a complete study with the same WebGPU search as the UI.
// Stage in .work so an interrupted run cannot partially replace the saved demo.
const { chromium } = require('playwright'),
  fs = require('node:fs'),
  zlib = require('node:zlib');
const path = '.work/flow-rebuild/';
(async () => {
  fs.mkdirSync(path, { recursive: true });
  const b = await chromium.launch({ channel: 'chrome', headless: true }),
    p = await b.newPage();
  try {
    await p.goto('http://127.0.0.1:' + (process.argv[2] || 5230) + '/mark.svg');
    await p.exposeFunction('storeGeneration', ({ i, record, field }) => {
      const data = Buffer.from(field, 'base64');
      if (data.length !== 4 * record.dims.reduce((s, n) => s * n)) throw Error('Missing field');
      fs.writeFileSync(path + 'g' + i + '.bin', zlib.gzipSync(data, { level: 7 }));
      fs.writeFileSync(path + 'g' + i + '.json', JSON.stringify(record) + '\n');
      console.log('Saved generation', i);
    });
    const { data, fine } = await p.evaluate(
      async (seed) => {
        const { evolve } = await import('/flow/search.mjs');
        const { refine, verify, qualifies } = await import('/flow/refine.mjs');
        async function emit(i, { field, ...record }) {
          let str = '';
          for (let j = 0; j < field.length; j += 32000)
            str += String.fromCharCode(...field.subarray(j, j + 32000));
          await window.storeGeneration({ i, record, field: btoa(str) });
        }
        const { archive: data } = await evolve({ seed, emit });
        const fine = await verify(data);
        if (
          !data.generations.some(
            (g, i) => qualifies(g.selected, data.base) && qualifies(fine[i + 1], fine[0]),
          )
        ) {
          const result = await refine({ data, fine, emit });
          if (!result.success) data.additionalTrials = result.rows;
        }
        return { data, fine };
      },
      Number(process.argv[3] || 38),
    );
    fs.writeFileSync(path + 'study.json', JSON.stringify(data, null, 2) + '\n');
    fs.writeFileSync(path + 'fine.json', JSON.stringify(fine, null, 2) + '\n');
    console.log('Complete', path);
  } finally {
    await b.close();
  }
})()
  .then(() => process.exit())
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });

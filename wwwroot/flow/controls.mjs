export const $ = (id) => document.getElementById(id);
export const all = (sel) => [...document.querySelectorAll(sel)];
const icons = {
  wrap: 'M3 6l9-4 9 4v12l-9 4-9-4z M3 6l9 4 9-4 M12 10v12 M3 12l9 4 9-4 M7.5 4l9 4v12 M16.5 4l-9 4v12',
  brush: 'M14 13l-3-3L19 2l3 3z M10 12c-6-2-2 7-8 7 6 4 14-2 8-7z',
  erase: 'M3 15 15 3l6 6L9 21H8z M8 10l6 6M10 21h11',
  lock: 'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3',
  send: 'M3 12h16 M12 5l7 7-7 7',
  undoPaint: 'M3 4v7h7 M4 10a8 8 0 1 1 2 9',
  evolve: 'M3 19 10 12 15 16 22 5M15 5h7v7M3 5h6M6 2v6',
  orbit: 'M5 8C-1 10 0 16 11 17s16-6 8-9M5 4v5h5M12 4v8m0 8v2',
  prev: 'M16 5 9 12l7 7',
  next: 'M8 5l7 7-7 7',
  best: 'm12 3 3 6 6 .8-4.5 4.5L18 21l-6-3-6 3 1.5-6.7L3 9.8 9 9z',
  box: 'M12 2 2 7v10l10 5 10-5V7z M2 7l10 5 10-5M12 12v10',
  wind: 'M2 8h10a3 3 0 1 0-3-3M2 12h17a3 3 0 1 0-3-3M4 16h9a3 3 0 1 1-3 3',
  split: 'M3 4h7v16H3z M14 4h7v16h-7z',
  camera: 'M3 7h4l2-3h6l2 3h4v13H3z M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M9 9a3 3 0 1 1 4.5 2.6Q12 12.5 12 14 M12 17v.1',
  upload: 'M4 15v5h16v-5M12 15V3m-5 5 5-5 5 5',
  download: 'M4 15v5h16v-5M12 3v12m-5-5 5 5 5-5',
  fit: 'M3 8V3h5m8 0h5v5M3 16v5h5m8 0h5v-5 M12 9a3 3 0 1 0 .01 0',
  max: 'M9 3H3v6m12-6h6v6M9 21H3v-6m12 6h6v-6',
  reset: 'M4 10a8 8 0 1 1 .8 6M4 4v6h6',
  undo: 'M8 4 3 9l5 5 M4 9h11q6 0 6 6t-6 6H9',
  play: 'M6 4v16l14-8z',
  pause: 'M8 5v14M16 5v14',
  stop: 'M5 5h14v14H5z',
  plus: 'M4 12h16M12 4v16',
  x: 'M5 5l14 14M19 5 5 19',
  lines: 'M2 7c9 0 10-4 20-4M2 12c12 0 10-4 20-4M2 17c10 0 12-4 20-4M2 21c8 0 12-3 20-3',
  smoke: 'M3 20C19 14 2 11 15 3M9 21C24 12 9 11 21 4M3 12c4-3 1-5 5-8',
  pressure: 'M4 19a10 10 0 1 1 16 0M12 14l5-6 M14 15a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  slice: 'M3 7 12 2l9 5-9 5z M3 12l9 5 9-5M3 17l9 5 9-5',
  wake: 'M2 12c6 0 14-9 20-9M2 12c8 0 14-4 20-4M2 12c8 0 14 5 20 5M2 12c6 0 14 9 20 9',
  swirl: 'M13 12c0 3-6 2-5-2 2-6 11-2 9 5-3 9-17 4-14-6C7-3 23 3 21 14',
};
export const icon = (k) => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + icons[k] + '"/></svg>';
export function button(id, k, s = '') {
  $(id).innerHTML = icon(k) + s;
}
export function flag(el, on) {
  el.setAttribute('aria-pressed', String(!!on));
}
export function indicate(input) {
  input.style.setProperty('--pct', ((input.value - input.min) * 100) / (input.max - input.min) + '%');
}
export function range(key, label, min, max, step, unit, scale, update) {
  const div = document.createElement('div');
  div.className = 'control';
  div.innerHTML =
    '<div class="line"><label for="' +
    key +
    '">' +
    label +
    '</label><div class="number"><input type="number" aria-label="' +
    label +
    ' value"><span>' +
    unit +
    '</span></div></div><input id="' +
    key +
    '" type="range">';
  const [number, slider] = div.querySelectorAll('input');
  for (const el of [number, slider]) Object.assign(el, { min, max, step });
  function sync(v) {
    number.value = slider.value = +(v * scale).toFixed(3);
    indicate(slider);
  }
  slider.oninput = () => {
    sync(+slider.value / scale);
    update(key, +slider.value / scale);
  };
  number.onchange = () => {
    const v = number.valueAsNumber;
    if (Number.isFinite(v)) slider.value = Math.max(min, Math.min(max, v));
    slider.oninput();
  };
  number.onkeydown = (e) => {
    if (e.key === 'Enter') number.blur();
  };
  $(key === 'speed' ? 'speedRange' : 'controls').append(div);
  return sync;
}
export function saveBlob(blob, name) {
  const link = document.createElement('a');
  link.download = name;
  link.href = URL.createObjectURL(blob);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 4000);
}
export function stl(objects) {
  const n = objects.reduce((s, o) => s + o.geometry.attributes.position.count / 3, 0);
  const bytes = new ArrayBuffer(84 + 50 * n),
    d = new DataView(bytes);
  d.setUint32(80, n, true);
  let off = 84;
  // Transform from viewport Y-up metres back to X downstream, Z up millimetres.
  for (const o of objects) {
    const pos = o.geometry.attributes.position;
    for (let i = 0; i < pos.count; i += 3) {
      for (let j = 0; j < 3; j++) {
        const v = [pos.getX(i + j), -pos.getZ(i + j) - o.position.z, pos.getY(i + j)];
        for (let k = 0; k < 3; k++) d.setFloat32(off + 12 + 12 * j + k * 4, v[k] * 1000, true);
      }
      const axis = (k) => d.getFloat32(off + 12 + 4 * k, true);
      const a = axis(3) - axis(0),
        b = axis(4) - axis(1),
        c = axis(5) - axis(2);
      const x = axis(6) - axis(0),
        y = axis(7) - axis(1),
        z = axis(8) - axis(2);
      const normal = [b * z - c * y, c * x - a * z, a * y - b * x],
        length = Math.hypot(...normal) || 1;
      normal.forEach((v, k) => d.setFloat32(off + 4 * k, v / length, true));
      off += 50;
    }
  }
  saveBlob(new Blob([bytes], { type: 'model/stl' }), 'Design-X3D.stl');
}

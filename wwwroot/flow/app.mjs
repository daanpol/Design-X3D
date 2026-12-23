import { study } from './evolve.mjs';
import { wrapStudio } from './wrap.mjs';
import { stage } from './stage.mjs';
import { air } from './air.mjs';
import { defaults, dimensions, signature, importGeometry } from './model.mjs';
import { solve, forces, U, nu } from './solver.mjs';
import { $, all, button, icon, range, flag, indicate, saveBlob, stl } from './controls.mjs';

const cfg = { ...defaults },
  num = (x) => x.toLocaleString('en-US'),
  fixed = (x, n = 1) => Number(x).toFixed(n);
let evolution, beforeStudy, wrap, beforeWrap;
let editor,
  flow,
  custom = null,
  reference,
  result,
  controller,
  playing = true,
  mode = 'tunnel',
  layer = 'lines',
  ticket = 0;
const slots = [],
  undo = [],
  inputs = {};
const title = (r) => r.custom?.name || 'Aerofoil 37';
const id = (r) => [r.custom?.key || 'wing', signature(r.cfg)].join(':');
const matches = (r) => r && id(r) === id({ cfg, custom });
const metric = (r) => forces(r, r.cfg.speed);
const labels = {
  solid: 'Solid',
  lines: 'Streamlines',
  smoke: 'Smoke',
  pressure: 'Pressure',
  slice: 'Section',
  wake: 'Wake',
  swirl: 'Swirl',
};
const mainKey = (r) => id(r) + '/' + r.cfg.speed;
const status = (message = '', error = false) => {
  if (mode === 'wrap' && error) {
    $('wProgress').classList.add('error');
    $('wProgress').textContent = message;
  }
  $('status').classList.toggle('error', error);
  $('status').textContent = message;
};
function hint(message = '') {
  $('hint').textContent = message;
  $('hint').hidden = !message;
}
function download() {
  editor.finishMotion();
  editor.draw(performance.now(), true);
  const src = $('scene'),
    c = document.createElement('canvas'),
    s = Math.max(1, src.width / 1180);
  c.width = src.width;
  c.height = src.height;
  const g = c.getContext('2d');
  g.drawImage(src, 0, 0);
  g.scale(s, s);
  g.fillStyle = '#0a111ce8';
  g.fillRect(0, 0, c.width / s, 74);
  g.fillStyle = '#ff8055';
  g.font = 'bold 14px Segoe UI';
  g.fillText('DESIGN X3D   /   ' + labels[flow.mode].toUpperCase(), 22, 27);
  g.fillStyle = 'white';
  g.font = '16px Segoe UI';
  const msg =
    result && mode !== 'model'
      ? '  |  ' +
        cfg.speed +
        ' m/s   |   Lift ' +
        fixed(metric(result).lift) +
        ' N   |   Drag ' +
        fixed(metric(result).drag) +
        ' N'
      : '';
  g.fillText(title({ custom }).slice(0, 25) + msg, 22, 54, c.width / s - 45);
  g.font = '13px Segoe UI';
  g.fillStyle = '#e2ecff';
  g.fillText(
    'Concept preview   /   ' + $('source').textContent + '   /   ' + $('key').textContent,
    19,
    c.height / s - 22,
    c.width / s - 38,
  );
  c.toBlob((blob) => saveBlob(blob, 'X3D-' + flow.mode + '.png'));
}
function geometryLink() {
  return new URLSearchParams(location.search).has('geometry');
}
function controls() {
  for (const el of all('[data-icon]')) el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon));
  for (const k of Object.keys(labels)) {
    const b = document.createElement('button');
    b.dataset.mode = k;
    b.innerHTML = icon(k === 'solid' ? 'box' : k) + labels[k];
    b.onclick = () => {
      editor.finishMotion();
      layer = k;
      display();
    };
    $('dock').append(b);
  }
  for (const [k, v] of Object.entries({
    angle: '3/4 view',
    front: 'Front',
    side: 'Side',
    rear: 'Rear',
    top: 'Top',
  })) {
    const b = document.createElement('button');
    b.textContent = v;
    b.dataset.pose = k;
    b.onclick = () => {
      editor.setView(k);
      pose(v);
      hidePoses();
    };
    $('poses').append(b);
  }
  const pose = (v) => {
    button('pose', 'box', v);
    for (const b of all('[data-pose]')) flag(b, b.textContent === v);
  };
  const hidePoses = () => {
    $('poses').hidden = true;
    $('pose').setAttribute('aria-expanded', 'false');
  };
  $('pose').onclick = () => {
    $('poses').hidden = !$('poses').hidden;
    $('pose').setAttribute('aria-expanded', !$('poses').hidden);
  };
  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.viewmenu')) hidePoses();
  });
  editor.orbit(() => pose('Orbit'));
  pose('3/4 view');
  $('home').onclick = () => {
    if (mode === 'wrap') editor.setView('pod', false, wrap.fitScale());
    else editor.setView('angle');
    pose('3/4 view');
  };
  $('full').onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await $('window').requestFullscreen();
    } catch {
      status('Use F11 for fullscreen in this browser.');
    }
  };
  $('motion').onclick = () => {
    playing = !playing;
    flow.play(playing);
    button('motion', playing ? 'pause' : 'play');
    $('motion').setAttribute('aria-label', playing ? 'Pause traces' : 'Resume traces');
  };
  $('info').onclick = $('limits').onclick = () => $('guide').showModal();
  $('close').onclick = () => $('guide').close();
  window.addEventListener('keydown', (e) => {
    if ($('guide').open || e.target.matches('input') || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.target.matches('button') && e.code === 'Space') return;
    if (/^[1-7]$/.test(e.key) && mode !== 'model') all('[data-mode]')[Number(e.key) - 1]?.click();
    if (e.key.toLowerCase() === 'f') $('home').click();
    if (e.key === 'Escape') hidePoses();
    if (e.code === 'Space' && !$('motion').hidden) {
      e.preventDefault();
      $('motion').click();
    }
  });
  for (const el of all('.floating input')) {
    el.oninput = () => {
      indicate(el);
      el.parentElement.querySelector('output').textContent = el.value + ' cm';
      flow[el.parentElement.id === 'wand' ? 'seed' : 'plane'](el.value / 100);
    };
    el.oninput();
  }
  for (const b of all('[data-tab]'))
    b.onclick = () => {
      switchMode(b.dataset.tab);
    };
  for (const b of all('[data-grid]')) b.onclick = () => change('grid', +b.dataset.grid);
  for (const b of all('[data-paint]'))
    b.onclick = () => {
      editor.finish(b.dataset.paint);
      for (const q of all('[data-paint]')) flag(q, b === q);
    };
  for (const [key, name, a, b, d, unit, scale] of [
    ['speed', 'Airspeed', 5, 65, 1, 'm/s', 1],
    ['angle', 'Main incidence', 0, 14, 0.5, '°', 1],
    ['flap', 'Flap angle', 12, 33, 0.5, '°', 1],
    ['span', 'Span', 1200, 2050, 10, 'mm', 1000],
  ]) {
    inputs[key] = range(key, name, a, b, d, unit, scale, change);
    $(key).onpointerdown = () => (lastEdit = '');
  }
  $('boards').onchange = () => change('boards', $('boards').checked);
  $('room').onchange = () => editor.booth($('room').checked);
  $('wire').onchange = () => editor.wire($('wire').checked);
  $('stl').onclick = () =>
    custom
      ? saveBlob(new Blob([custom.original], { type: 'model/stl' }), 'Design-X3D.stl')
      : stl(editor.design.children);
  $('shot').onclick = download;
  $('undo').onclick = () => {
    if (!undo.length) return;
    lastEdit = '';
    Object.assign(cfg, undo.pop());
    updateDesign();
  };
  $('reset').onclick = () => {
    if (controller) return;
    ticket++;
    if (geometryLink()) history.replaceState(null, '', location.pathname);
    if (!reference) loadReference().catch((err) => status(err.message, true));
    custom = null;
    Object.assign(cfg, defaults);
    undo.length = 0;
    lastEdit = '';
    updateDesign();
    $('home').click();
  };
  $('run').onclick = run;
  $('pin').onclick = $('save').onclick = pin;
  $('demo').onclick = openPair;
  $('open').onclick = () => $('file').click();
  $('file').onchange = async () => {
    const file = $('file').files[0];
    $('file').value = '';
    if (!file) return;
    if (file.size > 25000084) return status('Use a binary STL up to 500,000 triangles.', true);
    try {
      loadMesh(await file.arrayBuffer(), file.name);
    } catch (e) {
      status(e.message, true);
    }
  };
  $('scene').onpointermove = (e) => {
    const read = $('readout');
    read.hidden = true;
    if (e.buttons || controller || !result || editor.animating) return;
    const node = mode === 'evolve' ? evolution.probe(e) : null;
    const hit = node ? null : flow.probe(e, $('scene'));
    if (!hit && !node) return;
    const b = $('scene').getBoundingClientRect();
    read.textContent = node || fixed(hit.speed * cfg.speed) + ' m/s   Cp ' + fixed(hit.cp, 2);
    read.hidden = false;
    read.style.left = Math.max(4, Math.min(b.width - read.offsetWidth - 8, e.clientX - b.left + 13)) + 'px';
    read.style.top = e.clientY - b.top + 15 + 'px';
    read.hidden = false;
  };
  $('scene').onpointerleave = () => ($('readout').hidden = true);
}
function setShape(r, previous = null) {
  result = r;
  Object.assign(cfg, defaults, { shape: null }, r?.cfg || previous?.cfg);
  custom = r?.custom || previous?.custom || null;
  flow.set(null);
  editor.rebuild(cfg, custom?.tris);
  if (result?.field) flow.set(result);
  status();
  refresh();
}
function switchMode(next) {
  if (mode === next || controller || evolution.busy || wrap.busy) return;
  if (mode === 'wrap') {
    wrap.leave();
    mode = 'tunnel';
    layer = beforeWrap.layer;
    editor.wire(($('wire').checked = beforeWrap.wire && next === 'model'));
    const old =
      beforeWrap.result ||
      (!beforeWrap.custom && reference && signature(beforeWrap.cfg) === signature(defaults)
        ? { ...reference, cfg: beforeWrap.cfg }
        : null);
    setShape(old, beforeWrap);
    $('home').click();
    if (next === 'tunnel') return;
  }
  if (next === 'wrap') {
    if (mode === 'evolve') switchMode('tunnel');
    beforeWrap = { result, cfg: { ...cfg }, custom, layer, wire: $('wire').checked };
    mode = next;
    layer = 'solid';
    ticket++;
    refresh();
    wrap.enter(custom, cfg.speed);
    $('home').click();
    return;
  }
  const prior = mode;
  mode = next;
  if (mode === 'evolve') {
    beforeStudy = { result, cfg: { ...cfg }, custom, layer, wire: $('wire').checked };
    layer = 'solid';
    ticket++;
    refresh();
    evolution.enter();
  } else if (prior === 'evolve') {
    evolution.leave();
    layer = beforeStudy.layer;
    $('wire').checked = beforeStudy.wire && next === 'model';
    editor.wire($('wire').checked);
    setShape(
      beforeStudy.result ||
        (!beforeStudy.custom && reference && signature(beforeStudy.cfg) === signature(defaults)
          ? { ...reference, cfg: beforeStudy.cfg }
          : null),
      beforeStudy,
    );
  } else refresh();
}
function loadMesh(bytes, name, native = '../tunnel.html') {
  if (controller) return;
  const data = importGeometry(bytes);
  const reopen = mode === 'wrap';
  if (mode === 'evolve' || reopen) switchMode('tunnel');
  ticket++;
  custom = { ...data, name, native, original: bytes, key: crypto.randomUUID() };
  undo.length = 0;
  mode = 'tunnel';
  updateDesign();
  if (reopen) switchMode('wrap');
  else $('home').click();
}
let lastEdit = '';
function change(k, v) {
  if (controller || cfg[k] === v) return;
  if (k !== lastEdit || ['boards', 'grid'].includes(k)) {
    undo.push({ ...cfg });
    if (undo.length > 40) undo.shift();
  }
  lastEdit = k;
  cfg[k] = v;
  if (k === 'speed') {
    if (result) result = { ...result, cfg: { ...cfg } };
    refresh(false);
  } else updateDesign();
}
function updateDesign() {
  result = matches(reference) ? reference : slots.find(matches);
  if (result) result = { ...result, cfg: { ...cfg } };
  flow.set(null);
  editor.rebuild(cfg, custom?.tris);
  if (result) flow.set(result);
  status();
  refresh();
}
function display() {
  const selected = result && mode !== 'model' ? layer : 'solid';
  flow.display(selected);
  $('readout').hidden = true;
  for (const b of all('[data-mode]')) {
    flag(b, b.dataset.mode === selected);
    b.disabled = b.dataset.mode !== 'solid' && !result;
  }
  $('dock').hidden = mode === 'model';
  const animated = ['lines', 'smoke'].includes(selected);
  $('motion').hidden = !animated;
  $('floatControls').hidden = !animated && selected !== 'slice';
  $('plane').hidden = selected !== 'slice';
  $('wand').hidden = selected !== 'smoke';
  const scale = {
    pressure: ['Pressure coefficient', '−2', '+2'],
    slice: ['Speed / inlet', '0', '1.65'],
    wake: ['Axial deficit', '19%', '100%'],
    swirl: ['Curl · grid units', '0.11', '0.38'],
  }[selected];
  $('legend').hidden = !scale;
  $('key').textContent = scale?.[0] || '';
  if (scale) {
    $('low').textContent = scale[1];
    $('high').textContent = scale[2];
  }
}
function readings(r) {
  const { drag, lift } = r ? forces(r, cfg.speed) : {};
  const ratio = drag > 0 ? Math.abs(lift) / drag : null;
  $('liftTitle').textContent = lift > 0 ? 'Lift' : 'Downforce';
  $('lift').textContent = r ? fixed(Math.abs(lift)) : '—';
  $('drag').textContent = r ? fixed(drag) : '—';
  $('ratio').textContent = ratio == null ? '—' : fixed(ratio, 2);
  $('runData').hidden = mode === 'model' || !r;
  for (const k of ['Lift', 'Drag', 'Ratio']) $('delta' + k).textContent = '';
  if (!r) return;
  if (mode === 'compare' && slots.length && mainKey(r) !== mainKey(slots[0]) && fair(r, slots[0])) {
    const f = metric(slots[0]);
    for (const [k, d] of [
      ['Drag', drag - f.drag],
      ['Lift', (lift > 0 ? 1 : -1) * (lift - f.lift)],
      ['Ratio', ratio != null && f.drag > 0 ? ratio - Math.abs(f.lift) / f.drag : null],
    ]) {
      if (d != null)
        $('delta' + k).textContent =
          (d > 0 ? '+' : '') + fixed(d, k === 'Ratio' ? 2 : 1) + (k === 'Ratio' ? '' : ' N') + ' vs A';
    }
  }
  $('steps').textContent = num(r.steps) + ' steps';
  const h = r.history,
    scale = (1.225 * (cfg.speed / U) ** 2) / cfg.grid ** 2;
  const peak = Math.max(1, ...h.flatMap((q) => [Math.abs(q[1]), Math.abs(q[0])])) * scale;
  $('forceMax').textContent = Math.round(peak) + ' N';
  const chart = ['#ff7040', '#5fd8fc']
    .map(
      (col, j) =>
        '<polyline stroke="' +
        col +
        '" fill="none" stroke-width="1.7" points="' +
        h
          .map(
            (q, i) =>
              fixed((300 * i) / Math.max(h.length - 1, 1)) +
              ',' +
              fixed(57 - (53 * Math.abs(q[j]) * scale) / peak),
          )
          .join(' ') +
        '"/>',
    )
    .join('');
  $('chart').innerHTML =
    '<path stroke="#283746" d="M0 5H300M0 31H300M0 57H300"/><rect x="225" width="75" height="60" fill="#ffffff0a"/>' +
    chart;
  const n = Math.floor(h.length / 8),
    avg = (a) => a.reduce((s, v) => s + v[0], 0) / n;
  const drift = n
    ? Math.abs(
        (((avg(h.slice(-n)) - avg(h.slice(-2 * n, -n))) * scale) / Math.max(0.00001, Math.abs(drag))) * 100,
      )
    : 0;
  $('drift').textContent = n ? 'Drag drift ' + fixed(drift, 2) + '%' : 'Sampling…';
  $('drift').classList.toggle('warn', drift > 5);
}
function refresh(redraw = true) {
  const mdl = mode === 'model',
    compare = mode === 'compare',
    busy = !!controller;
  all('[data-tab]').forEach((b) => {
    flag(b, mode === b.dataset.tab);
    b.disabled = busy;
  });
  const evolving = mode === 'evolve',
    wrapping = mode === 'wrap';
  document.body.classList.toggle('wrapping', wrapping);
  $('wrapPanel').hidden = !wrapping;
  $('wGo').hidden = !custom || wrapping;
  document.body.classList.toggle('evolving', evolving);
  $('evolution').hidden = $('sequence').hidden = !evolving;
  $('name').textContent = title({ custom });
  $('stl').textContent = custom ? 'Download original STL' : 'Download STL';
  $('stl').insertAdjacentHTML('afterbegin', icon('download'));
  $('openNative').href = $('native').href = custom?.native || '../tunnel.html';
  $('reynolds').textContent = custom
    ? 'Fixed lattice speed'
    : 'Chord Re ≈ ' + Math.round((0.585 * cfg.grid * U) / nu);
  $('tag').textContent = custom ? 'Imported mesh' : 'Test article  /  01';
  $('desc').textContent = custom
    ? 'STL  /  preview scale ×' + fixed(custom.scale, 4)
    : 'Two-element wing  /  ' + num(Math.round(cfg.span * 1000)) + ' mm span';
  $('custom').hidden = !custom;
  $('custom').textContent = 'Scaled to the test volume. X follows the flow. STL units are mm with Z up.';
  $('wingInputs').hidden = !!custom;
  $('airInputs').hidden = mdl;
  $('compare').hidden = !compare;
  $('look').hidden = !mdl;
  $('inputs').hidden = compare || evolving || wrapping;
  $('metrics').hidden = mdl || wrapping;
  $('geometry').hidden = !mdl;
  if (mdl)
    $('geometry').innerHTML =
      '<div><small>Triangles</small><span><b>' +
      num(editor.design.children.reduce((s, o) => s + o.geometry.attributes.position.count / 3, 0)) +
      '</b></span></div>';
  for (const k of Object.keys(inputs)) inputs[k](cfg[k]);
  $('boards').checked = cfg.boards;
  $('wire').disabled = !mdl;
  all('[data-grid]').forEach((b) => flag(b, +b.dataset.grid === cfg.grid));
  const dim = dimensions(cfg.grid);
  $('gridSize').textContent = dim.join(' × ');
  $('cells').textContent = fixed(dim.reduce((s, t) => s * t) / 1e6, 2) + 'M cells';
  $('spacing').textContent = fixed(1000 / cfg.grid) + ' mm cells';
  for (const el of all('#inputs input,#grids button,#open,#reset')) el.disabled = busy;
  $('undo').disabled = busy || !undo.length;
  $('pin').disabled = $('save').disabled = busy || !result;
  $('actions').hidden = mdl || compare || evolving || wrapping;
  button('run', busy ? 'stop' : 'play', busy ? 'Stop solve' : result ? 'Run on GPU' : 'Solve on GPU');
  $('source').textContent = mdl
    ? 'Geometry'
    : busy
      ? 'Computing'
      : result
        ? result.baseSpeed !== cfg.speed
          ? 'Scaled preview'
          : result.source
        : 'Unsolved';
  $('led').classList.toggle('off', !mdl && !result);
  $('stateLabel').textContent = mdl ? 'Display mesh' : 'D3Q19  /  Fixed Re preview';
  hint(
    !busy && !result && !mdl
      ? compare
        ? 'Select a saved result or return to Wind tunnel.'
        : 'Solve on GPU to see flow for this model.'
      : '',
  );
  if (!mdl && $('wire').checked) {
    $('wire').checked = false;
    editor.wire(false);
  }
  readings(result);
  if (redraw) display();
  if (compare) comparePanel();
  if (evolving && evolution) evolution.refresh();
  if (wrapping) {
    hint();
    $('runData').hidden = true;
    wrap.refresh();
  }
}
function fair(a, b) {
  return a.cfg.grid === b.cfg.grid && a.cfg.speed === b.cfg.speed && a.custom?.key === b.custom?.key;
}
function pin() {
  if (!result || controller) return;
  if (slots.some((r) => mainKey(r) === mainKey(result))) return status('Already saved for comparison.');
  if (slots.length >= 3) return status('Remove a design in Compare to free a slot.');
  slots.push({ ...result, cfg: { ...cfg }, custom });
  status('Saved as ' + 'ABC'[slots.length - 1] + ' in this tab.');
  refresh(false);
}
function restore(r) {
  custom = r.custom;
  Object.assign(cfg, r.cfg);
  undo.length = 0;
  lastEdit = '';
  result = r;
  flow.set(null);
  editor.rebuild(cfg, custom?.tris);
  flow.set(r);
  status();
  refresh();
}
async function openPair() {
  if (slots.length || controller || !reference) return;
  $('demo').disabled = true;
  const current = ticket;
  try {
    const alt = await replay('flap18', { ...defaults, flap: 18 });
    if (current !== ticket || slots.length || mode !== 'compare') return;
    slots.push(reference, alt);
    restore(alt);
  } catch (e) {
    status(e.message, true);
  } finally {
    $('demo').disabled = false;
  }
}
function comparePanel() {
  $('demo').hidden = !!slots.length || !reference || !!custom;
  $('saves').replaceChildren();
  $('comparison').replaceChildren();
  const eligible = slots.every((r) => fair(r, slots[0]));
  $('compareText').textContent =
    slots.length < 2
      ? 'Save up to three solved variants in this tab. Select a row to restore its geometry and field.'
      : eligible
        ? 'Same airspeed and grid. A is the reference.'
        : 'Different grid, speed or model. Comparisons are unpaired.';
  const t = document.createElement('table');
  t.innerHTML = '<tr><th>Design</th><th>Lift N</th><th>Drag N</th><th>|L|/D</th></tr>';
  slots.forEach((r, i) => {
    const div = document.createElement('div'),
      select = document.createElement('button'),
      remove = document.createElement('button');
    const label = 'ABC'[i],
      c = r.cfg;
    select.textContent = label + '   ' + title(r);
    const info = document.createElement('span');
    info.textContent =
      c.speed +
      ' m/s · ' +
      fixed(1000 / c.grid) +
      ' mm grid' +
      (r.custom
        ? ''
        : ' · ' +
          c.angle +
          '° / ' +
          c.flap +
          '° · ' +
          Math.round(c.span * 1000) +
          ' mm' +
          (c.boards ? '' : ' · open'));
    select.append(info);
    flag(select, result && mainKey(result) === mainKey(r));
    select.onclick = () => restore(r);
    remove.innerHTML = icon('x');
    remove.setAttribute('aria-label', 'Remove ' + label);
    remove.onclick = () => {
      slots.splice(i, 1);
      refresh(false);
    };
    div.append(select, remove);
    $('saves').append(div);
    const { lift, drag } = metric(r);
    const row = t.insertRow();
    for (const v of [label, fixed(lift), fixed(drag), drag > 0 ? fixed(Math.abs(lift) / drag, 2) : '—'])
      row.insertCell().textContent = v;
  });
  if (slots.length) $('comparison').append(t);
}
async function run() {
  if (controller) {
    controller.abort();
    return;
  }
  const prior = result;
  const active = (controller = new AbortController());
  ticket++;
  result = null;
  flow.set(null);
  status('Preparing WebGPU…');
  refresh();
  try {
    const rec = await solve(
      { ...cfg },
      custom?.tris,
      (r) => {
        status('Solving  ·  ' + fixed(100 * r.progress, 0) + '%  ·  ' + num(r.steps) + ' steps');
        readings(r);
        if (r.field) {
          flow.set(r);
          flow.display(layer);
        }
      },
      active.signal,
    );
    result = { ...rec, baseSpeed: cfg.speed, source: 'WebGPU solve', custom };
    status('Completed on GPU. Forces averaged over the final quarter.');
  } catch (err) {
    result = prior;
    status(active.signal.aborted ? 'Stopped. No partial result saved.' : err.message, true);
  } finally {
    controller = null;
    flow.set(result);
    refresh();
  }
}
async function boot() {
  editor = stage($('scene'));
  flow = air(editor);
  editor.rebuild(cfg);
  controls();
  $('spin').onclick = () => {
    editor.controls.autoRotate = !editor.controls.autoRotate;
    editor.controls.autoRotateSpeed = 0.9;
    flag($('spin'), editor.controls.autoRotate);
  };
  wrap = wrapStudio({
    editor,
    replay,
    displayRecord: setShape,
    layer: () => layer,
    selectLayer: (k) => {
      layer = k;
      display();
    },
    send: (mesh, record, speed) => {
      switchMode('tunnel');
      ticket++;
      undo.length = 0;
      lastEdit = '';
      layer = record ? 'lines' : 'solid';
      const current = { cfg: { ...defaults, speed }, custom: mesh };
      setShape(record ? { ...record, custom: mesh } : null, current);
      $('home').click();
    },
  });
  $('wGo').onclick = () => switchMode('wrap');
  evolution = study({
    editor,
    replay,
    displayRecord: setShape,
    selectLayer: (k) => {
      editor.finishMotion();
      layer = k;
      display();
    },
    layer: () => layer,
  });
  refresh();
  let then = performance.now();
  function frame(t) {
    const dt = Math.max(0, Math.min(0.048, (t - then) / 1000));
    then = t;
    editor.draw(t, flow.tick(dt));
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  const m = ticket,
    params = new URLSearchParams(location.search),
    geometry = params.get('geometry');
  if (geometry && /^[a-f0-9]{32}$/.test(geometry)) {
    const cad = params.get('mesh') === 'cad';
    hint('Opening local geometry…');
    const r = await fetch('/geometry/' + geometry + (cad ? '/recovered.stl' : '/preview.stl'));
    if (!r.ok) throw Error('Local geometry unavailable.');
    const bytes = await r.arrayBuffer();
    if (m === ticket)
      loadMesh(
        bytes,
        cad ? 'Recovered CAD' : 'Source mesh',
        '../tunnel.html?id=' + geometry + '&geometry=' + (cad ? 'cad' : 'source'),
      );
    return;
  }
  await loadReference();
  if (params.get('demo') === 'wrap' && m === ticket) switchMode('wrap');
  if (params.get('demo') === 'evolve' && m === ticket) switchMode('evolve');
  if (params.get('demo') === 'flap' && m === ticket && matches(reference)) {
    mode = 'compare';
    refresh();
    await openPair();
  }
}
async function replay(name, expected) {
  const [meta, data] = await Promise.all([fetch(name + '.json'), fetch(name + '.bin')]);
  if (!meta.ok || !data.ok) throw Error('Missing local replay. Run on GPU to compute the flow.');
  const r = await meta.json(),
    dims = dimensions(expected.grid);
  if (
    r.format !== 1 ||
    r.U !== U ||
    r.nu !== nu ||
    signature(r.cfg) !== signature(expected) ||
    r.cfg.speed !== expected.speed ||
    String(r.dims) !== String(dims) ||
    r.history?.length !== 120 ||
    r.steps !== expected.grid * 240
  )
    throw Error('Saved field does not match the selected study.');
  const stream = data.body.pipeThrough(new DecompressionStream('gzip'));
  const field = new Uint8Array(await new Response(stream).arrayBuffer());
  if (field.length !== dims.reduce((s, n) => s * n, 4)) throw Error('Incomplete replay.');
  return { ...r, baseSpeed: r.cfg.speed, field, source: 'Saved solve', custom: null };
}
async function loadReference() {
  const m = ticket;
  hint('Loading saved field…');
  reference = await replay('replay', defaults);
  if (m === ticket && !result && matches(reference)) {
    result = { ...reference, cfg: { ...cfg } };
    flow.set(result);
    refresh();
  }
}
boot().catch((err) => {
  console.error(err);
  hint('Could not open this study. Reset or import a mesh.');
  status(err.message, true);
});

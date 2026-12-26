import { $, all, flag, icon, saveBlob } from '../flow/controls.mjs';
import {
  loadStudy,
  hash,
  featureMask,
  point,
  move,
  controls,
  operation,
  closest,
  mean,
  plus,
  len,
  volume,
  exportStl,
  obj,
  flood,
} from './geometry.mjs';
import { search, verify, conditions, lockEnds, objective, verdict } from './solve.mjs';
import { rawStudy } from './repair.mjs';
import { repairPanel } from './repair-panel.mjs';
import { segmentPanel } from './segment-panel.mjs';
import { surfaceInspector } from './surfaces.mjs';
import { createViewer } from './viewer.mjs';

const viewer = createViewer($('view'), pick);
const surfaces = surfaceInspector(viewer, () => refresh());
const fmt = (n, d = 2) => Number(n).toFixed(d),
  num = (n) => Number(n).toLocaleString('en-US');
const percent = (r) => (r > 1 ? '+' : '') + fmt(100 * (r - 1)) + '%';
const label = (i) => 'G' + String(i).padStart(2, '0');
const faces = [
  'Source mesh',
  'Fitted cage',
  'Subdivision preview',
  'STEP readback',
  'Surface deviation',
  'Simulation',
  'STEP surfaces',
];
const views = ['source', 'cage', 'subd', 'step', 'delta', 'field', 'regions'];
const detail = (label, value) => '<div class="detail"><span>' + label + '</span><b>' + value + '</b></div>';
const download = (data, name, type = 'application/octet-stream') =>
  saveBlob(new Blob([data], { type }), name);
const select = (key, value) => {
  for (const b of all('[data-' + key + ']')) flag(b, b.dataset[key] === value);
};
for (const b of all('[data-icon]')) b.insertAdjacentHTML('afterbegin', icon(b.dataset.icon));
let study,
  draft,
  brush,
  frozen,
  locks,
  result,
  final,
  busy,
  ready = false,
  undo = [],
  history = [],
  frame = 0;
let tab = 'inspect',
  mode = 'cage',
  tool = 'orbit',
  physics = 'flow',
  selected = null,
  child = 0,
  preview = null,
  patch = null,
  wire = false,
  timer;
const key = () => $('sample').value;
const sessions = new Map(),
  raw = new Map();
const review = repairPanel({
  viewer,
  download,
  execute,
  convert,
  status: (...args) => status(...args),
  loadResult: (id, signal) => loadStudy(jobPath(id), signal),
  promote: (model, pins) => {
    const id = model.url.split('/').pop();
    localOption(id, 'Checked repair');
    reset(model, pins);
    status('Reopened STEP. Interface and rim pins are saved with this local revision.');
  },
});
const segments = segmentPanel({
  viewer,
  download,
  execute,
  convert,
  status: (...args) => status(...args),
  loadResult: (id, signal) => loadStudy(jobPath(id), signal),
  promote: (model, pins, id) => {
    const job = model.url.split('/').pop();
    localOption(job, 'Region ' + id + ' · checked');
    reset(model, pins);
    status('Showing the fitted patch. Choose the parent study to return to your marks.');
  },
});
function remember() {
  if (!study) return;
  sessions.set(study.url, {
    positions: draft.mesh.positions,
    cage: draft.cage,
    history,
    brush,
    frozen,
    undo,
    features: study.features.map((f) => f.on),
  });
}
const active = () => preview || result?.frames[frame].state || draft;
const comparison = () => (final?.frame === frame ? final.model : study);
const region = () => (Number($('radius').value) * study.mesh.box.span) / 100;
const amount = () => (Number($('offset').value) * study.mesh.box.span) / 100;
const target = () => Number($('tolerance').value);
const force = () => Number($('force').value);
const scale = (m) => (m === 'flow' ? 2 : 5);
const jobPath = (id) => '/surface-api/' + id;
const status = (msg = '', warning = false) => {
  $('notice').hidden = !msg;
  $('notice').textContent = msg;
  $('notice').classList.toggle('warn', warning);
};
const validate = (test, message) => {
  if (!test) throw Error(message);
};
function updateLocks() {
  locks = featureMask(study.mesh, study.features);
  for (let i = 0; i < locks.length; i++) locks[i] |= brush[i] | frozen[i];
}
function resetResults() {
  result = final = null;
  frame = 0;
  pause();
  if (mode === 'field') mode = 'cage';
}
function renderedLocks() {
  if (tab === 'solve' && physics === 'fea')
    return lockEnds(study.mesh, conditions(study.mesh, physics), locks);
  return locks;
}
function draw() {
  if (!study) return;
  $('lockCount').textContent = num(locks.reduce((a, b) => a + b, 0)) + ' vertices';
  if (mode === 'regions') {
    $('legend').hidden = true;
    $('span').textContent = study.meta.span.map((x) => fmt(x, 1)).join(' × ') + ' mm';
    select('view', mode);
    surfaces.render(study, wire, !!busy);
    return;
  }
  const s = mode === 'source' ? study : comparison(),
    m = study.meta,
    a = s.meta.audit,
    cur = result?.frames[frame],
    field = cur?.values;
  if (mode === 'field' && !field) mode = 'cage';
  const isFit = mode === 'step' || mode === 'delta';
  const show = active(),
    op = patch || cur?.ops.at(-1),
    marked = renderedLocks();
  const n = marked.reduce((v, t) => v + t, 0),
    flow = physics === 'flow',
    count = show.cage.quads.length;
  const maxD = Math.max(a.forward.p95 * 1.35, 1e-4);
  let low = 0,
    high = maxD;
  if (mode === 'field') {
    high = flow ? 1 : Math.max(...result.frames.map((r) => r.standard.stress));
    low = flow ? -1 : 0;
  }
  const metrics =
    mode === 'source'
      ? [
          ['Triangles', num(m.triangles)],
          ['Vertices', num(m.vertices)],
          ['Bad edges', num(m.badEdges)],
        ]
      : mode === 'step'
        ? [
            ['CAD faces', num(a.faces)],
            ['Solids', a.solids],
            ['Volume', a.volume ? num(Math.round(a.volume / 1000)) : '—', a.volume ? 'cm³' : ''],
          ]
        : mode === 'delta'
          ? [
              ['Median', fmt(a.forward.median, 3), 'mm'],
              ['95th pct.', fmt(a.forward.p95, 3), 'mm'],
              ['Maximum', fmt(a.forward.maximum, 3), 'mm'],
            ]
          : mode === 'field'
            ? [
                [objective(physics), fmt(cur.standard.score, scale(physics)), flow ? 'N' : 'N·mm'],
                ['Change', percent(cur.standard.score / result.frames[0].standard.score)],
                ['Volume', fmt(cur.ratio * 100) + '%'],
              ]
            : mode === 'subd'
              ? [
                  ['Preview quads', num(count * 16)],
                  ['Levels', 2],
                  ['Creases', num(show.cage.creases.length)],
                ]
              : [
                  ['Fitted quads', num(count)],
                  ['Controls', num(show.cage.vertices.length)],
                  ['Locked vertices', num(n)],
                ];
  $('metrics').innerHTML = metrics
    .map(([k, a, u]) => '<div><label>' + k + '</label><b>' + a + ' <em>' + (u || '') + '</em></b></div>')
    .join('');
  $('status').textContent =
    faces[views.indexOf(mode)] +
    '  /  ' +
    (isFit
      ? final?.frame === frame
        ? 'New revision'
        : 'Input revision'
      : mode === 'source'
        ? 'Original'
        : cur
          ? label(frame)
          : 'Working mesh');
  $('legend').hidden = !['delta', 'field'].includes(mode);
  $('legendTitle').textContent =
    mode === 'delta' ? 'To STEP · mm' : flow ? 'Pressure · Cp' : 'von Mises · MPa';
  $('low').textContent = low;
  $('high').textContent = fmt(high, mode === 'delta' ? 3 : 2) + '+';
  $('span').textContent = m.span.map((v) => fmt(v, 1)).join(' × ') + ' mm';
  viewer.show({
    state: show,
    stud: s,
    mode,
    locks: marked,
    wire,
    field,
    low,
    high,
    selected,
    activePatch: op,
    overlay: !!op && mode === 'field',
    showLocks: mode !== 'source' || tab === 'edit',
  });
  select('view', mode);
}
function inspect() {
  const s = comparison(),
    m = s.meta,
    a = m.audit,
    g = m.status === 'solid';
  const faults = study.mesh.faults;
  $('faults').hidden = !faults;
  if (faults) {
    $('edgeStats').innerHTML =
      detail('Open boundary', num(faults.open.length / 2)) +
      detail('Inconsistent winding', num(faults.winding.length / 2)) +
      detail('More than two faces', num(faults.multiple.length / 2));
  }
  $('badge').textContent = g ? '1 CLOSED SOLID' : m.status === 'shell' ? 'OPEN SHELL' : 'REVIEW';
  $('badge').classList.toggle('good', g);
  $('subheading').textContent =
    num(study.meta.triangles) +
    ' triangles · ' +
    (m.mode === 'multi' ? 'multi-surface' : m.mode) +
    ' · ' +
    (s === study ? 'input STEP' : 'reconstructed ' + label(frame));
  const vol = m.volume && a.volume ? percent(a.volume / m.volume) : '—';
  $('summary').innerHTML =
    '<div class="row"><h2>STEP inspection</h2><span class="' +
    (g ? 'pass' : 'warn') +
    '">FreeCAD ' +
    a.freecad +
    '</span></div>' +
    detail('CAD faces', num(a.faces)) +
    detail('Solid bodies', a.solids) +
    detail('Volume change', m.volume && a.volume ? fmt(100 * (a.volume / m.volume - 1), 4) + '%' : vol) +
    detail('Tessellation edge faults', num(a.badEdges)) +
    '<p>' +
    (g
      ? 'One valid solid reopened. Check the deviation before using it.'
      : 'Surface inspection only. Solid verification is blocked.') +
    '</p>';
  const row = (k, r) =>
    '<tr><td>' +
    k +
    '</td><td>' +
    fmt(r.median, 3) +
    '</td><td>' +
    fmt(r.p95, 3) +
    '</td><td>' +
    fmt(r.maximum, 3) +
    '</td></tr>';
  $('table').innerHTML =
    '<table><tr><th>Compare</th><th>Median</th><th>P95</th><th>Max</th></tr>' +
    row('STL → CAD', a.forward) +
    row('CAD → STL', a.reverse) +
    '</table>';
  $('measured').innerHTML = a.cylinders.length
    ? '<details><summary>' +
      a.cylinders.length +
      ' cylindrical CAD faces</summary>' +
      a.cylinders.map((f, i) => detail('Face ' + (i + 1), 'Ø ' + fmt(2 * f.radius, 4) + ' mm')).join('') +
      '</details>'
    : '';
  $('step').innerHTML = icon('download') + (s === study ? 'Input STEP' : 'New STEP');
  $('foot').textContent =
    (s === study ? 'STEP is the input reconstruction.' : 'STEP is the selected reconstruction.') +
    ' STL and OBJ follow the displayed working revision.';
}
function readings() {
  const r = result?.frames[frame],
    f = final?.frame === frame ? final : null,
    flow = physics === 'flow';
  const unit = flow ? ' N' : ' N·mm',
    fixed = (x) => fmt(x, scale(physics));
  $('results').innerHTML = r
    ? '<div class="row"><h2>' +
      label(frame) +
      ' · ' +
      objective(physics) +
      '</h2><small class="' +
      (r.pass ? 'pass' : 'warn') +
      '">' +
      (!frame ? 'Baseline' : r.pass ? 'Both pass' : 'Rejected') +
      '</small></div>' +
      ['standard', 'fine']
        .map((k, i) =>
          detail(
            i ? 'Fine' : 'Standard',
            fixed(r[k].score) + unit + ' · ' + percent(r[k].score / result.frames[0][k].score),
          ),
        )
        .join('') +
      detail('Volume retained', fmt(r.ratio * 100) + '%') +
      (flow
        ? detail('Vertical force', fmt(r.standard.lift) + ' N')
        : detail('Peak stress', fmt(r.standard.stress) + ' MPa')) +
      '<p>' +
      result.trials.length +
      ' trials · ' +
      label(result.best) +
      ' retained. ' +
      (r.ops.length ? 'Amber cells mark the latest local refinement.' : '') +
      '</p>' +
      (result.saved && frame === result.best && result.facetedCheck?.pass
        ? '<p class="pass">Archived faceted STEP passed both grids.</p>'
        : '')
    : '';
  $('decision').innerHTML = f
    ? '<h2 class="' +
      (f.pass ? 'pass' : 'warn') +
      '">' +
      (f.pass ? 'Passed preview checks' : 'Review required') +
      '</h2>' +
      detail('Locked surface drift', f.max === null ? 'Unmatched' : fmt(f.max, 4) + ' mm') +
      (f.metrics
        ? detail('Standard', fixed(f.metrics.standard.score) + unit) +
          detail('Fine', fixed(f.metrics.fine.score) + unit)
        : '') +
      '<p id="verdict"></p><button class="link" id="reopen">Inspect new STEP ↗</button>'
    : '';
  if (f) {
    $('verdict').textContent = f.reason;
    $('reopen').onclick = () => {
      setTab('inspect');
      setMode('step');
    };
  }
}
function refresh(redraw = true) {
  const blocked = !!busy,
    has = !!study,
    cur = result?.frames[frame];
  document
    .querySelectorAll('aside button,aside select,aside input,#open,#brushes button,#timeline button')
    .forEach((el) => (el.disabled = blocked || !has));
  $('open').disabled = blocked;
  $('fitButton').disabled = !ready;
  $('sample').disabled = blocked;
  if (!has) return;
  const cage = study.cage.quads.length > 0;
  const rawMode = study.meta.mode === 'raw',
    repairing = tab === 'repair',
    segmenting = tab === 'segment';
  if (!segmenting) segments.leave();
  $('segment').hidden = $('segmentBar').hidden = !segmenting;
  document.querySelector('[data-tab=repair]').hidden = !study.mesh.faults;
  for (const name of ['inspect', 'edit', 'solve'])
    document.querySelector('[data-tab=' + name + ']').hidden = rawMode;
  $('repair').hidden = $('repairBar').hidden = !repairing;
  $('kindKey').hidden = $('seamPanel').hidden = mode !== 'regions' || repairing || segmenting;
  $('detail').disabled = blocked || $('mode').value === 'multi';
  $('modes').hidden = document.querySelector('footer').hidden = repairing || segmenting;
  $('offset').disabled = blocked || selected === null;
  $('run').disabled = blocked ? busy.kind !== 'run' : !!study.meta.badEdges || !cage;
  $('run').innerHTML =
    icon(blocked && busy.kind === 'run' ? 'stop' : 'evolve') +
    (blocked && busy.kind === 'run' ? 'Stop search' : 'Run local search');
  $('verify').disabled = blocked || !ready || !!study.meta.badEdges || !!preview;
  $('rebuild').disabled = blocked || !ready || !!preview || !!history.length || frozen.some(Boolean);
  $('rebuild').title = history.length
    ? 'Use Reconstruct and verify for the pinned revision. Undo edits to refit the original.'
    : frozen.some(Boolean)
      ? 'This revision has protected interfaces.'
      : '';
  $('obj').disabled = blocked || !cage;
  document.querySelector('[data-tool=patch]').disabled = blocked || !cage;
  $('apply').disabled = blocked || !preview;
  $('faceted').disabled = blocked || study.meta.triangles > 20000;
  $('undo').disabled = blocked || !undo.length;
  $('aero').hidden = physics !== 'flow';
  $('mech').hidden = physics !== 'fea';
  $('brushes').hidden = tab !== 'edit' || blocked;
  $('timeline').hidden = !result || tab === 'edit' || segmenting || repairing || blocked;
  $('timeline').replaceChildren();
  if (result) {
    const play = document.createElement('button');
    play.innerHTML = icon(timer ? 'pause' : 'play');
    play.title = 'Play generations';
    play.id = 'play';
    play.onclick = playback;
    $('timeline').append(play);
    result.frames.forEach((f, i) => {
      const b = document.createElement('button');
      b.textContent = label(i) + ' · ' + fmt(f.standard.score, physics === 'flow' ? 2 : 4);
      b.dataset.frame = i;
      flag(b, i === frame);
      b.onclick = () => {
        pause();
        selectFrame(i);
      };
      $('timeline').append(b);
    });
  }
  for (const v of all('[data-view]')) {
    v.hidden =
      (v.dataset.view === 'field' && !cur) ||
      (v.dataset.view === 'regions' && !study.meta.audit?.regions) ||
      (['multi','history'].includes(study.meta.mode) && ['cage', 'subd'].includes(v.dataset.view) && !cage);
    v.disabled = blocked || (!cage && ['subd', 'cage'].includes(v.dataset.view));
  }
  $('rad').textContent = fmt(region(), 2) + ' mm';
  $('shift').textContent = fmt(amount(), 2) + ' mm';
  $('selection').textContent =
    selected == null ? 'Choose a quad to begin.' : 'Quad ' + (selected + 1) + ' · four new interior handles';
  select('physics', physics);
  select('tab', tab);
  select('tool', tool);
  for (const t of ['solve', 'edit', 'inspect']) $(t).hidden = tab !== t;
  $('replay').hidden = key() !== 'pod' || tab !== 'solve';
  $('replay').disabled =
    blocked ||
    !!history.length ||
    !!brush.some((v, i) => v !== +(Math.abs(study.mesh.positions[3 * i] - 825) < 69));
  if (segmenting) {
    segments.mount(study, draft, locks, busy, ready, redraw, wire);
  } else if (repairing) {
    $('badge').textContent = study.meta.badEdges ? 'EDGE REVIEW' : 'STL CHECK';
    $('badge').classList.toggle('good', !study.meta.badEdges);
    $('subheading').textContent =
      num(study.meta.triangles) + ' triangles · ' + (history.length ? 'pinned draft' : 'input STL');
    review.mount(study, draft, locks, busy, ready, redraw);
  } else {
    inspect();
    readings();
    if (redraw) draw();
  }
}
function pause() {
  clearInterval(timer);
  timer = null;
}
function playback() {
  if (timer) {
    pause();
    refresh(false);
    return;
  }
  selectFrame(0);
  timer = setInterval(() => {
    if (!result || frame === result.frames.length - 1) {
      pause();
      refresh(false);
    } else selectFrame(frame + 1);
  }, 1750);
  refresh(false);
}
function selectFrame(i) {
  frame = i;
  mode = 'field';
  setTool('orbit');
  refresh();
}
function setTool(t) {
  tool = t;
  viewer.tool(t);
  select('tool', t);
}
function setMode(m) {
  if (!study || busy || tab === 'repair' || tab === 'segment') return;
  if (m === 'field' && !result) return;
  if (m === 'regions') {
    if (!study.meta.audit?.regions) return;
    tab = 'inspect';
    clearPreview();
    status();
  }
  if (['cage', 'subd'].includes(m) && !study.meta.quads) return;
  pause();
  mode = m;
  if (mode !== 'cage') setTool('orbit');
  refresh();
}
function setTab(t) {
  if (!study || busy) return;
  pause();
  setTool('orbit');
  if (tab === 'repair' && t !== 'repair') viewer.fit();
  tab = t;
  status();
  if (t === 'edit') {
    if (!study.meta.quads)
      status('This revision has no fitted quad cage. You can still protect vertices on the mesh.');
    mode = study.meta.quads ? 'cage' : 'source';
    if (result) {
      frame = 0;
      status('Editing starts from G00. Applying a change clears the search.');
    }
  }
  if (t === 'solve' && mode === 'regions') mode = 'step';
  if (t === 'solve' && study.meta.badEdges)
    status('Open or inconsistent source. Repair the input before solving.', true);
  if (t === 'solve' && result) mode = 'field';
  if (t !== 'edit' && preview) {
    clearPreview();
    status('Unapplied preview cleared. Use Apply and pin to keep the edit.');
  }
  refresh();
}
function makeFeatures() {
  $('features').replaceChildren();
  for (const [i, f] of study.features.entries()) {
    const l = document.createElement('label'),
      input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = f.on;
    input.onchange = () => {
      resetResults();
      f.on = input.checked;
      updateLocks();
      clearPreview();
      refresh();
    };
    l.append(
      input,
      document.createTextNode(
        f.name +
          (f.type === 'plane'
            ? ' · ' + fmt(f.area, 0) + ' mm²'
            : ' · Ø' + fmt(2 * (f.inner || f.radius)) + ' mm'),
      ),
    );
    $('features').append(l);
  }
  if (!study.features.length) $('features').textContent = 'No analytic interfaces detected.';
}
function clearPreview() {
  patch = preview = null;
  selected = null;
  $('offset').value = 0;
}
function reset(s, inherited) {
  remember();
  const prior = sessions.get(s.url);
  const same =
    study && study.meta.sourceHash === s.meta.sourceHash && !history.length ? sessions.get(study.url) : null;
  pause();
  study = s;
  draft = prior
    ? { mesh: { ...s.mesh, positions: prior.positions }, cage: prior.cage }
    : { mesh: s.mesh, cage: s.cage };
  undo = prior?.undo || [];
  history = prior?.history || [];
  brush = (prior || same)?.brush.slice() || new Uint8Array(s.meta.vertices);
  frozen = prior?.frozen.slice() || inherited?.slice() || new Uint8Array(s.meta.vertices);
  for (const id of s.meta.protectedVertices || []) frozen[id] = 1;
  if (prior || same) s.features.forEach((f, i) => (f.on = (prior || same).features[i] ?? f.on));
  else if (key() === 'pod')
    for (let i = 0; i < brush.length; i++) brush[i] = +(Math.abs(s.mesh.positions[3 * i] - 825) < 69);
  updateLocks();
  makeFeatures();
  resetResults();
  clearPreview();
  tab = s.url === 'raw/hood' ? 'segment' : s.meta.mode === 'raw' ? 'repair' : 'inspect';
  surfaces.reset(s);
  mode = s.meta.audit?.regions ? 'regions' : s.meta.quads ? 'cage' : 'step';
  physics = ['arm', 'bearing', 'machined'].includes(key()) ? 'fea' : 'flow';
  $('mode').value = ['trimmed', 'faceted', 'raw', 'guided', 'history'].includes(s.meta.mode) ? 'auto' : s.meta.mode;
  const count = s.meta.requestedQuads;
  if (![...$('detail').options].some((o) => +o.value === count))
    $('detail').add(new Option(num(count) + ' quads', count));
  $('detail').value = count;
  $('faceted').checked = false;
  $('hold').checked = false;
  setTool('orbit');
  viewer.fit();
  status(prior && history.length ? 'Restored pinned edits from this tab.' : '');
  refresh();
}
async function execute(kind, fn) {
  if (busy) return;
  pause();
  setTool('orbit');
  const controller = new AbortController();
  busy = { kind, controller };
  refresh(false);
  try {
    await fn(controller.signal);
  } catch (e) {
    status(controller.signal.aborted ? 'Stopped. No partial result was accepted.' : e.message, true);
    console.warn(e.message);
  } finally {
    busy = null;
    refresh();
  }
}
function locator(id) {
  return ['pod', 'bearing', 'skin', 'cover', 'blend', 'machined'].includes(id)
    ? 'examples/' + id
    : jobPath(id);
}
function changeLocation(id) {
  const u = new URL(location.href);
  u.search = '';
  u.searchParams.set('case', id);
  window.history.replaceState({}, '', u);
}
function localOption(id, name) {
  if (!all('#sample option').some((o) => o.value === id)) $('sample').add(new Option(name, id));
  $('sample').value = id;
  changeLocation(id);
}
async function convert(bytes, method, count, signal, pins) {
  validate(
    bytes.byteLength >= 134 && bytes.byteLength <= 25000084,
    'Choose a binary STL up to 500,000 triangles.',
  );
  const n = new DataView(bytes).getUint32(80, true);
  validate(84 + n * 50 === bytes.byteLength, 'Expected binary STL in mm.');
  validate(method !== 'faceted' || n <= 20000, 'Faceted export is limited to 20,000 triangles.');
  status('Reconstructing and checking the STEP in FreeCAD…');
  const r = await fetch('/surface-api/convert?mode=' + method + '&quads=' + count, {
    method: 'POST',
    headers: { 'X-Design-Run': '1', ...(pins ? { 'X-Design-Pins': String(pins.length) } : {}) },
    body: pins ? new Blob([pins, bytes]) : bytes,
    signal,
  });
  if (!r.ok) throw Error((await r.text()).slice(0, 200));
  const { id } = await r.json();
  return id;
}
async function openStudy(id, signal, name) {
  status('Reading the surface and its fitted cage…');
  let s;
  try {
    if (['panel', 'hood'].includes(id) && !raw.has(id)) {
      const r = await fetch('examples/' + id + '.stl', { signal });
      if (!r.ok) throw Error('Missing repair sample.');
      raw.set(id, await rawStudy(await r.arrayBuffer(), 'raw/' + id));
    }
    s = raw.get(id) || (await loadStudy(locator(id), signal));
  } catch (e) {
    if (study) $('sample').value = study.url.split('/').pop();
    throw e;
  }
  localOption(id, name || 'Local revision');
  reset(s);
}
function snapshot() {
  undo.push({ draft, brush: brush.slice(), frozen: frozen.slice(), history: history.slice() });
  if (undo.length > 10) undo.shift();
}
function pick(t, index, p) {
  if (tab === 'segment') return segments.pick(t, index, p);
  if (!study || busy || tab !== 'edit') return;
  if (t === 'patch') {
    selected = Math.floor(index / 2);
    const c = controls(draft.cage, selected);
    child = c.map((q, j) => [j, len(plus(mean(q), p, -1))]).sort((a, b) => a[1] - b[1])[0][0];
    mode = 'cage';
    status();
    offset();
    return;
  }
  const face = draft.mesh.indices.subarray(index * 3, index * 3 + 3);
  if (!face.length) return;
  if (!painting) {
    snapshot();
    painting = true;
  }
  resetResults();
  clearPreview();
  flood(draft.mesh, p, region(), (i) => (brush[i] = +(t === 'lock')), face[0]);
  for (const i of face) brush[i] = +(t === 'lock');
  updateLocks();
  refresh();
}
let painting = false;
window.addEventListener('pointerup', () => (painting = false));
function offset() {
  preview = patch = null;
  status();
  if (selected !== null) {
    const op = operation(draft.cage, selected, child, 1, region(), amount());
    patch = op;
    if (amount()) {
      try {
        const test = move(draft, op, locks);
        volume(test.mesh, draft.mesh);
        validate(
          test.mesh.positions.some((x, i) => x !== draft.mesh.positions[i]),
          'This patch is locked or too sparse. Choose another patch.',
        );
        preview = test;
      } catch (e) {
        status(e.message, true);
      }
    }
  }
  refresh();
}
function apply() {
  if (!preview) return;
  snapshot();
  resetResults();
  const p = preview.mesh.positions;
  for (let j = 0; j < p.length; j++) if (draft.mesh.positions[j] !== p[j]) frozen[Math.floor(j / 3)] = 1;
  history.push(patch);
  draft = preview;
  updateLocks();
  clearPreview();
  setTool('orbit');
  refresh();
}
function currentBytes() {
  return exportStl(study.bytes, active().mesh, study.mesh);
}
async function run(signal) {
  validate(!preview, 'Apply your edit before running a search.');
  validate(
    physics === 'flow' || (force() >= 1 && force() <= 100000),
    'Enter a load between 1 and 100,000 N.',
  );
  const c = conditions(draft.mesh, physics, force(), physics === 'flow' && $('hold').checked);
  const r = await search(draft, locks, c, signal, status);
  result = r;
  final = null;
  clearPreview();
  selectFrame(r.best);
  status(
    r.best ? label(r.best) + ' improved on both grids.' : 'No candidate passed both grids. G00 retained.',
  );
}
async function replay(signal) {
  const data = await (await fetch('examples/pod/' + physics + '.json', { signal })).json();
  validate(
    data.hash === study.meta.sourceHash && data.mode === physics,
    'Saved results are for a different source.',
  );
  $('force').value = 100;
  $('hold').checked = false;
  const c = conditions(draft.mesh, physics);
  const fixed = lockEnds(draft.mesh, c, locks);
  const frames = [];
  for (const [i, row] of data.frames.entries()) {
    const state = row.ops.reduce((prev, op) => move(prev, op, fixed), draft);
    validate(Math.abs(volume(state.mesh) / volume(draft.mesh) - row.ratio) < 1e-6, 'Replayed shape changed.');
    validate(
      (await hash(exportStl(study.bytes, state.mesh, study.mesh))) === row.hash,
      'Saved field does not match the mesh.',
    );
    frames.push({
      ...row,
      state,
      pass:
        i > 0 &&
        row.standard.score < data.frames[0].standard.score &&
        row.fine.score < data.frames[0].fine.score,
      values: new Float32Array(data.values[i]),
    });
  }
  clearPreview();
  tab = 'solve';
  final = null;
  result = {
    frames,
    trials: data.trials,
    best: data.best,
    conditions: c,
    saved: true,
    facetedCheck: data.facetedCheck,
  };
  selectFrame(result.best);
  status();
}
async function check(signal) {
  validate(
    Number.isFinite(target()) && target() >= 0 && $('tolerance').value !== '',
    'Enter a lock tolerance in mm.',
  );
  const bytes = currentBytes();
  const id = await convert(
    bytes,
    $('faceted').checked ? 'faceted' : study.meta.mode,
    study.meta.requestedQuads,
    signal,
  );
  const model = await loadStudy(jobPath(id), signal);
  const report = model.meta;
  validate(report.sourceHash === (await hash(bytes)), 'CAD readback does not match the selected source.');
  const pins = renderedLocks();
  let max = 0;
  if (pins.length !== model.distance.length) max = null;
  else for (let j = 0; j < pins.length; j++) if (pins[j]) max = Math.max(max, model.distance[j]);
  const reasons = [],
    audit = report.audit,
    limit = target();
  const state = { id, frame, model, max, limit, pass: false };
  if (max === null || max > limit) reasons.push('Lock tolerance exceeded.');
  if (report.status !== 'solid' || audit.badEdges) reasons.push('No single closed simulation mesh.');
  else {
    const c =
      result?.conditions || conditions(draft.mesh, physics, force(), physics === 'flow' && $('hold').checked);
    try {
      // A replay contains loaded fields, never a fake solver context.
      if (!result || result.saved) state.reference = await verify(draft.mesh, c, signal, status);
      state.metrics = await verify(model.cad, c, signal, status);
      const ref = state.reference || result.frames[0];
      const ratio = audit.volume / volume(draft.mesh);
      if (!verdict({ frames: [ref], conditions: c }, state.metrics, ratio))
        reasons.push('Two-grid improvement or volume target missed.');
    } catch (e) {
      signal.throwIfAborted();
      reasons.push(e.message);
    }
  }
  state.pass = reasons.length === 0;
  state.reason =
    reasons.join(' ') ||
    'The reopened STEP improved on both grids within the volume and sampled lock limits.';
  final = state;
  mode = 'step';
  status(state.reason, !state.pass);
}
function metadata() {
  const { model, ...last } = final || {};
  return {
    schema: 1,
    source: study.meta,
    featureLocks: study.features,
    manual: history,
    brush: [...brush.entries()].filter((x) => x[1]).map((x) => x[0]),
    selection: frame,
    solver: physics,
    settings: result?.conditions,
    trials: result?.trials,
    frames: result?.frames.map(({ standard, fine, ops, ratio, pass }) => ({
      standard,
      fine,
      ops,
      ratio,
      pass,
    })),
    best: result?.best,
    savedFacetedCheck: result?.facetedCheck,
    final: final ? { ...last, report: model.meta } : null,
  };
}
for (const b of all('[data-tab]')) b.onclick = () => setTab(b.dataset.tab);
for (const b of all('[data-view]')) b.onclick = () => setMode(b.dataset.view);
for (const b of all('[data-tool]'))
  b.onclick = () => {
    if (b.dataset.tool !== 'orbit') setMode(study.meta.quads ? 'cage' : 'source');
    setTool(b.dataset.tool);
  };
for (const b of all('[data-physics]'))
  b.onclick = () => {
    if (physics === b.dataset.physics) return;
    physics = b.dataset.physics;
    resetResults();
    status();
    refresh();
  };
$('offset').oninput = $('radius').oninput = offset;
$('apply').onclick = apply;
$('undo').onclick = () => {
  if (!undo.length) return;
  const s = undo.pop();
  resetResults();
  clearPreview();
  draft = s.draft;
  brush = s.brush;
  frozen = s.frozen;
  history = s.history;
  updateLocks();
  refresh();
};
$('unpaint').onclick = () => {
  snapshot();
  brush.fill(0);
  updateLocks();
  clearPreview();
  resetResults();
  refresh();
};
$('force').onchange = $('hold').onchange = () => {
  resetResults();
  refresh();
};
$('tolerance').onchange = () => {
  final = null;
  refresh();
};
$('run').onclick = () => (busy ? busy.controller.abort() : execute('run', run));
$('verify').onclick = () => execute('verify', check);
$('replay').onclick = () => execute('replay', replay);
$('showEdges').onclick = () => setMode('source');
$('reviewEdges').onclick = () => setTab('repair');
$('home').onclick = () => viewer.fit();
$('spin').onclick = () => flag($('spin'), viewer.spin());
$('wire').onclick = () => {
  wire = !wire;
  flag($('wire'), wire);
  if (['segment', 'repair'].includes(tab)) refresh();
  else draw();
};
$('photo').onclick = () => $('view').toBlob((b) => saveBlob(b, 'surface-lab.png'));
$('help').onclick = () => $('guide').showModal();
$('close').onclick = () => $('guide').close();
$('showMap').onclick = () => setMode('delta');
$('mode').onchange = () => {
  $('detail').disabled = $('mode').value === 'multi';
};
$('fileMode').onchange = () => {
  $('fileDensity').disabled = ['multi','history'].includes($('fileMode').value);
};
$('open').onclick = () => $('import').showModal();
$('dismiss').onclick = () => $('import').close();
$('origin').onclick = () => download(study.bytes, 'source.stl');
$('stl').onclick = () => download(currentBytes(), 'surface-' + label(frame) + '.stl');
$('obj').onclick = () => download(obj(active().cage), 'fitted-cage.obj', 'text/plain');
$('step').onclick = () =>
  execute('download', async (signal) => {
    const s = comparison();
    const res = await fetch(s.url + '/model.step', { signal }),
      bytes = await res.arrayBuffer();
    validate((await hash(bytes)) === s.meta.audit.sha256, 'STEP bytes have changed. Rebuild the study.');
    download(bytes, (s === study ? 'input' : 'selected') + '-' + s.meta.status + '.step');
  });
$('report').onclick = () =>
  download(JSON.stringify(metadata(), null, 2), 'surface-report.json', 'application/json');
$('sample').onchange = () => execute('load', (signal) => openStudy(key(), signal));
$('rebuild').onclick = () =>
  execute('load', async (signal) => {
    const id = await convert(study.bytes, $('mode').value, $('detail').value, signal);
    await openStudy(id, signal, 'Reconstruction');
  });
$('rawButton').onclick = () => {
  const file = $('file').files[0];
  if (!file) {
    $('file').click();
    return;
  }
  $('import').close();
  $('file').value = '';
  execute('load', async (signal) => {
    validate(file.size <= 25000084, 'Binary STL must be under 500,001 faces.');
    const id = 'raw-' + crypto.randomUUID();
    raw.set(id, await rawStudy(await file.arrayBuffer(), 'raw/' + id));
    await openStudy(id, signal, file.name);
  });
};
$('fileForm').onsubmit = (e) => {
  e.preventDefault();
  const file = $('file').files[0];
  if (!file) return;
  $('import').close();
  $('file').value = '';
  execute('load', async (signal) => {
    validate(file.size <= 25000084, 'Binary STL must be under 500,001 faces.');
    const id = await convert(await file.arrayBuffer(), $('fileMode').value, $('fileDensity').value, signal);
    if ($('fileMode').value === 'history') location.href = '../scan/?case=' + id;
    else await openStudy(id, signal, file.name);
  });
};
document.addEventListener('keydown', (e) => {
  if (
    e.target.matches('input,select') ||
    document.querySelector('dialog[open]') ||
    !study ||
    busy ||
    e.ctrlKey ||
    e.altKey ||
    e.metaKey
  )
    return;
  if (e.key.toLowerCase() === 'f') viewer.fit();
  if (tab === 'segment') {
    if (e.key === 'Escape') segments.escape();
    return;
  }
  if (e.key === 'Escape') setTool('orbit');
  if (mode === 'regions' && tab === 'inspect' && ['ArrowLeft', 'ArrowRight'].includes(e.key)) {
    e.preventDefault();
    surfaces.cycle(e.key === 'ArrowRight' ? 1 : -1);
    return;
  }
  if (/^[1-7]$/.test(e.key)) setMode(views[Number(e.key) - 1]);
  if (result && ['ArrowLeft', 'ArrowRight'].includes(e.key)) {
    pause();
    selectFrame(Math.max(0, Math.min(frame + (e.key === 'ArrowRight' ? 1 : -1), result.frames.length - 1)));
  }
});
async function boot() {
  const params = new URLSearchParams(location.search);
  const available = await fetch('/surface-api/status')
    .then((r) => r.json())
    .catch(() => ({ ready: false, examples: [] }));
  ready = available.ready;
  for (const id of available.examples)
    $('sample').add(new Option(id === 'arm' ? 'Organic bracket' : 'Two-element wing', id));
  const cleaned = params.get('cleaned');
  if (cleaned && /^[a-f0-9-]{36}$/i.test(cleaned)) {
    const r = await fetch(jobPath(cleaned) + '/cleaned.stl');
    if (!r.ok) throw Error('Missing local cleaned scan.');
    raw.set(cleaned, await rawStudy(await r.arrayBuffer(), 'raw/' + cleaned));
    await openStudy(cleaned, undefined, 'Cleaned scan');
    window.history.replaceState({}, '', '?cleaned=' + cleaned);
    return;
  }
  const requested = params.get('case') || 'pod',
    id =
      all('#sample option').some((o) => o.value === requested) || /^[\da-f-]{36}$/i.test(requested)
        ? requested
        : 'pod';
  await execute('load', async (signal) => {
    await openStudy(id, signal, 'Private local study');
    if (params.get('view') === 'source') mode = 'source';
    if (study.meta.audit?.regions && ['step', 'delta'].includes(params.get('view')))
      mode = params.get('view');
    if (params.get('view') === 'repair' && study.mesh.faults) tab = 'repair';
    if (params.get('view') === 'segment') tab = 'segment';
    if (id === 'pod' && ['flow', 'fea'].includes(params.get('run'))) {
      physics = params.get('run');
      await replay(signal);
    }
  });
}
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault();
  if (busy) return;
  const file = e.dataTransfer.files[0];
  if (!file || e.dataTransfer.files.length !== 1 || file.size > 25000084)
    return status('Drop one binary STL of up to 500,000 triangles.', true);
  execute('load', async (signal) => {
    const id = await convert(await file.arrayBuffer(), 'history', 1200, signal);
    location.href = '../scan/?case=' + id;
  });
});
boot().catch((e) => status(e.message, true));

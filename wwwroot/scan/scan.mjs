import { assemblyPanel, partView } from './components.mjs';
import { reviewPanel } from './review.mjs';
import { readStl } from '../mesh.js';
import { bounds, hash } from '../surface/geometry.mjs';
import { createViewer } from '../surface/viewer.mjs';

const $ = id => document.getElementById(id);
const viewer = createViewer($('canvas'), () => {}, { sections: true });
const fmt = x => (+x).toLocaleString('en-US', { maximumFractionDigits: 3 });
const validId = id => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
const job = id => '/surface-api/' + id + '/';
const sample = 'mount.stl';
let model, mode = 'source', wire = false, running, ready, partArchive;
const views = [...document.querySelectorAll('[data-view]')];
const tools = ['drop', 'example', 'tee', 'open', 'fresh', 'library'];

const axes = [...document.querySelectorAll('[data-axis]')];
let axis = 1, flipped = false, trace = false;

function sliceAt(remember = true) {
  const box = model.cad.box;
  const fraction = $('slice').valueAsNumber / 1000;
  // The CAD origin can be far from the box centre on an asymmetric assembly.
  const centred = model.meta.history.frame && box.lo[axis] < 0 && box.hi[axis] > 0;
  const centre = centred ? 0 : box.center[axis];
  const position = centre + (fraction < .5 ? box.lo[axis]-centre : box.hi[axis]-centre) * Math.abs(2*fraction-1);
  $('sliceValue').textContent = fmt(+position.toFixed(2) || 0) + ' mm';
  $('flip').setAttribute('aria-pressed', flipped);
  for (const b of axes) b.setAttribute('aria-pressed', Number(b.dataset.axis) === axis);
  $('trace').setAttribute('aria-pressed', trace);
  viewer.cut(axis, position, flipped, trace);
  if (remember) history.replaceState({}, '', '?case=' + model.id + '&view=section&axis=' +
    axis + '&slice=' + $('slice').value + '&flip=' + Number(flipped) + '&trace=' + Number(trace));
}

function resetSlice() {
  $('slice').value = 500;
  sliceAt();
}
$('flip').onclick = () => { flipped = !flipped; sliceAt(); viewer.fit(); };
$('centre').onclick = resetSlice;
$('trace').onclick = () => { trace = !trace; sliceAt(); };
$('slice').oninput = () => sliceAt(false);
$('slice').onchange = () => sliceAt();
for (const b of axes) b.onclick = () => {
  axis = Number(b.dataset.axis);
  flipped = false;
  resetSlice();
  viewer.fit();
};

function showPassages(passages) {
  const panel = $('passages');
  panel.replaceChildren();
  panel.hidden = !passages?.length;
  if (panel.hidden) return;
  const title = document.createElement('div');
  title.className = 'eyebrow';
  title.textContent = 'STEP CHECK  /  ' + passages.reduce((sum, p) => sum + p.ports,0) + ' OPEN PORTS';
  panel.append(title);
  for (const port of passages) {
    const row = document.createElement('div');
    row.className = 'row';
    const name = document.createElement('span'), size = document.createElement('b'), wall = document.createElement('small');
    name.textContent = port.key === 'RunBore' ? 'Barrel' : 'Branch';
    size.textContent = 'Ø' + fmt(port.diameter) + ' mm';
    wall.textContent = fmt(port.wall) + ' mm wall';
    wall.title = 'Nominal radial wall at the opening';
    row.append(name, size, wall);
    panel.append(row);
  }
}

function render(next = mode) {
  mode = next;
  if (!model) return;
  const features = mode==='features';
  const active = features && model.review?.active();
  const key = features && model.review?.pairing() ? 'pair' : 'patch';
  if (model.id) history.replaceState({}, '', '?case=' + model.id + '&view=' + mode + (active?'&'+key+'='+active:''));
  $('featureKey').hidden = !features;
  const delta = mode === 'delta', saddle = mode === 'saddle';
  const treatments = saddle
    ? [{ finish: 'fillet', ranges: model.meta.audit.saddles.map(p => [p.start,p.end]) }]
    : mode === 'edges' ? model.meta.audit.surfaceHints || model.meta.history.groups.filter(g => g.ranges) : [];
  const max = model.meta.audit?.forward.p95 * 1.2 || .001;
  viewer.show({
    state: { mesh: model.cleaned || model.mesh }, stud: model, showLocks: false,
    cutaway: mode === 'section', review:model.review,
    mode: ['compare','edges','saddle','section'].includes(mode) ? 'step' : mode, scanOverlay: mode === 'compare',
    treatments, low: 0, high: max, wire,
  });
  if (features) model.review.refresh();
  $('distanceKey').hidden=mode!=='support';
  model.assembly?.modeChanged(mode);
  for (const b of views) b.setAttribute('aria-pressed', b.dataset.view === mode);
  $('section').hidden = mode !== 'section';
  if (mode === 'section') sliceAt();
  $('legend').hidden = !delta;
  $('saddle').setAttribute('aria-pressed', saddle);
  $('edgeKey').hidden = !saddle && mode !== 'edges';
  $('edgeKey').lastElementChild.hidden = saddle;
  const hints = model.meta.audit?.surfaceHints;
  $('edgeKey').firstElementChild.textContent = saddle ? '● Saddle blend' : hints ? '● Round candidate' : '● Fillet';
  $('edgeKey').lastElementChild.textContent = hints ? '● Bevel candidate' : '● Chamfer';
  $('max').textContent = fmt(max) + ' mm +';
  $('wire').setAttribute('aria-pressed', wire);
}

function preview(bytes) {
  if (bytes.byteLength < 134 || bytes.byteLength > 25000084) throw Error('Choose a binary STL with 1 to 500,000 triangles.');
  const mesh = readStl(bytes);
  if (!mesh.positions.every(v => Number.isFinite(v) && Math.abs(v) <= 1e7)) throw Error('Invalid STL coordinates.');
  mesh.box = bounds(mesh.positions);
  if (mesh.box.span < .01) throw Error('The scan is too small. Export the STL in millimetres.');
  return { mesh, bytes, meta: { mode: 'history' } };
}

function caption(text, label) {
  $('type').textContent = label;
  $('name').textContent = text;
  $('size').textContent = model.mesh.box.size.map(x => x.toFixed(1)).join(' × ') + ' mm';
}

function message(text = '') {
  $('alert').textContent = text;
  $('alert').hidden = !text;
}

async function task(label, fn) {
  if (running) return;
  message();
  running = new AbortController();
  const start = performance.now(), clock = setInterval(() => {
    $('clock').textContent = Math.floor((performance.now() - start) / 1000) + ' s';
  }, 500);
  $('clock').textContent = '0 s';
  $('task').textContent = label;
  $('busy').hidden = false;
  tools.forEach(id => $(id).disabled = true);
  $('assemblyPanel').inert = $('edit').inert = $('patchPanel').inert = true;
  try {
    await fn(running.signal);
  } catch (e) {
    message(e.name === 'AbortError' ? 'Cancelled. Your previous result is unchanged.' : e.message);
    if (model) {
      render();
      if (model.assembly) model.assembly.focus();
      else viewer.fit();
    }
  } finally {
    clearInterval(clock);
    running = null;
    $('busy').hidden = true;
    tools.forEach(id => $(id).disabled = !ready);
    $('assemblyPanel').inert = $('edit').inert = $('patchPanel').inert = false;
    changed();
  }
}

async function get(path, signal, json = false) {
  const r = await fetch(path, { signal, cache: 'no-store' });
  if (!r.ok) throw Error('Local scan file unavailable. Drop the original scan again.');
  return json ? r.json() : r.arrayBuffer();
}

async function convert(bytes, signal, method = 'history', edits = null) {
  if (!ready) throw Error('Start Design X3D with the local Python and FreeCAD tools.');
  const headers = { 'X-Design-Run': '1' };
  const path = '/surface-api/convert?mode=' + method + '&quads=1200';
  if (edits) headers['Content-Type'] = 'application/json';
  const response = await fetch(path + (edits ? '&parent=' + model.id : ''), {
    method: 'POST', headers, body: edits ? JSON.stringify(edits) : bytes, signal,
  });
  if (!response.ok) throw Error((await response.text()).slice(0, 260) || 'Conversion failed.');
  const { id } = await response.json();
  const active = edits && model.review?.active();
  await openRevision(id, signal, bytes, !!edits);
  if (edits?.fitElbow) model.review?.pick(model.meta.history.focus,true);
  else if (active && mode==='features') model.review?.pick(active);
}

async function openRevision(id, signal, bytes, keepCamera = false) {
  if (!validId(id)) throw Error('Unknown local revision.');
  const url = job(id);
  const meta = await get(url + 'report.json', signal, true);
  if (meta.status==='unmatched') throw Error(meta.reason);
  if (meta.mode !== 'history') throw Error('This revision belongs in Surface Lab.');
  const [original, cleaned, cad, distance] = await Promise.all([
    bytes || get(url + 'source.stl', signal), get(url + 'cleaned.stl', signal),
    meta.audit && get(url + 'cad.stl', signal), meta.audit && get(url + 'distance.bin', signal),
  ]);
  if (await hash(original) !== meta.sourceHash || await hash(cleaned) !== meta.cleanHash ||
      (cad && (await hash(cad) !== meta.audit.meshHash || distance.byteLength !== meta.vertices * 4)))
    throw Error('Revision hashes or sample count disagree. Drop the scan again.');
  signal.throwIfAborted();
  const current = preview(original);
  model?.assembly?.dispose();
  model = { ...current, id, meta, cadBytes:meta.audit?.parts ? cad : null, cleaned: readStl(cleaned), cad: cad && readStl(cad), distance: new Float32Array(distance) };
  const frame = meta.history?.frame;
  if (frame) {
    // Orient only the display buffers. Exports retain their native frames.
    const r = frame.rotation, t = frame.translation;
    for (const { positions: p } of [model.mesh, model.cad, model.cleaned].filter(Boolean)) {
      for (let i = 0; i < p.length; i += 3) {
        const x = p[i] - t[0], y = p[i+1] - t[1], z = p[i+2] - t[2];
        for (let j = 0; j < 3; j++) p[i+j] = x*r[0][j] + y*r[1][j] + z*r[2][j];
      }
    }
    model.mesh.box = bounds(model.mesh.positions);
  }
  if (model.cad) model.cad.box = bounds(model.cad.positions);
  const requested = new URLSearchParams(location.search);
  const desired = requested.get('case') === id ? requested.get('view') : keepCamera ? mode : null;
  if (!keepCamera) {
    axis = desired === 'section' && /^[012]$/.test(requested.get('axis')) ? Number(requested.get('axis')) : 1;
    trace = desired === 'section' && requested.get('trace') === '1';
    flipped = desired === 'section' && requested.get('flip') === '1';
    $('slice').value = desired === 'section' && requested.has('slice') ? requested.get('slice') : 500;
  }
  history.replaceState({}, '', '?case=' + id);
  report(requested.get('case')===id ? requested : new URLSearchParams());
  const fallback = model.assembly ? 'parts' : model.review ? 'features' : !cad ? 'cleaned' : meta.status === 'partial' ? 'compare'
    : meta.audit.passages?.length ? 'section'
    : meta.history.groups.some(g => g.ranges?.length) ? 'edges' : 'step';
  render(views.some(b => !b.hidden && b.dataset.view === desired) ? desired : fallback);
  if (model.assembly) {
    model.assembly.focus();
    if (requested.get('case')===id && partView(mode)) {
      if (['split','merge','bore'].includes(requested.get('edit')))
        model.assembly.editor.open(Number(requested.get('part'))>0 && meta.audit.parts[Number(requested.get('part'))-1] ? Number(requested.get('part')) : 1,requested.get('edit'));
      else if (requested.get('play')==='1') model.assembly.replay();
    }
  }
  else if (!keepCamera) viewer.fit();
  if (model.review && requested.get('case')===id && desired==='features' && requested.has('patch'))
    model.review.pick(Number(requested.get('patch')),requested.has('focus'));
  if (model.review && requested.get('case')===id && desired==='features' && requested.has('pair'))
    model.review.pair(Number(requested.get('pair')));
  if (desired === 'saddle' && !$('saddle').hidden) focusSaddle();
}

function report(requested) {
  const { id, meta: m } = model, h = m.history, a = m.audit, c = m.cleanup;
  $('patchPanel').hidden = !h?.review;
  $('assemblyPanel').hidden = !a?.parts;
  const editComponent = command=>task('Rebuilding solids and checking every part',
    signal=>convert(model.bytes,signal,'history',{componentEdit:command}));
  if (a?.parts) model.assembly = assemblyPanel(model,viewer,render,requested,editComponent);
  $('openWorkshop').hidden=!(a?.valid && a.closed && a.solids===1 && !a.badEdges && ['solid','edited'].includes(m.status));
  $('studySolid').hidden=$('openWorkshop').hidden;
  $('exploreSolid').hidden=$('studySolid').hidden || !h?.stock;
  $('exploreSolid').onclick=()=>location.assign('../redesign/?scan='+id);
  $('studySolid').onclick=()=>location.assign('../structure.html?scan='+id);
  $('openWorkshop').onclick=()=>editComponent({kind:'start'});
  $('details').hidden = !!h?.review || !!a?.parts;
  if (h?.review) model.review = reviewPanel(model,viewer,render,edits=>
    task(edits.assemble ? 'Separating components and checking closed solids' : edits.fitElbow ? 'Fitting the bend to scan triangles' : 'Building checked references',
      signal=>convert(model.bytes,signal,'history',edits)));
  $('intro').hidden = true;
  $('result').hidden = $('modes').hidden = false;
  $('details').scrollTop = 0;
  $('saddle').hidden = !a?.saddles?.length;
  if (a?.saddles?.length) {
    const radii = new Set(a.saddles.map(s => fmt(s.radius)));
    $('saddle').textContent = radii.size === 1 ? 'Inspect saddle  ·  R' + [...radii][0] + ' mm' : 'Inspect saddle blends';
  }
  const hasEdges = a?.surfaceHints?.length || h?.groups.some(g => g.ranges?.length);
  views.forEach(b => b.hidden = partView(b.dataset.view) ? !model.assembly
    : model.assembly && ['step','cleaned'].includes(b.dataset.view) ? true
    : b.dataset.view === 'features' ? !model.review
    : b.dataset.view === 'section' ? !a?.closed : b.dataset.view === 'edges' ? !hasEdges
    : !a && !['source','cleaned'].includes(b.dataset.view));
  showPassages(a?.passages);
  const names = { components:'Assembly', reviewing: 'Feature review', review: 'Review fit', partial: 'Partial recovery', solid: 'Solid checked', library: 'Exact scan match', edited: 'Edited revision', cleaned: 'Mesh only' };
  const state = names[m.status];
  caption(h?.title || 'Cleaned mesh', a ? a.solids + (a.solids === 1 ? ' SOLID  /  ' : ' SOLIDS  /  ') + a.faces + ' CAD FACES' : 'CLEANED SCAN');
  if (model.review) caption('Feature review', a ? a.faces+' REFERENCE FACES' : 'CLEANED SCAN  /  NO SOLIDS');
  $('state').textContent = state.toUpperCase();
  $('state').style.color = ['partial','review','cleaned'].includes(m.status) ? '#ffad7c' : '';
  $('title').textContent = h?.title || 'Cleaned mesh';
  $('note').textContent = ({
    partial: 'These open surfaces are references. The remainder of the scan needs manual modelling.',
    solid: 'One closed solid passed STEP readback and sampled fit checks. Verify inferred dimensions on the part.',
    edited: 'A new revision was built from your edits. Distances still refer to the original scan.',
    library: 'Reused prior CAD for this exact scan. ' + (h?.note || ''),
    review: 'The solid reopened, but the input or fit needs review. Compare both surfaces before using it.',
  })[m.status] || m.reason;
  $('stats').replaceChildren();
  function stat(label, value) {
    const cell = document.createElement('div'), key = document.createElement('small'), val = document.createElement('b');
    key.textContent = label;
    val.textContent = value;
    cell.append(key,val);
    $('stats').append(cell);
  }
  if (a) {
    stat('Scan → CAD · P95', fmt(a.forward.p95) + ' mm');
    stat('CAD → scan · P95', fmt(a.reverse.p95) + ' mm');
  }
  stat('Triangles removed', fmt(c.removed));
  stat('Max smoothing', fmt(c.movement) + ' mm');
  $('inspect').href = '../surface/?' + (h ? 'case=' : 'cleaned=') + id;
  $('fresh').hidden = m.status !== 'library';
  $('parent').hidden = !h?.parent;
  if (h?.parent) $('parent').href = '?case=' + h.parent;
  $('report').href = job(id) + 'report.json';
  $('downloads').replaceChildren();
  function link(label, name) {
    const a = document.createElement('a');
    a.textContent = label + ' ↓';
    a.href = job(id) + name;
    a.download = 'DX3D-' + id.slice(0,8) + '-' + name;
    $('downloads').append(a);
  }
  if (h && a) {
    link('FreeCAD', 'model.FCStd');
    if (h.scHash) link('SolidCraft', 'model.sc');
    link('STEP', 'model.step');
  }
  if (a?.parts && partArchive) link('Parts ZIP', 'parts.zip');
  else link('Clean STL', 'cleaned.stl');
  $('scNote').textContent = ({
    parametric: 'SolidCraft · Editable timeline and named parameters.',
    imported: 'SolidCraft · Imported solids. Edit feature history in FreeCAD.',
    surfaces: 'Open surfaces · Edit dimensions in FreeCAD.',
    unavailable: 'Install SolidCraft CLI to enable .sc export.',
    failed: 'SolidCraft round trip failed. The .sc file was withheld.',
  })[h?.solidcraft] || 'Cleaned geometry retains open scan boundaries.';
  if (model.review && !a) $('scNote').textContent = 'Check the selection before creating FreeCAD and STEP surfaces.';
  $('history').textContent = h ? h.kind === 'library' ? 'Saved components' : 'Feature history' : '';
  const count = Object.keys(h?.fields || {}).length;
  $('count').textContent = count ? count + ' parameters' : '';
  $('controls').hidden = !count;
  $('tree').replaceChildren();
  if (model.review) return;
  const ordered = [...(h?.groups || [])].sort((a,b) => Number(!!b.finish) - Number(!!a.finish));
  for (const [i,g] of ordered.entries()) {
    if (!g.keys.length) {
      const row = document.createElement('div');
      row.className = 'part';
      row.textContent = g.title;
      $('tree').append(row);
      continue;
    }
    const group = document.createElement('details'), summary = document.createElement('summary');
    group.open = !i || (i < 3 && !!g.finish) || g.keys.some(k => h.fields[k].edited);
    if (g.finish) summary.className = g.finish;
    summary.textContent = g.title;
    group.append(summary);
    for (const k of g.keys) {
      const f = h.fields[k], label = document.createElement('label'), input = document.createElement('input');
      input.type = 'number';
      input.step = 'any';
      input.required = true;
      input.min = f.signed ? -100000 : .001;
      input.max = f.unit === 'deg' ? 360 : 100000;
      input.name = k;
      input.title = k;
      input.defaultValue = +f.value.toFixed(4);
      label.append(f.label,input,f.unit);
      group.append(label);
    }
    $('tree').append(group);
  }
}

function changed() {
  const edits = {};
  for (const input of document.querySelectorAll('#tree input')) {
    const diff = input.valueAsNumber !== Number(input.defaultValue);
    input.classList.toggle('changed', diff);
    if (diff) edits[input.name] = input.valueAsNumber;
  }
  $('exploreSolid').disabled=$('studySolid').disabled=!!running || !!Object.keys(edits).length;
  $('openWorkshop').disabled=!!running || !ready || !!Object.keys(edits).length;
  $('revise').disabled = !!running || !ready || !Object.keys(edits).length || !$('edit').checkValidity();
  return edits;
}

function start(file, example = sample) {
  task('Recovering CAD', async signal => {
    if (file?.size > 25000084) throw Error('Choose an STL up to 500,000 triangles.');
    const data = file ? await file.arrayBuffer() : await get(example,signal);
    const src = preview(data);
    model?.assembly?.stop();
    viewer.show({ state: src, stud: src, mode: 'source', showLocks: false });
    viewer.fit();
    await convert(data, signal, $('library').checked ? 'history' : 'fresh');
  });
}

$('edit').oninput = changed;
$('edit').onreset = () => setTimeout(changed);
$('edit').onsubmit = e => {
  e.preventDefault();
  const edits = changed();
  if (!$('revise').disabled) task('Checking revision', signal => convert(model.bytes, signal, 'history', edits));
};
$('open').onclick = $('drop').onclick = () => $('file').click();
$('file').onchange = e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (file) start(file);
};
$('example').onclick = () => start();
$('tee').onclick = () => start(null,'tee.stl');
$('fresh').onclick = () => task('Fitting scan', signal => convert(model.bytes, signal, 'fresh'));
$('cancel').onclick = () => running?.abort();
function focusSaddle() {
  render('saddle');
  const { indices, positions } = model.cad;
  const patches = model.meta.audit.saddles;
  const points = new Float32Array(patches.reduce((n, p) => n + 9 * (p.end - p.start), 0));
  let offset = 0;
  for (const { start, end } of patches) {
    for (let i = 3 * start; i < 3 * end; ++i) {
      const j = 3 * indices[i];
      for (let k = 0; k < 3; k++) points[offset++] = positions[j+k];
    }
  }
  const box = bounds(points);
  viewer.focusBoundary({ center: box.center, span: box.span * .83 });
}
$('saddle').onclick = focusSaddle;
$('fit').onclick = () => {
  if (model.assembly && partView(mode)) model.assembly.focus();
  else viewer.fit();
  if (mode === 'saddle') render('edges');
};
$('wire').onclick = () => { wire = !wire; render(); };
for (const b of views) b.onclick = () => {
  render(b.dataset.view);
  if (mode === 'section') viewer.fit();
};
window.ondragover = e => {
  e.preventDefault();
  $('cover').hidden = !!running;
};
window.ondragleave = e => { if (!e.relatedTarget) $('cover').hidden = true; };
window.ondrop = e => {
  e.preventDefault();
  $('cover').hidden = true;
  if (e.dataTransfer.files.length !== 1) return message('Drop one binary STL at a time.');
  start(e.dataTransfer.files[0]);
};

window.addEventListener('resize', () => requestAnimationFrame(() => {
  if (model.assembly && partView(mode)) model.assembly.focus();
  else viewer.fit();
  if (mode === 'saddle') focusSaddle();
}));
await task('Opening scan', async signal => {
  ({ history:ready, partArchive } = await get('/surface-api/status',signal,true));
  $('local').textContent = ready ? '●  Local processing  ·  Files stay on this PC' : 'FreeCAD and Python are required on the local server.';
  const id = new URLSearchParams(location.search).get('case');
  if (id) return openRevision(id,signal);
  const tee = new URLSearchParams(location.search).get('sample') === 'tee';
  model = preview(await get(tee ? 'tee.stl' : sample,signal));
  caption(tee ? 'Hollow pipe tee' : 'Flanged mount', 'SAMPLE SCAN');
  render();
  viewer.fit();
});

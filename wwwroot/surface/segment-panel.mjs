import { $, all, flag } from '../flow/controls.mjs';
import { hash, exportStl } from './geometry.mjs';
import { checkFit } from './repair.mjs';
import {
  topology,
  palette,
  letter,
  exampleMarks,
  paint,
  anchor,
  pathBetween,
  grow,
  selection,
  extract,
  plan,
  restore,
  compareEdges,
} from './segment.mjs';

const num = (n) => n.toLocaleString('en-US', { maximumFractionDigits: 1 });
const mm = (n) => (!Number.isFinite(n) ? '—' : n.toFixed(4) + ' mm');
const row = (k, v) => '<div class="detail"><span>' + k + '</span><b>' + v + '</b></div>';
const stat = (k, v) => '<div><label>' + k + '</label><b>' + v + '</b></div>';
const empty = (g) => ({
  seeds: new Uint8Array(g.count),
  cuts: new Set(),
  angle: 22,
  active: 1,
  expanded: false,
});
const snapshot = (s) => ({
  seeds: s.seeds.slice(),
  cuts: new Set(s.cuts),
  angle: s.angle,
  active: s.active,
  expanded: s.expanded,
});

export function segmentPanel({ viewer, download, convert, loadResult, promote, execute, status }) {
  const sessions = new WeakMap();
  let source,
    draft,
    locks,
    g,
    s,
    mask,
    labels,
    info,
    stroke,
    start = null,
    pen = 'orbit',
    isolated = false;
  let blocked = false,
    ready = false,
    showFit = false,
    active = false,
    heat = false;
  const region = () => letter(s.active);
  const radius = () => (Number($('segRadius').value) * g.mesh.box.span) / 1000;
  const bytes = () => exportStl(source.bytes, draft.mesh, source.mesh);
  const selected = () => extract(g, labels, s.active, source, draft, locks, info.rim);
  const result = () => s.results.get(s.active);
  const fitVisible = () => showFit && result()?.pass;
  const scale = () => Math.max(0.0001, Number(s.limit));
  const swatches = palette.slice(1).map((colour, k) => {
    const button = document.createElement('button');
    button.style.setProperty('--swatch', colour);
    button.innerHTML = letter(k + 1) + '<span></span>';
    button.setAttribute('aria-label', 'Region ' + letter(k + 1));
    button.onclick = () => {
      s.active = k + 1;
      showFit = heat = false;
      isolated = false;
      start = null;
      status();
      render();
    };
    $('swatches').append(button);
    return button;
  });

  function invalidate() {
    s.results.clear();
    showFit = heat = false;
    isolated = false;
    start = null;
    status();
  }
  function record(before = snapshot(s)) {
    s.undo.push(before);
    if (s.undo.length > 20) s.undo.shift();
    s.redo.length = 0;
    invalidate();
  }
  function change(next) {
    record();
    Object.assign(s, next);
    recompute();
  }
  function travel(from, to) {
    if (!from.length) return;
    to.push(snapshot(s));
    Object.assign(s, from.pop());
    invalidate();
    recompute();
  }
  function setPen(value) {
    pen = value;
    start = null;
    if (pen !== 'orbit') {
      showFit = heat = false;
      isolated = false;
      flag($('spin'), false);
    }
    viewer.tool(pen);
    $('spin').disabled = pen !== 'orbit';
    $('brushRing').hidden = true;
  }
  function recompute() {
    mask = g.barriers(s.cuts);
    labels = s.expanded ? grow(g, mask, s.angle, s.seeds) : s.seeds;
    render();
  }
  function update() {
    const n = info.counts[s.active],
      a = result();
    const seeded = s.seeds.some(Boolean);
    $('badge').textContent = fitVisible() ? 'CHECKED SHEET' : s.expanded ? 'GROWN' : 'MARKS';
    $('badge').classList.toggle('good', !!fitVisible());
    $('subheading').textContent =
      num(g.count) +
      ' triangles · ' +
      (draft.mesh.positions === source.mesh.positions ? 'input STL' : 'pinned draft');
    $('span').textContent = source.meta.span.map((x) => x.toFixed(1)).join(' × ') + ' mm';
    $('legend').hidden = !heat;
    if (heat) {
      $('legendTitle').textContent = 'Vertex to STEP · mm';
      $('low').textContent = '0';
      $('high').textContent = scale() + '+';
    }
    $('status').textContent =
      'Region ' +
      region() +
      '  /  ' +
      (heat
        ? 'Vertex deviation'
        : fitVisible()
          ? 'STEP in context'
          : isolated
            ? 'Isolated'
            : s.expanded
              ? 'Grown selection'
              : 'Painted seeds');
    $('metrics').innerHTML =
      stat('Selected faces', num(n)) +
      stat('Area · cm²', num(info.area / 100)) +
      stat('Cut edges', num(s.cuts.size));
    swatches.forEach((b, k) => {
      flag(b, k + 1 === s.active);
      b.querySelector('span').textContent = num(info.counts[k + 1]);
      b.disabled = blocked;
    });
    for (const b of all('[data-pen]')) {
      flag(b, b.dataset.pen === pen);
      b.disabled = blocked;
    }
    $('segmentHint').textContent = {
      paint: 'Drag on the surface to add seeds. Erase an existing mark before changing its colour.',
      erase: 'Drag to remove marks. Grown colours follow the remaining seeds.',
      cut:
        start === null
          ? 'Click the start and end of a cut. Endpoints snap to nearby rims. Escape cancels.'
          : 'Start marked in white. Pick the other end to trace an edge path.',
      orbit: 'Paint a few seeds, then grow the regions. Orange cuts stop growth. Drag to orbit.',
    }[pen];
    $('segRadius').value = s.radius;
    $('segSize').textContent = num(radius()) + ' mm';
    $('segAngle').value = s.angle;
    $('segDegrees').textContent = s.angle + '°';
    $('segGrow').textContent = s.expanded ? 'Back to seeds' : 'Grow regions';
    $('segGrow').disabled = blocked || (!s.expanded && !seeded);
    $('segIsolate').disabled = blocked || !n;
    $('segIsolate').textContent = isolated ? 'Show all' : 'Isolate';
    flag($('segIsolate'), isolated);
    flag($('segGrow'), s.expanded);
    $('segUndo').disabled = blocked || !s.undo.length;
    $('segRedo').disabled = blocked || !s.redo.length;
    $('segClear').disabled = blocked || (!seeded && !s.cuts.size);
    $('segExample').hidden = source.url !== 'raw/hood';
    $('segTitle').textContent = 'Fit region ' + region();
    $('segState').textContent = a
      ? a.pass
        ? 'PASSED'
        : 'WITHHELD'
      : num(info.parts) + (info.parts === 1 ? ' island' : ' islands');
    $('segState').className = a ? (a.pass ? 'pass' : 'warn') : '';
    $('segStats').innerHTML =
      row('Boundary edges', num(info.rim.length / 2)) + row('Unassigned triangles', num(info.counts[0]));
    $('segLimit').value = s.limit;
    $('segFit').disabled = blocked || !ready || !!info.problem;
    $('segGuide').textContent =
      info.problem ||
      (!ready
        ? 'Install the local converter to fit CAD.'
        : 'All trim vertices and existing locks in this patch are checked against the reopened STEP.');
    $('segResult').hidden = !a;
    if (a) {
      $('segAudit').innerHTML =
        row('Rims · input → STEP', a.source.count + ' → ' + a.step.count) +
        row('Protected points', num(a.points)) +
        row('Max point drift', mm(a.max)) +
        row('Max rim drift', mm(Math.max(a.toCad ?? Infinity, a.toMesh ?? Infinity))) +
        row('Max surface error', mm(a.error));
      for (const [id, pair] of a.joins) {
        $('segAudit').insertAdjacentHTML(
          'beforeend',
          row(
            'Rim separation · ' + region() + ' / ' + letter(id) + ' · ' + pair.edges + ' edges',
            mm(pair.gap),
          ),
        );
        if (pair.gap > a.limit) $('segAudit').lastElementChild.classList.add('warn');
      }
      if (a.joins.size) {
        const p = document.createElement('p');
        p.textContent =
          'Separate sheets. Separation compares the two nearest fitted rims along shared input edges.';
        $('segAudit').append(p);
      }
      flag($('segError'), heat);
      if (!a.pass) {
        const p = document.createElement('p');
        p.className = 'warn';
        p.textContent = a.reasons.join(' ');
        $('segAudit').append(p);
      }
      for (const name of ['segCompare', 'segOpen', 'segStep']) $(name).hidden = !a.pass;
      $('segCompare').textContent = fitVisible() ? 'Show input' : 'Show fit';
    }
    $('segExtract').disabled = blocked || !n;
  }
  function render(redraw = true) {
    info = selection(g, labels, s.active, mask);
    update();
    if (!redraw) return;
    const cutEdges = [],
      n = g.mesh.positions.length / 3;
    for (const c of s.cuts) cutEdges.push(Math.floor(c / n), c % n);
    const cad = fitVisible()
      ? new Map([...s.results].filter(([, r]) => r.pass).map(([id, r]) => [id, r.model.cad]))
      : null;
    viewer.showSegments({
      mesh: draft.mesh,
      labels,
      seeds: s.seeds,
      palette,
      active: s.active,
      rim: info.rim,
      cutEdges,
      anchor: start,
      isolated,
      cad,
      wire: s.wire,
      deviation: heat ? result().deviation : null,
      limit: scale(),
    });
  }
  function mount(data, model, pins, busy, available, redraw, wire) {
    const changed = !active || draft?.mesh.positions !== model.mesh.positions;
    source = data;
    draft = model;
    blocked = !!busy;
    ready = available;
    active = true;
    if (changed) {
      s = sessions.get(model.mesh.positions);
      if (!s) {
        g = topology(model.mesh);
        s = {
          ...(source.url === 'raw/hood' ? exampleMarks(g) : empty(g)),
          g,
          radius: 28,
          limit: '0.1',
          undo: [],
          redo: [],
          results: new Map(),
          fixed: pins.slice(),
        };
        sessions.set(model.mesh.positions, s);
      }
      g = s.g;
    }
    if (s.fixed.some((v, i) => v !== pins[i])) {
      s.results.clear();
      s.fixed = pins.slice();
      showFit = heat = false;
    }
    s.wire = wire;
    locks = pins;
    if (changed || (blocked && pen !== 'orbit')) setPen('orbit');
    if (changed) {
      showFit = heat = false;
      isolated = false;
      recompute();
    } else render(redraw);
  }
  function leave() {
    if (!active) return;
    $('spin').disabled = false;
    active = false;
    stroke = null;
    start = null;
    pen = 'orbit';
    $('brushRing').hidden = true;
  }
  function pick(tool, i, hit) {
    if (blocked || !active || pen !== tool || pen === 'orbit') return;
    if (pen === 'cut') {
      try {
        const end = anchor(g, i, hit, g.mesh.box.span * 0.014);
        if (start === null) {
          start = end;
          status();
          render();
          return;
        }
        const path = pathBetween(g, start, end);
        change({ cuts: new Set([...s.cuts, ...path]) });
      } catch (e) {
        status(e.message, true);
      }
      return;
    }
    if (!stroke) stroke = { before: snapshot(s), dirty: false };
    if (!paint(g, mask, s.angle, s.seeds, pen === 'erase' ? 0 : s.active, i, hit, radius())) return;
    if (!stroke.dirty) {
      record(stroke.before);
      stroke.dirty = true;
    }
    viewer.shadeSegments(labels, s.seeds);
  }
  function endStroke() {
    const changed = stroke?.dirty;
    stroke = null;
    if (active && changed) recompute();
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
    $('view').addEventListener(type, endStroke);
  $('view').addEventListener('pointermove', (e) => {
    const r = $('brushRing');
    r.hidden = !active || blocked || !['paint', 'erase'].includes(pen);
    if (r.hidden) return;
    r.style.width = r.style.height = Math.max(4, viewer.brushPixels(radius())) + 'px';
    r.style.left = e.offsetX + 'px';
    r.style.top = e.offsetY + 'px';
    r.style.borderColor = pen === 'paint' ? palette[s.active] : '#ffffff';
  });
  $('view').addEventListener('pointerleave', () => ($('brushRing').hidden = true));
  for (const b of all('[data-pen]'))
    b.onclick = () => {
      setPen(b.dataset.pen);
      status();
      render();
    };
  $('segRadius').oninput = () => {
    s.radius = +$('segRadius').value;
    $('segSize').textContent = num(radius()) + ' mm';
  };
  $('segAngle').oninput = () => {
    $('segDegrees').textContent = $('segAngle').value + '°';
  };
  $('segAngle').onchange = () => change({ angle: +$('segAngle').value });
  $('segLimit').oninput = () => {
    s.limit = $('segLimit').value;
    s.results.clear();
    showFit = heat = false;
    status();
    render();
  };
  $('segUndo').onclick = () => travel(s.undo, s.redo);
  $('segRedo').onclick = () => travel(s.redo, s.undo);
  $('segClear').onclick = () => {
    setPen('paint');
    change({ ...empty(g), angle: s.angle });
  };
  $('segExample').onclick = () => {
    setPen('orbit');
    change(exampleMarks(g));
  };
  $('segGrow').onclick = () => {
    setPen('orbit');
    change({ expanded: !s.expanded });
  };
  $('segIsolate').onclick = () => {
    setPen('orbit');
    isolated = !isolated;
    render();
  };
  $('segExtract').onclick = () => download(selected().bytes, 'region-' + region() + '.stl');
  $('segSave').onclick = () =>
    execute('save', async () => {
      const doc = await plan(g, s, bytes());
      download(JSON.stringify(doc), 'surface-regions.json', 'application/json');
      status('Marks and cut paths saved for this exact mesh.');
    });
  $('segLoad').onclick = () => $('segFile').click();
  $('segFile').onchange = () => {
    const file = $('segFile').files[0];
    $('segFile').value = '';
    if (file)
      execute('loadPlan', async () => {
        if (file.size > 32 * 1024 * 1024) throw Error('Choose a region plan under 32 MB.');
        change(await restore(g, JSON.parse(await file.text()), bytes()));
        status('Plan restored. Previous marks are available with Undo.');
      });
  };
  $('segFit').onclick = () =>
    execute('fitPatch', async (signal) => {
      const limit = Number(s.limit);
      if (!s.limit || !(limit >= 0 && limit <= 10)) throw Error('Use a tolerance between 0 and 10 mm.');
      if (info.problem) throw Error(info.problem);
      showFit = heat = false;
      s.results.delete(s.active);
      for (const a of s.results.values()) a.joins.delete(s.active);
      const { bytes, pins, vertices } = selected();
      const id = await convert(bytes, 'guided', 1200, signal, pins);
      const model = await loadResult(id, signal);
      if (model.meta.sourceHash !== (await hash(bytes)) || model.meta.mode !== 'guided')
        throw Error('The reconstructed region differs from the selection.');
      const actual = new Uint8Array(model.meta.vertices);
      for (const i of model.meta.protectedVertices || []) actual[i] = 1;
      if (actual.length !== pins.length || pins.some((v, i) => actual[i] !== v))
        throw Error('The region protection mask changed.');
      const a = checkFit(model, pins, limit),
        audit = model.meta.audit;
      if (audit.faces !== 1 || model.meta.status !== 'shell' || !a.source.count)
        throw Error('Expected one trimmed sheet.');
      const error = Math.max(audit.forward.maximum, audit.reverse.maximum);
      const deviation = new Float32Array(draft.mesh.positions.length / 3);
      for (const [i, v] of vertices.entries()) deviation[v] = model.distance[i];
      const joins = new Map();
      if (a.pass)
        for (const [id, b] of s.results) {
          if (!b.pass) continue;
          const pair = compareEdges(g, info.rim, b, model);
          if (pair) {
            joins.set(id, pair);
            b.joins.set(s.active, pair);
          }
        }
      s.results.set(s.active, { ...a, model, pins, error, rim: info.rim, joins, deviation });
      showFit = a.pass;
      status(
        a.pass
          ? 'Region ' + region() + ' passed. The reopened STEP is shown in green.'
          : 'Fit withheld. Review drift and boundary checks.',
        !a.pass,
      );
      requestAnimationFrame(() => $('segResult').scrollIntoView({ block: 'nearest' }));
    });
  $('segCompare').onclick = () => {
    setPen('orbit');
    heat = false;
    showFit = !showFit;
    status();
    render();
  };
  $('segError').onclick = () => {
    setPen('orbit');
    showFit = false;
    heat = !heat;
    status();
    render();
  };
  $('segOpen').onclick = () => {
    const a = result();
    if (a?.pass) promote(a.model, a.pins, region());
  };
  $('segStep').onclick = () =>
    execute('step', async (signal) => {
      const a = result();
      if (!a?.pass) return;
      const res = await fetch(a.model.url + '/model.step', { signal }),
        bytes = await res.arrayBuffer();
      if (!res.ok || (await hash(bytes)) !== a.model.meta.audit.sha256)
        throw Error('The STEP file changed. Fit again.');
      download(bytes, 'region-' + region() + '.step');
    });
  return {
    mount,
    leave,
    pick,
    escape: () => {
      setPen('orbit');
      status();
      render();
    },
  };
}

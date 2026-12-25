import { $, all, flag } from '../flow/controls.mjs';
import { exportStl, hash } from './geometry.mjs';
import { append, checkFit, openings, propose } from './repair.mjs';
const number = (n) => n.toLocaleString('en-US');
const mm = (v) => (v == null ? '—' : v.toFixed(3) + ' mm');
const detail = (label, value) => '<div class="detail"><span>' + label + '</span><b>' + value + '</b></div>';
const colors = {
  gap: '#ff8546',
  review: '#ffd263',
  round: '#46dbea',
  rim: '#46dbea',
  locked: '#46dbea',
  complex: '#ee87dc',
};
const protectedRim = (g) => ['locked', 'round', 'rim'].includes(g.kind);
const canFill = (g) => ['gap', 'review'].includes(g.kind) && !g.reject;
const metric = (title, val) => '<div><label>' + title + '</label><b>' + number(val) + '</b></div>';
export function repairPanel({ viewer, download, execute, convert, loadResult, promote, status }) {
  const sessions = new WeakMap();
  let s, source, draft, fixed, blocked, ready;
  const selected = () => s.groups.filter((g) => g.choice === 'fill');
  const current = () => s.groups[s.index - 1];
  const remaining = () =>
    source.mesh.faults.open.length / 2 - selected().reduce((a, g) => a + g.segments.length / 2, 0);
  function refresh() {
    render();
    draw();
  }
  function choose(id) {
    if (blocked) return;
    s.index = id;
    s.lens = 'preview';
    if (!filtered().includes(current())) s.filter = 'all';
    refresh();
    $('groupList').querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' });
  }
  function filtered() {
    return s.groups.filter(
      (g) =>
        s.filter === 'all' ||
        (s.filter === 'protected'
          ? protectedRim(g) || g.choice === 'keep'
          : s.filter === 'fill'
            ? g.choice === 'fill'
            : s.filter === (g.reject ? 'complex' : g.kind)),
    );
  }
  function plan(g) {
    if (!g || g.patch || !canFill(g)) return;
    try {
      g.patch = propose(g, draft.mesh);
    } catch (error) {
      g.reject = error.message;
    }
  }
  function decide(choice) {
    const g = current();
    if (blocked || !g || !canFill(g) || !g.patch) return;
    s.undo.push([g, g.choice]);
    g.choice = choice;
    s.audit = null;
    s.lens = 'approved';
    status();
    refresh();
  }
  function write() {
    const base = exportStl(source.bytes, draft.mesh, source.mesh);
    return append(base, draft.mesh, selected());
  }
  function render() {
    const g = current();
    plan(g);
    const visible = filtered();
    const suggestions = s.groups.filter((item) => item.kind === 'gap');
    const tested = suggestions.filter((item) => item.patch || item.reject);
    $('screenRow').hidden = suggestions.length < 2;
    $('screenResult').textContent =
      tested.filter((item) => item.patch).length +
      ' ready · ' +
      tested.length +
      ' / ' +
      suggestions.length +
      ' checked';
    $('screenGaps').disabled = blocked || tested.length === suggestions.length;
    $('reviewHint').textContent =
      source.mesh.faults.multiple.length || source.mesh.faults.winding.length
        ? 'Resolve non-manifold edges or inconsistent winding before patching.'
        : s.groups.length
          ? 'Select an edge or a row. Only approved patches go into the new revision.'
          : 'No open boundary groups. You can reconstruct this STL below.';
    $('groupCount').textContent = visible.length + ' / ' + s.groups.length;
    $('groupFilter').value = s.filter;
    const list = $('groupList'),
      last = list.scrollTop;
    list.replaceChildren();
    $('queue').hidden = !s.groups.length;
    for (const item of s.groups) {
      item.tint = item.choice === 'keep' ? colors.locked : item.reject ? colors.complex : colors[item.kind];
    }
    for (const item of visible) {
      const b = document.createElement('button');
      b.style.setProperty('--tint', item.choice === 'fill' ? '#57e7b6' : item.tint);
      b.textContent =
        String(item.id).padStart(2, '0') +
        '  ·  ' +
        (item.choice === 'fill'
          ? 'Approved'
          : item.choice === 'keep'
            ? 'Kept open'
            : item.reject
              ? 'Manual review'
              : item.label);
      const v = document.createElement('b');
      v.textContent =
        (item.kind === 'round' ? 'Ø ' + item.diameter.toFixed(1) : item.span.toFixed(1)) + ' mm';
      b.dataset.group = item.id;
      b.disabled = blocked;
      b.append(v);
      b.onclick = () => choose(item.id);
      flag(b, item === g);
      list.append(b);
    }
    if (!visible.length) list.innerHTML = '<p class="empty">No matching groups.</p>';
    list.scrollTop = last;
    $('candidate').hidden = !g;
    if (g) {
      $('groupTitle').textContent =
        'B' + String(g.id).padStart(2, '0') + ' · ' + (g.reject ? 'Manual review' : g.label);
      $('reason').textContent = g.reject || g.why;
      $('gapDetails').innerHTML =
        detail('Boundary edges', g.segments.length / 2) +
        detail(
          g.kind === 'round' ? 'Fitted diameter' : 'Bounding diagonal',
          mm(g.kind === 'round' ? g.diameter : g.span),
        ) +
        (g.patch ? detail('Proposed triangles', g.patch.faces.length) : '');
      $('choices').hidden = !canFill(g);
      $('fillGap').disabled = blocked || !g.patch || g.choice === 'fill';
      $('keepGap').disabled = blocked || !g.patch || g.choice === 'keep';
      $('fillGap').textContent = g.choice === 'fill' ? 'Approved' : 'Approve patch';
      $('keepGap').textContent = g.choice === 'keep' ? 'Kept open' : 'Keep open';
    }
    const fills = selected();
    $('approvedCount').textContent = fills.length + ' approved · ' + number(remaining()) + ' open edges';
    $('repairUndo').disabled = blocked || !s.undo.length;
    $('repairStl').disabled = blocked || !fills.length;
    const invalid = source.mesh.faults.multiple.length || source.mesh.faults.winding.length;
    $('repairCad').disabled = blocked || !ready || !!invalid;
    $('repairCad').textContent = ready ? 'Reconstruct and check' : 'Local converter unavailable';
    $('repairFit').value = s.method;
    $('repairLimit').value = s.limit;
    $('repairFit').querySelector('[value=faceted]').disabled =
      source.meta.triangles + fills.reduce((v, h) => v + h.patch.faces.length, 0) > 20000;
    $('repairAudit').hidden = !s.audit;
    $('inspectRepair').hidden = !s.audit?.pass;
    if (s.audit) {
      const r = s.audit;
      $('repairAudit').innerHTML =
        '<h2 class="' +
        (r.pass ? 'pass' : 'warn') +
        '">' +
        (r.pass
          ? r.source.count
            ? 'Open shell · within tolerance'
            : 'Solid · within tolerance'
          : 'Revision withheld') +
        '</h2>' +
        detail('Protected points', number(r.points)) +
        detail('Point drift', mm(r.max)) +
        detail('Boundary groups', r.source.count + ' → ' + r.step.count) +
        detail('To STEP / back', mm(r.toCad) + ' / ' + mm(r.toMesh)) +
        detail('Max surface error', mm(r.surfaceMax)) +
        '<p>' +
        (r.reasons.join(' ') || 'The reopened STEP passed the sampled checks.') +
        '</p>';
    }
    for (const b of all('[data-lens]')) {
      flag(b, b.dataset.lens === s.lens);
      b.disabled = blocked;
    }
  }
  function draw() {
    const base = draft.mesh.positions === source.mesh.positions ? 'original' : 'pinned draft';
    document.querySelector('[data-lens=input]').textContent =
      base === 'original' ? 'Original' : 'Pinned draft';
    $('status').textContent =
      'Scan review  /  ' + { input: base, preview: 'patch preview', approved: 'approved changes' }[s.lens];
    $('metrics').innerHTML =
      metric('Groups', s.groups.length) +
      metric('Approved', selected().length) +
      metric('Open after approval', remaining());
    $('legend').hidden = true;
    $('span').textContent = source.meta.span.map((x) => x.toFixed(1)).join(' × ') + ' mm';
    viewer.show({
      state: draft,
      stud: source,
      mode: 'review',
      showLocks: false,
      wire: $('wire').getAttribute('aria-pressed') === 'true',
    });
    viewer.plotReview(s.groups, current(), s.lens, choose);
  }
  function mount(data, model, pins, busy, available, redraw) {
    source = data;
    draft = model;
    fixed = pins;
    blocked = !!busy;
    ready = available;
    const prior = sessions.get(model.mesh.positions);
    if (prior && prior.mask.every((v, i) => v === pins[i])) s = prior;
    else {
      const groups = openings(model.mesh, pins);
      s = {
        groups,
        index: 1,
        mask: pins.slice(),
        undo: [],
        filter: 'all',
        lens: 'preview',
        method:
          data.url === 'raw/panel' || data.meta.mode === 'trimmed'
            ? 'trimmed'
            : ['multi', 'prismatic'].includes(data.meta.mode)
              ? data.meta.mode
              : 'freeform',
        limit: '0.1',
      };
      sessions.set(model.mesh.positions, s);
      if (prior) status('Protection changed. Review the refreshed patch suggestions.');
    }
    render();
    if (redraw) draw();
  }
  for (const b of all('[data-lens]'))
    b.onclick = () => {
      s.lens = b.dataset.lens;
      refresh();
    };
  $('groupFilter').onchange = () => {
    s.filter = $('groupFilter').value;
    s.index = filtered()[0]?.id || 0;
    s.lens = 'preview';
    refresh();
  };
  $('screenGaps').onclick = () =>
    execute('screen', async () => {
      const plans = s.groups.filter((item) => item.kind === 'gap');
      for (const [i, item] of plans.entries()) {
        if (i % 4 === 0) {
          status('Checking gap ' + (i + 1) + ' of ' + plans.length + '…');
          await new Promise((resolve) => requestAnimationFrame(resolve));
        }
        plan(item);
      }
      status(plans.filter((g) => g.patch).length + ' proposals ready for review. No decisions were changed.');
    });
  $('fillGap').onclick = () => decide('fill');
  $('keepGap').onclick = () => decide('keep');
  $('focusGap').onclick = () => viewer.focusBoundary(current());
  $('repairUndo').onclick = () => {
    if (!s.undo.length) return;
    const [item, choice] = s.undo.pop();
    item.choice = choice;
    s.audit = null;
    status();
    choose(item.id);
  };
  $('rawSource').onclick = () => download(source.bytes, 'original.stl');
  $('repairStl').onclick = () =>
    execute('export', async () => {
      const r = write();
      download(r.bytes, 'repair-' + r.remaining + '-open-edges.stl');
      status(number(r.added) + ' triangles appended. ' + number(r.remaining) + ' open edges after readback.');
    });
  $('repairReport').onclick = () =>
    execute('export', async () => {
      const built = selected().length ? write() : null;
      const { model, pins, ...audit } = s.audit || {};
      const report = {
        version: 1,
        input: source.meta.sourceHash,
        base: await hash(exportStl(source.bytes, draft.mesh, source.mesh)),
        originalOpen: source.mesh.faults.open.length / 2,
        remaining: remaining(),
        added: built?.added || 0,
        repaired: built ? await hash(built.bytes) : null,
        groups: s.groups.map((g) => ({
          id: g.id,
          label: g.label,
          vertices: g.ids,
          reason: g.reject || g.why,
          decision: g.choice || 'unchanged',
          edges: g.segments.length / 2,
          span: g.span,
          diameter: g.kind === 'round' ? g.diameter : undefined,
          patchFaces: g.patch?.faces.length,
        })),
        audit: s.audit ? audit : null,
      };
      download(JSON.stringify(report, null, 2), 'repair-review.json', 'application/json');
    });
  $('repairLimit').oninput = () => {
    s.limit = $('repairLimit').value;
    s.audit = null;
    $('repairAudit').hidden = $('inspectRepair').hidden = true;
  };
  $('repairFit').onchange = () => {
    s.method = $('repairFit').value;
    s.audit = null;
    render();
  };
  $('repairCad').onclick = () =>
    execute('repair', async (signal) => {
      s.audit = null;
      const limit = Number(s.limit);
      if (!s.limit || !(limit >= 0 && limit <= 10)) throw Error('Use a tolerance between 0 and 10 mm.');
      const { bytes } = write();
      const preserved = fixed.slice();
      for (const g of s.groups) for (const j of g.ids) preserved[j] = 1;
      const id = await convert(bytes, s.method, source.meta.requestedQuads, signal, preserved);
      const model = await loadResult(id, signal);
      if (model.meta.sourceHash !== (await hash(bytes)))
        throw Error('Readback does not match the selected repair.');
      const pins = new Uint8Array(model.meta.vertices);
      for (const id of model.meta.protectedVertices || []) pins[id] = 1;
      if (preserved.some((v, i) => v !== pins[i]))
        throw Error('Protection mask changed during reconstruction.');
      const audit = checkFit(model, pins, limit),
        a = model.meta.audit;
      s.audit = {
        ...audit,
        method: s.method,
        sourceHash: model.meta.sourceHash,
        stepHash: a.sha256,
        surfaceMax: Math.max(a.forward.maximum, a.reverse.maximum),
        model,
        pins,
      };
      requestAnimationFrame(() => $('repairAudit').scrollIntoView({ block: 'nearest' }));
      status(
        audit.pass
          ? 'Sampled geometry checks passed. Open the new revision to inspect it.'
          : 'The new fit failed the geometry checks. Review the measurements.',
        !audit.pass,
      );
    });
  $('inspectRepair').onclick = () => {
    if (s.audit?.pass) promote(s.audit.model, s.audit.pins);
  };
  return { mount };
}

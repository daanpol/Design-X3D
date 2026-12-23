import { $, all, flag, button, saveBlob, indicate } from './controls.mjs';
import { fit, neutral, freedom, stroke, deform, check, exportMesh, rings, stations } from './wrap-core.mjs';
import { config, search, measures, presetMask, passes, loadPasses } from './wrap-search.mjs';
import { importGeometry, lattice } from './model.mjs';
import { wrapView } from './wrap-view.mjs';

const pressed = (id) => $(id).getAttribute('aria-pressed') === 'true';
const fmt = (x, n = 1) => Number(x).toFixed(n),
  count = (x) => x.toLocaleString('en-US');
const diff = (a, b) => 100 * (a / b - 1);
const pct = (x) => (x > 0 ? '+' : '') + fmt(x, 2) + '%';
const label = (i) => 'G' + String(i).padStart(2, '0');
const file = (data, name, type = 'model/stl') => saveBlob(new Blob([data], { type }), name);
const fingerprint = async (bytes) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');

export function wrapStudio({ editor, replay, displayRecord, layer, selectLayer, send }) {
  const view = wrapView(editor),
    canvas = $('scene');
  let active = false,
    epoch = 0,
    running,
    timer,
    painting,
    tool = 'orbit',
    session,
    displayed,
    selected = 6,
    frame = -1,
    ready = false;
  const sessions = new WeakMap();
  let pod, workingSample;
  const info = (text = '', bad = false) => {
    $('wProgress').textContent = text;
    $('wProgress').classList.toggle('error', bad);
  };
  const current = () => session.report?.frames[frame];
  const review = () => frame >= 0;
  const chooseTool = (k) => {
    tool = k;
    const paint = k !== 'orbit';
    if (paint && editor.controls.autoRotate) $('spin').click();
    editor.controls.enabled = !paint;
    for (const b of all('[data-brush]')) flag(b, k === b.dataset.brush);
    canvas.classList.toggle('painting', paint);
    $('brushCursor').hidden = true;
  };
  function pause() {
    clearInterval(timer);
    timer = null;
    button('wPlay', 'play');
    $('wPlay').setAttribute('aria-label', 'Play generations');
  }
  function guides() {
    if (!active || !ready) return;
    const { body, pins, locks } = session;
    view.redraw(
      body,
      current()?.params || session.params,
      pins,
      review() ? -1 : selected,
      pressed('showCage'),
      pressed('showBase'),
    );
    view.tint(body, locks, pressed('showPins'));
  }
  function show(i, manual = true) {
    if (!active || !ready) return;
    if (manual) pause();
    const before =
      displayed &&
      i !== frame &&
      i >= 0 &&
      frame >= 0 &&
      layer() === 'solid' &&
      session.body.n <= 100000 &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches
        ? view.capture()
        : null;
    frame = i;
    if (review()) chooseTool('orbit');
    const { source, body, free, params, records, speed } = session;
    const shape = current()?.params || params;
    const tris = deform(body, shape, free),
      custom = { ...source, tris };
    displayed = { custom, quality: check(body, tris), record: records[i] };
    displayRecord(records[i] ? { ...records[i], custom } : null, { custom, cfg: config(40, speed) });
    guides();
    view.blend(before);
  }
  function snapshot() {
    const { params, pins, locks, minRatio, objective, speed } = session;
    session.undo.push({
      params: structuredClone(params),
      pins: pins.slice(),
      locks: locks.slice(),
      minRatio,
      objective,
      speed,
    });
    if (session.undo.length > 15) session.undo.shift();
  }
  function invalidate(mask = false) {
    if (mask) session.free = freedom(session.body, session.locks);
    session.report = null;
    session.records = [];
    info();
    show(-1);
  }
  function edit(fn, mask = false) {
    if (!ready || running) return;
    snapshot();
    fn();
    invalidate(mask);
  }
  function init(source, sample = false, speed = 32) {
    const body = fit(source.tris),
      locks = sample ? presetMask(body) : new Uint8Array(body.n);
    return {
      source,
      body,
      locks,
      free: freedom(body, locks),
      params: neutral(),
      pins: Array(rings).fill(false),
      records: [],
      undo: [],
      speed,
      minRatio: 0.99,
      objective: 'drag',
      sample,
    };
  }
  function activate(s) {
    session = s;
    ready = true;
    selected = s.ring ?? 6;
    frame = -1;
    displayed = null;
    radius();
    info();
    selectLayer('solid');
    chooseTool('orbit');
    show(s.lastFrame ?? s.report?.best ?? -1);
  }
  async function loadSample() {
    if (running) return;
    const t = ++epoch;
    pause();
    chooseTool('orbit');
    info('Loading the survey pod and its CFD fields…');
    if (!pod)
      pod = (async () => {
        const [mesh, meta] = await Promise.all([fetch('pod/survey.stl'), fetch('pod/study.json')]);
        if (!mesh.ok || !meta.ok) throw Error('Missing local pod study.');
        const original = await mesh.arrayBuffer(),
          report = await meta.json();
        const source = {
          ...importGeometry(original),
          original,
          name: 'Survey pod',
          key: crypto.randomUUID(),
        };
        const body = fit(source.tris),
          free = freedom(body, presetMask(body));
        const records = await Promise.all(
          report.frames.map(async (row, i) => {
            const r = await replay('pod/m' + i, config(40, report.speed));
            const m = measures(r);
            const mask = lattice(r.cfg, deform(body, row.params, free));
            for (let j = 0; j < mask.length; j++)
              if (!!mask[j] !== (r.field[4 * j + 3] === 0))
                throw Error('Saved field does not match the cage geometry.');
            if (
              Math.abs(m.drag - row.standard.drag) > 0.001 ||
              Math.abs(m.lift - row.standard.lift) > 0.001 ||
              row.fine.steps !== 12000
            )
              throw Error('Pod replay does not match the recorded loads.');
            return r;
          }),
        );
        return { source, report, records };
      })();
    try {
      const data = await pod;
      if (!active || epoch !== t) return;
      const s = init(data.source, true);
      s.records = data.records.slice();
      s.report = structuredClone(data.report);
      workingSample = s;
      activate(s);
      $('home').click();
    } catch (e) {
      pod = null;
      if (active && t === epoch) info(e.message, true);
    }
  }
  function refresh() {
    if (!active) return;
    $('wrapPanel').classList.toggle('loadingMesh', !ready);
    $('wrapStats').hidden = !ready;
    $('wrapBar').hidden = !ready || !review();
    $('sculpt').hidden = !ready || review();
    $('dock').hidden = !ready || !review();
    $('window').classList.toggle('editingWrap', ready && !review());
    for (const el of all('#wrapPanel button,#wrapPanel input,#wrapPanel select,#sculpt button'))
      el.disabled = !ready || !!running;
    for (const b of all('[data-tab],#open')) b.disabled = !!running;
    $('sampleWrap').disabled = !!running;
    $('wRun').disabled = !ready;
    if (!ready) {
      $('sampleWrap').lastChild.textContent = 'Survey pod';
      $('wrapName').textContent = 'Fit a cage';
      $('source').textContent = 'Mesh cage';
      $('wrapSize').textContent = 'Choose Import STL or open the survey pod.';
      return;
    }
    const { source, body, params, pins, locks, speed, minRatio, objective, records, report } = session;
    const row = current(),
      base = report?.frames[0],
      solved = review();
    const quality = displayed.quality;
    const protectedCount = locks.reduce((a, b) => a + b, 0);
    $('wrapName').textContent = source.name;
    $('sampleWrap').lastChild.textContent = session.sample ? 'Reset pod' : 'Survey pod';
    $('wrapSize').textContent =
      [0, 2, 1].map((k) => fmt((body.size[k] * 1000) / source.scale, 0)).join(' × ') +
      ' mm · ' +
      count(body.indices.length / 3) +
      ' faces';
    $('wEdit').disabled = !!running;
    flag($('wEdit'), !solved);
    flag($('wReview'), solved);
    $('wReview').disabled = !records.length || !!running;
    $('wResults').hidden = !solved;
    $('wAdjust').hidden = solved;
    $('source').textContent = solved
      ? label(frame) + ' · ' + (records[frame].source === 'Saved solve' ? 'Saved CFD' : 'WebGPU')
      : 'Cage editor';
    $('cells').textContent = solved ? '1.24M cells' : count(body.n) + ' vertices';
    $('stateLabel').textContent = 'Free air · scale ×' + fmt(source.scale, 3);
    $('led').classList.toggle('off', !solved);
    $('wLabel').textContent = solved ? 'Drag' : 'Cage rings';
    $('wDrag').textContent = solved ? fmt(row.standard.drag) : String(rings);
    $('wUnit').textContent = solved ? 'N' : '';
    $('wDeltaLabel').textContent = solved ? 'Drag change' : 'Locked vertices';
    $('wDelta').textContent = solved
      ? pct(diff(row.standard.drag, base.standard.drag))
      : count(protectedCount);
    $('wDelta').style.color = solved
      ? row.standard.drag <= base.standard.drag
        ? '#54e6b3'
        : '#ffb067'
      : '#ff9760';
    $('wVolume').textContent = fmt(quality.ratio * 100, 2) + '%';
    $('wCount').textContent = count(protectedCount) + ' locked vertices';
    $('wPointCount').textContent = pins.filter(Boolean).length + ' pinned rings';
    $('wPosition').textContent = solved ? 'Δ section area' : 'Select a ring';
    $('wNet').replaceChildren();
    (row?.params || params).forEach(([w, h], i) => {
      const b = document.createElement('button');
      b.textContent = i + 1;
      b.dataset.ring = i;
      b.setAttribute('aria-label', 'Ring ' + (i + 1));
      flag(b, !solved && i === selected);
      b.classList.toggle('pinned', pins[i]);
      const d = (1 + w / 100) * (1 + h / 100) - 1;
      b.title =
        'Ring ' +
        (i + 1) +
        ' · ' +
        fmt(stations[i] * 100) +
        '% length · width ' +
        pct(w) +
        ' · height ' +
        pct(h) +
        ' · rise ' +
        pct((row?.params || params)[i][2]);
      b.style.setProperty('--shift', Math.min(15, 100 * Math.abs(d)) + 'px');
      b.classList.toggle('smaller', d < 0);
      b.disabled = !!running;
      b.onclick = () => {
        selected = i;
        show(-1);
      };
      $('wNet').append(b);
    });
    $('activeRing').textContent = 'Ring ' + (selected + 1) + ' · ' + fmt(stations[selected] * 100) + '%';
    flag($('wPin'), pins[selected]);
    button('wPin', 'lock', pins[selected] ? 'Pinned' : 'Pin ring');
    for (const [k, s] of all('#wSliders input').entries()) {
      s.value = params[selected][k];
      indicate(s);
      $('ringValue' + k).textContent = fmt(+s.value, 1) + '%';
    }
    $('wObjective').value = objective;
    $('wMinimum').value = Math.round(minRatio * 100);
    indicate($('wMinimum'));
    $('wThreshold').textContent = Math.round(minRatio * 100) + '%';
    $('wSpeed').textContent = speed + ' m/s';
    $('wCondition').textContent =
      objective === 'drag'
        ? 'Fixed length · compare drag on two grids.'
        : objective === 'downforce'
          ? 'Hold 100–101% of starting downforce on both grids.'
          : objective === 'load'
            ? 'Hold signed vertical force within 5% or 1 N.'
            : 'No increase in vertical force magnitude above a 1 N floor.';
    $('wMesh').disabled = $('wSend').disabled = !!running || !!quality.error;
    $('undoWrap').disabled = !!running || !session.undo.length;
    $('wClear').disabled = !!running || !protectedCount;
    $('wRun').disabled = !running && !solved && (!!quality.error || quality.ratio < minRatio);
    button('wRun', running ? 'stop' : 'evolve', running ? 'Stop search' : 'Run search on GPU');
    if (!running && !solved) {
      if (quality.error) info(quality.error + '. Reduce the edit.', true);
      else if (quality.ratio < minRatio) info('Increase starting volume or lower its minimum.', true);
    }
    if (!solved) return;
    const verified = !!report.complete && !!row.fine;
    const ok =
      verified && passes(row.standard, base.standard, objective) && passes(row.fine, base.fine, objective);
    $('wPass').textContent = !frame ? 'BASELINE' : !verified ? 'PRELIMINARY' : ok ? 'BOTH PASS' : 'REJECTED';
    $('wPass').classList.toggle('miss', !!frame && !ok);
    $('wHeading').textContent = 'Generation ' + frame + ' / ' + (records.length - 1);
    $('wTable').replaceChildren();
    for (const [k, title] of [
      ['standard', '25 mm'],
      ['fine', '20 mm'],
    ]) {
      const cell = document.createElement('div'),
        r = row[k];
      for (const text of [
        title,
        r ? fmt(r.drag, 2) + ' N' : 'Pending',
        r ? pct(diff(r.drag, base[k].drag)) : '—',
      ]) {
        const span = document.createElement('span');
        span.textContent = text;
        cell.append(span);
      }
      $('wTable').append(cell);
    }
    const detail = $('wWhy');
    if (!frame) detail.textContent = 'Starting mesh with your locks and edits.';
    else if (!verified) detail.textContent = 'Waiting for Fine verification.';
    else if (!ok) {
      const why = [];
      for (const k of ['standard', 'fine']) {
        const reasons = [];
        if (!(row[k].drag > 0 && row[k].drag < base[k].drag)) reasons.push('drag');
        if (!loadPasses(row[k], base[k], objective)) reasons.push('load');
        if (reasons.length) why.push((k === 'standard' ? 'Standard' : 'Fine') + ' ' + reasons.join(' and '));
      }
      detail.textContent = why.join(' and ') + ' outside target.';
    } else {
      const winner = report.frames[report.best];
      const fine = report.frames.reduce(
        (best, v) =>
          passes(v.standard, base.standard, objective) &&
          passes(v.fine, base.fine, objective) &&
          v.fine.drag < best.fine.drag
            ? v
            : best,
        winner,
      );
      detail.textContent =
        label(report.best) +
        ' leads on Standard. ' +
        (fine === winner ? 'It also leads on Fine.' : label(fine.generation) + ' leads on Fine.');
    }
    if (objective !== 'drag') {
      const down = objective === 'downforce',
        sign = down ? -1 : 1;
      const values = ['standard', 'fine']
        .filter((k) => row[k])
        .map((k) => {
          const force = fmt(sign * row[k].lift, 2) + ' N';
          return down && frame && base[k].lift < 0
            ? force + ' (' + fmt((100 * row[k].lift) / base[k].lift, 2) + '%)'
            : force;
        });
      detail.textContent += (down ? ' Downforce ' : ' Vertical force ') + values.join(' / ') + '.';
    }
    $('stepsWrap').replaceChildren();
    records.forEach((r, i) => {
      const b = document.createElement('button');
      b.dataset.sample = i;
      flag(b, i === frame);
      b.innerHTML = '<b>' + label(i) + '</b><span>' + fmt(report.frames[i].standard.drag, 2) + ' N</span>';
      b.onclick = () => show(i);
      $('stepsWrap').append(b);
    });
    $('wPlay').disabled = records.length < 2;
    $('wBest').disabled = !report.complete;
  }
  function paint(e) {
    const hit = view.pick(e);
    if (!hit) return;
    const { body, locks } = session;
    if (
      stroke(
        body,
        locks,
        hit.faceIndex,
        hit.point.toArray(),
        +session.radius,
        tool === 'lock' ? 1 : 0,
        displayed.custom.tris,
      )
    ) {
      painting.changed = true;
      view.tint(body, locks, true);
    }
  }
  function finish() {
    if (!painting) return;
    const { changed } = painting;
    painting = null;
    if (changed) invalidate(true);
    else session.undo.pop();
  }
  function radius() {
    if (!session) return;
    const s = $('rBrush');
    indicate(s);
    session.radius = (+s.value / 100) * Math.max(...session.body.size);
    $('rSize').textContent = fmt((session.radius * 1000) / session.source.scale, 0) + ' mm';
  }
  const editable = () => active && ready && !running && !review();
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (!editable() || e.button !== 0) return;
      if (tool === 'orbit') {
        const hit = view.pick(e, true);
        if (hit) {
          selected = hit.object.userData.station;
          refresh();
          guides();
        }
        return;
      }
      e.stopImmediatePropagation();
      canvas.setPointerCapture(e.pointerId);
      snapshot();
      painting = { changed: false };
      paint(e);
    },
    true,
  );
  canvas.addEventListener('pointermove', (e) => {
    if (!editable() || tool === 'orbit') return;
    const c = $('brushCursor'),
      box = canvas.getBoundingClientRect();
    const k =
      editor.camera.position.distanceTo(editor.controls.target) *
      Math.tan((editor.camera.fov * Math.PI) / 360);
    c.hidden = false;
    c.style.width = c.style.height = (box.height * session.radius) / k + 'px';
    c.style.left = e.clientX - box.left + 'px';
    c.style.top = e.clientY - box.top + 'px';
    if (painting) paint(e);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
    canvas.addEventListener(type, finish);
  canvas.addEventListener('pointerleave', () => ($('brushCursor').hidden = true));
  window.addEventListener('keydown', (e) => {
    if (!active || !ready || $('guide').open) return;
    if (e.key === 'Escape') chooseTool('orbit');
    if (!e.target.matches('input,select') && review() && ['ArrowLeft', 'ArrowRight'].includes(e.key))
      show(Math.max(0, Math.min(session.records.length - 1, frame + (e.key === 'ArrowRight' ? 1 : -1))));
  });
  for (const b of all('[data-brush]'))
    b.onclick = () => {
      chooseTool(b.dataset.brush);
      if (tool !== 'orbit') {
        flag($('showPins'), true);
        guides();
      }
    };
  $('rBrush').oninput = radius;
  $('wEdit').onclick = () => show(-1);
  $('wReview').onclick = () => show(session.report.best);
  $('sampleWrap').onclick = loadSample;
  for (const id of ['showCage', 'showBase', 'showPins'])
    $(id).onclick = () => {
      flag($(id), !pressed(id));
      guides();
    };
  $('wBest').onclick = () => show(session.report.best);
  $('wPlay').onclick = () => {
    if (timer) return pause();
    if (frame === session.records.length - 1) show(0);
    button('wPlay', 'pause');
    $('wPlay').setAttribute('aria-label', 'Pause generations');
    timer = setInterval(() => {
      if (frame >= session.records.length - 1) pause();
      else show(frame + 1, false);
    }, 1800);
  };
  for (const [k, name] of ['Width', 'Height', 'Rise'].entries()) {
    const div = document.createElement('div');
    div.className = 'ringEdit';
    div.innerHTML =
      '<label for="ring' +
      k +
      '">' +
      name +
      '</label><input id="ring' +
      k +
      '" type="range" min="' +
      (k === 2 ? -12 : -30) +
      '" max="' +
      (k === 2 ? 12 : 25) +
      '" step=".5"><output id="ringValue' +
      k +
      '"></output>';
    $('wSliders').append(div);
    const s = $('ring' + k);
    let dragging = false;
    s.oninput = () => {
      if (!dragging) snapshot();
      dragging = true;
      session.params[selected][k] = +s.value;
      session.pins[selected] = true;
      invalidate();
    };
    s.onchange = () => (dragging = false);
  }
  $('wPin').onclick = () => edit(() => (session.pins[selected] = !session.pins[selected]));
  $('wReset').onclick = () =>
    edit(() => {
      session.params = neutral();
      session.pins.fill(false);
    });
  $('wClear').onclick = () => edit(() => session.locks.fill(0), true);
  $('undoWrap').onclick = () => {
    if (session.undo.length) {
      Object.assign(session, session.undo.pop());
      invalidate(true);
    }
  };
  $('wMinimum').oninput = () => {
    indicate($('wMinimum'));
    $('wThreshold').textContent = $('wMinimum').value + '%';
  };
  $('wMinimum').onchange = () => edit(() => (session.minRatio = +$('wMinimum').value / 100));
  $('wObjective').onchange = () => edit(() => (session.objective = $('wObjective').value));
  $('wRun').onclick = async () => {
    if (running) {
      running.abort();
      return;
    }
    if (!ready) return;
    pause();
    chooseTool('orbit');
    epoch++;
    const job = (running = new AbortController());
    refresh();
    try {
      const report = await search({
        ...session,
        signal: job.signal,
        notify: (msg) => info(msg),
        emit: (i, r, data) => {
          if (!i) session.records = [];
          session.records.push({ ...r, baseSpeed: r.cfg.speed, source: 'WebGPU solve' });
          session.report = structuredClone(data);
          show(i);
        },
      });
      session.report = report;
      show(report.best);
      info(
        report.best
          ? 'Search complete · ' + report.trials.length + ' trials.'
          : 'Starting design retained. No trial passed both grids.',
      );
    } catch (e) {
      info(
        job.signal.aborted ? 'Stopped. Only complete Standard fields are available.' : e.message,
        !job.signal.aborted,
      );
    } finally {
      running = null;
      refresh();
    }
  };
  $('wSource').onclick = () => file(session.source.original, 'source.stl');
  $('wMesh').onclick = () =>
    file(
      exportMesh(session.source, displayed.custom.tris),
      'Cage-' + (review() ? label(frame) : 'edit') + '.stl',
    );
  $('wSend').onclick = () => {
    const mesh = {
      ...displayed.custom,
      original: exportMesh(session.source, displayed.custom.tris),
      key: crypto.randomUUID(),
      native: '../tunnel.html',
      name: 'Cage · ' + session.source.name,
    };
    send(mesh, displayed.record, session.speed);
  };
  $('wData').onclick = async () => {
    const { source, speed, params, pins, locks, objective, minRatio, report } = session;
    const data = {
      version: 1,
      speed,
      source: source.name,
      params,
      pins,
      locks: Array.from(locks),
      objective,
      minRatio,
      selected: frame,
      report,
    };
    data.sourceHash = await fingerprint(source.original);
    file(JSON.stringify(data), 'Cage-setup.json', 'application/json');
  };
  $('wLoad').onclick = () => $('wFile').click();
  $('wFile').onchange = async () => {
    const f = $('wFile').files[0];
    $('wFile').value = '';
    if (!f) return;
    const s = session;
    try {
      if (f.size > 8000000) throw Error('Setup file exceeds 8 MB.');
      const d = JSON.parse(await f.text());
      if (d.version !== 1 || d.sourceHash !== (await fingerprint(s.source.original)))
        throw Error('Setup does not match this original STL.');
      const { params, pins, objective, minRatio, locks, speed } = d;
      if (!Number.isInteger(speed) || speed < 5 || speed > 65) throw Error('Invalid speed.');
      if (
        !Array.isArray(params) ||
        params.length !== rings ||
        params.some(
          (v) =>
            !Array.isArray(v) ||
            v.length !== 3 ||
            v.some((x, i) => !Number.isFinite(x) || x < (i === 2 ? -12 : -30) || x > (i === 2 ? 12 : 25)),
        ) ||
        !Array.isArray(pins) ||
        pins.length !== rings ||
        pins.some((x) => typeof x !== 'boolean') ||
        !Array.isArray(locks) ||
        locks.length !== s.body.n ||
        locks.some((x) => x !== 1 && x !== 0) ||
        !['drag', 'downforce', 'load', 'balance'].includes(objective) ||
        !Number.isFinite(minRatio) ||
        minRatio < 0.9 ||
        minRatio > 1
      )
        throw Error('Invalid settings.');
      if (active && session === s && !running)
        edit(
          () => Object.assign(s, { params, pins, objective, minRatio, speed, locks: Uint8Array.from(locks) }),
          true,
        );
    } catch (e) {
      info(e.message, true);
    }
  };
  function enter(source, speed) {
    active = true;
    ready = false;
    epoch++;
    pause();
    refresh();
    if (!source) {
      if (workingSample) activate(workingSample);
      else loadSample();
      return;
    }
    try {
      if (!sessions.has(source)) sessions.set(source, init(source, false, speed));
      const s = sessions.get(source);
      if (s.tunnelSpeed !== undefined && s.tunnelSpeed !== speed) {
        s.speed = speed;
        s.report = null;
        s.records = [];
        s.lastFrame = -1;
      }
      s.tunnelSpeed = speed;
      activate(s);
    } catch (e) {
      info(e.message, true);
    }
  }
  return {
    enter,
    refresh,
    fitScale() {
      if (!ready) return 1;
      const [length, height, width] = session.body.size;
      return Math.max(1, (height + 0.3 * length + 0.13 * width) / 1.2, width / 1.26);
    },
    leave() {
      finish();
      if (ready) {
        session.ring = selected;
        session.lastFrame = frame;
      }
      active = ready = false;
      epoch++;
      pause();
      chooseTool('orbit');
      view.clear();
      $('sculpt').hidden = $('wrapStats').hidden = $('wrapBar').hidden = true;
      $('window').classList.remove('editingWrap');
    },
    get busy() {
      return !!running;
    },
  };
}

import { $, all, button, flag, saveBlob, stl, indicate } from './controls.mjs';
import { evolve, inBand, metrics } from './search.mjs';
import { refine, qualifies, verify } from './refine.mjs';
import { net, profiles, movement } from './cage.mjs';
import { defaults, sections } from './model.mjs';

const names = [
  'main bow',
  'main rise',
  'main camber',
  'flap trim',
  'outer bow',
  'outer rise',
  'slot offset',
  'outer trim',
  'flap camber',
];
const fmt = (x, n = 1) => x.toFixed(n);
const delta = (x, n = 1) => (x > 0 ? '+' : '') + fmt(x, n);
const label = (i) => 'G' + String(i).padStart(2, '0');
const pressed = (id) => $(id).getAttribute('aria-pressed') === 'true';
function profile(shape) {
  const z = +$('spanProbe').value;
  indicate($('spanProbe'));
  $('station').textContent = z + ' mm from centre';
  const flap = sections(defaults)[1],
    orig = flap.poly;
  const current = profiles(flap, shape, [0.5 + z / 1800])[0];
  const all = orig.concat(current);
  const top = Math.max(...all.map((p) => p[1])),
    bottom = Math.min(...all.map((p) => p[1]));
  const s = Math.min(1220, 95 / (top - bottom));
  const x0 = (orig[0][0] + orig[96][0]) / 2,
    y0 = (top + bottom) / 2;
  const path = (points) =>
    points
      .map(([x, y], j) => (j ? 'L' : 'M') + fmt((x - x0) * s + 155) + ' ' + fmt(57 - (y - y0) * s))
      .join('') + 'Z';
  $('profile').innerHTML =
    '<path fill="#48dcfb20" stroke="#56deef" stroke-width="1.7" d="' +
    path(current) +
    '"/><path fill="none" stroke="#e1eaf5" stroke-dasharray="4 3" d="' +
    path(orig) +
    '"/>';
}
export function study({ editor, replay, displayRecord, selectLayer, layer }) {
  let archive,
    frames = [],
    fine = [],
    index = 0,
    running,
    timer,
    epoch = 0,
    active = false,
    fromLive = false,
    wide = false;
  const rows = () => (archive ? [archive.base, ...archive.generations.map((g) => g.selected)] : []);
  const verified = (i) => fine.length === frames.length && fine[i] && qualifies(fine[i], fine[0]);
  const winner = () =>
    rows().reduce(
      (best, r, i, rs) =>
        inBand(r.down, rs[0].down) && r.drag < rs[best].drag && (!fine.length || verified(i)) ? i : best,
      0,
    );
  const ready = () => active && frames.length > 0;
  const job = (s = '', error = false) => {
    $('jobStatus').textContent = s;
    $('jobStatus').classList.toggle('error', error);
  };
  function pause() {
    clearInterval(timer);
    timer = null;
    button('playStudy', 'play');
    $('playStudy').setAttribute('aria-label', 'Play generations');
  }
  function controls() {
    for (const id of [
      'previous',
      'next',
      'playStudy',
      'best',
      'saveStudy',
      'exportGen',
      'magnify',
      'net',
      'ghost',
    ])
      $(id).disabled = !ready();
    $('previous').disabled = index === 0;
    $('next').disabled = index >= frames.length - 1;
    $('playStudy').disabled = frames.length < 2;
    for (const b of all('[data-tab],#open')) b.disabled = !!running;
    button('newSearch', running ? 'stop' : 'evolve', running ? 'Stop search' : 'Run new search on GPU');
    $('recorded').hidden = !fromLive || !!running;
  }
  function guides() {
    editor.guides(active && pressed('net'), active && pressed('ghost') && index > 0);
  }
  function draw() {
    if (!ready()) return;
    const r = frames[index];
    if (wide) editor.rebuild({ ...r.cfg, shape: r.cfg.shape.map((v) => v * 4) });
    else editor.rebuild(r.cfg);
    guides();
    $('stateLabel').textContent = wide ? '4× displacement  /  geometry only' : 'D3Q19  /  Fixed Re preview';
    $('source').textContent =
      label(index) + (wide ? ' · 4× motion' : fromLive ? ' · WebGPU' : ' · Saved CFD');
  }
  function select(i, manual = true) {
    if (!ready() || i < 0 || i >= frames.length) return;
    if (manual) pause();
    const old = frames[index]?.cfg;
    const animate =
      old && index !== i && layer() === 'solid' && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    index = i;
    displayRecord(frames[index]);
    if (wide) draw();
    if (animate) editor.interpolate(old, frames[index].cfg, wide ? 4 : 1);
  }
  function refresh() {
    if (!active) return;
    controls();
    if (!ready()) return;
    const rs = rows(),
      r = rs[index],
      base = rs[0],
      gen = archive.generations[index - 1],
      best = winner();
    const ok = inBand(r.down, base.down),
      pct = 100 * (r.drag / base.drag - 1);
    guides();
    $('source').textContent =
      label(index) + (wide ? ' · 4× motion' : fromLive ? ' · WebGPU' : ' · Saved CFD');
    $('stateLabel').textContent = wide ? '4× displacement  /  geometry only' : 'D3Q19  /  Fixed Re preview';
    $('deltaLift').textContent = delta(r.down - base.down) + ' N vs G00';
    $('deltaDrag').textContent = delta(r.drag - base.drag) + ' N vs G00';
    $('deltaRatio').textContent = delta(r.down / r.drag - base.down / base.drag, 2) + ' vs G00';
    $('targetBand').textContent = fmt(base.down) + ' – ' + fmt(base.down * 1.01) + ' N';
    $('changeLoad').textContent = delta(100 * (r.down / base.down - 1), 2) + '%';
    $('verdict').textContent = !index
      ? 'BASELINE'
      : ok
        ? 'IN BAND'
        : r.down < base.down
          ? 'TOO LOW'
          : 'TOO HIGH';
    $('verdict').classList.toggle('fail', !ok);
    const high = fine[index],
      cross = !!high && verified(index) && qualifies(r, base);
    $('fineRow').hidden = !high;
    if (high) {
      $('fineDrag').textContent = delta(100 * (high.drag / fine[0].drag - 1), 2) + '% drag';
      $('fineLoad').textContent = delta(100 * (high.down / fine[0].down - 1), 2) + '% load';
      $('fineRow').classList.toggle('warn', !!index && !verified(index));
      $('fineRow').title =
        '20 mm · ' +
        fmt(high.drag) +
        ' N drag · ' +
        fmt(high.down) +
        ' N downforce · original ' +
        fmt(fine[0].drag) +
        ' / ' +
        fmt(fine[0].down) +
        ' N';
      $('verdict').textContent = index
        ? cross
          ? 'BOTH PASS'
          : ok
            ? 'CHECK FAILED'
            : r.down < base.down
              ? 'TOO LOW'
              : 'TOO HIGH'
        : 'BASELINE';
      $('verdict').classList.toggle('fail', !!index && !cross);
    }
    $('gain').textContent = delta(pct, 2) + '% drag';
    $('gain').style.color = ok && pct <= 0 && (!high || !!cross || !index) ? '#62e3b2' : '#ffb263';
    $('activeGeneration').textContent = 'Generation ' + index + ' / ' + (frames.length - 1);
    $('peak').textContent = fmt(movement(r.shape)) + ' mm peak';
    $('bestLabel').textContent = (fine.length ? 'Best across grids ' : 'Standard ') + label(best);
    const tested = archive.generations.reduce((s, g) => s + g.candidates.length, 0);
    $('candidates').textContent = tested + (archive.additionalTrials?.length || 0) + ' trials screened';
    $('decision').textContent = !index
      ? 'Original wing. Keep at least this downforce, with up to 1% extra. Span and end mounts stay locked.'
      : (gen.accepted ? 'Accepted. ' : !ok ? 'Rejected. ' : 'No improvement. ') +
        (!ok
          ? fmt(Math.abs(r.down - (r.down < base.down ? base.down : base.down * 1.01))) +
            ' N ' +
            (r.down < base.down ? 'below' : 'above') +
            ' the allowed band. '
          : fmt(Math.abs(r.drag - base.drag)) +
            ' N ' +
            (r.drag < base.drag ? 'less' : 'more') +
            ' drag than G00. ') +
        'Retained ' +
        label(rs.findIndex((x) => x.id === gen.champion)) +
        '.';
    if (index && high) {
      $('decision').textContent = cross
        ? 'Drag fell by ' +
          fmt(base.drag - r.drag) +
          ' N on Standard and ' +
          fmt(fine[0].drag - high.drag) +
          ' N on Fine.'
        : !ok
          ? 'Rejected on Standard. ' +
            fmt(Math.abs(r.down - (r.down < base.down ? base.down : base.down * 1.01))) +
            ' N ' +
            (r.down < base.down ? 'below' : 'above') +
            ' the allowed band.'
          : 'Rejected on Fine. ' +
            (high.drag >= fine[0].drag
              ? 'Drag increased by ' + fmt(high.drag - fine[0].drag) + ' N.'
              : 'Downforce falls outside the 0 to +1% band.');
    }
    profile(r.shape);
    $('frames').replaceChildren();
    $('trajectory').replaceChildren();
    const hi = Math.max(...rs.map((v) => v.drag)),
      lo = Math.min(...rs.map((v) => v.drag));
    rs.forEach((v, j) => {
      const tip = label(j) + ' · Drag ' + fmt(v.drag) + ' N · Downforce ' + fmt(v.down) + ' N';
      for (const zone of ['frames', 'trajectory']) {
        const b = document.createElement('button');
        b.title = tip;
        b.dataset.generation = j;
        b.setAttribute('aria-label', tip);
        flag(b, index === j);
        const color = !j
          ? '#96aabe'
          : !inBand(v.down, base.down) || (fine.length && !verified(j))
            ? '#ecaa62'
            : archive.generations[j - 1].accepted
              ? '#56e1ba'
              : '#7da9ba';
        b.style.setProperty('--dot', color);
        b.onclick = () => select(j);
        if (zone === 'frames') b.textContent = label(j);
        else
          b.innerHTML =
            '<small>' +
            fmt(v.drag, 0) +
            '</small><span style="height:' +
            (13 + (40 * (v.drag - lo)) / Math.max(1, hi - lo)) +
            '%"></span><label>' +
            label(j) +
            '</label>';
        $(zone).append(b);
      }
    });
    $('trajectory').title = 'Drag in newtons · relative bar heights · amber failed a constraint';
  }
  async function load() {
    const jobId = ++epoch;
    pause();
    job('Loading solved generations…');
    try {
      const response = await fetch('study/study.json');
      if (!response.ok) throw Error('Study unavailable. Run a new GPU search.');
      const data = await response.json(),
        checks = await (await fetch('study/fine.json')).json(),
        records = [data.base, ...data.generations.map((g) => g.selected)];
      const solved = await Promise.all(
        records.map(async (row, i) => {
          const rec = await replay('study/g' + i, { ...defaults, shape: row.shape });
          const m = metrics(rec);
          if (
            !row.shape ||
            row.shape.length !== 9 ||
            !row.shape.every(Number.isFinite) ||
            Math.abs(m.drag - row.drag) > 0.001 ||
            Math.abs(m.down - row.down) > 0.001
          )
            throw Error('Saved force and geometry records do not match.');
          return rec;
        }),
      );
      if (jobId !== epoch || !active) return;
      if (
        checks.length !== records.length ||
        checks.some(
          (row, j) =>
            row.grid !== 50 ||
            row.steps !== 12000 ||
            row.id !== records[j].id ||
            String(row.shape) !== String(records[j].shape) ||
            !Number.isFinite(row.drag + row.down),
        )
      )
        throw Error('Mismatched fine-grid results.');
      archive = data;
      fine = checks;
      frames = solved;
      fromLive = false;
      job();
      select(winner());
    } catch (e) {
      if (jobId === epoch) job(e.message, true);
    }
  }
  async function start() {
    if (running) {
      running.abort();
      return;
    }
    pause();
    epoch++;
    const activeJob = (running = new AbortController());
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    const rounds = 6;
    controls();
    job('Computing the unmodified reference on WebGPU…');
    try {
      const emit = (i, rec, data, check = []) => {
        if (!i) {
          frames = [];
          fromLive = true;
        }
        archive = structuredClone(data);
        fine = structuredClone(check);
        frames.push({ ...rec, baseSpeed: rec.cfg.speed, source: 'WebGPU solve', custom: null });
        select(i);
      };
      await evolve({
        seed,
        rounds,
        count: 16,
        signal: activeJob.signal,
        notify(g, i, n) {
          job(
            'Generation ' +
              g +
              ' / ' +
              rounds +
              ' · screening ' +
              i +
              ' of ' +
              n +
              (i === n ? ' and verifying finalists…' : '…'),
          );
        },
        emit,
      });
      fine = await verify(archive, activeJob.signal, (i, n) => job('Checking on Fine · ' + i + ' / ' + n));
      select(winner());
      if (!winner()) {
        const res = await refine({
          data: structuredClone(archive),
          fine: structuredClone(fine),
          signal: activeJob.signal,
          emit,
          notify: (i, n) => job('Refining for both grids · ' + i + ' / ' + n),
        });
        if (!res.success) archive.additionalTrials = res.rows;
      }
      select(winner());
      job(
        winner()
          ? 'Search complete. Showing the best qualifying design.'
          : 'No design qualified on both grids. Original retained.',
      );
    } catch (e) {
      job(
        activeJob.signal.aborted ? 'Stopped. Only completed generations are shown.' : e.message,
        !activeJob.signal.aborted,
      );
    } finally {
      running = null;
      controls();
    }
  }
  $('previous').onclick = () => select(index - 1);
  $('next').onclick = () => select(index + 1);
  $('best').onclick = () => select(winner());
  $('newSearch').onclick = start;
  $('recorded').onclick = load;
  $('playStudy').onclick = () => {
    if (timer) return pause();
    if (index >= frames.length - 1) select(0);
    button('playStudy', 'pause');
    $('playStudy').setAttribute('aria-label', 'Pause generations');
    timer = setInterval(() => {
      if (index >= frames.length - 1) pause();
      else select(index + 1, false);
    }, 2050);
  };
  for (const id of ['net', 'ghost'])
    $(id).onclick = () => {
      flag($(id), !pressed(id));
      guides();
    };
  $('magnify').onclick = () => {
    wide = !wide;
    flag($('magnify'), wide);
    if (wide) selectLayer('solid');
    draw();
  };
  $('dock').addEventListener(
    'click',
    (e) => {
      if (active) editor.finishMotion();
      if (active && wide && e.target.closest('button')) {
        wide = false;
        flag($('magnify'), false);
        draw();
      }
    },
    true,
  );
  $('spanProbe').oninput = () => {
    if (ready()) profile(rows()[index].shape);
  };
  $('saveStudy').onclick = () => {
    const shape = rows()[index].shape;
    const data = {
      ...archive,
      fine,
      settings: defaults,
      generation: index,
      parametersMm: names,
      cages: { main: net('main', shape), flap: net('flap', shape) },
      coordinates: ['chord fraction', 'vertical displacement in mm', 'span fraction'],
    };
    saveBlob(
      new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
      'flow-' + label(index) + '.json',
    );
  };
  $('exportGen').onclick = () => {
    pause();
    editor.finishMotion();
    if (wide) editor.rebuild(frames[index].cfg);
    try {
      stl(editor.design.children);
    } finally {
      if (wide) draw();
    }
  };
  window.addEventListener('keydown', (e) => {
    if (
      !active ||
      !ready() ||
      $('guide').open ||
      e.target.matches('input') ||
      e.ctrlKey ||
      e.altKey ||
      e.metaKey
    )
      return;
    if (['ArrowRight', 'ArrowLeft'].includes(e.key)) {
      e.preventDefault();
      select(index + (e.key === 'ArrowRight' ? 1 : -1));
    }
  });
  return {
    probe(e) {
      if (!ready()) return;
      const node = editor.nodeAt(e);
      if (!node) return;
      const p = net(node.role, rows()[index].shape).points[node.index];
      const part = node.role === 'main' ? 'Main' : 'Flap';
      return (
        part +
        '  ·  ' +
        (node.locked ? 'Fixed tip' : delta(p[1]) + ' mm') +
        '  ·  Z ' +
        Math.round((p[2] - 0.5) * 1800) +
        ' mm'
      );
    },
    enter() {
      active = true;
      pause();
      controls();
      if (frames.length) select(index);
      else load();
    },
    leave() {
      active = false;
      epoch++;
      pause();
      wide = false;
      flag($('magnify'), false);
      guides();
    },
    get busy() {
      return !!running;
    },
    refresh,
  };
}

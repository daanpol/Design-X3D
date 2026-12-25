import { $, all, flag } from '../flow/controls.mjs';

export const types = {
  plane: ['Plane', '#5ebbc9'],
  bend: ['Round bend', '#ff9b50'],
  spline: ['B-spline', '#918cf3'],
  cylinder: ['Cylinder', '#edb055'],
};
const levels = ['Position', 'Tangent', 'Curvature'];
const quality = (g) => (g < 0 ? 'Gap' : 'G' + g + ' · ' + levels[g]);
const number = (i) => String(i + 1).padStart(2, '0');
const row = (k, v) => '<div class="detail"><span>' + k + '</span><b>' + v + '</b></div>';
const decimal = (x) => x.toLocaleString('en-US', { maximumFractionDigits: 2 });
const small = (x) => (x < 1e-6 ? '&lt;0.000001' : x.toFixed(6));
const tag = (i, f) => 'F' + number(i) + ' · ' + types[f.kind][0];
const metric = (k, v, u = '') => '<div><label>' + k + '</label><b>' + v + ' <em>' + u + '</em></b></div>';

export function surfaceInspector(viewer, refresh) {
  let model,
    info,
    face = -1,
    seam = -1,
    spread = 0,
    isolated = false,
    source = false,
    input;
  function reset(study) {
    model = study;
    info = study.meta.audit?.regions;
    face = seam = -1;
    spread = 0;
    isolated = false;
    source = false;
    if (!info) return;
    const ids = atob(info.labels);
    if (ids.length !== study.meta.triangles) throw Error('Missing triangle labels.');
    input = info.faces.map(() => []);
    for (let i = 0; i < ids.length; i++) {
      const group = input[ids.charCodeAt(i)];
      const { indices } = study.mesh;
      if (!group) throw Error('Source region outside the face table.');
      group.push(indices[i * 3], indices[i * 3 + 1], indices[i * 3 + 2]);
    }
    $('piece').replaceChildren(new Option('All recovered faces', '-1'));
    $('joint').replaceChildren(new Option('Choose a seam', '-1'));
    for (const [i, f] of info.faces.entries())
      $('piece').add(new Option(tag(i, f) + (f.radius ? ' · R' + decimal(f.radius) : ''), i));
    for (const [i, e] of info.joins.entries())
      $('joint').add(
        new Option(
          'S' +
            number(i) +
            ' · ' +
            e.faces.map((f) => 'F' + number(f)).join(' / ') +
            ' · ' +
            quality(e.grade),
          i,
        ),
      );
    $('kindKey').innerHTML = Object.entries(types)
      .map(([k, [name, color]]) => {
        const count = info.faces.filter((f) => f.kind === k).length;
        return count ? '<span style="--swatch:' + color + '">' + name + ' <b>' + count + '</b></span>' : '';
      })
      .join('');
  }
  function pick(f = -1, j = -1) {
    face = f;
    seam = j;
    if (face < 0 && seam < 0) isolated = false;
    if (seam >= 0) spread = 0;
    refresh();
  }
  function cycle(step) {
    pick(
      -1,
      seam < 0
        ? step > 0
          ? 0
          : info.joins.length - 1
        : (seam + step + info.joins.length) % info.joins.length,
    );
  }
  $('inputRegions').onclick = () => {
    source = true;
    refresh();
  };
  $('cadRegions').onclick = () => {
    source = false;
    refresh();
  };
  $('piece').onchange = () => pick(+$('piece').value);
  $('joint').onchange = () => pick(-1, +$('joint').value);
  $('previousJoin').onclick = () => cycle(-1);
  $('nextJoin').onclick = () => cycle(1);
  $('resetPatch').onclick = () => {
    spread = 0;
    pick();
  };
  $('isolate').onclick = () => {
    isolated = !isolated;
    refresh();
  };
  $('spread').oninput = () => {
    spread = +$('spread').value;
    refresh();
  };
  function render(study, wire, blocked) {
    if (model !== study) reset(study);
    const { faces, joins, ports } = info;
    flag($('inputRegions'), source);
    flag($('cadRegions'), !source);
    const f = faces[face],
      j = joins[seam];
    $('piece').value = face;
    $('joint').value = seam;
    $('spread').value = spread;
    $('spreadValue').textContent = spread + '%';
    $('isolate').disabled = blocked || (!f && !j);
    flag($('isolate'), isolated);
    const name = f ? tag(face, f) : j ? 'S' + number(seam) + ' · ' + quality(j.grade) : 'Continuity checks';
    $('surfaceStatus').textContent = name;
    $('seamPass').textContent = info.passed ? 'CHECKED' : 'REVIEW';
    $('seamPass').className = info.passed ? 'pass' : 'warn';
    const intro = f
      ? 'Face properties from the reopened STEP.'
      : j
        ? 'Measured at ' + info.samples + ' positions on this edge.'
        : 'Click a face or a connecting edge. Use the arrows to step through the seams.';
    $('joinHelp').textContent = intro;
    $('joinValues').innerHTML = f
      ? row('Area', decimal(f.area) + ' mm²') +
        (f.radius ? row('Radius', f.radius.toFixed(4) + ' mm') + row('Arc', decimal(f.degrees) + '°') : '') +
        (f.degree
          ? row('Spline degree', f.degree.join(' × ')) + row('Fit at input samples', small(f.fit) + ' mm')
          : '') +
        row('Shared edges', joins.filter((e) => e.faces.includes(face)).length) +
        row('Input triangles', decimal(f.sourceTriangles)) +
        row('Triangles in CAD view', decimal(f.triangles))
      : j
        ? row('Shared by', j.faces.map((i) => 'F' + number(i)).join(' + ')) +
          row('Required', quality(j.target)) +
          row('Edge length', decimal(j.length) + ' mm') +
          row('Max gap', small(j.gap) + ' mm') +
          row('Normal change', small(j.angle) + '°') +
          row('Curvature jump', j.jump == null ? 'Sharp edge' : small(j.jump) + ' mm⁻¹')
        : [2, 1, 0].map((g) => row(quality(g), joins.filter((e) => e.grade === g).length)).join('') +
          row('Largest gap', small(info.maxGap) + ' mm') +
          (ports.length
            ? row(
                'Open ports',
                ports.length +
                  ' · ' +
                  [...new Set(ports.map((p) => 'Ø' + decimal(p.diameter)))].join(', ') +
                  ' mm',
              )
            : '');
    $('status').textContent =
      (source ? 'STL regions' : 'STEP surfaces') + '  /  ' + (spread ? 'Exploded view' : 'Assembled');
    $('metrics').innerHTML =
      metric(source ? 'STL regions' : 'CAD faces', faces.length) +
      metric('Shared edges', joins.length) +
      metric('Within target', joins.filter((e) => e.passed).length, '/ ' + joins.length);
    viewer.show({
      mode: 'regions',
      stud: study,
      wire,
      inspection: { face, seam, isolated, spread, input: source ? input : null, pick: blocked ? null : pick },
    });
  }
  return { reset, render, cycle };
}

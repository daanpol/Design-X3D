import { bounds, dot, plus } from '../surface/geometry.mjs';

const $ = id => document.getElementById(id);
const fmt = n => Number(n.toFixed(3)).toString();
const rad = Math.PI/180;
function element(tag, text, cls) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (cls) node.className = cls;
  return node;
}

function displayPose(patch, frame) {
  if (!frame) return patch;
  const r = frame.rotation;
  const rotate = v => r.map((_,j) => v[0]*r[0][j]+v[1]*r[1][j]+v[2]*r[2][j]);
  return { ...patch, axes:patch.axes.map(rotate), origin:rotate(plus(patch.origin,frame.translation,-1)) };
}

// Draw only the proposed patch, separate from the measured triangles.
function preview(patch, fields, patches, samples) {
  const { axes, origin, form } = patch;
  const val = k => fields[patch[k]];
  const fromLocal = ([x,y,z]) => plus(plus(plus(origin,axes[0],x),axes[1],y),axes[2],z);
  let at, error;
  if (form === 'plane') {
    at = (u,v) => [u*val('w'),v*val('h'),val('offset')];
    error = ([x,y,z]) => Math.hypot(Math.max(0,-x,x-val('w')),Math.max(0,-y,y-val('h')),z-val('offset'));
  } else if (form === 'surface') {
    const radius = val('d')/2, sweep = rad*val('sweep');
    at = (u,v) => [radius*Math.cos(u*sweep),radius*Math.sin(u*sweep),v*val('h')];
    error = ([x,y,z]) => {
      const t = (Math.atan2(y,x)+2*Math.PI)%(2*Math.PI);
      const distance = t<=sweep ? Math.hypot(x,y)-radius : Math.min(Math.hypot(x-radius,y),
        Math.hypot(x-radius*Math.cos(sweep),y-radius*Math.sin(sweep)));
      return Math.hypot(distance,Math.max(0,-z,z-val('h')));
    };
  } else {
    const r = val('r'), a = fields[patches[patch.run].d]/2+r, b = fields[patches[patch.branch].d]/2+r;
    if (b>=a || r>=b-r) return null;
    // The rolling-ball centre lies on both offset cylinders.
    at = (u,v) => {
      const t = (patch.start+patch.arc*u)*rad;
      const x = b*Math.cos(t), y = b*Math.sin(t), z = Math.sqrt(a*a-y*y);
      const direction = [-(1-v)*x/b,-(1-v)*y/b-v*y/a,-v*z/a];
      return plus([x,y,z],direction,r/Math.hypot(...direction));
    };
    error = ([x,y,z]) => {
      let t = Math.atan2(y,x), h,k,l;
      for (let i=0;i<6;i++) {
        h=b*Math.cos(t); k=b*Math.sin(t); l=Math.sqrt(a*a-k*k);
        const slope = -h*k/l;
        t += (-(x-h)*k+(y-k)*h+(z-l)*slope)/(b*b+slope*slope);
      }
      return Math.hypot(h-x,k-y,l-z)-r;
    };
  }
  const lines = [];
  function curve(fn, steps) {
    let last = fromLocal(fn(0));
    for (let i=1;i<=steps;i++) {
      const next = fromLocal(fn(i/steps));
      lines.push(...last,...next);
      last = next;
    }
  }
  for (let j=0;j<=4;j++) curve(u=>at(u,j/4),form==='plane'?1:80);
  const count = form==='plane'?4:12;
  for (let i=0;i<=count;i++) curve(v=>at(i/count,v),form==='blend'?12:1);
  const distances = samples.map(p=>Math.abs(error(p))).sort((a,b)=>a-b);
  return {lines,median:distances[Math.floor(distances.length/2)]};
}

export function reviewPanel(model, viewer, render, build) {
  const h = model.meta.history;
  const labels = Uint8Array.from(atob(h.review.labels), c=>c.charCodeAt(0));
  const {positions:p, indices:idx} = model.cleaned;
  const patches = h.patches.map(g=>displayPose(g,h.frame));
  if (labels.length*3 !== idx.length || labels.some(i=>i>patches.length)) throw Error('Feature map does not match the cleaned scan.');
  const fields = Object.fromEntries(Object.entries(h.fields).map(([k,f])=>[k,f.value]));
  const enabled = new Set(patches.filter(g=>!g.skip).map(g=>g.label));
  let active=0, isolated=false, filter='', samples=[], box;
  const rows = new Map(), checks = new Map();
  const choice = () => patches[active-1];
  const keys = g => h.groups[g.label-1].keys;
  const available = g => g.form!=='blend' || (enabled.has(g.run+1) && enabled.has(g.branch+1));
  function dimensions(g) {
    if (g.form==='plane') return fmt(fields[g.w])+' × '+fmt(fields[g.h]);
    return (g.form==='blend'?'R'+fmt(fields[g.r]):'Ø'+fmt(fields[g.d]))+' mm';
  }
  function payload() {
    const result = {include:[...enabled]};
    for (const [k,v] of Object.entries(fields)) if (v!==h.fields[k].value) result[k]=v;
    return result;
  }
  function refresh() {
    let valid = true;
    const omitted = [];
    for (const g of patches) {
      const row = rows.get(g.label);
      const kept = enabled.has(g.label);
      const check = checks.get(g.label);
      check.checked = kept;
      check.disabled = !available(g);
      if (!kept) omitted.push(g.label);
      row.hidden = !!filter && g.grade!==filter && active!==g.label;
      row.classList.toggle('selected',g.label===active);
      row.classList.toggle('changed',keys(g).some(k=>fields[k]!==h.fields[k].detected));
      row.querySelector('span').textContent = dimensions(g);
      if (kept && g.form==='blend' && !preview(g,fields,patches,[])) valid=false;
    }
    const selected = choice();
    const fit = selected ? preview(selected,fields,patches,samples) : null;
    if (selected) {
      $('liveError').textContent = fit ? 'Median gap  '+fmt(selected.median)+' → '+fmt(fit.median)+' mm' : 'Check cylinder and blend radii';
    }
    $('included').textContent = enabled.size+' / '+patches.length+' selected';
    const dirty = patches.some(p=>enabled.has(p.label)===p.skip) ||
      Object.keys(fields).some(k=>fields[k]!==h.fields[k].value);
    const invalid = !!$('fitInputs').querySelector('input:invalid');
    $('patchNote').textContent = invalid ? 'Enter a dimension within the allowed range.' :
      !valid ? 'Check the support diameters and saddle radius.' :
      !enabled.size ? 'Choose at least one patch to build.' :
      selected && !available(selected) ? 'Include both cylinders to enable this saddle.' :
      selected && !enabled.has(active) ? selected.title+' is excluded. Tick its box to include it.' :
      h.parent && dirty ? 'Changes pending. Exports still use the last build.' :
      h.parent ? 'Open surfaces built. Select CAD or Overlay to inspect.' :
      'Open surfaces only. Unmeasured regions stay open.';
    $('buildRefs').textContent = h.parent ? 'Build new revision' : 'Build references';
    $('buildRefs').disabled = !valid || !enabled.size || invalid || (!!h.parent && !dirty);
    $('featureKey').querySelector('.pick').hidden = !active;
    $('isolate').setAttribute('aria-pressed',isolated);
    viewer.updateFeatures(active,isolated,fit?.lines || [],omitted,filter);
  }

  function detail() {
    const g = choice();
    $('detail').hidden = !g;
    $('fitInputs').replaceChildren();
    if (!g) return;
    $('chosen').textContent = g.title+' · '+g.grade;
    const source = g.form==='blend'
      ? patches[g.run].title+' + '+patches[g.branch].title+' · '+Math.round(g.arc)+'° span\n' : '';
    $('fitText').textContent = source+g.samples.toLocaleString('en-US')+' triangles · Original P95 '+fmt(g.p95)+' mm';
    $('fitText').title = '95% of the matched triangle centres are within this distance of the original fitted surface.';
    for (const key of keys(g)) {
      const f = h.fields[key], label = element('label',f.label+' '+(f.unit==='deg'?'°':'mm'));
      const input = document.createElement('input');
      input.name = key; input.type = 'number'; input.step = 'any'; input.required = true;
      input.min = f.signed ? -100000 : .001;
      input.max = f.unit==='deg'?360:100000;
      input.value = +fields[key].toFixed(4);
      input.oninput = () => {
        if (input.validity.valid) fields[key] = input.valueAsNumber;
        refresh();
      };
      label.append(input);
      $('fitInputs').append(label);
    }
  }
  function focus() {
    if (!choice()) return;
    viewer.focusBoundary({center:box.center,span:box.span*.88});
  }
  function pick(id, zoom=false) {
    if (!Number.isInteger(id) || id<0 || id>patches.length) return;
    if (!id) isolated=false;
    const refocus = isolated && id!==active;
    active = id;
    const g = choice();
    samples = [];
    if (g) {
      const xyz = [];
      for (let i=0;i<labels.length;i++) if (labels[i]===id) {
        const a = 3*idx[3*i], b = 3*idx[3*i+1], c = 3*idx[3*i+2];
        const point = [0,1,2].map(j=>(p[a+j]+p[b+j]+p[c+j])/3);
        xyz.push(...point);
        samples.push(g.axes.map(n=>dot(plus(point,g.origin,-1),n)));
      }
      box=bounds(xyz);
    }
    detail();
    render('features');
    if (g) {
      const row = rows.get(id);
      $('patchList').scrollTop = row.offsetTop-$('patchList').offsetTop-12;
    } else {
      $('patchList').scrollTop = 0;
      viewer.fit();
    }
    if (zoom || refocus) focus();
  }
  function setFilter(grade) {
    filter = grade;
    for (const child of $('grades').children) child.setAttribute('aria-pressed',child.dataset.grade===filter);
    pick(0);
  }
  $('allPatches').onclick = () => setFilter('');
  $('zoomPatch').onclick = () => { render('features'); focus(); };
  $('isolate').onclick = () => {
    isolated = !isolated;
    render('features');
    if (isolated) focus();
  };
  $('restoreFit').onclick = () => {
    for (const k of keys(choice())) fields[k] = h.fields[k].detected;
    detail();
    refresh();
  };
  $('buildRefs').onclick = () => build(payload());
  $('phase').textContent = h.parent ? '02  /  REFERENCE CAD' : '01  /  AUTOMATIC FIT';
  $('patchTitle').textContent = patches.length+' surface candidates';
  $('evidence').textContent = (100*h.review.coverage).toFixed(1)+'% of cleaned area matched. Click a coloured patch or a row to inspect its fit.';
  $('proposal').hidden = !h.parent;
  if (h.parent) $('proposal').href = '?case='+h.parent;
  $('grades').replaceChildren();
  $('patchList').replaceChildren();
  $('patchList').scrollTop = 0;
  for (const grade of ['high','check','weak']) {
    const count = patches.filter(g=>g.grade===grade).length;
    const b = element('button',grade[0].toUpperCase()+grade.slice(1)+' '+count);
    b.dataset.grade = grade;
    b.prepend(element('i',''));
    b.title = 'Filter by fit quality. Grades use measured area, arc and distance.';
    b.onclick = () => setFilter(filter===grade?'':grade);
    $('grades').append(b);
  }
  for (const g of [...patches].sort((a,b)=>Number(b.form==='blend')-Number(a.form==='blend'))) {
    const row = element('div','','patchRow');
    row.dataset.grade = g.grade;
    const check = document.createElement('input');
    check.type='checkbox';
    check.setAttribute('aria-label','Include '+g.title);
    check.onchange = () => {
      if (check.checked) enabled.add(g.label);
      else enabled.delete(g.label);
      for (const item of patches) if (!available(item)) enabled.delete(item.label);
      refresh();
    };
    const b = element('button',g.title,'patchName');
    b.dataset.patch = g.label;
    b.prepend(element('i',''));
    b.append(element('span',''));
    b.title = g.grade+' · '+g.samples+' triangles · P95 '+fmt(g.p95)+' mm';
    b.onclick = () => pick(active===g.label ? 0 : g.label);
    row.append(check,b);
    rows.set(g.label,row);
    checks.set(g.label,check);
    $('patchList').append(row);
  }
  detail();
  return {labels,patches,pick,refresh,active:()=>active};
}

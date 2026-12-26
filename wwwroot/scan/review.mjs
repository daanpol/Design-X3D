import { elbowPreview, elbowView, supportError, partner } from './elbow.mjs';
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
  if (form === 'elbow') {
    const geometry = elbowPreview(patch,fields,patches);
    if (!geometry) return null;
    ({at,error}=geometry);
  } else if (form === 'plane') {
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
  const count = form==='plane'?4:form==='elbow'?8:12;
  for (let i=0;i<=count;i++) curve(v=>at(i/count,v),form==='elbow'?34:form==='blend'?12:1);
  const distances = samples.map(p=>Math.abs(error(p))).sort((a,b)=>a-b);
  return {lines,median:distances[Math.floor(distances.length/2)]};
}

export function reviewPanel(model, viewer, render, build) {
  const h = model.meta.history;
  const labels = Uint8Array.from(atob(h.review.labels), c=>c.charCodeAt(0));
  const {positions:p, indices:idx} = model.cleaned;
  const patches = h.patches.map(g=>displayPose(g,h.frame));
  if (labels.length*3 !== idx.length || labels.some(i=>i>patches.length)) throw Error('Feature map does not match the cleaned scan.');
  const base = labels.slice();
  const bends = patches.filter(g=>g.form==='elbow');
  for (const g of bends) {
    g.ids = new Uint32Array(Uint8Array.from(atob(g.faces),c=>c.charCodeAt(0)).buffer);
    if (g.ids.length!==g.samples || g.ids.some(i=>i>=labels.length)) throw Error('Invalid elbow mapping.');
  }
  let pairing = false, first = null, suggestion, prior = false;
  const built = !!model.meta.audit;
  const fields = Object.fromEntries(Object.entries(h.fields).map(([k,f])=>[k,f.value]));
  const enabled = new Set(patches.filter(g=>!g.skip).map(g=>g.label));
  let active=0, isolated=false, filter='', samples=[], box;
  const rows = new Map(), checks = new Map();
  const choice = () => patches[active-1];
  const keys = g => h.groups[g.label-1].keys;
  const joint = g => g.form==='elbow' || g.form==='blend';
  const superseded = g => bends.find(b=>enabled.has(b.label) && b.replaces.includes(g.label));
  const available = g => !superseded(g) && (!joint(g) || (enabled.has(g.run+1) && enabled.has(g.branch+1)));
  function labelMap() {
    labels.set(base);
    for (const g of bends) if ((enabled.has(g.label) || active===g.label) && !(prior && active===g.label))
      for (const i of g.ids) labels[i]=g.label;
  }
  function include(g) {
    enabled.add(g.label);
    if (g.form==='elbow') for (const id of g.replaces) enabled.delete(id);
  }
  function dimensions(g) {
    if (g.form==='plane') return fmt(fields[g.w])+' × '+fmt(fields[g.h]);
    return (joint(g)?'R'+fmt(fields[g.r]):'Ø'+fmt(fields[g.d]))+' mm';
  }
  function payload() {
    const result = {include:[...enabled]};
    for (const [k,v] of Object.entries(fields)) if (v!==h.fields[k].value) result[k]=v;
    return result;
  }
  function refresh() {
    labelMap();
    let issue = '';
    const omitted = [];
    for (const g of patches) {
      const row = rows.get(g.label);
      const kept = enabled.has(g.label);
      const check = checks.get(g.label);
      check.checked = kept;
      check.disabled = pairing || !available(g);
      if (!kept) omitted.push(g.label);
      row.hidden = pairing ? g.form!=='surface' : !!filter && g.grade!==filter && active!==g.label;
      row.classList.toggle('selected',g.label===active);
      row.classList.toggle('changed',keys(g).some(k=>fields[k]!==h.fields[k].detected));
      const alternative = superseded(g);
      row.classList.toggle('superseded',!!alternative);
      row.querySelector('span').textContent = alternative ? 'Replaced by '+alternative.title : dimensions(g);
      if (kept && joint(g) && !preview(g,fields,patches,[])) issue=g.title;
    }
    for (const input of $('fitInputs').querySelectorAll('input')) {
      input.classList.toggle('edited',fields[input.name]!==h.fields[input.name].detected);
    }
    const selected = choice();
    const fit = selected ? preview(selected,fields,patches,samples) : null;
    if (selected) {
      $('liveError').textContent = fit ? 'Median gap  '+fmt(selected.median)+' → '+fmt(fit.median)+' mm' : 'Check the linked dimensions';
      if (selected.form==='elbow') {
        $('bendBefore').textContent = prior ? 'Show bend' : 'Show prior fits';
        $('bendBefore').setAttribute('aria-pressed',prior);
      }
    }
    $('included').textContent = enabled.size+' / '+patches.length+' selected';
    const dirty = patches.some(p=>enabled.has(p.label)!==(!p.skip)) ||
      Object.keys(fields).some(k=>fields[k]!==h.fields[k].value);
    const invalid = !!$('fitInputs').querySelector('input:invalid');
    const valve = bends.length===2 && patches.some(g=>g.form==='blend');
    const included = bends.every(g=>enabled.has(g.label)) && patches.some(g=>g.form==='blend' && enabled.has(g.label));
    $('patchNote').textContent = invalid ? 'Enter a dimension within the allowed range.' :
      issue ? 'Check the support diameters and dimensions for '+issue+'.' :
      !enabled.size ? 'Choose at least one patch to build.' :
      selected && superseded(selected) ? 'Untick '+superseded(selected).title+' to restore this alternative.' :
      selected && !available(selected) ? 'Include both supporting cylinders first.' :
      selected && !enabled.has(active) ? selected.title+' is excluded. Tick its box to include it.' :
      built && dirty ? 'Changes pending. Exports still use the last build.' :
      built ? 'Open surfaces built. Select CAD or Overlay to inspect.' :
      valve && !included ? 'Include both elbows and the saddle to separate a valve.' :
      valve ? 'References stay open. Separating a valve estimates hidden faces and fills passages.' :
      'Open surfaces only. Unmeasured regions stay open.';
    $('buildRefs').textContent = built ? 'Build new revision' : 'Build references';
    $('buildRefs').disabled = pairing || !!issue || !enabled.size || invalid || (built && !dirty);
    $('assemble').hidden = !valve;
    $('assemble').disabled = invalid || !!issue || pairing || !included;
    $('featureKey').querySelector('.pick').hidden = !active || prior;
    $('isolate').setAttribute('aria-pressed',isolated);
    $('isolate').disabled = prior;
    $('elbowBar').hidden = patches.filter(p=>p.form==='surface').length<2;
    $('pairElbow').disabled = !pairing && (invalid || !!issue);
    $('pairElbow').textContent = pairing ? 'Cancel' : 'Fit elbow';
    $('pairElbow').setAttribute('aria-pressed',pairing);
    $('pairHint').hidden = !pairing;
    $('elbowCount').textContent = pairing ? 'Pick two straight legs' :
      bends.length ? bends.length+' elbow'+(bends.length===1?'':'s')+' recognised' : 'Connect two cylinders';
    $('grades').hidden = pairing;
    const show = !prior && !pairing;
    const links = pairing && suggestion ? [suggestion.label] :
      selected?.form==='elbow' && show ? [selected.run+1,selected.branch+1] : [];
    viewer.updateFeatures(prior ? 0 : active,show && isolated,show && fit ? fit.lines : [],omitted,filter,links,prior);
  }

  function detail() {
    const g = choice();
    $('detail').hidden = !g || pairing;
    $('fitInputs').replaceChildren();
    if (!g || pairing) return;
    const bend = g.form==='elbow';
    $('fitInputs').classList.toggle('bend',bend);
    $('restoreFit').title = bend ? 'Reset the outside radius and mid offset. Use each cylinder row to reset its diameter.' : 'Restore this fit';
    $('bendTools').hidden = !bend;
    if (bend) {
      $('bendEvidence').textContent = g.replaces.length ?
        'Replaces '+g.replaces.map(i=>'C'+String(i).padStart(2,'0')).join(' + ') : 'Outer surface';
    }
    $('chosen').textContent = g.title+' · '+g.grade;
    const source = bend ? patches[g.run].title+' + '+patches[g.branch].title+' · '+g.angle.toFixed(2)+'° → 90°\n' : g.form==='blend'
      ? patches[g.run].title+' + '+patches[g.branch].title+' · '+Math.round(g.arc)+'° span\n' : '';
    $('fitText').textContent = source+g.samples.toLocaleString('en-US')+' triangles · Original P95 '+fmt(g.p95)+' mm';
    $('fitText').title = '95% of the matched triangle centres are within this distance of the original fitted surface.';
    const legs = bend ? [patches[g.run],patches[g.branch]] : [];
    for (const key of [...keys(g),...legs.map(p=>p.d)]) {
      const leg = legs.find(p=>p.d===key);
      const f = h.fields[key], label = element('label',(leg ? leg.title+' Ø' : f.label)+' '+(f.unit==='deg'?'°':'mm'));
      if (leg) label.title = 'Changing this diameter also changes '+leg.title;
      if (key===g.bias) label.title = 'Radial correction at the middle section. Zero gives a smooth taper between the legs.';
      if (bend && key===g.r) label.title = 'Radius of the outside curve in the plane of the bend.';
      const input = document.createElement('input');
      input.name = key; input.type = 'number'; input.step = 'any'; input.required = true;
      input.min = f.signed ? -100000 : .001;
      input.max = f.unit==='deg'?360:100000;
      input.value = +fields[key].toFixed(4);
      input.oninput = () => {
        if (input.validity.valid) fields[key] = input.valueAsNumber;
        if (prior || $('featureKey').hidden) {
          prior=false;
          render('features');
        } else refresh();
      };
      label.append(input);
      $('fitInputs').append(label);
    }
  }
  function focus() {
    if (!choice()) return;
    const bend = choice().form==='elbow';
    viewer.focusBoundary({center:box.center,span:box.span*(bend ? (isolated ? .83 : 1.13) : .88),
      normal:bend ? elbowView(choice()) : null});
  }
  function pairHint(text) {
    $('pairHint').textContent = text;
    if (suggestion) {
      const match = element('button','Try '+suggestion.title+' →');
      match.onclick = () => pick(suggestion.label);
      $('pairHint').append(match);
    }
  }
  function pick(id, zoom=false) {
    if (!Number.isInteger(id) || id<0 || id>patches.length) return;
    if (pairing) {
      const other = patches[id-1];
      if (other?.form!=='surface') {
        pairHint('Pick a cylindrical patch on a straight leg, or use the list.');
        return;
      }
      if (!first) {
        first = other;
        suggestion = partner(first,patches,bends,h.review.tolerance);
        pairHint(first.title+' selected. Pick the other leg.'+(suggestion ? ' Cyan marks a likely match.' : ''));
      } else {
        const problem = supportError(first,other);
        if (problem) {
          pairHint(problem+' Choose another leg for '+first.title+'.');
          return;
        }
        const ids = [first.label,id];
        const match = bends.find(b=>ids.includes(b.run+1) && ids.includes(b.branch+1));
        first = null;
        pairing = false;
        if (match) {
          for (const leg of ids) enabled.add(leg);
          include(match);
          pick(match.label,true);
        } else {
          // Keep the draft intact if a pair fails the scan evidence check.
          const edits = payload();
          const include = new Set([...edits.include,...ids]);
          for (const b of bends) if (b.replaces.some(k=>ids.includes(k))) include.delete(b.label);
          pick(0);
          build({...edits,include:[...include],fitElbow:ids});
        }
        return;
      }
    }
    prior=false;
    if (!id) isolated=false;
    const refocus = isolated && id!==active;
    active = id;
    const g = choice();
    samples = [];
    if (g) {
      const xyz = [];
      const collect = i => {
        const a = 3*idx[3*i], b = 3*idx[3*i+1], c = 3*idx[3*i+2];
        const point = [0,1,2].map(j=>(p[a+j]+p[b+j]+p[c+j])/3);
        xyz.push(...point);
        samples.push(g.axes.map(n=>dot(plus(point,g.origin,-1),n)));
      };
      if (g.ids) g.ids.forEach(collect);
      else for (let i=0;i<base.length;i++) if (base[i]===id) collect(i);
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
  function pair(start) {
    const cancel = pairing;
    suggestion = null;
    pairing = false;
    first = null;
    setFilter('');
    if (cancel) return;
    pairing = true;
    $('pairHint').textContent = 'Pick the first straight cylinder on the scan or in the list.';
    if (patches[start-1]?.form==='surface') pick(start);
    else refresh();
  }
  $('pairElbow').onclick = () => pair(active);
  $('bendBefore').onclick = () => {
    prior = !prior;
    isolated = false;
    render('features');
  };
  $('allPatches').onclick = () => setFilter('');
  $('zoomPatch').onclick = () => { render('features'); focus(); };
  $('isolate').onclick = () => {
    isolated = !isolated;
    render('features');
    if (isolated) focus();
  };
  $('restoreFit').onclick = () => {
    prior=false;
    for (const k of keys(choice())) fields[k] = h.fields[k].detected;
    detail();
    refresh();
  };
  $('buildRefs').onclick = () => build(payload());
  $('assemble').onclick = () => build({...payload(),assemble:true});
  $('phase').textContent = built ? '02  /  REFERENCE CAD' : h.parent ? '01  /  GUIDED FIT' : '01  /  AUTOMATIC FIT';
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
  const rank = g => g.form==='elbow' ? 2 : g.form==='blend' ? 1 : 0;
  for (const g of [...patches].sort((a,b)=>rank(b)-rank(a))) {
    const row = element('div','','patchRow');
    row.dataset.grade = g.grade;
    const check = document.createElement('input');
    check.type='checkbox';
    check.setAttribute('aria-label','Include '+g.title);
    check.onchange = () => {
      if (check.checked) include(g);
      else enabled.delete(g.label);
      for (const item of patches) if (!available(item)) enabled.delete(item.label);
      refresh();
    };
    const b = element('button',g.title,'patchName');
    b.dataset.patch = g.label;
    b.prepend(element('i',''));
    b.append(element('span',''));
    b.title = g.grade+' · '+g.samples+' triangles · P95 '+fmt(g.p95)+' mm';
    b.onclick = () => pick(!pairing && active===g.label ? 0 : g.label, !pairing && g.form==='elbow');
    row.append(check,b);
    rows.set(g.label,row);
    checks.set(g.label,check);
    $('patchList').append(row);
  }
  detail();
  return {labels,patches,pick,pair,refresh,active:()=>active,pairing:()=>pairing};
}

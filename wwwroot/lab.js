"use strict";
const $ = id => document.getElementById(id);
const label = key => key[0].toUpperCase() + key.slice(1).replaceAll("_", " ");
const fmt = (n, digits = 6) => Number(n.toPrecision(digits)).toString().replace("-", "−");
const unit = rule => rule.unit ? " (" + rule.unit + ")" : "";
const statuses = {feasible: "Feasible", outside: "Outside limits", failed: "Failed"};
let report, spec, rows, selected, condition, showMeasures;

function element(tag, value, parent, cls) {
  const node = document.createElement(tag);
  node.textContent = value;
  if (cls) node.className = cls;
  parent.append(node);
  return node;
}

function loadReport(data, example = false) {
  const {study, candidates} = data;
  const keys = Object.keys(study.metrics);
  const cases = Object.keys(study.cases);
  const numeric = x => typeof x === "number" && Number.isFinite(x);
  if (data.format !== 1 || !keys.includes(study.objective.metric) || !cases.length ||
      !Array.isArray(candidates) || !candidates.length || !candidates.every(r =>
        typeof r.id === "string" && Object.hasOwn(statuses, r.status) &&
        Object.keys(study.variables).every(k => numeric(r.parameters[k])) &&
        (r.status === "failed" || (numeric(r.score) && cases.every(c => keys.every(k => numeric(r.values[c][k]))))))
      || (data.measurements && !data.measurements.every(m => [m.observed, m.predicted, m.error].every(numeric)
          && (m.uncertainty == null || numeric(m.uncertainty))))) throw Error("Invalid report");

  report = data;
  spec = study;
  rows = candidates;
  selected = rows.find(r => r.id === report.best) || rows[0];
  condition = cases.at(-1);
  showMeasures = !!report.measurements?.length;
  $("filter").value = "all";
  $("error").hidden = true;
  $("study").hidden = false;
  $("name").textContent = spec.name;
  $("driver").textContent = example ? "CalculiX 2.22   /   Analytical benchmark" : report.driver;
  const goal = spec.objective;
  $("goal").textContent = `${goal.direction === "min" ? "Minimise" : "Maximise"} mean ${label(goal.metric).toLowerCase()} across ${cases.length} ${cases.length === 1 ? "case" : "cases"}. Each case must meet all limits.`;
  $("cases").replaceChildren();
  for (const c of cases) {
    const button = element("button", label(c), $("cases"));
    button.title = JSON.stringify(spec.cases[c]);
    button.dataset.case = c;
    button.onclick = () => { condition = c; render(); };
  }
  $("metric").replaceChildren();
  for (const key of keys) $("metric").add(new Option(label(key) + unit(spec.metrics[key]), key));
  $("metric").value = keys.find(k => k !== goal.metric) || goal.metric;
  $("best").disabled = !report.best;
  const count = status => rows.filter(r => r.status === status).length;
  $("pass").textContent = count("feasible");
  $("miss").textContent = count("outside");
  $("failed").textContent = count("failed") ? count("failed") + " failed" : "";
  $("designs").textContent = "Candidates · " + rows.length;
  $("measures").textContent = "Measurements · " + (report.measurements?.length || 0);
  $("note").textContent = example
    ? "The analytical check tests a uniform load in an ideal material. No physical tests were performed."
    : "Best feasible means the best sampled candidate within the declared limits. Reports stay in your browser.";
  render();
}

function scale(values, from, to) {
  let lo = Math.min(...values), hi = Math.max(...values);
  const span = hi - lo || Math.abs(lo) || 1;
  lo -= span * .085;
  hi += span * .085;
  return {lo, hi, pos: x => from + (x - lo) / (hi - lo) * (to - from)};
}

function ticks({lo, hi}, count) {
  const raw = (hi - lo) / count, power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].find(n => n * power >= raw) * power;
  const result = [];
  for (let n = Math.ceil(lo / step); n <= Math.floor(hi / step) && result.length < 20; n++)
    result.push(n * step);
  return result;
}

function draw() {
  const svg = $("chart");
  svg.replaceChildren();
  if (!report) return;
  const width = svg.clientWidth, height = svg.clientHeight;
  const left = width < 500 ? 48 : 65, right = width - 12, bottom = height - 48, top = 14;
  function shape(tag, attrs, value = "", parent = svg) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k,v] of Object.entries(attrs)) node.setAttribute(k, v);
    node.textContent = value;
    parent.append(node);
    return node;
  }
  const text = (x,y,value,anchor="middle",cls="") =>
    shape("text",{x,y,"text-anchor":anchor,class:cls},value);
  const points = rows.filter(r => r.values);
  if (!points.length) return text(width/2,height/2,"No completed cases");
  const name = $("metric").value;
  const metric = spec.metrics[name];
  const yval = row => row.values[condition][name];
  const x = scale(points.map(r => r.score),left,right);
  const y = scale(points.map(yval),bottom,top);
  const line = (x1,y1,x2,y2,stroke) => shape("line",{x1,y1,x2,y2,stroke});
  for (const t of ticks(x,width < 500 ? 4 : 8)) {
    line(x.pos(t),top,x.pos(t),bottom,"#edf0ed");
    text(x.pos(t),bottom+19,fmt(t,5));
  }
  for (const t of ticks(y,6)) {
    line(left,y.pos(t),right,y.pos(t),"#e5e9e7");
    text(left-10,y.pos(t)+4,fmt(t,5),"end");
  }
  for (const k of ["min","max"]) {
    if (metric[k] == null) continue;
    const edge = Math.max(top,Math.min(bottom,y.pos(metric[k])));
    const start = k === "min" ? edge : top;
    shape("rect",{x:left,y:start,width:right-left,height:k === "min" ? bottom-edge : edge-top,fill:"#fb814716"});
    if (edge > top && edge < bottom) {
      line(left,edge,right,edge,"#d47950").setAttribute("stroke-dasharray","5 5");
      text(right-4,edge-7,k+" "+fmt(metric[k]),"end","limit");
    }
  }
  const key = spec.objective.metric;
  text((left+right)/2,height-3,"Mean "+label(key).toLowerCase()+unit(spec.metrics[key]));
  for (const row of points.sort((a,b) => (a === selected) - (b === selected))) {
    const active = row === selected, outside = row.status === "outside";
    const g = shape("g",{"data-id":row.id,transform:`translate(${x.pos(row.score)},${y.pos(yval(row))})`});
    shape("title",{},`${row.id} · ${fmt(yval(row))} ${metric.unit} · ${statuses[row.status]}`,g);
    shape("circle",{r:9,fill:"transparent"}, "",g);
    if (active) shape("circle",{r:10,fill:"white",stroke:"#e44910","stroke-width":1.5},"",g);
    shape("circle",{class:"dot",r:active ? 6 : 5,fill:active ? "#e44910" : outside ? "white" : "#007b73",
      stroke:active ? "#e44910" : outside ? "#929fa4" : "white","stroke-width":1.6},"",g);
    g.onclick = () => select(row);
  }
}

function detail() {
  const r = selected;
  $("candidate").textContent = r.id + (r === rows[0] ? "  /  Baseline" : "");
  $("status").textContent = report.best === r.id ? "Best feasible" : statuses[r.status];
  $("status").className = r.status === "feasible" ? "" : "warn";
  const box = $("detail");
  box.replaceChildren();
  const goal = spec.objective.metric;
  element("p", "Mean " + label(goal), box, "sub");
  const score = element("div", r.values ? fmt(r.score) : "—", box, "score");
  element("small", " " + spec.metrics[goal].unit, score);
  const diff = r.score - rows[0].score;
  const delta = rows[0].score ? fmt(100*diff/Math.abs(rows[0].score),4) + "%" : fmt(diff);
  const note = r.values ? (r === rows[0] ? "Starting design" : (diff > 0 ? "+" : "") + delta + " vs baseline")
                        : "See failure.txt in the candidate folder";
  element("p", note, box, "delta");
  const fields = element("div","",box,"fields");
  function field(key,value,rule) {
    const line = element("div","",fields,"line");
    element("span",label(key),line);
    const warn = value < rule.min || value > rule.max;
    element("strong",fmt(value,8) + " " + rule.unit,line,warn ? "warn" : "");
  }
  for (const [k,rule] of Object.entries(spec.variables)) field(k,r.parameters[k],rule);
  if (r.values) {
    for (const [k,rule] of Object.entries(spec.metrics)) {
      if (k !== goal || r.values[condition][k] !== r.score) field(k,r.values[condition][k],rule);
    }
    if (r.violations?.length) element("p","Outside limits · " + r.violations.join(", "),fields,"warn");
  }
  const inputs = Object.entries(spec.cases[condition]).map(([k,v])=> k.replaceAll("_"," ") + " = " + JSON.stringify(v));
  element("p",label(condition) + (inputs.length ? " · " + inputs.join(", ") : ""),fields,"delta");
}

function table() {
  $("designs").setAttribute("aria-pressed", !showMeasures);
  $("measures").setAttribute("aria-pressed", showMeasures);
  $("filter").hidden = showMeasures;
  const results = $("results");
  results.replaceChildren();
  if (showMeasures && !report.measurements?.length) {
    element("p","No measurements attached. Use the template command to record a bench or field test, then open the comparison report. Each test stays linked to its original prediction.",results);
    return;
  }
  const grid = element("table","",results);
  const header = grid.createTHead().insertRow(), body = grid.createTBody();
  const metrics = Object.entries(spec.metrics);
  const variables = Object.entries(spec.variables);
  const headers = showMeasures
    ? ["ID","Source","Trial","Case","Metric","Prediction","Observed","Uncertainty","Error"]
    : ["ID","All cases", ...[...variables,...metrics].map(([k,rule]) => label(k) + unit(rule))];
  for (const h of headers) element("th",h,header);
  for (const entry of showMeasures ? report.measurements : rows) {
    const r = showMeasures ? rows.find(r => r.id === entry.candidate) : entry;
    if (!r || (!showMeasures && $("filter").value !== "all" && r.status !== $("filter").value)) continue;
    const tr = body.insertRow();
    tr.dataset.id = r.id;
    tr.setAttribute("aria-current", r === selected);
    element("button",r.id,tr.insertCell());
    tr.onclick = () => select(r);
    const m = entry;
    const cells = showMeasures
      ? [m.source,m.trial,m.case,m.metric+" ("+m.unit+")",fmt(m.predicted),fmt(m.observed),
         m.uncertainty == null ? "—" : "±"+fmt(m.uncertainty),fmt(m.error)]
      : [statuses[r.status] + (r.id === report.best ? " · Best" : r === rows[0] ? " · Baseline" : ""),
         ...variables.map(([k])=>fmt(r.parameters[k],8)),
         ...metrics.map(([k])=>r.values ? fmt(r.values[condition][k],8) : "—")];
    cells.forEach(value => tr.insertCell().textContent = value);
    if (!showMeasures && r.status === "feasible") tr.cells[1].className = "ok";
  }
  if (!body.rows.length) element("p","No matching candidates.",results);
}

function select(row) {
  if (!row) return;
  selected = row;
  detail();
  draw();
  document.querySelectorAll("tr[data-id]").forEach(tr => tr.setAttribute("aria-current",tr.dataset.id === row.id));
}

function render() {
  for (const b of $("cases").children) b.setAttribute("aria-pressed", b.dataset.case === condition);
  detail();
  table();
  draw();
}

$("open").onclick = () => $("file").click();
$("file").onchange = async () => {
  const file = $("file").files[0];
  if (!file) return;
  try { loadReport(JSON.parse(await file.text())); }
  catch {
    $("error").textContent = "Could not read this file. Choose a study report or comparison JSON.";
    $("error").hidden = false;
  }
  $("file").value = "";
};
$("baseline").onclick = () => select(rows[0]);
$("best").onclick = () => select(rows.find(r => r.id === report.best));
$("metric").onchange = draw;
$("filter").onchange = table;
$("designs").onclick = () => { showMeasures = false; table(); };
$("measures").onclick = () => { showMeasures = true; table(); };
new ResizeObserver(draw).observe($("chart"));
fetch("patch-report.json").then(res => res.json()).then(data => {
  if (!report) loadReport(data,true);
}).catch(() => {
  if (report) return;
  $("error").textContent = "Start the local server to view the sample, or open a report from disk.";
  $("error").hidden = false;
});

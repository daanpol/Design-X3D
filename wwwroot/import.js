import { createViewer } from "./viewer.js";
import { draft, featureName, loftProfile, relations } from "./features.js";

const $ = id => document.getElementById(id);
const tabs = [...document.querySelectorAll("[data-view]")];
const label = key => featureName(key,report?.model);
const fmt = (n, precision=3) => Number(n.toFixed(precision)).toString();
const url = (id, name) => "/geometry/" + id + "/" + name;
let report, field, viewer, busy = false, mode, buffers = {}, savedFields = [];
const fieldNote = $("fieldNote").textContent;

function canVoxelise(data) {
  return !!data.model || (data.source.closed && data.source.components === 1 && data.source.volume_mm3 > 0);
}

function panelPitch(size) {
  // Match the padded bounding box budget used by geometry.field.
  for (let n=12;n<200;n++) {
    const pitch=n/20;
    if (size.reduce((cells,length)=>cells*(length/pitch+8),1)<=12000000) return pitch;
  }
  return 10;
}

function controls(working) {
  busy = working;
  $("loading").hidden = !working;
  for (const id of ["editor","sample","curved","choose","tol","generate","pitch","exportSc","refit"]) $(id).disabled = working;
  $("savedFields").disabled = working;
  for (const tab of tabs) {
    const view = tab.dataset.view;
    tab.disabled = working || !report || (view === "field" ? !canVoxelise(report) : view !== "source" && !report.model);
  }
  $("home").disabled = working || !report || mode === "profile";
}

async function task(message, action) {
  if (busy) return;
  $("feedback").textContent = "";
  $("conflict").textContent = "";
  $("loading").textContent = message;
  controls(true);
  try { await action(); }
  catch (err) { $("feedback").textContent = err.message; }
  finally { controls(false); }
}

async function post(path, body, type) {
  const response = await fetch(path, {method:"POST", body,
    headers:{"X-Design-Run":"1","Content-Type":type}});
  const json = await response.json().catch(() => null);
  if (response.status === 409 && json?.conflicts) {
    $("conflict").textContent = json.conflicts.map(c =>
      label(c.dimension) + " is locked at " + fmt(c.locked_mm) + " mm. Proposed " +
      fmt(c.proposed_mm) + " mm." + (c.protected_by?.length ?
      " Protected by " + c.protected_by.map(label).join(", ") + "." : "")).join(" ") + " No changes applied.";
    return;
  }
  if (!response.ok || !json) throw Error(typeof json === "string" ? json : "Geometry processing failed. Check the file and local tools.");
  if (json.status === "field") await openField(json);
  else if (json.status === "solidcraft") downloadSolidCraft(json);
  else await openReport(json);
}

async function importFile(file) {
  if (!file || !$("tol").reportValidity()) return;
  const format = file.name.split(".").pop().toLowerCase();
  if (!["step","stp","stl","ply"].includes(format) || !file.size || file.size > 128*1024*1024)
    throw Error("Choose a STEP, STP, STL or triangulated PLY up to 128 MiB.");
  await post("/geometry/inspect?format=" + format + "&tolerance=" + $("tol").valueAsNumber, file, "application/octet-stream");
}

async function sample(curved=false) {
  const file = await fetch(curved ? "loft.step" : "flange.step");
  if (!file.ok) throw Error("Demo file is unavailable.");
  await importFile(new File([await file.blob()], "example.step"));
  if (!curved && report) localStorage.setItem("dx3d-flange", report.id);
}

function edit(kind) {
  if (!$("edit").reportValidity()) return;
  const {changes,protectedKeys,pinsChanged} = draft();
  if (pinsChanged && kind !== "manual") {
    $("feedback").textContent = "Save your pin choices with Apply & lock before trying a proposal.";
    return;
  }
  if (!Object.keys(changes).length && !pinsChanged) {
    $("feedback").textContent = "Change a dimension or pin a feature to create a revision.";
    return;
  }
  task("Verifying a new CAD solid…", () =>
    post(url(report.id, "edit"), JSON.stringify({mode:kind,changes,protected:pinsChanged?protectedKeys:undefined}), "application/json"));
}

function focus(key) {
  for (const row of $("fields").children) row.classList.toggle("active", row.dataset.key === key);
  const group = report.model.patterns.find(p => p.id === key);
  for (const hole of $("profile").querySelectorAll("[data-key]"))
    hole.classList.toggle("active",hole.dataset.key === key || !!group?.members.includes(hole.dataset.key));
}

function drawProfile(model) {
  const svg = $("profile"), d = model.dimensions;
  const w = d.width || d.diameter, h = d.depth || d.diameter;
  const margin = Math.max(w,h)*.1;
  svg.setAttribute("viewBox", [-w/2-margin,-h/2-margin,w+2*margin,h+2*margin].join(" "));
  svg.replaceChildren();
  function add(tag, props) {
    const node = document.createElementNS(svg.namespaceURI,tag);
    for (const [k,v] of Object.entries(props)) node.setAttribute(k,v);
    svg.append(node);
    return node;
  }
  if (model.kind === "loft") return loftProfile(svg,add,report,key => $("edit").elements.namedItem(key).focus());
  const paint = {fill:"#b8d7ce",stroke:"#176d62","stroke-width":.3};
  if (d.width) add("rect",{x:-w/2,y:-h/2,width:w,height:h,...paint});
  else add("circle",{r:w/2,...paint});
  for (const group of model.patterns) {
    const circle = add("circle",{r:d[group.id]/2,class:"pitchCircle","data-key":group.id});
    circle.onclick = () => $("edit").elements.namedItem(group.id).focus();
  }
  for (const {id,xy_mm:[x,y]} of model.holes) {
    const r = d[id]/2;
    const node = add("circle",{cx:x,cy:-y,r,class:"bore","data-key":id,tabindex:0,role:"button",
      "aria-label":label(id) + " " + fmt(2*r) + " mm"});
    const choose = () => $("edit").elements.namedItem(id).focus();
    node.onclick = choose;
    node.onkeydown = e => { if (["Enter"," "].includes(e.key)) { e.preventDefault(); choose(); } };
    node.onpointerenter = node.onfocus = () => focus(id);
    add("text",{x,y:-y,"font-size":Math.min(margin*.48,r*.91)}).textContent = id.slice(-2);
  }
}

// Work on a private display copy. Both views use the same local datum and scale.
// CAD and all downloaded meshes stay in the original world coordinate system.
function inFrame(bytes, data) {
  const mesh = new DataView(bytes.slice(0)), m = data.model;
  const axes = m?.axes || [[1,0,0],[0,1,0],[0,0,1]];
  const base = m?.base_mm || data.center_mm;
  const z = m ? Math.max(data.measured.height,m.dimensions.height)/2 : 0;
  const loftSpan = rings => Math.max(...rings.map(r => {
    const delta = r.center.map((c,i) => c-base[i]);
    const [x,y,h] = axes.map(axis => axis.reduce((s,v,i) => s+v*delta[i],0));
    return 2*Math.hypot(Math.hypot(x,y)+r.radius,h-z);
  }));
  const span = m?.kind === "loft" ? Math.max(loftSpan(data.verification.rings),loftSpan(m.source_rings))
                 : m ? Math.max(...Object.values(m.dimensions),...Object.values(data.measured))
                 : Math.hypot(...data.size_mm);
  const factor = 80 / Math.max(span, .001);
  for (let t=96;t<mesh.byteLength;t+=50) for (let i=t;i<t+36;i+=12) {
    const x = mesh.getFloat32(i,true)-base[0], y = mesh.getFloat32(i+4,true)-base[1];
    const h = mesh.getFloat32(i+8,true)-base[2];
    for (let j=0;j<3;j++) {
      const row = axes[j];
      mesh.setFloat32(i+j*4, factor*(row[0]*x + row[1]*y + row[2]*h - (j===2 ? z : 0)),true);
    }
  }
  return mesh.buffer;
}

async function show(next, reset=false) {
  const flat = next === "profile";
  if (!flat) {
    if (!buffers[next]) {
      const res = await fetch(next === "source" ? url(report.root,"preview.stl")
        : next === "baseline" ? url(report.root,"recovered.stl")
        : next === "field" ? url(field.id,"field.stl") : url(report.id,"recovered.stl"));
      if (!res.ok) throw Error("The requested preview is unavailable.");
      buffers[next] = inFrame(await res.arrayBuffer(),report);
    }
    viewer ??= createViewer($("model"));
    viewer.display(buffers[next],{view:"Recovery",design:{height:20,loft:report.model?.kind === "loft"}});
    if (reset) viewer.reset("Recovery");
  }
  mode = next;
  const tunnelSource = next === "source" || next === "baseline";
  $("structure").hidden = flat || !(next==="field" || canVoxelise(report));
  $("structure").href = "structure.html?id="+(next==="field"?field.id:tunnelSource?report.root:report.id)+
    "&geometry="+(next==="field"?"field":next==="source"?"source":"cad");
  $("flow").hidden = $("tunnel").hidden = !canVoxelise(report) || flat || next==="field";
  $("tunnel").href = "tunnel.html?id="+(tunnelSource?report.root:report.id)+
    "&geometry="+(next==="source"?"source":"cad");
  $("flow").href = "flow/?geometry="+(tunnelSource?report.root:report.id)+(next==="source"?"":"&mesh=cad");
  $("tunnel").textContent = "Wind tunnel · "+(next==="source"?"Source":next==="baseline"?"Rebuilt R0":"Rebuilt R"+report.revision)+" ↗";
  $("profile").toggleAttribute("hidden", !flat);
  $("model").hidden = flat;
  for (const tab of tabs) tab.setAttribute("aria-pressed",tab.dataset.view === next);
  $("legend").textContent = flat ? "Profile · R" + report.revision
    : next === "baseline" ? "Rebuilt STEP · Unedited R0"
    : next === "cad" ? (report.revision ? "Edited STEP · R" + report.revision : "Rebuilt STEP · Unedited R0")
    : next === "field" ? "PicoGK · R" + report.revision + " · " + field.pitch_mm + " mm"
    : report.panel ? "Freeform STEP · R" + report.revision : "Original " + report.format.toUpperCase();
  $("hint").textContent = flat ? (report.model.kind === "loft" ? "Select a section line to edit its diameter" :
    "Select a bore to edit its diameter") : "Drag to orbit · Scroll to zoom";
}

async function openField(data, display=true) {
  if (data.status !== "field" || data.parent !== report.id || data.source_sha256 !== report.source_sha256)
    throw Error("Field belongs to a different revision.");
  delete buffers.field;
  field = data;
  if (!savedFields.some(f => f.id === field.id)) savedFields.unshift(field);
  $("savedFields").replaceChildren(...savedFields.map(f =>
    new Option(f.pitch_mm + " mm · " + f.id.slice(0,6), f.id)));
  $("savedFields").value = field.id;
  $("savedLabel").hidden = savedFields.length < 2;
  $("fieldTab").title = "Show the saved " + field.pitch_mm + " mm field for R" + report.revision;
  $("pitch").value = field.pitch_mm;
  $("fieldNote").textContent = "R" + report.revision + " at " + field.pitch_mm + " mm · " +
    fmt(field.volume_delta_pct,3) + "% volume change" + (field.peak_error_mm == null
      ? (field.reference === "source" ? " from source" : " from loft CAD") : " · " + fmt(field.peak_error_mm,4) + " mm peak sampled error");
  $("fieldFiles").replaceChildren();
  for (const file of ["field.vdb","field.stl","report.json"]) {
    const link = document.createElement("a");
    link.href = url(field.id,file);
    link.download = file;
    link.textContent = file + " ↓";
    $("fieldFiles").append(link);
  }
  if (display) await showField();
}

async function showField() {
  await show("field");
  history.replaceState(null,"","?id="+report.id+"&field="+field.id);
}

async function restoreFields(requested) {
  if (!canVoxelise(report)) return;
  const res = await fetch(url(report.id,"fields"), {cache:"no-store"});
  if (!res.ok) throw Error("Could not retrieve saved fields. You can still create a new one.");
  savedFields = (await res.json()).filter(f => f.parent === report.id && f.source_sha256 === report.source_sha256);
  const selected = savedFields.find(f => f.id === requested);
  if (selected || savedFields.length) await openField(selected || savedFields[0], !!selected);
  if (requested && !selected) throw Error("This field is unavailable for this revision. Select Voxels to open its own field.");
}

function requireSavedDimensions() {
  const {changes,pinsChanged} = draft();
  if (Object.keys(changes).length || pinsChanged)
    throw Error("Apply or revert the pending dimension or pin changes first.");
}

function downloadSolidCraft(data) {
  if (data.parent !== report.id) throw Error("Export belongs to another revision.");
  $("scFile").href = url(data.id,"model.sc");
  $("scReport").href = url(data.id,"report.json");
  $("exportSc").hidden = true;
  $("scLinks").hidden = false;
  $("scNote").textContent = "Verified R" + data.revision + " · " +
    (data.kind === "parametric" ? "Editable parameters. Locks stay in Design X3D."
      : "Imported solid. Original feature history unavailable.");
  $("scFile").click();
}

async function openReport(data) {
  if (!["ready","inspect"].includes(data.status)) throw Error("Choose a CAD revision.");
  if (data.model && !data.model.feature_ids)
    return post(url(data.id,"edit"), JSON.stringify({mode:"describe"}), "application/json");
  const reset = data.root !== report?.root;
  report = data;
  $("openPanel").hidden = !data.panel;
  if (data.panel) {
    $("openPanel").href = "cage.html?id="+data.id;
    $("openPanel").textContent = "Edit Freeform R"+data.panel.revision+" ↗";
  }
  buffers = {};
  const m = data.model, source = data.source;
  const loft = m?.kind === "loft";
  $("refit").hidden = !(data.version < 3 && !m && canVoxelise(data));
  const canImport = ["step","stp"].includes(data.format) && source.closed && source.components === 1;
  const edited = !!m && data.revision > 0;
  const revision = "R" + data.revision;
  $("baseline").hidden = !edited;
  $("cadTab").textContent = edited ? "Edited " + revision : "Rebuilt R0";
  $("revisionNote").hidden = !edited;
  $("volumeLabel").textContent = edited ? revision + " volume" : "CAD volume";
  $("exportSc").textContent = "Export SolidCraft .sc" + (edited ? " · " + revision : "");
  if (edited) {
    const changes = Object.entries(m.dimensions)
      .filter(([key,value]) => value !== data.measured[key])
      .map(([key,value]) => label(key) + " " + fmt(data.measured[key],6) + " → " + fmt(value,6) + " mm");
    $("changes").textContent = revision + " vs R0 · " + (changes.join(" · ") || "No dimension changes");
    $("openOriginal").href = "?id="+data.root;
  }
  $("scBox").hidden = !m && !canImport;
  $("exportSc").hidden = false;
  $("scLinks").hidden = true;
  $("scNote").textContent = loft ? "SolidCraft receives the saved loft as an imported body. FreeCAD retains editable sections."
    : m ? "Editable blank and holes. Locks stay in Design X3D."
    : "Preserve the STEP geometry as an imported body. Original feature history unavailable.";
  field = null;
  savedFields = [];
  $("savedLabel").hidden = true;
  $("savedFields").replaceChildren();
  $("voxel").hidden = !canVoxelise(data);
  $("fieldTab").title = canVoxelise(data) ? "Create a PicoGK field for " + revision : "Requires a single closed solid";
  $("fieldNote").textContent = m ? fieldNote : "Select Voxels to voxelise the closed source directly.";
  if (reset) $("pitch").value = data.panel ? panelPitch(data.size_mm) : $("pitch").defaultValue;
  $("fieldFiles").replaceChildren();
  $("tol").value = data.tolerance_mm;
  $("family").textContent = !m ? "Source geometry" : loft ? "Circular loft" : m.kind === "disc" ? "Circular blank" : "Plate";
  $("state").textContent = m || data.panel ? "Verified STEP · R" + data.revision : canImport ? "Original STEP" : "Inspect only";
  $("state").classList.toggle("review", !m && !data.panel);
  $("description").textContent = loft ? "3 editable sections · " + m.sections + " measured profiles"
    : m ? m.holes.length + " through-holes · " + m.sections +
      " sections · " + fmt(data.tolerance_mm) + " mm tolerance" : data.reason;
  const summary = source.surfaces ? Object.entries(source.surfaces).map(([k,v]) =>
    v+" × "+(k === "BSplineSurface" ? "B-spline surface" : k)).join(" · ")
    : (source.closed ? "Closed" : "Open") + " mesh · " + source.components + " component(s)";
  $("inventory").textContent = loft ? (source.surfaces ? "B-spline" : "Mesh fit") + " · Middle at half height" : m ? (source.surfaces ? "Analytical STEP dimensions" : "Estimated from mesh sections")
    : summary + "\n" + data.size_mm.map(n=>fmt(n,2)).join(" × ") + " mm";
  $("editor").hidden = !m;
  $("fields").replaceChildren();
  $("count").textContent = data.triangles.toLocaleString("en-US");
  $("fitLabel").textContent = !m && source.surfaces ? "STEP faces" : "Initial fit error";
  $("fitError").textContent = m ? (m.peak_error_mm < .0001 ? "<0.0001" : fmt(m.peak_error_mm,4)) + " mm"
    : source.surfaces ? Object.values(source.surfaces).reduce((a,b) => a+b,0) : "—";
  const volume = m ? data.verification.step_volume_mm3 : canImport ? source.volume_mm3 : null;
  $("delta").textContent = volume ? fmt(volume/1000,3) + " cm³" : "—";
  $("audit").textContent = "Source fit · SHA-256 " + data.source_sha256.slice(0,12);
  if (m) {
    drawProfile(m);
    const keys = Object.keys(m.dimensions).sort((a,b) => Number(a.startsWith("hole_"))-Number(b.startsWith("hole_")));
    for (const key of keys) {
      const value = m.dimensions[key];
      const row = document.createElement("div");
      row.className = "row" + (data.locked.includes(key) ? " locked" : "");
      row.dataset.key = key;
      const title = document.createElement("label"), fit = document.createElement("small");
      title.textContent = label(key);
      title.htmlFor = "dim_"+key;
      title.title = m.feature_ids[key];
      fit.textContent = fmt(data.measured[key]);
      const input = document.createElement("input");
      Object.assign(input,{type:"number",required:true,id:title.htmlFor,name:key,defaultValue:fmt(value,6),
        min:/_[xy]$/.test(key)?"-100000":".01",max:"100000",step:"any"});
      input.setAttribute("aria-label",label(key) + " in millimetres");
      if (data.locked.includes(key)) input.title = "Locked against proposals";
      input.onfocus = () => focus(key);
      row.onpointerenter = () => focus(key);
      const pin = document.createElement("input");
      pin.type = "checkbox";
      pin.dataset.pin = key;
      pin.defaultChecked = data.protected.includes(key);
      pin.setAttribute("aria-label","Pin "+label(key));
      pin.title = "Protect " + label(key) + " from proposed changes";
      row.append(title,fit,input,pin);
      $("fields").append(row);
    }
    relations(m,focus);
  }
  $("files").replaceChildren();
  const links = m ? {"recovered.FCStd":"FreeCAD","recovered.step":"STEP","recovered.stl":"STL"} : {"preview.stl":"Mesh"};
  if (data.panel) links["source.step"]="Panel STEP";
  links["report.json"]="Report";
  for (const [file,text] of Object.entries(links)) {
    const link = document.createElement("a");
    link.href = url(data.id,file);
    link.download = file.replace("recovered.", "recovered-"+revision+".");
    link.textContent = text + (edited && file === "recovered.step" ? " "+revision : "") + " ↓";
    $("files").append(link);
  }
  $("parent").hidden = !data.parent;
  $("parent").href = "?id="+data.parent;
  history.replaceState(null,"","?id="+data.id);
  await show(m ? "cad" : "source",reset);
}

$("edit").onsubmit = e => { e.preventDefault(); edit("manual"); };
$("proposal").onclick = () => edit("propose");
$("refit").onclick = () => task("Checking loft sections…",() =>
  post(url(report.id,"edit"),JSON.stringify({mode:"refit"}),"application/json"));
$("exportSc").onclick = () => task("Building and verifying SolidCraft geometry…",() => {
  requireSavedDimensions();
  return post(url(report.id,"edit"), JSON.stringify({mode:"solidcraft"}), "application/json");
});
$("scFile").onclick = e => {
  try { requireSavedDimensions(); }
  catch (err) { e.preventDefault(); $("feedback").textContent = err.message; }
};
function generateField() {
  if (!$("pitch").reportValidity()) return;
  const pitch = $("pitch").valueAsNumber;
  task("Creating a PicoGK field…",() => {
    requireSavedDimensions();
    const existing = savedFields.find(f => f.pitch_mm === pitch);
    if (existing) return openField(existing);
    return post(url(report.id,"edit"), JSON.stringify({mode:"field",pitch}), "application/json");
  });
}
$("generate").onclick = () => {
  generateField();
  $("viewport").scrollIntoView({block:"center"});
};
$("savedFields").onchange = () => task("Loading the saved field…",() =>
  openField(savedFields.find(f => f.id === $("savedFields").value)));
$("choose").onclick = () => $("file").click();
$("sample").onclick = () => task("Fitting the demo flange…",sample);
$("curved").onclick = () => task("Opening the B-spline loft…",() => sample(true));
$("file").onchange = e => {
  const file = e.target.files[0];
  e.target.value = "";
  task("Inspecting geometry…",() => importFile(file));
};
$("home").onclick = () => viewer?.reset();
for (const tab of tabs) tab.onclick = () => {
  if (tab.dataset.view === "field" && !field) return generateField();
  task("Loading representation…",() => tab.dataset.view === "field" ? showField() : show(tab.dataset.view));
};
window.ondragover = e => { e.preventDefault(); $("viewport").classList.add("over"); };
window.ondragleave = () => $("viewport").classList.remove("over");
window.ondrop = e => {
  e.preventDefault();
  $("viewport").classList.remove("over");
  task("Inspecting geometry…",() => importFile(e.dataTransfer.files[0]));
};

task("Opening geometry…",async () => {
  const params = new URLSearchParams(location.search);
  const query = params.get("id"), fieldId = params.get("field");
  if (!query && params.get("example") === "curved") return sample(true);
  const id = query || localStorage.getItem("dx3d-flange");
  if (id && /^[a-f0-9]{32}$/.test(id)) {
    const res = await fetch(url(id,"report.json"));
    if (res.ok) {
      await openReport(await res.json());
      await restoreFields(query && fieldId);
      if (!fieldId && params.get("view")==="source") await show("source");
      return;
    }
  }
  if (query) throw Error("This revision is unavailable locally. Import a file or open the demo flange.");
  await sample();
});

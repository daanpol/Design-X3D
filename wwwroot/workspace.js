import {createViewer} from "./viewer.js";

const $ = id => document.getElementById(id);
const value = id => Number($(id).value);
const modes = ["manual", "assist", "auto"];
const mm = x => Number(x.toFixed(5)) + " mm";
const um = x => Number((1000*x).toFixed(4)) + " µm";
let report, base, viewer, mesh, revision = 0;

function controls() {
  const i = value("autonomy");
  $("mode").textContent = ["Manual","Suggest","Automatic"][i];
  $("autonomy").setAttribute("aria-valuetext",$("mode").textContent);
  $("action").textContent = [
    "Build and test your current 40 mm design without adjusting any dimensions.",
    "Search for a diameter and show the proposal before building new geometry.",
    "Optimise the outside diameter and test a new revision. Locked features stay fixed."
  ][i];
  $("run").textContent = ["Check my design →","Find a candidate →","Run pipeline →"][i];
}

function message(text,alert=false) {
  $("feedback").textContent = text;
  $("feedback").classList.toggle("alert",alert);
}

function showPair() {
  $("image").hidden = false;
  $("model").hidden = true;
  $("pair").setAttribute("aria-pressed",true);
  $("orbit").setAttribute("aria-pressed",false);
  const a = document.createElement("span"), b = document.createElement("span");
  a.textContent = "Source Ø" + mm(report.spec.dimensions_mm.OD);
  b.textContent = "Revision Ø" + mm(report.search.selected_mm.OD);
  $("caption").replaceChildren(a,b);
}

async function orbit() {
  if (!report || !$("model").hidden) return;
  const job = revision;
  try {
    if (!mesh) {
      const response = await fetch(base+"model.stl");
      if (!response.ok) throw Error("The STL is unavailable.");
      const buffer = await response.arrayBuffer();
      if (job!==revision) return;
      mesh = buffer;
    }
    $("model").hidden = false;
    $("image").hidden = true;
    viewer ??= createViewer($("model"));
    const {OD,H} = report.search.selected_mm;
    viewer.display(mesh,{view:"Gauge",design:{height:H,inlet:OD,outlets:1,spread:0,wall:0}});
    viewer.reset("Gauge");
    $("caption").textContent = "Drag to rotate. Scroll to zoom. Double-click to reset.";
    $("pair").setAttribute("aria-pressed",false);
    $("orbit").setAttribute("aria-pressed",true);
  } catch(e) { showPair(); message(e.message,true); }
}

function show(data,path,id) {
  report = data;
  base = path;
  mesh = null;
  revision++;
  const {spec,search,geometry,fem} = data;
  const fine = geometry.at(-1), refined = fem.at(-1);
  const pass = report.status==="passed";
  $("state").textContent = (id ? "Revision" : "Example") + (pass ? " · Checks passed" : " · Review required");
  $("state").classList.toggle("review",!pass);
  $("image").src = base+"preview.png";
  showPair();
  $("delta").textContent = (data.reduction_pct>0?"−":data.reduction_pct<0?"+":"") +
    Math.abs(data.reduction_pct).toFixed(1)+"%";
  $("mass").textContent = data.mass_g.toFixed(2)+" g";
  $("disp").textContent = um(refined.displacement_mm);
  $("origin").textContent = (id ? id.slice(0,8) : "Reference run") + " / " + spec.machine + " / " + spec.case.load_N + " N";
  $("screen").textContent = `${search.feasible.toLocaleString("en")} of ${search.samples.toLocaleString("en")} diameters met the screening criteria on ${search.backend.toUpperCase()}. The axial model predicted ${um(search.prediction_mm)}.`;
  $("fit").textContent = `PicoGK sampled the design at ${geometry[0].pitch_mm} and ${fine.pitch_mm} mm. The largest dimension error after fitting the finer mesh was ${um(Math.max(...Object.values(fine.absolute_error_mm)))}.`;
  $("solver").textContent = `CalculiX used ${refined.tetrahedra.toLocaleString("en")} tetrahedra. Mesh refinement changed displacement by ${data.mesh_change_pct.toFixed(2)}%. The limit was ${um(spec.case.max_displacement_mm)}.`;
  const table = $("comparison");
  table.replaceChildren();
  for (const [k,name] of Object.entries({OD:"Outside diameter",Bore:"Bore",H:"Height",Rim:"Fillet radius"})) {
    const row = table.insertRow();
    const values = [name+(spec.locked.includes(k)?" · locked":""),mm(spec.dimensions_mm[k]),mm(search.selected_mm[k]),
                    mm(fine.estimated_mm[k]),um(fine.absolute_error_mm[k])];
    for (const text of values) row.insertCell().textContent = text;
  }
  $("downloads").replaceChildren();
  const links = {"model.sc":"Editable CAD","model.step":"STEP","model.stl":"STL","measured.sc":"Mesh fit · CAD",
    "source.sc":"Source CAD","report.json":"Report"};
  if (id) Object.assign(links,{"fine.vdb":"OpenVDB","fine.stl":"Voxel mesh","design.blend":"Blender scene"});
  for (const [file,name] of Object.entries(links)) {
    if (file!=="report.json" && !data.files[file]) continue;
    const link = document.createElement("a");
    link.download = file;
    link.href = base+file;
    link.textContent = name+" ↓";
    $("downloads").append(link);
  }
  $("result").hidden = false;
  if (!pass) message("Check the report for "+Object.keys(data.checks).filter(k=>!data.checks[k]).join(", "),true);
}

$("settings").oninput = () => { controls(); message("Settings changed. The displayed result is from the previous run."); };
$("settings").onsubmit = async event => {
  event.preventDefault();
  const body = {autonomy:modes[value("autonomy")],machine:$("machine").value,load:value("load"),
                bore:value("bore"),rim:value("rim"),lockOuter:$("lock").checked};
  $("fields").disabled = true;
  const start = performance.now();
  function progress() {
    const seconds = Math.round((performance.now()-start)/1000);
    message((body.autonomy==="assist"?"Searching candidate dimensions":"Running local pipeline")+" · "+seconds+" s");
  }
  progress();
  const tick = setInterval(progress,500);
  try {
    const response = await fetch("/runs",{method:"POST",headers:{"Content-Type":"application/json","X-Design-Run":"1"},body:JSON.stringify(body)});
    const result = await response.json();
    if (!response.ok) throw Error(result.detail || (typeof result==="string"?result:"Could not start the run."));
    const {report:data,id} = result, search = data.search;
    if (data.status==="conflict") {
      message(`The 40 mm lock conflicts with the screening target. The proposed diameter is ${mm(search.conflicts_mm.OD)}. No geometry changed.`,true);
    } else if (data.status==="infeasible") {
      message("No diameter meets the screening criteria. No geometry changed.",true);
    } else if (data.status==="proposal") {
      message(`The suggested diameter is ${mm(search.proposed_mm.OD)}. The previous model is still displayed. Use Automatic to build and test this selection.`);
    } else {
      history.replaceState(null,"","?run="+id);
      message("Saved a separate revision in "+Math.round((performance.now()-start)/1000)+" s.");
      show(data,"/runs/"+id+"/",id);
    }
  } catch(e) { message(e.message,true); }
  finally {clearInterval(tick); $("fields").disabled = false;}
};
$("pair").onclick = showPair;
$("orbit").onclick = orbit;
controls();
const key = new URLSearchParams(location.search).get("run");
const id = /^[a-f0-9]{32}$/.test(key) ? key : null;
const path = id ? "/runs/"+id+"/" : "sample/";
$("fields").disabled = true;
try {
  const res = await fetch(path+"report.json");
  if (!res.ok) throw Error("Revision missing. Reset the example to continue.");
  const data = await res.json();
  $("autonomy").value = modes.indexOf(data.spec.autonomy);
  $("machine").value = data.spec.machine;
  $("load").value = data.spec.case.load_N;
  $("bore").value = data.spec.dimensions_mm.Bore;
  $("rim").value = data.spec.dimensions_mm.Rim;
  $("lock").checked = data.spec.locked.includes("OD");
  controls();
  show(data,path,id);
} catch(e) { $("state").textContent = "No saved result"; message(e.message,true); }
finally { $("fields").disabled=false; }

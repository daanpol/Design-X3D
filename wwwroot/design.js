import {createViewer} from "./viewer.js";
const $ = id => document.getElementById(id);
const value = id => Number($(id).value);
let viewer, solver, frames, problem, timer, replay, mesh, busy = false, revision = 0;
let mode = "gyroid", want3D = true, dirty = false;
let alternatives = [];

function control(group, id, name, min, max, step, start, unit) {
  const box = document.createElement("label");
  box.className = "control";
  box.innerHTML = `<span class="line"><span>${name}</span><output for="${id}"></output></span>
    <input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${start}">`;
  $(group).append(box);
  const input = $(id);
  input.update = () => box.querySelector("output").value = input.value + unit;
  input.update();
  input.oninput = () => {
    if (value("thin")>value("thick")) {
      const other = $(id==="thin" ? "thick" : "thin");
      other.value = input.value;
      other.update();
    }
    input.update();
    if (group==="structure") schedule();
    else rebuild();
  };
}
control("structure","load","Downward load position",10,90,5,50,"%");
control("structure","fraction","Material budget",25,70,1,44,"%");
control("structure","radius","Filter radius",1.5,4,.25,2.25," cells");
control("structure","hole","Central opening",0,20,4,0," mm");
control("geometry","depth","Depth",6,18,1,12," mm");
control("geometry","cell","Cell size",6,16,1,9," mm");
control("geometry","thin","Minimum wall",.7,1.6,.1,.8," mm");
control("geometry","thick","Maximum wall",.8,2,.1,1.7," mm");

function density(frame, canvas = $("density")) {
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0,0,1152,672);
  ctx.save();
  ctx.translate(96,576);
  ctx.scale(20,-20);
  ctx.fillStyle = "#fff";
  ctx.fillRect(0,0,48,24);
  ctx.fillStyle = "#183a3e";
  frame.rho.forEach((v,i) => {
    ctx.globalAlpha = v;
    ctx.fillRect(i%48, Math.floor(i/48),1,1);
  });
  ctx.globalAlpha = 1;
  ctx.lineWidth = .08;
  ctx.strokeStyle = "#9ca9a8";
  ctx.strokeRect(0,0,48,24);
  ctx.fillStyle = "#008779";
  if (problem.support==="edge") ctx.fillRect(-.65,0,.65,24);
  else for (const x of [0,48]) {
    ctx.beginPath();
    ctx.moveTo(x,0);
    ctx.lineTo(x-1,-1.25);
    ctx.lineTo(x+1,-1.25);
    ctx.fill();
    if (x===48) ctx.fillRect(x-1,-1.65,2,.2);
  }
  const [x,y] = problem.point;
  ctx.fillStyle = "#fb571a";
  ctx.beginPath();
  ctx.moveTo(x,y);
  ctx.lineTo(x-.83,y+1.4);
  ctx.lineTo(x+.83,y+1.4);
  ctx.fill();
  ctx.fillRect(x-.22,y+1,.44,2.7);
  ctx.restore();
}

function show(three) {
  $("model").hidden = !three;
  $("density").hidden = three;
  $("fit").disabled = !three;
  $("three").setAttribute("aria-pressed", three);
  $("two").setAttribute("aria-pressed", !three);
  $("hint").textContent = three ? "Drag to rotate  ·  Scroll to zoom" :
    "Teal supports  ·  Orange load  ·  Darker cells retain more material";
}

function selectFrame(i) {
  const frame = frames[i];
  $("step").value = i;
  $("iteration").textContent = `Step ${i} / ${$("step").max}`;
  $("material").textContent = (100*frame.rho.reduce((a,b)=>a+b)/frame.rho.length).toFixed(1)+"%";
  $("compliance").textContent = frame.compliance.toFixed(2);
  density(frame);
}

function invalidate() {
  revision++;
  mesh = null;
  $("save").disabled = true;
  $("volume").textContent = "—";
  $("status").textContent = "";
  show(false);
}

function rebuild() {
  invalidate();
  if (dirty || replay) return;
  if (want3D) {
    $("status").textContent = "Building PicoGK geometry…";
    clearTimeout(timer);
    timer = setTimeout(generate,130);
  }
}

async function generate() {
  if (busy || dirty || !want3D || replay || mesh) return;
  busy = true;
  const job = revision;
  try {
    const body = {density:frames[value("step")].rho, mode, cell:value("cell"),
      minWall:value("thin"),maxWall:value("thick"),depth:value("depth")};
    const res = await fetch("/topology",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify(body)});
    if (res.status===400) throw Error(await res.json());
    if (!res.ok) throw Error(res.status===409 ? "Generator busy. Select 3D model to retry." :
      "Start the updated local server to build 3D models.");
    const buffer = await res.arrayBuffer();
    if (revision !== job) return;
    if (!viewer) {
      viewer = createViewer($("model"));
      viewer.reset("Layout");
    }
    show(want3D);
    viewer.display(buffer,{view:"Layout", design:{height:body.depth}});
    mesh = new Blob([buffer],{type:"model/stl"});
    $("volume").textContent = res.headers.get("X-Volume-Cm3") + " cm³";
    $("save").disabled = false;
    $("status").textContent = "";
  } catch (e) {
    if (revision === job) { show(false); $("status").textContent = e.message; }
  } finally {
    busy = false;
    if (revision !== job) generate();
  }
}

function stopReplay() {
  clearInterval(replay);
  replay = null;
  $("replay").textContent = "▷ Replay";
}

function schedule() {
  solver?.terminate();
  for (const worker of alternatives) worker.terminate();
  alternatives = [];
  $("variants").replaceChildren();
  clearTimeout(timer);
  stopReplay();
  dirty = true;
  invalidate();
  $("status").textContent = "Optimising layout…";
  $("replay").disabled = $("step").disabled = true;
  timer = setTimeout(start,115);
}

function start() {
  const support = $("support").value, t = value("load")/100;
  const point = support==="edge" ? [48,Math.round(t*24)] : [Math.round(t*48),24];
  problem = {support,point,fraction:value("fraction")/100,radius:value("radius"),hole:value("hole")/4};
  frames = [];
  $("step").max = 40;
  const worker = solver = new Worker("optimise.js");
  worker.onerror = () => { $("status").textContent = "Could not load optimiser. Start the local server."; };
  worker.onmessage = ({data}) => {
    if (worker !== solver) return;
    if (data.error) { $("status").textContent=data.error; return; }
    frames.push(data);
    if (data.done) {
      worker.terminate();
      compareLayouts();
    } else if (data.step%4===0) selectFrame(data.step);
  };
  worker.postMessage(problem);
}

// Solve actual neighbouring budgets. Each thumbnail retains its iteration history.
function compareLayouts() {
  const current = value("fraction");
  const budgets = [current, current>34 ? current-10 : current+10, current<61 ? current+10 : current-10];
  if (budgets[1]===budgets[2]) budgets[2] = current<35 ? current+20 : current-20;
  for (const budget of budgets.sort((a,b)=>a-b)) {
    const option = document.createElement("button");
    const canvas = document.createElement("canvas");
    canvas.width = 1152;
    canvas.height = 672;
    option.disabled = true;
    option.innerHTML = '<div class="line"><b></b><span>Solving…</span></div>';
    option.querySelector("b").textContent = budget+"% material";
    option.prepend(canvas);
    $("variants").append(option);
    const config = {...problem, fraction:budget/100};
    function available(history) {
      const last = history.at(-1);
      density(last,canvas);
      option.disabled = false;
      option.querySelector("span").textContent = last.compliance.toFixed(2)+" compliance";
      option.onclick = () => {
        stopReplay();
        for (const b of $("variants").children) b.setAttribute("aria-pressed",b===option);
        $("fraction").value = budget;
        $("fraction").update();
        problem = config;
        frames = history;
        dirty = false;
        $("step").max = last.step;
        $("replay").disabled = $("step").disabled = false;
        selectFrame(last.step);
        rebuild();
      };
    }
    if (budget===current) {
      available(frames);
      option.click();
    } else {
      const extra = new Worker("optimise.js");
      alternatives.push(extra);
      const history = [];
      extra.onmessage = ({data}) => {
        if (data.error) { option.querySelector("span").textContent=data.error; extra.terminate(); return; }
        history.push(data);
        if (data.done) { available(history); extra.terminate(); }
      };
      extra.postMessage(config);
    }
  }
}

function material(next) {
  mode = next;
  for (const key of ["gyroid","solid"]) $(key).setAttribute("aria-pressed",mode===key);
  for (const id of ["thin","thick","cell"]) $(id).parentElement.hidden = mode==="solid";
  $("description").textContent = mode==="solid" ? "Extrude the region above 50% density to the selected depth." :
    "Inspect the open faces to see the gyroid. Denser regions get thicker walls.";
  rebuild();
}

$("step").oninput = () => { stopReplay(); selectFrame(value("step")); rebuild(); };
$("replay").onclick = () => {
  if (replay) { stopReplay(); rebuild(); return; }
  invalidate();
  $("replay").textContent = "Ⅱ Pause";
  selectFrame(0);
  replay = setInterval(()=>{
    const next = value("step")+1;
    selectFrame(next);
    if (next === frames.length-1) { stopReplay(); rebuild(); }
  },110);
};
$("support").onchange = schedule;
$("solid").onclick = () => material("solid");
$("gyroid").onclick = () => material("gyroid");
$("two").onclick = () => { want3D = false; show(false); $("status").textContent=""; };
$("three").onclick = () => {
  stopReplay();
  want3D = true;
  if (mesh) show(true);
  else rebuild();
};
$("fit").onclick = () => viewer?.reset("Layout");
$("reset").onclick = () => {
  $("controls").reset();
  for (const input of $("controls").querySelectorAll("input")) input.update();
  viewer?.reset("Layout");
  want3D = true;
  schedule();
  material("gyroid");
};
$("save").onclick = () => {
  if (!mesh) return;
  const link = document.createElement("a");
  link.href = URL.createObjectURL(mesh);
  link.download = `layout-${mode}-step-${value("step")}.stl`;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000);
};
schedule();

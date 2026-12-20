// Dimensions and pinning are scoped to one saved design, regardless of tab.
const $ = id => document.getElementById(id);
const names = {height:"Thickness", width:"Width", depth:"Depth", diameter:"Outer Ø",
  lower_diameter:"Base Ø",middle_diameter:"Middle Ø",upper_diameter:"Top Ø",
  middle_x:"Middle X",middle_y:"Middle Y",upper_x:"Top X",upper_y:"Top Y"};

export function featureName(key, model) {
  if (key === "height" && model?.kind === "loft") return "Height";
  if (key.startsWith("pcd_")) return "Pitch Ø " + key.slice(-2);
  return names[key] || "Hole " + key.slice(-2) + " Ø";
}

export function draft() {
  const changes = {}, protectedKeys = [];
  let pinsChanged = false;
  for (const input of $("fields").querySelectorAll("input")) {
    if (input.type === "checkbox") {
      if (input.checked) protectedKeys.push(input.dataset.pin);
      if (input.checked !== input.defaultChecked) pinsChanged = true;
    } else if (input.value !== input.defaultValue) changes[input.name] = input.valueAsNumber;
  }
  return {changes, protectedKeys, pinsChanged};
}

export function relations(model, focus) {
  const panel = $("relations");
  panel.replaceChildren();
  $("pinNote").textContent = "Manual edits lock dimensions. " + (model.kind === "loft"
    ? "Pin a section Ø to protect its size and position from proposals."
    : "Pin a hole to protect its diameter and position from proposals.");
  for (const group of model.patterns) {
    const row = document.createElement("div"), text = document.createElement("button");
    const size = document.createElement("input"), caption = document.createElement("label");
    row.className = "pattern";
    text.type = "button";
    text.textContent = group.members.length + " holes · " + Number(group.step_deg.toFixed(2)) + "° spacing";
    text.title = "Inspect pitch circle and hole IDs in Profile";
    text.onclick = () => {
      focus(group.id);
      document.querySelector('[data-view="profile"]').click();
    };
    caption.textContent = "All Ø";
    size.type = "number";
    size.min = ".01";
    size.max = "100000";
    size.step = "any";
    size.setAttribute("aria-label", "Set diameter of all holes on " + featureName(group.id));
    const inputs = group.members.map(key => $("edit").elements.namedItem(key));
    function sync() {
      const first = inputs[0].value;
      size.value = "";
      size.placeholder = inputs.every(i => i.value === first) ? first : "Mixed";
    }
    inputs.forEach(input => input.addEventListener("input",sync));
    sync();
    size.oninput = () => {
      for (const input of inputs) input.value = size.value || input.defaultValue;
    };
    size.onfocus = () => focus(group.id);
    caption.append(size);
    row.append(text,caption);
    panel.append(row);
  }
}

// Orthographic views traced from the 17 measured sections of the reopened solid.
export function loftProfile(svg, add, report, choose) {
  const model = report.model;
  const rings = report.verification.rings;
  const coordinates = rings.map(r => model.axes.map(axis =>
    axis.reduce((sum,c,i) => sum+c*(r.center[i]-model.base_mm[i]),0)));
  const w = Math.max(...rings.map((r,i) => r.radius + Math.max(...coordinates[i].slice(0,2).map(Math.abs))));
  const height = model.dimensions.height;
  const pad = Math.max(2*w,height)*.13;
  svg.setAttribute("viewBox", [-w-pad,-height-2*pad,4*w+4*pad,height+3*pad].join(" "));
  const font = pad*.48;
  for (const k of [0,1]) {
    const x = k*(2*w+2*pad);
    const edge = (i,sign) => [x+coordinates[i][k]+rings[i].radius*sign,-coordinates[i][2]];
    const contour = rings.map((_,i) => edge(i,1)).concat(rings.map((_,i) => edge(i,-1)).reverse());
    add("polygon",{points:contour.join(" "),fill:"#b8d7ce",stroke:"#176d62","stroke-width":.28});
    add("text",{x,y:-height-pad,"font-size":font}).textContent = k===0 ? "X / Z" : "Y / Z";
    add("polyline",{points:coordinates.map(c => [x+c[k],-c[2]]).join(" "),fill:"none",
      stroke:"#176d62","stroke-width":.15,"stroke-dasharray":".65 .65"});
    for (const [j,key] of ["lower_diameter","middle_diameter","upper_diameter"].entries()) {
      const i = j*(rings.length-1)/2;
      const [x1,y] = edge(i,-1), [x2] = edge(i,1);
      const line = add("rect",{x:x1,y:y-font*.12,width:x2-x1,height:font*.24,rx:font*.12,
        class:"station","data-key":key,tabindex:0,role:"button",
        "aria-label":featureName(key)+" in "+(k===0?"X":"Y")+" view"});
      line.onclick = () => choose(key);
      line.onkeydown = e => { if (["Enter"," "].includes(e.key)) { e.preventDefault(); choose(key); } };
      add("text",{x:(x1+x2)/2,y:y+(j===2?1:-1)*font*.95,"font-size":font*.9})
        .textContent = "Ø "+Number((2*rings[i].radius).toFixed(3));
    }
  }
}

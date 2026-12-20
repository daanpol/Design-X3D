import { readStl } from "./mesh.js";
import { createPipeline } from "./pipeline.js";

export function createViewer(canvas) {
  const {gl, model, light, uniform, frame, resize} = createPipeline(canvas, draw);
  const positions = gl.createBuffer(), vectors = gl.createBuffer(), faces = gl.createBuffer();
  let yaw = 0, tilt = 0, magnification = 1, count = 0, view, design, queued;
  function draw() {
    if (!count || queued) return;
    queued = requestAnimationFrame(() => {
      queued = null;
      const { width, height } = canvas;
      const { height: h, inlet, spread, outlets, wall } = design;
      const r = spread + inlet / (2 * Math.sqrt(outlets)) + wall + 2;
      const layout = view === "Layout" || view === "Recovery";
      const scale = magnification * (view === "Recovery" ? Math.min(width, height) * .0106
        : layout ? Math.min(width * .86 / 104, height * .85 / 68)
        : Math.min(width * .78 / (2 * r), height * .74 / (h + .57 * r)));
      const c = Math.cos(yaw), s = Math.sin(yaw), a = Math.cos(tilt), b = Math.sin(tilt);
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.useProgram(model);
      gl.uniformMatrix3fv(uniform(model, "rotation"), false, [c, s*b, -s*a, -s, c*b, -c*a, 0, a, b]);
      gl.uniform2f(uniform(model, "scale"), 2 * scale / width, 2 * scale / height);
      gl.uniform3f(uniform(model, "center"), 0, 0, layout ? 0 : h/2);
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.disable(gl.DEPTH_TEST);
      gl.useProgram(light);
      gl.uniform1i(uniform(light, "normals"), 0);
      gl.uniform1i(uniform(light, "depths"), 1);
      gl.uniform1f(uniform(light, "pixelsPerMm"), scale);
      if (layout) gl.uniform3f(uniform(light, "foot"), 23, 45, .26);
      else gl.uniform3f(uniform(light, "foot"), h * a / 2, inlet / 2 + (view === "Gauge" ? 1 : 16), b);
      gl.uniform1i(uniform(light, "section"), view === "Section");
      gl.uniform1i(uniform(light, "passages"), view === "Passages");
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    });
  }

  function display(stl, job) {
    const mesh = readStl(stl,job.view==="Gauge" || job.view==="Recovery");
    ({ view, design } = job);
    for (const [slot, buffer, data] of [[0, positions, mesh.positions], [1, vectors, mesh.normals]]) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot, 3, gl.FLOAT, false, 0, 0);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, faces);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
    count = mesh.indices.length;
    draw();
  }

  function reset(mode = view) {
    yaw = mode === "Layout" || mode === "Recovery" ? -.18 : mode === "Section" ? -.15 : .24;
    tilt = mode === "Layout" ? 1.05 : mode === "Recovery" ? (design?.loft ? .38 : .88) : mode === "Section" ? .19 : .47;
    magnification = 1;
    draw();
  }
  function zoom(factor) {
    magnification = Math.max(.45, Math.min(4, magnification * factor));
    draw();
  }
  function orbit(dx, dy) {
    yaw += dx;
    tilt = Math.min(Math.PI / 2, Math.max(-Math.PI / 2, tilt + dy));
    draw();
  }
  const pointers = new Map();
  canvas.onpointerdown = e => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, e);
  };
  canvas.onlostpointercapture = e => pointers.delete(e.pointerId);
  canvas.onpointermove = e => {
    const last = pointers.get(e.pointerId);
    if (!last) return;
    pointers.set(e.pointerId, e);
    if (pointers.size === 1) orbit((e.clientX-last.clientX)*.009, (e.clientY-last.clientY)*.009);
    if (pointers.size === 2) {
      const other = [...pointers.values()].find(p => p !== e);
      const distance = p => Math.max(1, Math.hypot(p.clientX-other.clientX, p.clientY-other.clientY));
      zoom(distance(e)/distance(last));
    }
  };
  canvas.addEventListener("wheel", e => {
    e.preventDefault();
    zoom(Math.exp(-e.deltaY * .001));
  }, { passive: false });
  canvas.ondblclick = () => reset();
  canvas.onkeydown = e => {
    const keys = {
      ArrowLeft: () => orbit(-.12, 0), ArrowRight: () => orbit(.12, 0),
      ArrowDown: () => orbit(0, .12), ArrowUp: () => orbit(0, -.12),
      "+": () => zoom(1.2), "-": () => zoom(1/1.2), Home: () => reset()
    };
    if (keys[e.key]) { e.preventDefault(); keys[e.key](); }
  };
  new ResizeObserver(resize).observe(canvas);
  resize();
  return { display, reset, zoom };
}

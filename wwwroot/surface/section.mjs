import * as T from '../vendor/three/three.module.min.js';

// Intersect the original triangles independently. The trace intentionally
// stops at scan gaps, even where the model continues behind the opening.
function scanTrace(group, { positions: p, indices: ids }) {
  const geo = new T.BufferGeometry();
  const data = new Float32Array(ids.length * 2);
  const buffer = new T.BufferAttribute(data, 3).setUsage(T.DynamicDrawUsage);
  geo.setAttribute('position', buffer);
  const lines = new T.LineSegments(geo, new T.LineBasicMaterial({
    color: 0x31fff0, depthTest: false, depthWrite: false, transparent: true,
  }));
  lines.renderOrder = 2;
  lines.frustumCulled = false;
  group.add(lines);
  return (axis, coordinate, visible) => {
    lines.visible = visible;
    if (!visible) return;
    let used = 0;
    for (let i = 0; i < ids.length; i += 3) {
      let a = 3 * ids[i + 2];
      for (let k = 0; k < 3; k++) {
        const b = 3 * ids[i + k];
        const va = p[a + axis], vb = p[b + axis];
        if ((va > coordinate) !== (vb > coordinate)) {
          const t = (coordinate - va) / (vb - va);
          for (let j = 0; j < 3; j++) data[used++] = p[a+j] + t * (p[b+j] - p[a+j]);
        }
        a = b;
      }
    }
    geo.setDrawRange(0, used / 3);
    buffer.clearUpdateRanges();
    if (used) {
      buffer.addUpdateRange(0, used);
      buffer.needsUpdate = true;
    }
  };
}

// The closed STEP tessellation acts as a winding counter. Opposite faces
// cancel at a bore, so the hatch covers only the material on the plane.
export function sectionPlane(group, body, box, scan) {
  const plane = new T.Plane();
  for (const child of group.children) child.material.clippingPlanes = [plane];
  for (const [side, op] of [[T.BackSide,T.IncrementWrapStencilOp],[T.FrontSide,T.DecrementWrapStencilOp]]) {
    const mask = new T.Mesh(body.geometry, new T.MeshBasicMaterial({
      side, clippingPlanes: [plane], colorWrite: false, depthWrite: false, depthTest: false,
      stencilWrite: true, stencilFunc: T.AlwaysStencilFunc,
      stencilFail: op, stencilZFail: op, stencilZPass: op,
    }));
    mask.renderOrder = -2;
    group.add(mask);
  }
  const cap = new T.Mesh(new T.PlaneGeometry(2 * box.span,2 * box.span), new T.ShaderMaterial({
    side: T.DoubleSide, stencilWrite: true, stencilFunc: T.NotEqualStencilFunc, stencilRef: 0,
    vertexShader: `
      varying vec2 hatch;
      void main() {
        hatch = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0);
      }`,
    fragmentShader: `
      varying vec2 hatch;
      void main() {
        float t = (hatch.x + hatch.y) * 90.0;
        float width = fwidth(t);
        float line = 1.0 - smoothstep(.032, .032 + width, abs(fract(t) - .5));
        vec3 base = vec3(.99,.31,.078);
        gl_FragColor = vec4(mix(base, base*.45, line * (1.0 - smoothstep(.18,.48,width))), 1.);
        #include <colorspace_fragment>
      }`,
  }));
  cap.renderOrder = 1;
  group.add(cap);
  const trace = scanTrace(group, scan);
  return (axis, position, flipped, showTrace) => {
    trace(axis, position, showTrace);
    const sign = (axis === 2 ? -1 : 1) * (flipped ? -1 : 1);
    plane.normal.set(0,0,0).setComponent(axis,sign);
    cap.position.fromArray(box.center).setComponent(axis,position);
    cap.quaternion.setFromUnitVectors(new T.Vector3(0,0,1),plane.normal);
    plane.constant = -sign * (position * group.scale.x + group.position.getComponent(axis));
  };
}

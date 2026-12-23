import { profiles } from './cage.mjs';
// SI metres. +X downstream, +Y up, +Z span. The drawing and rasterizer share the same boundaries.
export const defaults = { angle: 9, flap: 29, span: 1.8, speed: 32, grid: 40, boards: true };
export const dimensions = (h) => [Math.round(3.6 * h), Math.round(1.8 * h), 3 * h];
export const origin = [-1.3, -0.9, -1.5];
export function sections({ angle, flap, span, boards }) {
  const half = span / 2;
  const bodies = [];
  function foil(x, y, c, deg, thick, camber, role) {
    const a = (deg * Math.PI) / 180,
      cs = Math.cos(a),
      sn = Math.sin(a);
    const poly = [];
    for (let i = 0; i < 192; i++) {
      const u = (1 - Math.cos((i * Math.PI) / 96)) / 2;
      const t =
        5 * thick * (0.2969 * Math.sqrt(u) - 0.126 * u - 0.3516 * u * u + 0.2843 * u ** 3 - 0.1036 * u ** 4);
      const v = -4 * camber * u * (1 - u) + (i < 96 ? t : -t);
      poly.push([x + c * (cs * u - sn * v), y + c * (sn * u + cs * v)]);
    }
    bodies.push({ poly, z: -half, w: span, role });
    return [x + c * cs, y + c * sn];
  }
  const [x, y] = foil(-0.405, -0.038, 0.585, angle, 0.144, 0.052, 'main');
  foil(x - 0.027, y + 0.07, 0.245, flap, 0.138, 0.047, 'flap');
  if (boards)
    for (const d of [-1, 1]) {
      const poly = [
        [-0.444, -0.067],
        [-0.44, -0.115],
        [-0.414, -0.142],
        [0.095, -0.142],
        [0.36, -0.078],
        [0.446, 0.042],
        [0.446, 0.352],
        [0.42, 0.373],
        [0.307, 0.373],
        [0.105, 0.241],
        [-0.329, 0.15],
        [-0.407, 0.113],
        [-0.444, 0.05],
      ];
      bodies.push({ poly, z: d < 0 ? -half - 0.025 : half, w: 0.025, role: 'plate', side: d });
    }
  return bodies;
}
export function lattice(cfg, custom) {
  const h = cfg.grid,
    [nx, ny, nz] = dimensions(h),
    [ox, oy, oz] = origin;
  const mask = new Uint32Array(nx * ny * nz);
  // Fill scanline spans in local XY, then extrude to the cell centres in Z.
  function fill(x, y, z0, z1) {
    // Round the parametric halves symmetrically, including half-cell ties.
    const edge = (z) =>
      custom ? Math.round((z - oz) * h) : nz / 2 + Math.sign(z) * Math.round(Math.abs(z) * h + 1e-8);
    let a = edge(z0),
      b = edge(z1);
    // Keep an endplate on each side on the draft grid.
    if (!custom && a === b) {
      if (z0 < 0) a--;
      else b++;
    }
    for (let k = a; k < b; k++) mask[x + nx * (y + ny * k)] = 1;
  }
  if (!custom) {
    for (const def of sections(cfg)) {
      const { z, w } = def;
      const varying = def.role !== 'plate' && cfg.shape?.some(Boolean);
      const count = varying ? Math.round(w * h) : 1;
      const polys = varying
        ? profiles(
            def,
            cfg.shape,
            Array.from({ length: count }, (_, i) => (i + 0.5) / count),
          )
        : [def.poly];
      for (const [row, poly] of polys.entries()) {
        for (let j = 0; j < ny; j++) {
          const y = oy + (j + 0.5) / h,
            cuts = [];
          for (let l = 0; l < poly.length; l++) {
            const [u, v] = poly[l],
              [s, t] = poly[(l + 1) % poly.length];
            if (v > y !== t > y) cuts.push(u + ((s - u) * (y - v)) / (t - v));
          }
          cuts.sort((x, y) => x - y);
          for (let l = 0; l < cuts.length; l += 2)
            for (let i = Math.round((cuts[l] - ox) * h); i < Math.round((cuts[l + 1] - ox) * h); i++)
              fill(i, j, z + (row * w) / count, z + ((row + 1) * w) / count);
        }
      }
    }
  } else {
    // One Z ray per X/Y location. Jitter off shared edges. Keep touching pairs of coincident shells.
    const lists = Array.from({ length: nx * ny }, () => []);
    let candidates = 0;
    for (let k = 0; k < custom.length; k += 9) {
      const x = custom[k],
        y = custom[k + 1],
        z = custom[k + 2];
      const u = custom[k + 3] - x,
        v = custom[k + 4] - y,
        s = custom[k + 6] - x,
        t = custom[k + 7] - y;
      const det = u * t - v * s;
      if (Math.abs(det) < 1e-14) continue;
      const xmax = Math.ceil((x + Math.max(0, u, s) - ox) * h),
        ymax = Math.ceil((y + Math.max(0, v, t) - oy) * h);
      const xmin = Math.floor((x + Math.min(0, u, s) - ox) * h),
        ymin = Math.floor((y + Math.min(0, v, t) - oy) * h);
      candidates += (xmax - xmin) * (ymax - ymin);
      if (candidates > 12000000) throw Error('Excessive overlapping triangles. Simplify the STL first.');
      for (let j = ymin; j < ymax; j++)
        for (let i = xmin; i < xmax; i++) {
          const a = (i + 0.5 + 1e-5) / h + ox - x,
            b = (j + 0.5 + 1.7e-5) / h + oy - y;
          const p = (a * t - b * s) / det,
            q = (b * u - a * v) / det;
          if (p >= 0 && q >= 0 && p + q <= 1)
            lists[i + j * nx].push(z + p * (custom[k + 5] - z) + q * (custom[k + 8] - z));
        }
    }
    for (let i = 0; i < lists.length; i++) {
      const a = lists[i].sort((a, b) => a - b);
      if (a.length % 2) throw Error('Open contour in STL. Repair the mesh or use a closed solid.');
      for (let j = 0; j < a.length; j += 2) fill(i % nx, Math.floor(i / nx), a[j], a[j + 1]);
    }
  }
  const occupied = mask.reduce((s, t) => s + t, 0);
  if (occupied < 20 || occupied > mask.length * 0.1)
    throw Error('Unsuitable solid volume. Check watertightness and scale.');
  return mask;
}
export function signature(cfg) {
  return [
    cfg.angle,
    cfg.flap,
    cfg.span,
    cfg.grid,
    +cfg.boards,
    ...(cfg.shape?.some(Boolean) ? cfg.shape : []),
  ].join('/');
}
export function importGeometry(bytes) {
  if (bytes.byteLength < 134) throw Error('Choose a binary STL in millimetres.');
  const d = new DataView(bytes),
    n = d.getUint32(80, true);
  if (!n || n > 500000 || bytes.byteLength !== 84 + n * 50)
    throw Error('Expected binary STL up to 500,000 triangles, in mm.');
  const tris = new Float32Array(9 * n),
    lo = [Infinity, Infinity, Infinity],
    hi = lo.map((v) => -v);
  for (let i = 0; i < n; i++)
    for (let j = 0; j < 9; j++) {
      const v = d.getFloat32(96 + 50 * i + j * 4, true) / 1000,
        k = j % 3;
      if (!Number.isFinite(v)) throw Error('Invalid STL coordinate.');
      lo[k] = Math.min(lo[k], v);
      hi[k] = Math.max(hi[k], v);
      tris[9 * i + j] = v;
    }
  // STL Z-up becomes tunnel Y-up. Fit to the preview domain without changing proportions.
  const scale = Math.min(1.65 / (hi[0] - lo[0]), 2.15 / (hi[1] - lo[1]), 1.2 / (hi[2] - lo[2]));
  if (!Number.isFinite(scale) || lo.some((v, i) => v === hi[i]))
    throw Error('Expected a solid STL with three nonzero dimensions.');
  for (let i = 0; i < tris.length; i += 3) {
    const [x, y, z] = lo.map((a, j) => (tris[i + j] - (a + hi[j]) / 2) * scale);
    tris[i] = x;
    tris[i + 1] = z;
    tris[i + 2] = -y;
  }
  return { tris, scale };
}

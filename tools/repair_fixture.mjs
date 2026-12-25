// A curved panel with four round ports and two missing scan regions.
// Coordinates are synthetic millimetres. Use the analytic height to check fits.
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { cross, plus, unit } from '../wwwroot/surface/geometry.mjs';

export const height = (x, y) =>
  24 - 0.00087 * x * x - 0.0026 * y * y + 0.00061 * x * y + 3.5 * Math.cos((x - 9) / 35) * Math.cos(y / 26);
export function binary(faces) {
  const buf = new ArrayBuffer(84 + 50 * faces.length),
    d = new DataView(buf);
  d.setUint32(80, faces.length, true);
  faces.forEach(([a, b, c], i) => {
    const normal = unit(cross(plus(b, a, -1), plus(c, a, -1)));
    [...normal, ...a, ...b, ...c].forEach((value, k) => d.setFloat32(84 + 50 * i + 4 * k, value, true));
  });
  return buf;
}
export function panel() {
  const ports = [
    [-33, -17],
    [-33, 17],
    [33, 17],
    [33, -17],
  ];
  function pt(i, j) {
    let x = i * 3,
      y = j * 3;
    // Pull the four corners into a curved outer footprint.
    if (Math.abs(i) > 38 && Math.abs(j) > 20) {
      const u = Math.abs(i) - 38,
        v = Math.abs(j) - 20,
        w = Math.max(u, v) / Math.hypot(u, v);
      x = Math.sign(i) * (38 + u * w) * 3;
      y = Math.sign(j) * (20 + v * w) * 3;
    }
    for (const [a, b] of ports) {
      const dx = i - a,
        dy = j - b;
      if (Math.max(Math.abs(dx), Math.abs(dy)) === 4) {
        x = 3 * a + (11.4 * dx) / Math.hypot(dx, dy);
        y = 3 * b + (11.4 * dy) / Math.hypot(dx, dy);
      }
    }
    return [x, y, height(x, y)];
  }
  const faces = [];
  for (let i = -46; i < 46; i++)
    for (let j = -28; j < 28; j++) {
      const u = i + 0.5,
        v = j + 0.5;
      if (ports.some(([a, b]) => Math.max(Math.abs(u - a), Math.abs(v - b)) < 4)) continue;
      if (
        ((u + 10) / 7) ** 2 + ((v + 6) / 5) ** 2 < 1 + 0.17 * Math.sin(u * 1.6 + v * 0.45) ||
        ((u - 18) / 4.5) ** 2 + ((v - 8) / 4) ** 2 < 1 + 0.21 * Math.sin(v + u * 0.7)
      )
        continue;
      const a = pt(i, j),
        b = pt(i + 1, j),
        c = pt(i + 1, j + 1),
        d = pt(i, j + 1);
      faces.push([a, b, c], [a, c, d]);
    }
  return binary(faces);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  writeFileSync('wwwroot/surface/examples/panel.stl', new Uint8Array(panel()));

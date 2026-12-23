// The same clamped subdivision evaluator used in the Design X3D cage editor.
// Two bicubic displacement patches, one per element. Y offsets in mm.
import { evaluate } from '../surface.mjs';
export const flat = [0, 0, 0, 0, 0, 0, 0, 0, 0];
export const stations = [0, 1 / 12, 1 / 4, 1 / 2, 3 / 4, 11 / 12, 1];
export function net(role, shape = flat) {
  const [bow, pitch, camber, trim, shoulder, twist, gap = 0, outer = 0, bend = 0] = shape;
  const points = [];
  for (let i = 0; i < 7; i++) {
    const k = Math.min(i, 6 - i);
    const a = [0, 0.58, 1, 1][k],
      b = [0, 0.55, 1, 0][k];
    const nose = bow * a + shoulder * b;
    const rise = pitch * a + twist * b;
    const hinge = nose + rise;
    for (let j = 0; j < 4; j++) {
      const u = j / 3;
      const mid = j === 1 || j === 2 ? (a * 4) / 3 : 0;
      const d =
        role === 'main'
          ? nose + u * rise + mid * camber
          : hinge + (gap + u * trim) * a + u * outer * b + mid * bend;
      points.push([u, d, stations[i]]);
    }
  }
  return { cols: 4, rows: 7, points };
}
export function profiles(def, shape, spans) {
  const us = def.poly.map((_, i) => (1 - Math.cos((i * Math.PI) / 96)) / 2);
  const { points } = evaluate(net(def.role, shape), us.length, spans.length, us, spans);
  return spans.map((t, r) => def.poly.map(([x, y], j) => [x, y + points[r * us.length + j][1] * 0.001]));
}
export function movement(shape) {
  return Math.max(...['main', 'flap'].flatMap((role) => net(role, shape).points.map((p) => Math.abs(p[1]))));
}

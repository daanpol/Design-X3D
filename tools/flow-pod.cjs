// Standalone binary STL fixture. X downstream, Z up, dimensions in mm.
const fs = require('node:fs');
const rings = [],
  triangles = [],
  N = 80;
const profile = [
  [0, 0],
  [6, 0.2],
  [25, 0.39],
  [53, 0.57],
  [94, 0.73],
  [150, 0.86],
  [228, 0.95],
  [340, 1],
  [440, 1],
  [545, 0.987],
  [650, 0.95],
  [740, 0.919],
  [758, 0.919],
  [772, 0.94],
  [878, 0.94],
  [892, 0.919],
  [932, 0.9],
  [1050, 0.877],
  [1170, 0.87],
  [1290, 0.86],
  [1410, 0.85],
  [1510, 0.832],
  [1575, 0.8],
  [1620, 0.74],
  [1641, 0.64],
  [1648, 0.53],
  [1650, 0.42],
];
const pow = (a) => Math.sign(a) * Math.abs(a) ** 0.81;
for (let i = 1; i < profile.length; i++) {
  const [l, u] = profile[i - 1],
    [r, v] = profile[i],
    steps = Math.ceil((r - l) / 23);
  for (let k = 1; k <= steps; k++) {
    const t = k / steps,
      x = l + t * (r - l),
      a = u + t * (v - u);
    rings.push(
      Array.from({ length: N }, (_, j) => {
        const q = (j * 2 * Math.PI) / N;
        return [x, 335 * a * pow(Math.cos(q)), 245 * a * pow(Math.sin(q))];
      }),
    );
  }
}
for (let j = 0; j < N; j++) {
  const k = (j + 1) % N;
  triangles.push([[0, 0, 0], rings[0][k], rings[0][j]]);
  for (let i = 1; i < rings.length; i++) {
    const a = rings[i - 1],
      b = rings[i];
    triangles.push([a[j], a[k], b[j]], [a[k], b[k], b[j]]);
  }
  triangles.push([[1650, 0, 0], rings.at(-1)[j], rings.at(-1)[k]]);
}
const bytes = Buffer.alloc(84 + 50 * triangles.length);
bytes.write('X3D  /  Survey pod  /  mm');
bytes.writeUInt32LE(triangles.length, 80);
for (const [i, t] of triangles.entries()) {
  const [a, b, c] = t;
  const [x, y, z] = b.map((v, k) => v - a[k]),
    [r, s, u] = c.map((v, k) => v - a[k]);
  const n = [y * u - z * s, z * r - x * u, x * s - y * r],
    m = Math.hypot(...n);
  [...n.map((v) => v / m), ...a, ...b, ...c].forEach((v, k) => bytes.writeFloatLE(v, 84 + 50 * i + 4 * k));
}
fs.mkdirSync('wwwroot/flow/pod', { recursive: true });
fs.writeFileSync('wwwroot/flow/pod/survey.stl', bytes);
console.log(triangles.length);

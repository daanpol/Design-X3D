// Independent annular shroud with an axial through-hole and a translated origin.
// Return a binary STL in mm. Exact vertex copies exercise seam welding.
module.exports = function ring() {
  const n = 48,
    m = 64,
    tri = [];
  const points = Array.from({ length: n }, (_, i) =>
    Array.from({ length: m }, (_, j) => {
      const u = (i * 2 * Math.PI) / n,
        v = (j * 2 * Math.PI) / m,
        r = 355 + 136 * Math.sin(u);
      return [150 + 345 * Math.cos(u), -90 + r * Math.cos(v), 200 + r * Math.sin(v)];
    }),
  );
  for (let i = 0; i < n; i++)
    for (let j = 0; j < m; j++) {
      const a = points[i],
        b = points[(i + 1) % n],
        k = (j + 1) % m;
      tri.push([a[j], b[j], b[k]], [b[k], a[k], a[j]]);
    }
  const data = Buffer.alloc(84 + 50 * tri.length);
  data.write('X3D annular shroud');
  data.writeUInt32LE(tri.length, 80);
  tri.forEach((face, i) => face.flat().forEach((v, j) => data.writeFloatLE(v, 96 + 50 * i + 4 * j)));
  return data;
};

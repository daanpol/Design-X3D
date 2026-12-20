// Read the binary STL written by PicoGK. Share identical vertices to smooth
// the display normals without changing the triangles or the exported mesh.
export function readStl(buffer, separateCaps = false) {
  const data = new DataView(buffer);
  const count = data.getUint32(80, true);
  if (!count || buffer.byteLength !== 84 + 50 * count) throw Error("Invalid binary STL");
  const positions = new Float32Array(count * 9);
  const normals = new Float32Array(positions.length);
  const indices = new Uint32Array(count * 3);
  const table = new Uint32Array(2 ** Math.ceil(Math.log2(3 * count)));
  const capTable = separateCaps ? new Uint32Array(table.length) : table;
  let used = 0;
  function vertex(offset, slots) {
    const x = data.getFloat32(offset, true);
    const y = data.getFloat32(offset + 4, true);
    const z = data.getFloat32(offset + 8, true);
    let hash = Math.imul(x * 10000, 73856093) ^ Math.imul(y * 10000, 19349663) ^ Math.imul(z * 10000, 83492791);
    let slot = hash & (table.length - 1);
    while (slots[slot]) {
      const k = slots[slot] - 1;
      if (positions[k] === x && positions[k + 1] === y && positions[k + 2] === z) return k;
      slot = (slot + 1) & (table.length - 1);
    }
    slots[slot] = used + 1;
    positions[used++] = x;
    positions[used++] = y;
    positions[used++] = z;
    return used - 3;
  }

  for (let i = 0, p = 96; i < count; i++, p += 50) {
    // Keep the gauge's flat ends sharp where they meet the cylindrical walls.
    const z0 = data.getFloat32(p+8,true);
    const slots = separateCaps && Math.abs(z0-data.getFloat32(p+20,true)) < .00001 &&
                  Math.abs(z0-data.getFloat32(p+32,true)) < .00001 ? capTable : table;
    const a = vertex(p,slots), b = vertex(p + 12,slots), c = vertex(p + 24,slots);
    const x = positions[b] - positions[a], y = positions[b + 1] - positions[a + 1], z = positions[b + 2] - positions[a + 2];
    const u = positions[c] - positions[a], v = positions[c + 1] - positions[a + 1], w = positions[c + 2] - positions[a + 2];
    const nx = y * w - z * v, ny = z * u - x * w, nz = x * v - y * u;
    indices[3 * i] = a / 3;
    indices[3 * i + 1] = b / 3;
    indices[3 * i + 2] = c / 3;
    for (const k of [a, b, c]) {
      normals[k] += nx;
      normals[k + 1] += ny;
      normals[k + 2] += nz;
    }
  }
  return { positions: positions.subarray(0, used), normals: normals.subarray(0, used), indices };
}

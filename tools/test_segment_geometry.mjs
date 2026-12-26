// Run with node --test tools/test_segment_geometry.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { inspect, point } from '../wwwroot/surface/geometry.mjs';
import { rawStudy } from '../wwwroot/surface/repair.mjs';
import {
  topology,
  grow,
  paint,
  selection,
  anchor,
  pathBetween,
  exampleMarks,
  extract,
  plan,
  restore,
  compareEdges,
} from '../wwwroot/surface/segment.mjs';

const surface = (xyz, faces) =>
  topology(inspect({ positions: new Float32Array(xyz.flat()), indices: new Uint32Array(faces.flat()) }));
const flat = [
  [0, 0, 0],
  [1, 0, 0],
  [0, 1, 0],
  [1, 1, 0],
  [1, 1, 1],
  [1, 0, 1],
];
const triangles = [
  [0, 1, 2],
  [2, 1, 3],
  [3, 1, 4],
  [4, 1, 5],
];
const folded = surface(flat, triangles);
const clear = folded.barriers([]);

test('growth respects dihedrals, painted owners and two-point paths', () => {
  const seeds = Uint8Array.of(1, 0, 0, 0);
  assert.deepEqual([...grow(folded, clear, 20, seeds)], [1, 1, 0, 0]);
  assert.deepEqual([...grow(folded, clear, 90, seeds)], [1, 1, 1, 1]);
  const path = pathBetween(folded, 2, 1),
    mask = folded.barriers(path);
  assert.deepEqual([...grow(folded, mask, 20, seeds)], [1, 0, 0, 0]);
  paint(folded, mask, 20, seeds, 2, 1, [1, 1, 0], 5);
  assert.deepEqual([...seeds], [1, 2, 0, 0]);
  paint(folded, clear, 20, seeds, 2, 0, [0, 0, 0], 5);
  assert.equal(seeds[0], 1);
  assert.equal(anchor(folded, 0, [0.01, 0.01, 0], 0.1), 0);
  assert.throws(() => pathBetween(folded, 0, 5), /continuous interior/);
  const split = selection(folded, Uint8Array.of(1, 1, 0, 0), 1, mask);
  assert.match(split.problem, /inside/);
});

test('open edges, coincident corners, winding faults and triple edges stop the brush', () => {
  for (const [xyz, faces] of [
    [
      flat,
      [
        [0, 1, 2],
        [1, 2, 3],
      ],
    ],
    [
      flat,
      [
        [0, 1, 2],
        [1, 3, 4],
      ],
    ],
    [
      flat,
      [
        [0, 1, 2],
        [2, 1, 3],
        [1, 2, 4],
      ],
    ],
    [
      [...flat, [0, 0, 0.001], [1, 0, 0.001], [0, 1, 0.001]],
      [
        [0, 1, 2],
        [6, 7, 8],
      ],
    ],
  ]) {
    const g = surface(xyz, faces),
      seeds = new Uint8Array(g.count),
      mask = g.barriers([]);
    paint(g, mask, 90, seeds, 1, 0, [0, 0, 0], 1000);
    assert.equal(
      seeds.reduce((a, b) => a + b),
      1,
    );
    assert.equal(grow(g, mask, 90, seeds).filter(Boolean).length, 1);
    seeds.fill(1);
    assert.match(selection(g, seeds, 1, mask).problem, /islands/);
  }
});

const file = await readFile(new URL('../wwwroot/surface/examples/hood.stl', import.meta.url));
const hood = await rawStudy(file.buffer.slice(file.byteOffset, file.byteOffset + file.length), 'raw/hood');
const g = topology(hood.mesh),
  s = exampleMarks(g),
  mask = g.barriers(s.cuts);
const labels = grow(g, mask, s.angle, s.seeds);
test('saved plans reproduce labels and reject invalid runs, edges and changed meshes', async () => {
  const saved = await plan(g, s, hood.bytes);
  const next = await restore(g, saved, hood.bytes);
  assert.deepEqual(grow(g, g.barriers(next.cuts), next.angle, next.seeds), labels);
  await assert.rejects(restore(g, { ...saved, ranges: [[0, g.count + 1, 1]] }, hood.bytes));
  await assert.rejects(
    restore(
      g,
      {
        ...saved,
        ranges: [
          [0, 10, 2],
          [5, 11, 1],
        ],
      },
      hood.bytes,
    ),
  );
  await assert.rejects(restore(g, { ...saved, cuts: [-1] }, hood.bytes));
  await assert.rejects(restore(g, saved, hood.bytes.slice(1)));
});
test('a region keeps its triangles, the entire trim and the original interior locks', async () => {
  const r = selection(g, labels, 1, mask);
  assert.deepEqual([...r.counts], [1536, 16824, 16824, 108, 108]);
  assert.equal(r.rim.length, 1104);
  const locks = new Uint8Array(hood.meta.vertices),
    boundary = new Set(r.rim);
  const inside = hood.mesh.indices[3 * s.seeds.indexOf(1)];
  assert.ok(!boundary.has(inside));
  locks[inside] = 1;
  const { bytes, pins, vertices } = extract(g, labels, 1, hood, hood, locks, r.rim);
  assert.equal(pins.filter(Boolean).length, 553);
  assert.equal(pins[vertices.indexOf(inside)], 1);
  const selected = await rawStudy(bytes, 'patch');
  assert.equal(selected.meta.triangles, r.counts[1]);
  for (const [i, id] of vertices.entries()) {
    assert.deepEqual(point(selected.mesh.positions, i), point(g.mesh.positions, id));
    assert.equal(pins[i], +(boundary.has(id) || id === inside));
  }
});
test('the same triangles can compete for multiple marks without crossing the cut', () => {
  const marks = new Uint8Array(g.count);
  const i = s.seeds.indexOf(1),
    j = s.seeds.indexOf(2);
  marks[i] = 1;
  marks[j] = 2;
  assert.deepEqual(
    grow(g, mask, 22, marks),
    labels.map((k) => (k > 2 ? 0 : k)),
  );
  const shared = grow(g, g.barriers([]), 22, marks);
  assert.equal(shared[i], 1);
  assert.equal(shared[j], 2);
  assert.equal(shared.filter(Boolean).length, 33648);
  assert.notDeepEqual(shared, grow(g, mask, 22, marks));
});
test('paired rim comparison measures a known gap and ignores unrelated edges', () => {
  const sheet = (z) => ({
    cad: surface(
      [
        [0, 0, z],
        [1, 0, z],
        [0, 1, z],
      ],
      [[0, 1, 2]],
    ).mesh,
  });
  const prior = { model: sheet(0.04), rim: [0, 1] };
  assert.ok(Math.abs(compareEdges(folded, [1, 0], prior, sheet(0)).gap - 0.04) < 1e-6);
  assert.equal(compareEdges(folded, [0, 2], prior, sheet(0)), null);
});

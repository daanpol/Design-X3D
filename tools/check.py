"""Check exported mesh data from the repo root. Requires NumPy and SciPy."""
import argparse
import json
import struct
from pathlib import Path

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components


def check_stl(path):
    records = np.fromfile(path, offset=84, dtype=[("normal", "<3f4"), ("points", "<9f4"), ("attr", "<u2")])
    with path.open("rb") as stream:
        stream.seek(80)
        assert struct.unpack("<I", stream.read(4))[0] == len(records) > 0
    points = records["points"].copy().reshape((-1, 3))
    assert np.isfinite(points).all()
    points[points == 0] = 0  # Canonicalize signed zero before exact welding.
    unique, indices = np.unique(points.view("V12").ravel(), return_inverse=True)
    a, b, c = points.reshape((-1, 3, 3)).transpose(1, 0, 2).astype(float)
    normals = np.cross(b - a, c - a)
    assert np.all(np.linalg.norm(normals, axis=1) > 0), "Zero-area triangle"
    cc = (a * normals).sum() / 6000
    assert cc > 0, "Inverted or empty mesh"
    # A consistently oriented, closed surface contains each directed edge
    # once, and contains its reverse exactly once as well.
    starts = indices.ravel()
    ends = indices.reshape(-1, 3)[:, [1, 2, 0]].ravel()
    size = len(unique)
    graph = coo_matrix((np.ones(len(starts), dtype=np.int32), (starts, ends)),
                       shape=(size, size)).tocsr()
    assert graph.nnz == len(starts), "Repeated directed edge"
    assert (graph != graph.T).nnz == 0, "Unpaired edge"
    assert connected_components(graph, directed=False, return_labels=False) == 1, "Disconnected pieces"
    print(f"{path}: {len(records):,} triangles, one closed surface, {cc:.2f} cm³")


HX_PIECES = dict(body=1, rotor=1, hardware=12, core=1, covers=2, bridges=4, warm=3, cool=3)


def check_exchanger_layer(name, xyz, indices):
    """Match the actual connected surfaces at the eight valve-seat locations."""
    starts = indices.reshape(-1, 3)
    ends = starts[:, [1, 2, 0]]
    graph = coo_matrix((np.ones(indices.size, dtype=np.int8), (indices, ends.ravel())),
                       shape=(len(xyz), len(xyz))).tocsr()
    assert graph.nnz == indices.size and (graph != graph.T).nnz == 0, name
    count, labels = connected_components(graph, directed=False)
    assert count == HX_PIECES[name], (name, count)
    if name not in ("warm", "cool", "bridges"):
        return

    inner, outer = 30 * np.sin(np.pi/8), 30 * np.cos(np.pi/8)
    rows = (outer, inner, -inner, -outer)
    # Sample the closed end faces. The display fills are inset 0.12 mm.
    seat = np.flatnonzero(np.abs(xyz[:, 2] - 37) < .25)
    def component(x, y):
        distances = np.linalg.norm(xyz[seat, :2] - [x-51, y], axis=1)
        i = distances.argmin()
        assert distances[i] < .6, (name, x, y)
        return labels[seat[i]]

    if name == "bridges":
        for quarter_turn in (False, True):
            joins = {}
            for row, y in enumerate(rows):
                dx = inner if abs(y) == outer else outer
                for side, x in enumerate((-dx, dx)):
                    label = component(y, -x) if quarter_turn else component(x, y)
                    joins.setdefault(label, []).append(2 * row + side)
            # Each row has a hose on the left and a core header on the right.
            expected = [[0, 6], [1, 7], [2, 4], [3, 5]] if quarter_turn else [[0, 1], [2, 3], [4, 5], [6, 7]]
            assert sorted(joins.values()) == expected, joins
    else:
        x, y = (inner, outer) if name == "warm" else (outer, inner)
        assert component(x, y) == component(x, -y), name
        assert len({component(-x, y), component(-x, -y), component(x, y)}) == 3, name


def check_grid(path):
    manifest = json.loads((path / "manifest.json").read_text())
    ids = {layer["id"] for layer in manifest["layers"]}
    exchanger = "rotor" in ids
    expected = set(HX_PIECES) if exchanger else {"spindle", "casing", "vanes", "liners", "tubes", "weave"}
    assert ids == expected and len(manifest["layers"]) == len(ids)
    total = 0
    for layer in manifest["layers"]:
        name = layer["id"]
        faces = size = 0
        chunks = layer.get("chunks", 1)
        for i in range(chunks):
            file = path / (f"{name}-{i}.bin" if chunks > 1 else f"{name}.bin")
            with file.open("rb") as stream:
                n, f = struct.unpack("<II", stream.read(8))
            length = file.stat().st_size
            assert length == 8 + n * 16 + f * 12 and f > 0 and n > 0, file
            vertices = np.memmap(file, dtype="<f4", mode="r", offset=8, shape=(n, 4))
            xyz = vertices[:, :3]  # The fourth word stores the packed normal.
            assert np.isfinite(xyz).all() and np.abs(xyz).max() < 166, file
            indices = np.memmap(file, dtype="<u4", mode="r", offset=8 + n * 16)
            assert indices.max() < n, file
            if exchanger:
                assert chunks == 1
                check_exchanger_layer(name, xyz, indices)
            size += length
            faces += f
        assert faces == layer["faces"] and size == layer["bytes"], name
        print(f"{path.name} mm · {name}: {faces:,} triangles in {chunks} file(s)")
        total += faces
    print(f"Total: {total:,} triangles")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("paths", type=Path, nargs="+", help="STLs or directories containing grid manifests")
    for item in parser.parse_args().paths:
        if item.is_dir():
            check_grid(item)
        else:
            check_stl(item)

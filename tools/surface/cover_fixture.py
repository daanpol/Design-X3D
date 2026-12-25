"""Synthetic inspection fixtures, with no labels or CAD in the STL."""

import itertools
from pathlib import Path

import numpy as np
from scipy.spatial import Delaunay


def cover(style="crown", pitch=2.5):
    """Press-formed bridge with two flanges, two walls and a freeform roof."""
    y = np.linspace(-75, 75, round(150 / pitch) + 1)
    faces = []

    def stitch(rings):
        for a, b in itertools.pairwise(rings):
            faces.extend(np.stack([a[:-1], b[:-1], b[1:]], axis=1))
            faces.extend(np.stack([a[:-1], b[1:], a[1:]], axis=1))

    def band(x, z):
        stitch([np.column_stack([np.full_like(y, u), y, np.full_like(y, w)]) for u, w in zip(x, z)])

    for sign in (-1, 1):
        # The holes stay polygonal in the STL. Only the reconstructor decides
        # whether each rim is circular enough to turn into a CAD circle.
        pts = [(sign * x, t) for x in (106, 153) for t in y]
        pts += [(sign * x, t) for t in (-75, 75) for x in range(110, 153, 4)]
        for t in (-45, 45):
            pts.extend(
                (sign * 130 + 7 * np.cos(a), t + 7 * np.sin(a)) for a in np.arange(64) * np.pi / 32
            )
        pts = np.array(pts)
        tri = pts[Delaunay(pts).simplices]
        u, v = tri.mean(axis=1).T
        keep = (u - sign * 130) ** 2 + (np.abs(v) - 45) ** 2 > 7**2
        faces.extend(np.pad(tri[keep], ((0, 0), (0, 0), (0, 1))))
        t = np.linspace(0, np.pi / 2, 33)[::-sign]
        band(sign * (106 - 12 * np.sin(t)), 12 * (1 - np.cos(t)))
        band([sign * 94] * 2, [12, 43][::-sign])
        band(sign * (76 + 18 * np.cos(t)), 43 + 18 * np.sin(t))

    rings = []
    for x in np.linspace(-76, 76, round(152 / pitch) + 1):
        s = x / 76
        w = 1 - s * s
        # Variability in both principal directions exercises the tensor fit.
        h = 61 + 14 * w * w * (1 + 0.29 * np.cos(y / 29) + 0.13 * s * np.sin(y / 36))
        if style == "blend":
            # Match the adjacent R18 normal curvature at both ends.
            h = 61 - 76**2 / (8 * 18) * w * w * (1 - 0.8 * w) + 4 * w**3 * np.cos(y / 27)
        if style == "flat":
            h = np.full_like(y, 61)
        rings.append(np.column_stack([np.full_like(y, x), y, h]))
    stitch(rings)
    return np.array(faces)


def encode(tri):
    raw = np.zeros(len(tri), dtype=[("n", "<f4", (3,)), ("p", "<f4", (3, 3)), ("tag", "<u2")])
    raw["p"] = tri
    a, b, c = tri.transpose(1, 0, 2)
    n = np.cross(b - a, c - a)
    raw["n"] = n / np.linalg.norm(n, axis=1)[:, None]
    return bytes(80) + len(tri).to_bytes(4, "little") + raw.tobytes()


if __name__ == "__main__":
    folder = Path(__file__).resolve().parents[2] / "wwwroot/surface/examples/cover"
    folder.mkdir(exist_ok=True)
    (folder / "source.stl").write_bytes(encode(cover()))

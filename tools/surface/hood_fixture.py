"""Synthetic vented body panel with a curved skin, returns and vent lips."""

from pathlib import Path

import numpy as np
from cover_fixture import encode


def hood():
    # Coordinates are deliberately unlabelled in the exported STL.
    points = {}
    triangles = []
    rng = np.random.default_rng(4807)

    def skin(i, j):
        if (i, j) not in points:
            u, t = i / 120, j / 80
            x = 420 * (u - 0.5) + (40 - 68 * u) * t * t
            y = (215 + 60 * u + 17 * np.sin(np.pi * u)) * t
            z = 26 + 55 * u + 35 * u * (1 - u) - 34 * t**2 - 7 * t**4 + 17 * (1 - t * t) ** 2
            # Mild scanner-scale perturbation, shared across triangle corners.
            points[i, j] = np.array([x, y, z + rng.uniform(-0.022, 0.022)])
        return points[i, j]

    def quad(a, b, c, d):
        triangles.extend(((a, b, c), (a, c, d)))

    def lip(rim, depth, scale):
        top = np.array(rim)
        center = top.mean(axis=0)
        low = center + (top - center) * [scale, scale, 1] - [0, 0, depth]
        for j in range(len(rim)):
            quad(top[j - 1], low[j - 1], low[j], top[j])

    for i in range(120):
        for j in range(-80, 80):
            if 33 <= i < 87 and (25 <= j < 47 or -47 <= j < -25):
                continue
            quad(skin(i, j), skin(i + 1, j), skin(i + 1, j + 1), skin(i, j + 1))

    def loop(a, b, c, d):
        return (
            [skin(i, c) for i in range(a, b)]
            + [skin(b, j) for j in range(c, d)]
            + [skin(i, d) for i in range(b, a, -1)]
            + [skin(a, j) for j in range(d, c, -1)]
        )

    lip(loop(0, 120, -80, 80), 23, 0.987)
    for start in [-47, 25]:
        lip(loop(33, 87, start, start + 22)[::-1], 17, 0.91)
        # Recessed, detached vanes exercise the island guard.
        for i in range(38, 85, 9):

            def vane(k, j, x=i):
                return skin(x + k, j) - [0, 0, 16 - k * 1.6]

            quad(vane(0, start + 2), vane(6, start + 2), vane(6, start + 20), vane(0, start + 20))
    return np.array(triangles)


if __name__ == "__main__":
    path = Path(__file__).resolve().parents[2] / "wwwroot/surface/examples/hood.stl"
    path.write_bytes(encode(hood()))

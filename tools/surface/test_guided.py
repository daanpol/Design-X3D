"""Regression cases for partially observed B-spline patches."""

import json
import tempfile
import unittest
from pathlib import Path

import numpy as np
from panel import prepare


class GuidedTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.points = np.array([[0, 0, 2], [6, 0, 5], [6, 4, 4], [0, 4, 1]], dtype=float)
        self.tri = np.array([[0, 1, 2], [2, 3, 0]])
        self.pins = self.root / "pins.bin"
        self.pins.write_bytes(bytes([1] * 4))

    def test_sparse_rotated_plane(self):
        prepare((self.points, self.tri), self.root, guided=True)
        data = json.loads((self.root / "panel.json").read_text())
        x, y, z = np.moveaxis(np.array(data["poles"]), 2, 0)
        np.testing.assert_allclose(z, 2 + 0.5 * x - 0.25 * y, atol=1e-8)
        self.assertEqual(len(data["loops"]), 1)

    def test_missing_pins(self):
        for pins in ([1, 1, 1], [1, 1, 1, 0]):
            self.pins.write_bytes(bytes(pins))
            with self.assertRaisesRegex(ValueError, "pin"):
                prepare((self.points, self.tri), self.root, guided=True)

    def test_fold(self):
        self.points[3] = [5, 1, 4]
        with self.assertRaisesRegex(ValueError, "fold"):
            prepare((self.points, self.tri), self.root, guided=True)

    def test_two_islands(self):
        pts = np.vstack((self.points, self.points + [9, 0, 4.5]))
        faces = np.vstack((self.tri, self.tri + 4))
        with self.assertRaisesRegex(ValueError, "continuous panel"):
            prepare((pts, faces), self.root, guided=True)


if __name__ == "__main__":
    unittest.main()

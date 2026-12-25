"""Exercise multi-surface reconstruction from STL alone, including STEP readback."""

import json
import tempfile
import unittest
from pathlib import Path

import numpy as np
import regions
import worker
from cover_fixture import cover, encode
from scipy.spatial.transform import Rotation


class MixedTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)

    def mesh(self, triangles):
        path = self.root / "source.stl"
        path.write_bytes(encode(triangles))
        return worker.surface(path)

    def rebuild(self, triangles, rotate=True):
        if rotate:
            rot = Rotation.from_rotvec([1.37, 0.2, -0.5]).as_matrix()
            triangles = triangles @ rot + [211, -168, 24]
            np.random.default_rng(23).shuffle(triangles)
        source = self.mesh(triangles)
        worker.convert(self.root, "multi", 1200)
        worker.finish(self.root, source, "multi", 1200)
        result = json.loads((self.root / "report.json").read_text())
        audit = result["audit"]
        self.assertTrue(audit["regions"]["passed"])
        self.assertLess(audit["regions"]["maxGap"], 0.001)
        for key in ["forward", "reverse"]:
            self.assertLess(audit[key]["maximum"], 0.1)
        return result

    def test_curvature_blend(self):
        result = self.rebuild(cover("blend"))
        self.assertEqual(result["status"], "shell")
        audit = result["audit"]["regions"]
        self.assertCountEqual([j["grade"] for j in audit["joins"]], [2, 2] + [1] * 6)

    def test_resampled_and_rotated(self):
        result = self.rebuild(cover(pitch=3.25))
        audit = result["audit"]["regions"]
        self.assertEqual(len(audit["ports"]), 4)
        self.assertEqual([j["grade"] for j in audit["joins"]], [1] * 8)

    def test_flat_roof(self):
        result = self.rebuild(cover("flat"), rotate=False)
        kinds = [f["kind"] for f in result["audit"]["regions"]["faces"]]
        self.assertCountEqual(kinds, ["plane"] * 5 + ["bend"] * 4)

    def test_rotated_housing(self):
        p, f = worker.surface(worker.ROOT / "wwwroot/surface/examples/bearing/source.stl")
        result = self.rebuild(p[f])
        self.assertEqual(result["status"], "solid")
        self.assertEqual(result["audit"]["badEdges"], 0)
        self.assertEqual(len(result["audit"]["cylinders"]), 7)

    def test_broken_input(self):
        src = cover()
        for case in [
            np.vstack([src, src[:1]]),
            np.vstack([src, src[:1] + 500]),
            np.vstack([src[:1, ::-1], src[1:]]),
        ]:
            with self.assertRaises(ValueError):
                regions.prepare(self.mesh(case), self.root)

    def test_plate_without_bends(self):
        p = np.array([[x, y, z] for x in (0, 90) for y in (0, 35) for z in (0, 12)])
        triangles = []
        for a, b, c, d in [
            (0, 1, 3, 2),
            (4, 6, 7, 5),
            (0, 4, 5, 1),
            (2, 3, 7, 6),
            (0, 2, 6, 4),
            (1, 5, 7, 3),
        ]:
            triangles.extend([[a, b, c], [a, c, d]])
        built = self.rebuild(p[triangles])
        self.assertEqual(built["status"], "solid")
        self.assertEqual(built["audit"]["faces"], 6)
        self.assertAlmostEqual(built["audit"]["volume"], 90 * 35 * 12, delta=0.1)


if __name__ == "__main__":
    unittest.main()

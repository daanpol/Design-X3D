"""Check decision rules against the recorded run and deliberately damaged copies."""
import copy
import unittest

from repair_seat import EXAMPLES, read, rank, gates, gpu_gate


class SeatChecks(unittest.TestCase):
    def setUp(self):
        report = read(EXAMPLES / "repair.json")
        self.pair = report["pair"]
        self.selected = report["selected"]
        self.parts = dict(transfer=report["settings"], hot=report["hot"], candidates=report["candidates"])
        rows = sorted(report["ranking"], key=lambda r: r["id"])
        self.grids = list(zip(*(r["screens"] for r in rows)))

    def test_decision(self):
        self.assertEqual(rank(self.parts, self.grids)[0]["id"], self.selected)
        self.assertFalse(gates(self.pair))
        self.assertFalse(gpu_gate(*(p["gpu"] for p in self.pair)))

    def test_stale_results(self):
        self.grids[0][1]["hash"] = "old part"
        with self.assertRaisesRegex(ValueError, "STLs"):
            rank(self.parts, self.grids)
        with self.assertRaisesRegex(ValueError, "distinct"):
            rank(self.parts, self.grids[1:] * 2)
        self.parts["hot"]["trigger"] = False
        with self.assertRaisesRegex(ValueError, "trigger"):
            rank(self.parts, self.grids)

    def test_interface(self):
        for fault in ("mass", "shell", "feature"):
            parts = copy.deepcopy(self.parts)
            s = parts["candidates"][self.selected]["summary"]
            if fault == "mass":
                s["mass"] = parts["transfer"]["budget"] + .01
            elif fault == "shell":
                s["shell"]["boundaryEdges"] = 1
            else:
                s["bores"][2]["ok"] = False
            ranked = rank(parts, self.grids)
            self.assertTrue(next(t["issues"] for t in ranked if t["id"] == self.selected))

    def test_shifted_peak(self):
        original, final = [p["refine"]["checks"][0] for p in self.pair]
        self.assertLess(final["atSource"], original["atSource"])
        final["matched"]["seatPeak"] = original["matched"]["seatPeak"]
        self.assertIn("Refined shoulder peak", gates(self.pair))
        final["ringPeak"] = original["ringPeak"]
        self.assertIn("Shoulder rings", gates(self.pair))

    def test_solver_disagrees(self):
        self.pair[1]["gpu"]["checks"][0]["matched"]["p95"] = 90
        self.assertIn("Matched H8 radial stress", gates(self.pair))
        self.pair[1]["fine"]["checks"][1]["move"] = .15
        self.assertIn("fine displacement or work", gates(self.pair))
        a, b = [p["gpu"] for p in self.pair]
        b["checks"][0]["relative"] = .003
        self.assertIn("H8 equilibrium or travel", gpu_gate(a, b))
        b["checks"][1]["direction"] = 2
        with self.assertRaisesRegex(ValueError, "Load mismatch"):
            gpu_gate(a, b)


if __name__ == "__main__":
    unittest.main()

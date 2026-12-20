"""Run with python -m unittest discover -s tools."""
import argparse
import csv
import json
from pathlib import Path
import tempfile
import unittest

import study
from forces import reduce_forces


class StudyTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.spec = {
            "name": "Test",
            "variables": {"x": {"unit": "mm", "min": 0, "max": 10, "start": 2}},
            "cases": {"low": {"load": 1}, "high": {"load": 2}},
            "metrics": {"force": {"unit": "N", "max": 12}},
            "objective": {"metric": "force", "direction": "max"},
        }
        self.driver = self.root / "driver.py"
        self.driver.write_text("""
import json
with open("request.json") as f:
    req = json.load(f)
value = req["parameters"]["x"] * req["inputs"]["load"]
with open("result.json", "w") as f:
    json.dump({"ok": True, "metrics": {"force": {"value": value, "unit": "N"}}}, f)
""", encoding="utf-8")

    def sample(self, name="run", budget=5, exit_code=0):
        job = argparse.Namespace(study=self.root / "study.json", driver=self.driver,
                                 budget=budget, seed=13, out=self.root / name, timeout=10)
        study.write(job.study, self.spec)
        self.assertEqual(study.run(job), exit_code)
        return study.read(job.out / "report.json")

    def test_scoring(self):
        def response(n):
            return {"ok": True, "metrics": {"force": {"unit": "N", "value": n}}}
        results = {"low": response(1), "high": response(13)}
        evaluation = study.evaluate(self.spec, results)
        self.assertEqual(evaluation["score"], 7)
        self.assertEqual(evaluation["violations"], ["high / force"])
        for bad in [response(float("nan")), response(float("inf")), response(True), {"ok": False},
                    {"ok": True, "metrics": {}}, {"ok": True, "metrics": {"force": {"unit": "lbf", "value": 2}}}]:
            results["high"] = bad
            with self.assertRaises(ValueError):
                study.evaluate(self.spec, results)

    def test_repeatable(self):
        a = self.sample()
        self.assertEqual(a, self.sample("again"))
        rows = a["candidates"]
        self.assertEqual(rows[0]["score"], 3)
        self.assertEqual(len({r["parameters"]["x"] for r in rows}), 5)
        best = max((r for r in rows if r["status"] == "feasible"), key=lambda r: r["score"])
        self.assertEqual(a["best"], best["id"])
        self.assertTrue(all(0 <= r["parameters"]["x"] <= 10 for r in rows))
        with self.assertRaises(FileExistsError):
            self.sample()

    def test_failure_does_not_rank(self):
        self.driver.write_text("raise SystemExit(2)")
        r = self.sample(exit_code=1)
        self.assertIsNone(r["best"])
        self.assertEqual(len(r["candidates"]), 1)
        self.assertEqual(r["candidates"][0]["status"], "failed")

    def test_bad_limit(self):
        self.spec["metrics"]["force"]["minimum"] = 2
        with self.assertRaises(ValueError):
            study.validate(self.spec)

    def test_measurement_identity(self):
        self.sample(budget=1)
        args = argparse.Namespace(report=self.root/"run/report.json", csv=self.root/"obs.csv",
                                  command="template", candidate=None, out=self.root/"comparison.json")
        study.measurements(args)
        with args.csv.open(newline="") as stream:
            header, low, high = list(csv.reader(stream))
        args.command = "compare"
        low[-2:] = ["0", "0.01"]
        high[-2:] = ["5", "0.1"]

        def compare(entries):
            with args.csv.open("w", newline="") as stream:
                csv.writer(stream).writerows([header, *entries])
            study.measurements(args)

        with self.assertRaises(ValueError):
            compare([low, low])
        for column, bad in [(0, "wrong-report"), (1, "wrong-id"), (2, "wrong-case"), (4, "lbf"),
                            (5, "sim"), (7, "nan"), (8, "-1")]:
            changed = high.copy()
            changed[column] = bad
            with self.assertRaises(ValueError):
                compare([changed])
        high[5] = "field"
        compare([low, high])
        measurements = study.read(args.out)["measurements"]
        self.assertIsNone(measurements[0]["error_pct"])
        self.assertEqual(measurements[1]["error"], -1)
        self.assertEqual(measurements[1]["error_pct"], -20)

    def test_forces(self):
        path = self.root / "forces.csv"
        rows = "".join(f"{i},{-i},2,3,4,5,6,0\n" for i in range(1, 5))
        path.write_text(rows + "done\n")
        metrics = reduce_forces(path, 2)
        self.assertEqual(metrics["Fx"], {"value": -3.5, "unit": "N"})
        self.assertEqual(metrics["Fx_drift"]["value"], 2)
        self.assertEqual(metrics["Mz"]["unit"], "N m")
        for log in ["done", rows, rows * 2 + "done", rows + "timeup\ndone", rows + "diverged\ndone",
                    rows.replace("-4", "nan") + "done", rows + "done\n1,2,3"]:
            path.write_text(log)
            with self.assertRaises(ValueError):
                reduce_forces(path, 2)


if __name__ == "__main__":
    unittest.main()

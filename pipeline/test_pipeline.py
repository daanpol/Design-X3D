"""Check the workflow with the saved benchmark and no CAD installation."""
from hashlib import sha256
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from features import detect, compare
from intent import plan
from run import build

HERE = Path(__file__).resolve().parent
SAMPLE = HERE.parent/"wwwroot"/"sample"


class WorkflowTests(unittest.TestCase):
    def setUp(self):
        self.spec = json.loads((HERE/"gauge.json").read_text())
        self.machine = json.loads((HERE/"machines.json").read_text())[self.spec["machine"]]

    def search(self):
        return plan(self.spec, self.machine, "cpu")

    def test_published_run(self):
        data = json.loads((SAMPLE/"report.json").read_text())
        search = self.search()
        self.assertEqual(data["spec"],self.spec)
        self.assertEqual(data["status"],"passed")
        self.assertEqual(data["search"]["selected_mm"],search["selected_mm"])
        self.assertAlmostEqual(data["search"]["prediction_mm"],search["prediction_mm"])
        self.assertTrue(all(data["checks"].values()))
        self.assertTrue(data["reconstruction"])
        self.assertLess(data["fem"][-1]["displacement_mm"],self.spec["case"]["max_displacement_mm"])
        self.assertLess(abs(search["volume_mm3"]/data["selected"]["volume_mm3"]-1),.001)
        for file in SAMPLE.iterdir():
            if file.name!="report.json":
                self.assertEqual(sha256(file.read_bytes()).hexdigest(),data["files"][file.name],file.name)

    def test_proposal_and_manual(self):
        self.spec["autonomy"]="assist"
        result = self.search()
        self.assertEqual(result["state"],"proposal")
        self.assertNotEqual(result["selected_mm"],result["proposed_mm"])
        self.assertEqual(result["selected_mm"],self.spec["dimensions_mm"])
        self.spec["autonomy"]="manual"
        result = self.search()
        self.assertEqual(result["selected_mm"],self.spec["dimensions_mm"])
        self.assertEqual(result["samples"],1)
        self.assertTrue(result["screen_pass"])
        self.assertIsNone(result["proposed_mm"])

    def test_explicit_and_implicit_conflicts(self):
        self.spec["request_mm"] = {"Rim":2.5}
        with TemporaryDirectory() as tmp:
            out = Path(tmp)/"run"
            result = build(self.spec,self.machine,"cpu",out,False)
            self.assertEqual(result["status"],"conflict")
            self.assertEqual(result["search"]["conflicts_mm"],{"Rim":2.5})
            self.assertFalse((out/"model.sc").exists())
            with self.assertRaises(FileExistsError):
                build(self.spec,self.machine,"cpu",out,False)
        self.spec["request_mm"] = {}
        self.spec["locked"].append("OD")
        self.spec["case"]["load_N"]=165
        result = self.search()
        self.assertEqual(result["state"],"conflict")
        self.assertGreater(result["conflicts_mm"]["OD"],40)
        self.assertEqual(result["selected_mm"]["OD"],40)

    def test_hand_edits(self):
        self.spec["dimensions_mm"].update(Bore=17.3,Rim=1.8)
        updated = self.search()["selected_mm"]
        self.assertEqual(updated["Bore"],17.3)
        self.assertEqual(updated["Rim"],1.8)
        self.spec["dimensions_mm"]["OD"]=40.004
        self.spec["locked"].append("OD")
        self.assertEqual(self.search()["selected_mm"]["OD"],40.004)

    def test_manufacturing_limits(self):
        self.machine["travel_mm"][0]=20
        self.assertEqual(self.search()["state"],"infeasible")
        self.machine.update(travel_mm=[80,80,40],process="mill",tool_diameter_mm=20,reach_mm=20)
        self.assertEqual(self.search()["state"],"infeasible")
        self.machine.update(tool_diameter_mm=6,reach_mm=9)
        self.assertEqual(self.search()["state"],"infeasible")

    def test_recovery_and_mismatch(self):
        dims = self.search()["selected_mm"]
        result = detect(SAMPLE/"model.stl")
        self.assertTrue(compare(result,dims,self.spec["limits"])["accepted"])
        dims["Bore"]+=.2
        self.assertFalse(compare(result,dims,self.spec["limits"])["accepted"])
        with self.assertRaises(ValueError):
            detect(SAMPLE/"model.step")

    def test_bad_controls(self):
        self.spec["units"]="inch"
        with self.assertRaises(ValueError):
            self.search()
        self.spec["units"]="mm"
        self.spec["material"]["E_MPa"]=float("nan")
        with self.assertRaises(ValueError):
            self.search()


if __name__=="__main__":
    unittest.main()

"""Independent panel measurements, validation and native CAD round trips."""
from copy import deepcopy
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from geometry import load, panel, save
from panel_fit import step_volume, validate

CAD = os.environ.get("DX_FREECAD_PYTHON", "C:/Program Files/FreeCAD 1.0/bin/python.exe")


def fixture():
    # A bilinear saddle embedded in a single bicubic cell.
    points = [[10*x,20*y,5+(x-1)*(y-1)] for y in range(4) for x in range(4)]
    source = dict(name="Saddle",cols=4,rows=4,points=deepcopy(points))
    return dict(schema="dx-panel-1",source=source,points=points,cols=4,rows=4,
                pins=[5],direction=[0,0,1],depth=3,fairness=3)


class PanelTests(unittest.TestCase):
    def test_exact_saddle(self):
        result = validate(fixture())
        self.assertAlmostEqual(result["expected_volume_mm3"],5400)
        self.assertAlmostEqual(result["max_mm"],0)
        self.assertEqual(result["pin_count"],1)

    def test_incomplete_or_invalid(self):
        for key,value in [("rows",5),("cols",True),("direction",[1,0,2]),("depth",0),
                          ("fairness",-1),("pins",[1,1]),("pins",[16]),("pins",[False])]:
            with self.subTest(key=key), self.assertRaises(ValueError):
                validate({**fixture(),key:value})
        for v in [float("inf"),float("nan"),1e6,None]:
            data = fixture()
            data["points"][4][2] = v
            with self.assertRaises(ValueError):
                validate(data)

    def test_folded_and_changed_source(self):
        data = fixture()
        data["points"][1][0] = -20
        with self.assertRaisesRegex(ValueError,"folds"):
            validate(data)
        data = fixture()
        data["source"]["points"][0][0] += 1
        with self.assertRaisesRegex(ValueError,"different source"):
            validate(data,fixture())

    @unittest.skipUnless(Path(CAD).is_file(),"Requires FreeCAD")
    def test_reopened_step_and_parent(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            data = fixture()
            path = root/"test.json"
            save(path,data)
            first = panel(path,root/"first")
            self.assertAlmostEqual(first["panel"]["volume_mm3"],5400)
            self.assertTrue(first["source"]["closed"])
            data["depth"] = 4
            save(path,data)
            second = panel(path,root/"second",root/"first")
            self.assertEqual(second["panel"]["parent"],"first")
            self.assertEqual(second["panel"]["revision"],1)
            self.assertAlmostEqual(second["panel"]["volume_mm3"],7200)
            self.assertEqual(load(root/"first/panel.json")["depth"],3)
            faces = load(root/"second/panel-faces.json")
            with self.assertRaises(ValueError):
                step_volume(faces[:-1])
            for p in faces[-1]["poles"][0]:
                p[2] += 2
            self.assertGreater(abs(step_volume(faces)-7200),1)

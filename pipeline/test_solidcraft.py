"""Optional end-to-end checks for the SolidCraft CLI and FreeCAD."""
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import unittest

import numpy as np

from geometry import inspect, revise, solidcraft
from solidcraft_export import executable, script

ROOT = Path(__file__).resolve().parents[1]
CAD = os.environ.get("DX_FREECAD_PYTHON", "C:/Program Files/FreeCAD 1.0/bin/python.exe")

try:
    CLI = executable()
except ValueError:
    CLI = None


class ScriptTests(unittest.TestCase):
    def test_axes_are_transposed_and_holes_follow_height(self):
        model = dict(kind="plate", dimensions=dict(width=10, depth=20, height=2, hole_01=4),
                     holes=[dict(id="hole_01", xy_mm=[1, 3])], base_mm=[1, 2, 3],
                     axes=[[0, 1, 0], [-1, 0, 0], [0, 0, 1]])
        commands, mapping = script(model)
        features = [s for s in commands["commands"] if s["command"].startswith("solid.")]
        self.assertEqual(mapping["hole_01"], "Bore01")
        self.assertEqual(features[1]["params"]["position"], ["Bore01X", "Bore01Y", "Thickness"])
        np.testing.assert_array_equal(np.array(features[2]["params"]["matrix"])@[1, 3, 2, 1], [-2, 3, 5, 1])


@unittest.skipUnless(CLI and Path(CAD).is_file(), "Requires SolidCraft CLI and FreeCAD")
class ExportTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.out = self.root/"solidcraft"

    def test_reopen_edit_and_preserve_placement(self):
        source, parent = self.root/"source", self.root/"manual"
        inspect(ROOT/"wwwroot/flange.step", source, .08)
        original = revise(source, parent, {"hole_01": 27.5}, "manual")
        before = (parent/"report.json").read_bytes()
        result = solidcraft(parent, self.out)
        self.assertEqual(result["kind"], "parametric")
        self.assertEqual(result["locked"], ["hole_01"])
        self.assertEqual(result["verification"]["surfaces"]["Cylinder"], 8)
        self.assertEqual(before, (parent/"report.json").read_bytes())
        self.assertAlmostEqual(result["verification"]["volume_mm3"],
                               original["verification"]["step_volume_mm3"], places=5)
        subprocess.run([CLI, "run", "--in", self.out/"model.sc", "--param", "Thickness=12",
                        "--param", "Bore01=28", "--out", self.root/"edited.step", "--quiet"],
                       check=True, timeout=100)
        changed = inspect(self.root/"edited.step", self.root/"edited", .08)
        self.assertAlmostEqual(changed["measured"]["height"], 12)
        self.assertAlmostEqual(changed["measured"]["hole_01"], 28)
        self.assertEqual(len(changed["model"]["holes"]), 7)
        np.testing.assert_allclose(changed["model"]["base_mm"], original["model"]["base_mm"], atol=1e-5)
        np.testing.assert_allclose(changed["model"]["axes"], original["model"]["axes"], atol=1e-5)
        for n in range(2, 8):
            self.assertAlmostEqual(changed["measured"][f"hole_{n:02}"], 8)
        for old, new in zip(original["model"]["holes"], changed["model"]["holes"]):
            np.testing.assert_allclose(old["xy_mm"], new["xy_mm"], atol=1e-5)

    def test_mesh_to_parametric_plate(self):
        path = self.root/"plate.stl"
        program = ("import FreeCAD,Part,MeshPart;v=FreeCAD.Vector;"
                   "s=Part.makeBox(65,40,9).cut(Part.makeCylinder(5,11,v(10,12,-1)));"
                   "s.rotate(v(),v(2,-1,3),79);"
                   "MeshPart.meshFromShape(Shape=s,LinearDeflection=.005,AngularDeflection=.06,"
                   "Relative=False).write(" + repr(str(path)) + ")")
        subprocess.run([CAD, "-c", program], check=True, timeout=90)
        inspect(path, self.root/"plate", .08)
        result = solidcraft(self.root/"plate", self.out)
        self.assertEqual(result["kind"], "parametric")
        self.assertEqual(result["parameters"]["width"], "PlateWidth")
        self.assertEqual(result["verification"]["surfaces"], {"Plane": 6, "Cylinder": 1})
        self.assertLess(result["verification"]["center_error_mm"], .0001)

    def test_curved_step_keeps_b_spline_and_fillet(self):
        for stem, surface in [("loft", "BSplineSurface"), ("sample/model", "Toroid")]:
            with self.subTest(surface=surface):
                parent = self.root/surface
                data = inspect(ROOT/("wwwroot/"+stem+".step"), parent, .08)
                self.assertEqual(data["status"], "ready" if stem == "loft" else "inspect")
                result = solidcraft(parent, self.out/surface)
                self.assertEqual(result["kind"], "imported")
                self.assertEqual(result["parameters"], {})
                self.assertGreater(result["verification"]["surfaces"][surface], 0)
                self.assertLess(result["verification"]["relative_volume_difference"], 1e-5)

    def test_unrecovered_mesh_is_not_exported(self):
        source = self.root/"unsupported"
        inspect(ROOT/"wwwroot/sample/model.stl", source, .08)
        with self.assertRaisesRegex(ValueError, "closed STEP"):
            solidcraft(source, self.out)
        self.assertFalse(self.out.exists())


if __name__ == "__main__":
    unittest.main()

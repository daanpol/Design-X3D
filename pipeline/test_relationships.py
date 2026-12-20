"""Intent immutability, cross-format patterns and circular surface recovery."""
import math
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import unittest

from geometry import inspect, revise, save, solidcraft
from relationships import describe, detect_circles
from solidcraft_export import executable

ROOT = Path(__file__).resolve().parents[1]
CAD = os.environ.get("DX_FREECAD_PYTHON","C:/Program Files/FreeCAD 1.0/bin/python.exe")


def flange():
    holes = [dict(id=f"hole_{n:02}", xy_mm=[25*math.cos(n*math.pi/3),25*math.sin(n*math.pi/3)])
             for n in range(6)]
    dims = {"diameter":75,"height":10,**{h["id"]:6 for h in holes}}
    return dict(status="ready",id="manual",root="original",revision=1,locked=["height"],
                model=dict(kind="disc",holes=holes,dimensions=dims),measured=dims.copy())


class RelationshipTests(unittest.TestCase):
    def test_detect_only_regular_equal_size_groups(self):
        report = flange()
        holes = report["model"]["holes"]
        before = [list(h["xy_mm"]) for h in holes]
        data = describe(report)
        self.assertAlmostEqual(data["model"]["dimensions"]["pcd_01"],50)
        self.assertEqual(before,[h["xy_mm"] for h in holes])
        self.assertEqual(data["model"]["feature_ids"]["hole_01"],"original/hole_01")
        self.assertFalse(detect_circles(holes[:-1],data["measured"],.08))
        self.assertFalse(detect_circles(holes,dict(data["measured"],hole_02=7),.08))
        holes[3]["xy_mm"][1] += .5
        self.assertFalse(detect_circles(holes,data["measured"],.08))

    def test_block_indirect_changes_before_build(self):
        with TemporaryDirectory() as tmp:
            p = Path(tmp)
            data = flange()
            data["protected"] = ["hole_02"]
            save(p/"report.json",data)
            before = (p/"report.json").read_bytes()
            result = revise(p,p/"new",dict(pcd_01=55,diameter=90),"propose")
            self.assertEqual(result["conflicts"][0]["protected_by"],["hole_02"])
            with self.assertRaisesRegex(ValueError,"manual"):
                revise(p,p/"new",dict(pcd_01=55),"propose",[])
            self.assertFalse((p/"new").exists())
            self.assertEqual(before,(p/"report.json").read_bytes())


@unittest.skipUnless(Path(CAD).is_file(),"Requires FreeCAD")
class NativeTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.p = Path(tmp.name)

    def cad(self, code, *args):
        subprocess.run([CAD,"-c","import FreeCAD,Part,sys;"+code,*map(str,args)],
                       check=True,stdout=subprocess.DEVNULL,timeout=60)

    def test_pattern_moves_and_protection_survives(self):
        src = self.p/"original"
        original = inspect(ROOT/"wwwroot/flange.step",src,.08)
        self.assertAlmostEqual(original["measured"]["pcd_01"],58)
        moved = revise(src,self.p/"moved",dict(pcd_01=54),"manual",["hole_05"])
        self.assertEqual(moved["protected"],["hole_05"])
        self.assertEqual(original["model"]["feature_ids"],moved["model"]["feature_ids"])
        holes = moved["model"]["holes"]
        self.assertAlmostEqual(math.hypot(*holes[0]["xy_mm"]),0)
        for hole in holes[1:]:
            self.assertAlmostEqual(math.hypot(*hole["xy_mm"]),27,places=5)
        conflict = revise(self.p/"moved",self.p/"blocked",dict(hole_05=9),"propose")
        self.assertEqual(conflict["status"],"conflict")
        with self.assertRaisesRegex(ValueError,"boundary"):
            revise(src,self.p/"bad",dict(pcd_01=79),"manual")
        self.cad("doc=FreeCAD.openDocument(sys.argv[1]);doc.Blank.PitchDiameter01=56;doc.recompute();"
                 "doc.Bore006.Shape.exportStep(sys.argv[2])",
                 self.p/"moved/recovered.FCStd",self.p/"new.step")
        check = inspect(self.p/"new.step",self.p/"reloaded",.08)
        self.assertAlmostEqual(check["measured"]["pcd_01"],56,places=5)

    def test_solidcraft_pitch_expression(self):
        try:
            cli = executable()
        except ValueError:
            self.skipTest("Requires SolidCraft")
        source, out = self.p/"flange", self.p/"native"
        original = inspect(ROOT/"wwwroot/flange.step",source,.08)
        export = solidcraft(source,out)
        self.assertEqual(original["model"]["feature_ids"],export["feature_ids"])
        subprocess.run([cli,"run","--in",out/"model.sc","--param","PitchDiameter01=56",
                        "--out",out/"changed.step","--quiet"],check=True,timeout=60)
        check = inspect(out/"changed.step",self.p/"check",.08)
        self.assertAlmostEqual(check["measured"]["pcd_01"],56,places=5)

    def test_loft_shape_and_pinned_section(self):
        src = self.p/"loft"
        r = inspect(ROOT/"wwwroot/loft.step",src,.08)
        self.assertEqual(r["model"]["kind"],"loft")
        self.assertEqual(r["measured"]["middle_diameter"],28)
        self.assertEqual(r["measured"]["middle_x"],4)
        self.assertLess(r["model"]["peak_error_mm"],.0001)
        pinned = revise(src,self.p/"pin",{},"manual",["middle_diameter"])
        self.assertEqual(pinned["model"]["dimensions"],r["measured"])
        for key in ["height","middle_x","middle_y","middle_diameter"]:
            result = revise(self.p/"pin",self.p/"no",{key:9},"propose")
            self.assertEqual(result["conflicts"][0]["protected_by"],["middle_diameter"])
        changed = revise(src,self.p/"changed",dict(middle_diameter=24,middle_y=-3),"manual")
        self.assertEqual(changed["model"]["feature_ids"],r["model"]["feature_ids"])
        check = inspect(self.p/"changed/recovered.step",self.p/"check",.08)
        self.assertAlmostEqual(check["measured"]["middle_diameter"],24,places=4)
        self.assertAlmostEqual(check["measured"]["middle_y"],-3,places=4)
        self.cad("doc=FreeCAD.openDocument(sys.argv[1]);doc.MiddleSection.Radius=14;doc.recompute();"
                 "assert doc.CircularLoft.Shape.isValid();assert len(doc.CircularLoft.Sections)==3",
                 self.p/"changed/recovered.FCStd")

    def test_rotated_step_and_stl(self):
        path = self.p/"rotated.step"
        self.cad("v=FreeCAD.Vector;s=Part.read(sys.argv[1]);s.rotate(v(),v(2,-1,3),57);"
                 "s.translate(v(-100,55,18));s.exportStep(sys.argv[2])",ROOT/"wwwroot/loft.step",path)
        for inp, target in [(path,"step"),(self.p/"step/preview.stl","stl")]:
            result = inspect(inp,self.p/target,.08)
            self.assertEqual(result["status"],"ready",result.get("reason"))
            self.assertAlmostEqual(result["measured"]["middle_diameter"],28,delta=.03)
            self.assertLess(result["model"]["peak_error_mm"],.08)

    def test_non_circular_loft_remains_inspectable(self):
        path = self.p/"ellipse.step"
        self.cad("v=FreeCAD.Vector;rings=[Part.Wire([Part.Ellipse(v(0,0,z),r,r*.65).toShape()]) "
                 "for z,r in [(0,20),(16,14),(32,18)]];"
                 "Part.makeLoft(rings,True,False).exportStep(sys.argv[1])",path)
        self.assertEqual(inspect(path,self.p/"elliptical",.08)["status"],"inspect")


if __name__ == "__main__":
    unittest.main()

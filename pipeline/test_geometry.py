"""Feature, lock and native CAD round-trip tests. No network or GUI."""
import math
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import unittest

import numpy as np
from scipy.spatial.transform import Rotation

from geometry import field, inspect, revise, save
from recognise import recognise, validate_profile

ROOT = Path(__file__).resolve().parents[1]
CAD = os.environ.get("DX_FREECAD_PYTHON", "C:/Program Files/FreeCAD 1.0/bin/python.exe")


def annulus(counterbore=False):
    a = np.arange(120)*2*math.pi/120
    contour = [(22,0),(22,7),(8,7),(8,0)]
    if counterbore:
        contour = [(22,0),(22,7),(10,7),(10,5),(8,5),(8,0)]
    rings = [np.column_stack([r*np.cos(a),r*np.sin(a),np.full_like(a,z)]) for r,z in contour]
    faces = []
    for lower,upper in zip(rings,rings[1:]+rings[:1]):
        for i in range(len(a)):
            faces.extend([[lower[i-1],lower[i],upper[i]], [upper[i],upper[i-1],lower[i-1]]])
    return np.array(faces), math.pi*(7*(22**2-8**2) - (72 if counterbore else 0))


class FitTests(unittest.TestCase):
    def fit(self, stepped=False, closed=True, components=1):
        tri, volume = annulus(stepped)
        mat = Rotation.from_euler("zyx",[.4,1.5,-.88]).as_matrix()
        mesh = (tri@mat + [32,12,-88]).astype("f4")
        return recognise(mesh, dict(volume_mm3=volume,closed=closed,components=components))

    def test_rotated_mesh(self):
        fit = self.fit()
        m = fit["model"]
        self.assertEqual(fit["status"],"ready")
        self.assertAlmostEqual(m["dimensions"]["hole_01"],16,delta=.01)
        self.assertAlmostEqual(m["dimensions"]["height"],7,delta=.001)
        self.assertLess(m["peak_error_mm"],.01)
        self.assertAlmostEqual(np.linalg.det(m["axes"]),1)

    def test_reject_incomplete_or_variable_geometry(self):
        for fit in (self.fit(stepped=True), self.fit(closed=False), self.fit(components=2)):
            self.assertEqual(fit["status"],"inspect")
            self.assertIsNone(fit["model"])
            self.assertTrue(fit["reason"])

    def test_edit_validation(self):
        model = self.fit()["model"]
        for diameter in (float("nan"), -1, 44, 80):
            model["dimensions"]["hole_01"] = diameter
            with self.assertRaises(ValueError):
                validate_profile(model)

    def test_proposal_conflict_is_atomic(self):
        with TemporaryDirectory() as tmp:
            directory = Path(tmp)
            data = self.fit()
            data.update(locked=["height"],id="test")
            path = directory/"report.json"
            save(path,data)
            before = path.read_bytes()
            result = revise(directory, directory/"new", {"height":10,"diameter":50}, "propose")
            self.assertEqual(result["status"],"conflict")
            self.assertEqual(result["conflicts"][0]["proposed_mm"],10)
            self.assertFalse((directory/"new").exists())
            self.assertEqual(before,path.read_bytes())


@unittest.skipUnless(Path(CAD).is_file(),"Set DX_FREECAD_PYTHON to run native CAD tests")
class NativeTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)

    def native(self, program, *args):
        subprocess.run([CAD,"-c","import FreeCAD,Part,Mesh,sys;"+program,*map(str,args)],
                       check=True,stdout=subprocess.DEVNULL,timeout=90)

    def test_flange_revision_and_mesh(self):
        root = self.dir/"initial"
        report = inspect(ROOT/"wwwroot/flange.step",root,.08)
        self.assertEqual(report["status"],"ready",report.get("reason"))
        self.assertEqual(len(report["model"]["holes"]),7)
        self.assertAlmostEqual(report["measured"]["diameter"],80)
        np.testing.assert_allclose(report["model"]["base_mm"],[105,-24,65],atol=.00001)
        before = (root/"report.json").read_bytes()
        updated = revise(root,self.dir/"manual",{"hole_01":28}, "manual")
        self.assertEqual(updated["locked"],["hole_01"])
        self.assertEqual(updated["measured"]["hole_01"],26)
        changed = revise(self.dir/"manual",self.dir/"proposal",{"height":12},"propose")
        self.assertEqual(changed["locked"],["hole_01"])
        self.assertEqual(changed["root"],root.name)
        self.assertEqual(changed["parent"],"manual")
        self.assertEqual(changed["source_sha256"],report["source_sha256"])
        self.assertAlmostEqual(changed["verification"]["step_volume_mm3"],12*math.pi*(40**2-14**2-6*4**2),4)
        with self.assertRaisesRegex(ValueError,"coarser"):
            field(self.dir/"proposal",self.dir/"oversize",.01)
        self.assertFalse((self.dir/"oversize").exists())
        self.assertEqual((root/"report.json").read_bytes(),before)
        self.native("doc=FreeCAD.openDocument(sys.argv[1]);doc.Blank.Height=20;doc.recompute();"
                    "assert len([o for o in doc.Objects if o.TypeId=='Part::Cut'])==7;"
                    "assert all(o.Height.Value==22 for o in doc.Objects if o.Name.startswith('Drill'))",
                    self.dir/"proposal/recovered.FCStd")
        for ext in ["stl","ply"]:
            source = root/"preview.stl"
            if ext=="ply":
                self.native("Mesh.Mesh(sys.argv[1]).write(sys.argv[2])",source,self.dir/"source.ply")
                source = self.dir/"source.ply"
            mesh = inspect(source,self.dir/ext,.08)
            self.assertEqual(mesh["status"],"ready",mesh.get("reason"))
            self.assertAlmostEqual(mesh["measured"]["hole_01"],26,delta=.01)

    @unittest.skipUnless((ROOT/"bin/Release/net10.0/DesignX3D.dll").exists(),"Build Release for PicoGK")
    def test_pico_field_keeps_its_cad_parent(self):
        source = self.dir/"flange"
        report = inspect(ROOT/"wwwroot/flange.step",source,.08)
        before = (source/"report.json").read_bytes()
        result = field(source,self.dir/"voxel",.4)
        self.assertEqual(result["parent"],report["id"])
        self.assertEqual(result["dimensions"],report["measured"])
        self.assertGreater((self.dir/"voxel/field.vdb").stat().st_size,1000)
        self.assertLess(abs(result["volume_delta_pct"]),1)
        self.assertLess(result["peak_error_mm"],.4)
        self.assertEqual(before,(source/"report.json").read_bytes())

    @unittest.skipUnless((ROOT/"bin/Release/net10.0/DesignX3D.dll").exists(),"Build Release for PicoGK")
    def test_unfitted_step_field_uses_original(self):
        source = self.dir/"loft"
        report = inspect(ROOT/"wwwroot/sample/model.step",source,.08)
        self.assertEqual(report["status"],"inspect")
        before = (source/"report.json").read_bytes()
        result = field(source,self.dir/"voxel",.4)
        self.assertEqual(result["parent"],report["id"])
        self.assertEqual(result["reference"],"source")
        self.assertEqual(result["reference_volume_mm3"],report["source"]["volume_mm3"])
        self.assertIsNone(result["peak_error_mm"])
        self.assertLess(abs(result["volume_delta_pct"]),1)
        self.assertEqual(before,(source/"report.json").read_bytes())

    def test_open_mesh_has_no_field(self):
        source = self.dir/"open"
        source.mkdir()
        save(source/"report.json", dict(status="inspect",source=dict(closed=False)))
        with self.assertRaisesRegex(ValueError,"one closed solid"):
            field(source,self.dir/"voxel",.4)
        self.assertFalse((self.dir/"voxel").exists())

    def test_plate(self):
        path = self.dir/"plate.step"
        self.native("v=FreeCAD.Vector;s=Part.makeBox(65,40,9);"
                    "s=s.cut(Part.makeCylinder(5,11,v(10,12,-1)));"
                    "s.rotate(v(),v(2,-1,3),79);s.translate(v(-100,55,18));s.exportStep(sys.argv[1])",path)
        report = inspect(path,self.dir/"plate",.08)
        self.assertEqual(report["status"],"ready",report.get("reason"))
        self.assertEqual(report["model"]["kind"],"plate")
        self.assertAlmostEqual(report["measured"]["width"],65,4)
        self.assertAlmostEqual(report["measured"]["depth"],40,4)
        self.assertAlmostEqual(report["measured"]["hole_01"],10,4)
        with self.assertRaises(ValueError):
            revise(self.dir/"plate",self.dir/"bad",{"hole_01":30},"manual")

    def test_fillet_stays_in_source(self):
        for ext in ("step", "stl"):
            report = inspect(ROOT/("wwwroot/sample/model."+ext),self.dir/ext,.08)
            self.assertEqual(report["status"],"inspect")
            self.assertFalse((self.dir/ext/"recovered.step").exists())
            self.assertTrue((self.dir/ext/"preview.stl").is_file())


if __name__ == "__main__":
    unittest.main()

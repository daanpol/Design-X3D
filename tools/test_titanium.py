"""Regression checks on the recorded material study and the two-stage selection."""
import hashlib
import unittest
from mx5_search import validate, read
from mx5_loads import study
from mx5_titanium import ROOT, TI, SEEDS, refine, check_material, rank, within
from mx5_geometry import PORTS
from mx5_publish import stl_vertices
import numpy as np


class Titanium(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.path=ROOT/"wwwroot/examples"
        cls.data=read(cls.path/"titanium/study.json")
        cls.rows=cls.data["rows"]

    def test_setup_and_materials(self):
        for k,v in study().items():
            self.assertEqual(self.data[k],v)
        self.assertEqual(self.data["ports"],PORTS)
        self.assertEqual(self.data["material"],TI)
        al,swap,first,final=self.data["models"]
        self.assertEqual(al["part"]["hash"],swap["part"]["hash"])
        self.assertAlmostEqual(al["part"]["mass"]/2700,swap["part"]["mass"]/4430)
        self.assertEqual(first["id"],self.data["parent"])
        self.assertEqual(final["id"],self.data["selected"])
        with self.assertRaises(ValueError):
            check_material({"material":dict(TI,E=69000.)})

    def test_selection(self):
        parent,variants=refine(self.rows[:len(SEEDS)])
        self.assertEqual(parent["id"],self.data["parent"])
        self.assertEqual(len(self.rows),len(SEEDS)+len(variants))
        self.assertEqual(rank(self.rows)[0]["id"],self.data["selected"])
        self.assertFalse(within(dict(parent,closed=False)))
        self.assertFalse(within(dict(parent,intersections=1)))
        self.assertFalse(within(dict(parent,mass=3.)))
        self.assertFalse(within(dict(parent,move=1.051)))
        self.assertFalse(any(r["p95"]<=22 for r in rank(self.rows)))
        with self.assertRaises(ValueError):
            refine([dict(parent,hot=[5,20,0])])

    def test_fields(self):
        for i,s in enumerate(self.data["models"]):
            path=self.path/s["asset"]
            body=path.read_bytes()
            self.assertEqual(hashlib.sha256(body).hexdigest(),s["sha"])
            self.assertEqual(hashlib.sha256(body[:s["bytes"]]).hexdigest(),s["part"]["hash"])
            self.assertEqual(s["bytes"],84+50*s["part"]["faces"])
            self.assertEqual(len(stl_vertices(path)),s["part"]["vertices"])
            self.assertLess(max(s["gauges"].values()),.01)
            fields=np.frombuffer(body,dtype="<f4",offset=s["bytes"]).reshape(2,7,s["part"]["vertices"])
            self.assertTrue(np.isfinite(fields).all())
            self.assertTrue((fields.max(axis=2)>0).all())
            for key in (["gpu","p2","fine"] if i>=2 else ["gpu","p2"]):
                validate(s["part"],s[key],list(range(7)))
                if i:
                    check_material(s[key])
                self.assertLessEqual(max(c["move"] for c in s[key]["checks"]),1.05)
                if key=="p2":
                    for c in s[key]["checks"]:
                        np.testing.assert_allclose(np.add(c["applied"],c["reaction"]),0,atol=.02)
        for key in ["gpu","fine","p2"]:
            start,end=self.data["models"][2:]
            for metric in ("move","p95","peak"):
                self.assertLess(max(c[metric] for c in end[key]["checks"]),max(c[metric] for c in start[key]["checks"]))


if __name__=="__main__":
    unittest.main()

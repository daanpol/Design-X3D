"""Physical and integration checks for the lifting sheet study."""
from copy import deepcopy
import math
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import numpy as np

from aero import Lattice, apply_case, conditions, influence, prepare, study
from geometry import flight, save

SETUP = dict(target=.45, speed=30, travel=5, backend="cpu")


def wing():
    # Rectangular wing of aspect ratio ten. Camber increases towards the tips.
    x = np.linspace(-500,500,4).tolist()
    points = [[s,y,4*(1-((y-50)/50)**2)*(s/500)**2] for y in np.linspace(0,100,4).tolist() for s in x]
    return dict(schema="dx-panel-1",cols=4,rows=4,points=points,pins=[5],depth=2,
                source=dict(name="Rectangular",cols=4,rows=4,points=deepcopy(points)),
                direction=[0,0,1],fairness=0)


class AeroTests(unittest.TestCase):
    def test_unit_horseshoe(self):
        a,b,p = map(np.array,([[0.,-.5]],[[0.,.5]],[[.5,0.]]))
        self.assertAlmostEqual(influence(a,b,p)[0,0],-(1+math.sqrt(2))/math.pi)

    def test_rectangular_plate(self):
        xyz,x,area,_ = prepare(wing())
        lattice = Lattice(xyz,x,area,(64,12))
        gamma,angle,residual = lattice.trim(np.zeros((16,1)),.45,None)
        cl,cdi = lattice.metrics(gamma)
        self.assertLess(residual,1e-10)
        self.assertAlmostEqual(cl[0],.45)
        self.assertTrue(np.allclose(gamma,gamma[:,::-1]))
        self.assertTrue(4.6 < cl[0]/np.radians(angle[0]) < 5.3)
        # Rectangular loading should cost a little more than elliptical loading.
        self.assertTrue(1 < math.pi*10*cdi[0]/cl[0]**2 < 1.12)
        neg,neg_angle,_ = lattice.trim(np.zeros((16,1)),-.45,None)
        self.assertTrue(np.allclose(neg,-gamma))
        self.assertAlmostEqual(angle[0],-neg_angle[0])
        self.assertAlmostEqual(cdi[0],lattice.metrics(neg)[1][0])

    def test_pressure_lift_and_bounds(self):
        base = wing()
        original = deepcopy(base)
        r = study(base,SETUP)
        self.assertGreater(len(r["cases"]),1)
        self.assertEqual(len(r["checks"]),3)
        ds = np.diff(r["stations_mm"])
        self.assertAlmostEqual(r["lift_n"],.5*1.225*30**2*.45*.1)
        for c in r["cases"]:
            pressure = np.array(c["pressure_pa"])
            self.assertAlmostEqual((pressure @ ds).sum()*100/len(pressure)*1e-6,r["lift_n"])
            self.assertAlmostEqual(c["load_n_m"] @ ds*.001,r["lift_n"])
            self.assertAlmostEqual(c["cl"],SETUP["target"])
            self.assertLessEqual(c["travel_mm"],5+1e-9)
            for i,p in enumerate(base["points"]):
                if i not in r["free"]:
                    self.assertEqual(p[2],c["z"][i])
        self.assertEqual(base,original)
        self.assertEqual(r["cases"][r["best"]]["flags"],[])
        self.assertLessEqual(r["cases"][r["pick"]]["travel_mm"],r["cases"][r["best"]]["travel_mm"])
        self.assertLess(r["cases"][r["best"]]["cdi"],r["cases"][0]["cdi"])

    def test_all_pinned_and_speed_scaling(self):
        doc = wing()
        doc["pins"] = list(range(16))
        r = study(doc,SETUP)
        faster = study(doc,{**SETUP,"speed":60})
        self.assertEqual(len(r["cases"]),1)
        self.assertEqual(r["free"],[])
        self.assertAlmostEqual(r["cases"][0]["cdi"],faster["cases"][0]["cdi"])
        self.assertAlmostEqual(r["cases"][0]["drag_n"]*4,faster["cases"][0]["drag_n"])

    def test_explicit_revision_only(self):
        doc = wing()
        data = study(doc,SETUP)
        index = data["best"]
        updated = apply_case(doc,data,index)
        self.assertEqual(updated["pins"],doc["pins"])
        self.assertEqual(updated["points"][5],doc["points"][5])
        self.assertNotEqual(updated["points"],doc["points"])
        for bad in (False,0,-1,None,100):
            with self.assertRaises(ValueError):
                apply_case(doc,data,bad)
        data["cases"][index]["z"][5] += 1
        with self.assertRaisesRegex(ValueError,"pin"):
            apply_case(doc,data,index)
        data["cases"][index]["flags"] = ["drift"]
        with self.assertRaisesRegex(ValueError,"checks"):
            apply_case(doc,data,index)

    def test_reject_stale_study(self):
        with TemporaryDirectory() as tmp:
            base = Path(tmp)/"base"
            other = Path(tmp)/("a"*32)
            base.mkdir()
            other.mkdir()
            save(base/"panel.json",wing())
            save(base/"report.json",{"panel":{"revision":0}})
            save(other/"report.json",{"id":other.name,"status":"aero","parent":"wrong"})
            with self.assertRaisesRegex(ValueError,"another revision"):
                flight(base,Path(tmp)/"out",{"mode":"adopt","study":other.name,"index":1})

    def test_invalid_inputs(self):
        for key,bad in (("speed",0),("speed",True),("travel",float("nan")),("target",.9),("backend","other")):
            with self.assertRaises(ValueError):
                conditions({**SETUP,key:bad})
        bad = wing()
        bad["points"][7][0] -= 20
        with self.assertRaisesRegex(ValueError,"constant X"):
            prepare(bad)
        bad = wing()
        bad["points"][5][2] = 100
        with self.assertRaisesRegex(ValueError,"steep"):
            study(bad,SETUP)

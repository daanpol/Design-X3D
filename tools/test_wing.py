"""Run in the optional flight environment with cached UIUC data."""
import importlib.util
import unittest
import numpy as np


@unittest.skipUnless(importlib.util.find_spec("neuralfoil"),"optional wing dependencies")
class WingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from wing_prop import CACHE, GROUPS, data
        from wing_aero import polars
        if not all((CACHE/f"rd{code:04d}_{rpm}.txt").is_file() for group in GROUPS for code,rpm in group):
            raise unittest.SkipTest("Cache UIUC data by running tools/wing_prop.py first.")
        cls.curves=data()
        cls.polars=polars()

    def test_morphing_locks(self):
        from wing_cage import cage
        from wing_flight import reshape
        from wing_aero import BASE
        base=cage(dict(params=BASE),np.zeros((4,7)))
        base["pins"].append(4)
        moved=reshape(base,np.ones((2,7)),1.)
        for i,p in enumerate(base["points"]):
            if i%7 in (0,1,4):
                self.assertEqual(p,moved["points"][i])
            else:
                self.assertNotEqual(p,moved["points"][i])

    def test_fixed_balance(self):
        from wing_mission import seed_study
        from wing_prop import ROOT
        from wing_flight import PHASES,evaluate,ZERO,G
        from wing_aero import polars
        if not (ROOT/".work/wing-cage.json").exists():
            self.skipTest("Run wing_adapt first")
        ref,base=seed_study()
        table=polars(5,"xlarge")
        for phase in PHASES:
            r=evaluate(ref,base,phase,ZERO,table,self.curves,12,6)
            self.assertIsNotNone(r)
            self.assertEqual((r["cg"],r["pack"]),(base["cg"],base["pack"]))
            weight=r["mass"]*G
            gamma=np.radians(r["path"])
            self.assertLess(abs(r["cm"]),.00002)
            self.assertAlmostEqual(r["lift"]*np.cos(np.radians(r["bank"])),weight*np.cos(gamma),delta=.001)
            self.assertAlmostEqual(r["thrust"],r["drag"]+weight*np.sin(gamma),places=6)
            self.assertEqual(r["rpm"]==0,phase.power_off)

    def test_matched_thrust_and_energy(self):
        from wing_prop import drive, ENERGY, RHO, DIAM
        # A measured wind-tunnel point in the first RPM band.
        j,ct,cp=self.curves[0][:,10]
        n=4003/60
        v=np.array([j*n*DIAM])
        motor,ok=drive(self.curves,v,np.array([ct*RHO*n*n*DIAM**4]))
        self.assertTrue(ok[0])
        self.assertAlmostEqual(motor["rpm"][0],4003,delta=.01)
        self.assertAlmostEqual(motor["shaft"][0],cp*RHO*n**3*DIAM**5,places=3)
        self.assertAlmostEqual(motor["km"][0]*motor["power"][0]/v[0]/3.6,ENERGY)
        self.assertFalse(drive(self.curves,v,np.array([500.]))[1][0])

    def test_trim_lift_power(self):
        from wing_aero import BASE, evaluate, RHO
        from wing_check import panel, check
        for p in (BASE,np.array([.245,.49,23,3.8,3,.096,.082,.062])):
            d,ok,y,local,chords=evaluate(p[None,:],self.polars,self.curves,np.arange(8,14,.1),18)
            self.assertTrue(ok.any())
            j=np.argmax(np.where(ok,d["km"],0))
            r={k:z[0,j] for k,z in d.items()}
            self.assertTrue(.04<=r["sm"]<=.12)
            self.assertLess(r["err"],.0005)
            self.assertGreater(r["power"],r["shaft"])
            self.assertGreater(r["shaft"],r["v"]*r["drag"])
            weights=np.sqrt(.75**2-y**2)*np.pi/len(y)
            lift=.5*RHO*r["v"]**2*np.sum(local[0,j]*weights*chords[0])
            self.assertAlmostEqual(lift,r["mass"]*9.80665,delta=.005)
            self.assertAlmostEqual(r["neutral"]-r["cg"],r["mac"]*r["sm"])
            _,_,panel_margin,induced=check(panel(p),r["cl"])
            self.assertGreater(panel_margin,0)
            self.assertGreater(induced,0)

    def test_solid_and_pack(self):
        from wing_aero import BASE, evaluate
        from wing_model import model, m
        values,ok,*_=evaluate(BASE[None,:],self.polars,self.curves,np.array([9.5]))
        self.assertTrue(ok.item())
        solid=model(dict(params=BASE,mount=values["mount"].item(),pack=values["pack"].item()))
        self.assertEqual(len(solid.decompose()),1)
        self.assertAlmostEqual(solid.bounding_box()[4]-solid.bounding_box()[1],1500,places=3)
        pack=m.Manifold.cube((106.5,35,21.5),True).translate((1000*values["pack"].item(),0,0))
        self.assertLess((pack-solid).volume(),.001)

    def test_cubic_bend_and_locks(self):
        from wing_cage import cage,stations,GREVILLE
        from wing_recheck import apply_edit
        from wing_aero import BASE
        ref=dict(params=BASE)
        delta=np.zeros((4,7))
        flat=cage(ref,delta)
        delta[1]=65*GREVILLE**2
        delta[1,:2]=0
        raised=cage(ref,delta)
        x,z,c,t=stations(ref,raised,[0,.12,.45,.75])
        self.assertAlmostEqual(z[0],0)
        self.assertAlmostEqual(z[1],0)
        self.assertAlmostEqual(z[-1],.065)
        self.assertAlmostEqual(c[-1],BASE[0]*BASE[1])
        source=dict(status="wing-cage",id="sample",rows=[dict(cage=flat)])
        edit=dict(index=0,study="sample",cage=raised,offsetMm=delta[1].tolist())
        self.assertEqual(apply_edit(source,edit)["pins"],flat["pins"])
        edit["offsetMm"][0]=1
        with self.assertRaises(ValueError):
            apply_edit(source,edit)


if __name__=="__main__":
    unittest.main()

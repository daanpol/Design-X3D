import unittest
import numpy as np
from mx5_loads import study, solve, EVENTS, MASS, G, FRONT
from mx5_search import validate, feasible


class Wishbone(unittest.TestCase):
    def test_force_and_moment_equilibrium(self):
        data=study()
        p=data["points"]
        self.assertEqual(len(data["cases"]),7)
        for c in data["cases"]:
            f=c["forces"]
            for keys in [dict(tyre=1,tie=1,upper=1,ball=-1),dict(front=1,rear=1,ball=1,spring=1,bar=1)]:
                force=sum(sign*np.array(f[k]) for k,sign in keys.items())
                moment=sum(sign*np.cross(p[k],f[k]) for k,sign in keys.items())
                np.testing.assert_allclose(force,0,atol=1e-8)
                np.testing.assert_allclose(moment,0,atol=1e-6)
            self.assertLessEqual(max(c["mu"],c["rearMu"]),1.10)
        self.assertEqual(data["sweep"],32)

    def test_transfer(self):
        static,bump,brake,outer,trail,inner,single=study()["cases"]
        self.assertAlmostEqual(static["forces"]["tyre"][2],MASS*G*FRONT/2)
        for k,f in static["forces"].items():
            np.testing.assert_allclose(bump["forces"][k],3*np.array(f),atol=1e-7)
        self.assertLess(outer["forces"]["bar"][2],0)
        self.assertGreater(inner["forces"]["bar"][2],0)
        self.assertGreater(brake["forces"]["tyre"][2],static["forces"]["tyre"][2])
        self.assertAlmostEqual(single["forces"]["bar"][2],-700)
        with self.assertRaises(ValueError):
            solve(EVENTS[3],cg=1500)
        with self.assertRaises(ValueError):
            solve(("Impossible",.8,1.,1.,0.))

    def test_limits(self):
        self.assertFalse(feasible([dict(move=1.2,p95=10)]))
        self.assertFalse(feasible([dict(move=.9,p95=23)]))
        with self.assertRaises(ValueError):
            validate(dict(hash="a"),dict(hash="b"),[])


if __name__=="__main__":
    unittest.main()

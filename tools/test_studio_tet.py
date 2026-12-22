"""Constant axial traction and rejected fixture transfers for the Studio checker."""
import unittest
import numpy as np
from scipy.spatial import Delaunay
from studio_tet import solve


class Patch(unittest.TestCase):
    def setUp(self):
        self.p=np.indices((2,2,2)).reshape(3,-1).T.astype(float)*[6,2,2]
        self.t=Delaunay(self.p).simplices.copy()
        for cell in self.t:
            if np.linalg.det(self.p[cell[1:]]-self.p[cell[0]])<0:
                cell[[0,1]]=cell[[1,0]]
        self.job=dict(E=100000.,nu=0.,h=2,patches=[[[0,1,1,0]],[[6,1,1,1]],[[6,1,1,1]]],
                      loads=[dict(force=80,direction=1),dict(force=40,direction=0)])

    def test_tension_and_reversed_shared_patch(self):
        report=solve(self.p,self.t,self.job)
        self.assertEqual(len(report["checks"]),2)
        for c,expected in zip(report["checks"],[20,10]):
            self.assertAlmostEqual(c["peak"],expected)
            self.assertAlmostEqual(c["p95"],expected)
            self.assertAlmostEqual(c["maxMove"],6*expected/self.job["E"])
            self.assertLess(c["relative"],1e-8)

    def test_missing_patch(self):
        self.job["patches"][1][0][0]=16
        with self.assertRaisesRegex(ValueError,"original area"):
            solve(self.p,self.t,self.job)

    def test_overlap(self):
        self.job["patches"][1]=self.job["patches"][0]
        with self.assertRaisesRegex(ValueError,"overlap"):
            solve(self.p,self.t,self.job)


if __name__=="__main__":
    unittest.main()

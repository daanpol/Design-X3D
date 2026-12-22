"""Constant axial traction and rejected fixture transfers for the Studio checker."""
import unittest
import base64
import gzip
import struct
from unittest.mock import patch
import numpy as np
from scipy.spatial import Delaunay
from studio_tet import solve
from adaptive_tet import requests, regions_of_interest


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

    def test_exact_solution_and_forced_refinement(self):
        info=solve(self.p,self.t,{**self.job,"refinement":"always"})
        series=info["convergence"]
        self.assertEqual(series["status"],"stable")
        self.assertEqual(series["streak"],2)
        self.assertEqual(len(series["levels"]),3)
        for i,lev in enumerate(series["levels"]):
            data=gzip.decompress(base64.b64decode(info["layers"][i]))
            version,points,faces,n=struct.unpack_from("<4I",data)
            self.assertEqual((version,n),(1,2))
            self.assertEqual(len(data),16+12*(points+faces)+4*n*faces)
            fields=np.frombuffer(data,"<f4",offset=16+12*(points+faces)).reshape(n,-1)
            if i:
                previous=series["levels"][i-1]
                self.assertGreater(lev["cells"],previous["cells"])
                self.assertGreater(lev["marked"],0)
                for d,c in zip(lev["changes"],previous["checks"]):
                    self.assertLess(d["refinedSize"],c["localSize"])
            for j,value in enumerate([20.,10.]):
                np.testing.assert_allclose(fields[j],value,rtol=1e-6)
                self.assertAlmostEqual(lev["checks"][j]["maxMove"],6*value/self.job["E"])

    def test_disagreement_and_cell_limit(self):
        ref=[dict(peak=20,maxMove=.0012),dict(peak=10,maxMove=.0006)]
        job={**self.job,"reference":ref,"refinement":"auto"}
        self.assertNotIn("convergence",solve(self.p,self.t,job))
        crossing={**job,"ceilings":{"peak":20.1},"reference":[dict(peak=20.2,maxMove=.0012),ref[1]]}
        self.assertIn("LC1 peak",requests(crossing,[dict(peak=20,maxMove=.0012),ref[1]])[0])
        ref[1]["peak"]=15
        with patch("adaptive_tet.MAX_CELLS",10):
            info=solve(self.p,self.t,job)
        self.assertEqual(info["convergence"]["status"],"cell limit")
        self.assertEqual(info["convergence"]["triggers"],["LC2 peak"])
        self.assertEqual(info["cells"],len(self.t))

    def test_competing_sites_and_malformed_targets(self):
        xyz=np.array([[0,0,0],[0,0,.1],[7,0,0],[8,9,10]],float)
        self.assertEqual(regions_of_interest(xyz,np.array([20.,19.,18.,4.]),1.),[[0,0,0],[7,0,0]])
        job=dict(h=1,refinement="auto",reference=[dict(peak=3,maxMove=1,peakAt=[0,0,0])])
        triggers,sites=requests(job,[dict(peak=3.,maxMove=1.,peakAt=[0,0,3])])
        self.assertEqual(triggers,["LC1 location"])
        self.assertEqual(sites,[[0,0,0]])
        job["reference"][0]["peakAt"]=[0,float("nan"),0]
        with self.assertRaisesRegex(ValueError,"position"):
            requests(job,[dict(peak=3.,maxMove=1.)])


if __name__=="__main__":
    unittest.main()

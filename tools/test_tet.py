"""Solver patch test and checks on generated comparison files."""
import hashlib
import json
import unittest

import ngsolve as ng
import numpy as np
from scipy.spatial import Delaunay

from crosscheck import ROOT, common_samples, stats
from tet_solve import boundary, fem_mesh, stress, mises, E, NU


class MechanicalChecks(unittest.TestCase):
    def test_constant_tension(self):
        # Box extended in X with a traction of 23 MPa. Allow free Poisson
        # contraction on the four sides, impose its exact trace on x=0.
        p = np.indices((2,2,2)).reshape(3,-1).T.astype(float)*[6,3,2]
        t = Delaunay(p).simplices.copy()
        for cell in t:
            if np.linalg.det(p[cell[1:]]-p[cell[0]]) < 0:
                cell[[0,1]] = cell[[1,0]]
        faces = boundary(t)
        x = p[faces,0].mean(axis=1)
        tags = np.where(x==0,1,np.where(x==6,3,0))
        mesh = fem_mesh(p,t,faces,tags)
        self.assertAlmostEqual(ng.Integrate(1,mesh),36)
        space = ng.VectorH1(mesh, order=2, dirichlet="bottom")
        u,v = space.TnT()
        a = ng.BilinearForm(space,symmetric=True)
        a += ng.InnerProduct(stress(u),ng.Sym(ng.Grad(v)))*ng.dx
        a.Assemble()
        f = ng.LinearForm(space)
        f += 23*v[0]*ng.ds("seat")
        f.Assemble()
        solution = ng.GridFunction(space)
        exact = 23/E*ng.CF((ng.x,-NU*ng.y,-NU*ng.z))
        solution.Set(exact,definedon=mesh.Boundaries("bottom"))
        solution.vec.data += a.mat.Inverse(space.FreeDofs(),inverse="sparsecholesky")*(f.vec-a.mat*solution.vec)
        self.assertLess(ng.Integrate(ng.InnerProduct(solution-exact,solution-exact),mesh),1e-20)
        self.assertAlmostEqual(ng.Integrate(mises(solution),mesh)/36,23,places=7)

    def test_probes(self):
        fields = np.ones((2,3,2,1000))
        fields[0,0,1,1] = fields[1,2,0,3] = np.nan
        self.assertEqual(common_samples(fields).sum(),998)
        fields[0,0,0,:25] = np.nan
        with self.assertRaises(ValueError):
            common_samples(fields)
        self.assertEqual(stats(np.arange(1,101))["p95"],95)

    def test_reference(self):
        path = ROOT/"wwwroot/examples"
        report = json.loads((path/"compare.json").read_text())
        ref = json.loads((path/"balance-verification.json").read_text())
        self.assertGreaterEqual(report["common"],.99*report["total"])
        self.assertEqual(len(report["parts"]),3)
        for i,rec in enumerate(report["parts"]):
            self.assertEqual(rec["hash"],ref["parts"][i]["hash"])
            buf = (path/f"compare-{i}.bin").read_bytes()
            self.assertEqual(hashlib.sha256(buf).hexdigest(),rec["display"]["sha256"])
            self.assertGreater(rec["fine"]["cells"],rec["coarse"]["cells"])
            if i==2:
                self.assertGreater(rec["local"]["cells"],rec["fine"]["cells"])
                self.assertEqual(hashlib.sha256((path/"compare-local.bin").read_bytes()).hexdigest(),
                                 rec["localDisplay"]["sha256"])
            for mesh in (["coarse","fine","local"] if i==2 else ["coarse","fine"]):
                run = rec[mesh]
                self.assertLess(abs(run["volume"]/run["sourceVolume"]-1),.01)
                for k,case in enumerate(run["checks"]):
                    self.assertLess(case["relative"],1e-6)
                    np.testing.assert_allclose(case["applied"],[[0,0,-500],[0,280,0]][k],atol=1e-5)
                    np.testing.assert_allclose(case["reaction"],-np.array(case["applied"]),atol=1e-4)
                    self.assertLess(np.linalg.norm(case["momentError"]),.01)
                    self.assertGreater(case["work"],0)
                    self.assertLess(abs(case["gapPercent"]["move"]),6)
            self.assertLess(abs(rec["fine"]["checks"][0]["gapPercent"]["p95"]),6)


if __name__=="__main__":
    unittest.main()

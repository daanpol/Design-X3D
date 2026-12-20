"""Edge cases and randomized invariants for the four-objective planner."""
import unittest
from copy import deepcopy

import numpy as np
from engineering import zone
from panel_fem import solve
from panel_fit import validate
from pareto import (candidates, classify, frontier, matches, objectives,
                    regret, screen, setup, weights)
from test_engineering import config


def patch(rng,cols,rows):
    u,v = np.meshgrid(np.linspace(-1,1,cols),np.linspace(-1,1,rows))
    points = np.stack((65*u+3*v,40*v,.7*u*v+rng.uniform(-3,3,u.shape)),axis=-1).reshape(-1,3)
    source = dict(name="Sheared",cols=cols,rows=rows,points=points.tolist())
    return dict(schema="dx-panel-1",cols=cols,rows=rows,source=source,points=points.tolist(),
                direction=[0,0,1],pins=[cols+1],depth=9,fairness=0)


def study(base):
    n = len(base["points"])
    volume = validate(base)["expected_volume_mm3"]
    return dict(config=dict(limit=4.),domain=dict(pitch=2),locks={},floor=100,
                settings=config(),volume=volume,cases=[dict(index=0,shift=[0.]*n,depth=9.)])


class ParetoTests(unittest.TestCase):
    def test_infeasible_and_locked_out(self):
        for cases in ([],[dict(failed=["mass"],shift=[0.],index=0)],
                      [dict(failed=[],shift=[-1.],index=0)]):
            state = dict(locks={"0":0.},cases=cases)
            classify(state)
            self.assertEqual(state["front"],[])
            self.assertEqual(objectives([]).shape,(0,4))

    def test_random_frontiers_against_scalar_oracle(self):
        rng = np.random.default_rng(5501)
        for n in range(1,65):
            x = rng.integers(0,7,(n,4))
            oracle = [i for i,p in enumerate(x)
                      if not any(all(a<=b for a,b in zip(q,p)) and any(a<b for a,b in zip(q,p)) for q in x)]
            self.assertEqual(frontier(x),oracle)
            self.assertEqual(frontier(x),frontier(x*[100,.001,4,10]+1))
            self.assertTrue(np.all(np.isfinite(regret(x,weights([10,0,40,90])))))

    def test_duplicate_and_constant_axes(self):
        def row(i,wall):
            return dict(index=i,drag=.44,mass=1.2,deflection=.012,wall=wall,shift=[],failed=[])
        state = dict(locks={},cases=[row(0,4),row(1,5),row(2,5)])
        classify(state)
        self.assertEqual(state["front"],[1,2])
        for bad in ([0]*4,[1,2],[-1,2,3,4],[1,1,True,0],None,[101,0,0,0]):
            with self.assertRaises(ValueError):
                weights(bad)

    def test_pin_floor_and_domain_validation(self):
        base = patch(np.random.default_rng(1),5,4)
        state = study(base)
        plan = dict(weights=[50]*4,locks=[8],floor=75,anchor=0)
        for change in (dict(locks=[-1]),dict(locks=[6]),dict(locks=[10]),dict(locks=[True]),
                       dict(floor=59),dict(floor=101),dict(anchor=1),dict(anchor=True)):
            with self.assertRaises(ValueError):
                setup(deepcopy(state),base,dict(plan,**change))
        with self.assertRaisesRegex(ValueError,"fine CFD"):
            setup(dict(state,domain=dict(pitch=6)),base,plan)
        setup(state,base,plan)
        self.assertEqual(state["locks"],{"8":0.})
        other=deepcopy(state["cases"][0])
        other["index"]=1
        other["shift"][8]=1
        state["cases"].append(other)
        self.assertFalse(matches(other,state["locks"]))
        with self.assertRaisesRegex(ValueError,"locks"):
            setup(state,base,dict(plan,anchor=1,locks=[]))

    def test_fully_constrained_cage_never_moves(self):
        base = patch(np.random.default_rng(2),4,4)
        state = study(base)
        anchor,p = setup(state,base,dict(weights=[50]*4,floor=100,anchor=0,locks=[6,9,10]))
        with self.assertRaisesRegex(ValueError,"No new shape"):
            screen(state,base,anchor,p)
        state["floor"] = 75
        variants = list(candidates(state,base,anchor))
        self.assertEqual(len(variants),2)
        for shift,depth in variants:
            self.assertTrue(np.all(shift==0))
            self.assertLess(depth,base["depth"])
        state["settings"]["mass"]=.01
        with self.assertRaisesRegex(ValueError,"No new shape"):
            screen(state,base,anchor,p)

    def test_random_cages_preserve_projection_volume_and_bounds(self):
        rng = np.random.default_rng(2026)
        for _ in range(24):
            cols,rows = map(int,rng.integers(4,11,2))
            base = patch(rng,cols,rows)
            state = study(base)
            seed = state["cases"][0]
            state["locks"] = {str(cols+2):0.}
            state["floor"] = int(rng.integers(60,101))
            trials = list(candidates(state,base,seed))
            self.assertGreater(len(trials),0)
            for shift,depth in trials:
                net = shift.reshape(rows,cols)
                self.assertTrue(np.all(net[[0,-1],:]==0) and np.all(net[:,[0,-1]]==0))
                self.assertTrue(np.all(shift[[cols+1,cols+2]]==0))
                self.assertLessEqual(max(abs(shift)),4)
                self.assertGreaterEqual(depth,9*state["floor"]/100-1e-12)
            shift,depth = trials[-1]
            trial = dict(base,depth=depth,points=(np.array(base["points"])+shift[:,None]*base["direction"]).tolist())
            self.assertAlmostEqual(validate(trial,base)["expected_volume_mm3"],state["volume"]*depth/9,places=6)
            check=zone(base,state["settings"],shift)
            self.assertLessEqual(check["inward"],max(abs(shift))+1e-10)

    def test_solution_invariant_under_rigid_frame_change(self):
        rng = np.random.default_rng(815)
        for _ in range(8):
            base = patch(rng,6,6)
            q,_ = np.linalg.qr(rng.normal(size=(3,3)))
            self.assertAlmostEqual(np.linalg.det(q),1)
            offset = rng.uniform(-1000,1000,3)
            other = dict(base,direction=(np.array(base["direction"])@q).tolist(),
                         points=(np.array(base["points"])@q+offset).tolist())
            a,b = (solve(doc,config(),(10,8,2)) for doc in (base,other))
            for k in ("stress","deflection"):
                np.testing.assert_allclose(a["field"][k],b["field"][k],rtol=1e-7,atol=1e-9)
            np.testing.assert_allclose(np.array(a["reaction_n"])@q,b["reaction_n"],atol=1e-7)

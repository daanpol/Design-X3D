"""Mechanics patch tests and reproducible, offline constraints."""
from copy import deepcopy
from unittest import TestCase
import tempfile
import json
from pathlib import Path

import numpy as np
from engineering import (settings, checked_panel, dimensions, zone, reject, rank,
                         force, gate, screen)
from evolution import bind_screen, proposal
from panel_fem import GAUSS, SIGNS, strain_matrix, solve, material, mises
from test_panel import fixture
from test_evolution import settings as search_config
from test_surrogate import seed


def config(**overrides):
    cfg = dict(machine="H2D-single", load=500, young=2200, poisson=.35, density=1.24,
               stress=50, deflection=10, lift=.15, mass=300, wall=1, allowance=8,
               u0=25, u1=55, v0=35, v1=65)
    return settings({**cfg,**overrides})


class PanelElasticity(TestCase):
    def test_constant_strain_patch_on_skew_brick(self):
        points = SIGNS @ np.array([[3,1,.4],[.3,4,0],[0,.2,2]]) + [11,23,1]
        grad = np.array([[1,.3,2],[.4,2,1],[-1,3,5]])
        field = points @ grad.T + [4,5,6]
        for q in GAUSS:
            b,det = strain_matrix(points[None],q)
            self.assertGreater(det[0],0)
            np.testing.assert_allclose(b[0] @ field.ravel(),[1,2,5,.7,4,1],atol=1e-12)
            rotation = points @ (grad-grad.T)
            np.testing.assert_allclose(b[0] @ rotation.ravel(),0,atol=1e-12)
        with self.assertRaises(ValueError):
            strain_matrix(-points[None],GAUSS[0])

    def test_uniaxial_and_hydrostatic(self):
        d = material(1000,.3)
        stress = d @ [.01,-.003,-.003,0,0,0]
        np.testing.assert_allclose(stress,[10,0,0,0,0,0],atol=1e-12)
        np.testing.assert_allclose(mises(np.array([stress,[3,3,3,0,0,0],[0,0,0,2,0,0]])),
                                   [10,0,np.sqrt(12)])

    def test_balance_scaling_boundary_and_symmetry(self):
        doc = fixture()
        for p in doc["points"]:
            p[2] = 0
        a,b,c = [solve(doc,cfg,(10,10,2)) for cfg in
                 (config(),config(load=1000),config(young=4400))]
        self.assertAlmostEqual(b["deflection"],2*a["deflection"])
        self.assertAlmostEqual(b["stress"],2*a["stress"])
        self.assertAlmostEqual(c["deflection"],.5*a["deflection"])
        self.assertAlmostEqual(c["stress"],a["stress"])
        np.testing.assert_allclose(a["reaction_n"],[0,0,500],atol=1e-7)
        field = np.reshape(a["field"]["deflection"],(11,11))
        np.testing.assert_allclose(field,field[::-1,::-1],atol=1e-10)
        np.testing.assert_array_equal(field[[0,-1]],0)
        np.testing.assert_array_equal(field[:,[0,-1]],0)
        self.assertGreater(field[5,5],0)


class EngineeringLimits(TestCase):
    def test_invalid_inputs(self):
        for bad in [dict(poisson=.5),dict(load=True),dict(young=float("nan")),dict(density=-1),
                    dict(u1=20),dict(v1=35),dict(machine="../x"),dict(mass=0),dict(leader=1)]:
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                config(**bad)

    def test_geometry_and_failures(self):
        doc = fixture()
        a = dimensions(doc,5400,config())
        self.assertAlmostEqual(a["mass"],6.696)
        self.assertTrue(a["fits"])
        self.assertLess(a["wall"],doc["depth"])
        self.assertFalse(dimensions(dict(doc,depth=400),5400,config())["fits"])
        z = zone(doc,config(),[-9]*16)
        self.assertAlmostEqual(z["inward"],9)
        self.assertEqual(reject(dict(**z,**a,lift=-.16,stress=51,deflection=11),
                                config(mass=5,wall=3)),
                         ["allowance","wall","mass","stress","deflection","lift"])
        self.assertEqual(reject(dict(inward=8,lift=-.15),config()),[])

    def test_force_replay_and_mismatches(self):
        row = dict(run="a",geometry="b",drag=1,flow=dict(width=192))
        run = dict(status="tunnel",id="a",parent="b",input=row["flow"],drag=1,
                   trace=[dict(vertical=i) for i in range(16)])
        self.assertAlmostEqual(force(run,row),13.5)
        for override in [dict(id="z"),dict(input={}),dict(parent="z"),dict(trace=[]),dict(drag=.1)]:
            with self.assertRaises(ValueError):
                force(dict(run,**override),row)

    def test_no_silent_relaxation_or_coarse_substitution(self):
        cases = [dict(index=i,drag=d,score_n=s,failed=fail) for i,(d,s,fail) in enumerate(
            [(1,1,[]),(.6,.65,["allowance"]),(.7,.9,[]),(.8,.82,[])])]
        result = rank(cases)
        self.assertEqual(result["leader"],3)
        self.assertAlmostEqual(result["saving_pct"],20)
        self.assertIsNone(rank([dict(r,failed=["mass"]) for r in cases])["leader"])

    def test_reject_modified_pins_and_panel(self):
        base = fixture()
        row = dict(shift=[0.]*16)
        checked_panel(base,base,row,10)
        for i in [0,5,6]:
            doc = deepcopy(base)
            doc["points"][i][2] += 1
            r = deepcopy(row)
            if i!=6:
                r["shift"][i] = 1
            with self.assertRaises(ValueError):
                checked_panel(base,doc,r,10)

    def test_prefilter_skips_ranked_proposals(self):
        doc = fixture()
        cfg = search_config(method="guided")
        rows = seed(doc,cfg)
        first = proposal(doc,cfg,rows)[1]["shift"]
        second = proposal(doc,cfg,rows,accept=lambda x:list(x)!=first)[1]
        self.assertEqual(second["forecast"]["rejected"],1)
        self.assertNotEqual(second["shift"],first)
        with self.assertRaisesRegex(ValueError,"No untested"):
            proposal(doc,cfg,rows,accept=lambda x: False)
        self.assertFalse(gate(doc,5400,config(mass=1))(np.zeros(16)))
        self.assertFalse(gate(doc,5400,config(deflection=.00001))(np.zeros(16)))
        self.assertTrue(gate(doc,5400,config())(np.zeros(16)))

    def test_screen_bound_to_checkpoint(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            check = "a"*32
            state = dict(id="b"*32,panel_sha256="hash")
            report = dict(id=check,parent=state["id"],panel_sha256="hash",status="engineering",settings=config())
            (root/check).mkdir()
            (root/check/"report.json").write_text(json.dumps(report))
            bind_screen(root,state,check)
            self.assertEqual(state["screen"]["settings"],config())
            for override in [dict(id="c"*32),dict(panel_sha256="new")]:
                with self.assertRaises(ValueError):
                    bind_screen(root,dict(state,**override),check)
            with self.assertRaises(ValueError):
                screen(root/check,root/"out",dict(settings=config()))

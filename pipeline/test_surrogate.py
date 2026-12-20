"""Surrogate behaviour and search invariants, independent of CAD and the GPU."""
import unittest
from copy import deepcopy

import numpy as np
from evolution import extend, finalist, free_controls, proposal, verdict
from panel_fit import basis, validate
from surrogate import correction, cost, features, kernel, pool, posterior
from test_evolution import settings
from test_panel import fixture


def seed(doc, cfg):
    rows = [dict(index=0, shift=[0.]*len(doc["points"]), drag=1., drift=1.)]
    for drag in (1.2, .95):
        _, case = proposal(doc, cfg, rows)
        rows.append(dict(case, drag=drag, drift=.9))
    return rows


class SurrogateTests(unittest.TestCase):
    def test_distance_is_integrated_surface_movement(self):
        shape = (5, 7)
        shifts = np.random.default_rng(216).normal(size=(2, *shape))
        x = features(shifts, shape)
        # Compare against a separately sampled integral over the full parameter square.
        t = (np.arange(1001)+.5)/1001
        delta = basis(5)(t) @ (shifts[0]-shifts[1]) @ basis(7)(t).T
        self.assertAlmostEqual(np.linalg.norm(x[0]-x[1]), np.sqrt(np.mean(delta**2)), places=5)
        self.assertAlmostEqual(np.linalg.norm(features(np.full(shape, 4.), shape)), 4.)

    def test_spread_at_training_points_and_constant_forces(self):
        x = np.array([[-.1], [.2], [.5]])
        mean, sd = posterior(x, np.ones(3), np.full(3,.01),
                             np.array([[.2],[1.5]]), 1.)
        np.testing.assert_allclose(mean, 1.)
        self.assertGreater(sd[1], sd[0])
        self.assertTrue(np.all(sd>0))
        self.assertTrue(np.all(np.linalg.eigvalsh(kernel(x,x))>0))

    def test_guided_rounds_are_deterministic_bounded_and_distinct(self):
        doc = fixture()
        cfg = settings(method="guided")
        rows = seed(doc, cfg)
        self.assertEqual(rows, seed(doc, settings()))
        source = deepcopy(doc)
        for i in range(3,9):
            before = deepcopy(rows)
            trial, case = proposal(doc, cfg, rows)
            self.assertEqual(case, proposal(doc, cfg, rows)[1])
            self.assertEqual(before, rows)
            self.assertEqual(case["forecast"]["samples"], i)
            self.assertNotIn(case["shift"], [r["shift"] for r in rows])
            self.assertLessEqual(max(map(abs,case["shift"])), cfg["limit"])
            self.assertAlmostEqual(validate(trial)["expected_volume_mm3"],5400.)
            for k in np.flatnonzero(~free_controls(doc)):
                self.assertEqual(doc["points"][k],trial["points"][k])
            rows.append(dict(case, drag=1-i/100, drift=.5))
        self.assertEqual(doc,source)

    def test_sparse_cage(self):
        doc = dict(fixture(), pins=[5,6,9])
        cfg = settings(method="guided",axis="Z")
        candidates = pool(doc,cfg,free_controls(doc))
        self.assertEqual(len(candidates),17)
        rows = seed(doc,cfg)
        for i in range(3,9):
            _, case = proposal(doc,cfg,rows)
            self.assertNotIn(case["shift"], [r["shift"] for r in rows])
            rows.append(dict(case,drag=1.,drift=0.))

    def test_grid_discrepancy_matches_by_id_and_uses_only_paired_cases(self):
        rows = seed(fixture(), settings(method="guided"))
        fine = [dict(rows[k],drag=rows[k]["drag"]-.17) for k in (0,2,1)]
        x = features([row["shift"] for row in rows], (4,4))/8
        delta, sd = correction(rows,fine,x,x)
        np.testing.assert_allclose(delta,-.17)
        self.assertTrue(np.all(sd>0))
        _, case = proposal(fixture(), settings(method="guided"), rows, fine)
        f = case["forecast"]
        self.assertEqual(f["pairs"],3)
        self.assertAlmostEqual(f["fine_mean_n"],f["mean_n"]-.17)
        self.assertGreater(f["fine_spread_n"],f["spread_n"])

    def test_reweight_and_grid_promotion(self):
        cfg = settings(method="guided",penalty=50)
        self.assertEqual(cost(4,cfg,1.),.25)
        a = dict(index=0,drag=1.,drift=1.,movement_mm=0.,score_n=1.)
        b = dict(index=1,drag=.9,drift=1.,movement_mm=4.,score_n=1.15)
        self.assertEqual(verdict([a,b],[a,b])["leader"],0)
        first=dict(b,forecast=dict(correction_n=-.04,mean_n=.4))
        second=dict(b,drag=.92,forecast=dict(correction_n=-.17,mean_n=1.))
        self.assertIs(finalist([first,second],[a,b],cfg),second)

    def test_extension_preserves_settings_and_backfills_legacy_rows(self):
        doc = fixture()
        rows = seed(doc,settings())
        state=dict(config=settings(rounds=2), rows=rows, fine=deepcopy(rows), next=None, verdict={"leader":2})
        extend(state,doc,"old")
        self.assertEqual(state["config"],settings(method="guided",rounds=3))
        self.assertEqual(state["extension"]["inherited"],6)
        self.assertEqual(state["rows"][0]["movement_mm"],0.)
        with self.assertRaises(ValueError):
            extend(state,doc,"again")
        state.update(verdict=dict(leader=0),config=settings(rounds=4))
        with self.assertRaises(ValueError):
            extend(state,doc,"again")

    def test_method_and_penalty_guards(self):
        for k,v in (("method",None),("penalty",True),("penalty",float("nan")),("penalty",101)):
            with self.assertRaises(ValueError):
                settings(**{k:v})

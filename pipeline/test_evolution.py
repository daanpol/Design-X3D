"""Shape search invariants independent of a GPU and a CAD installation."""
import unittest
from copy import deepcopy

import numpy as np
from evolution import checked, envelope, key, measured, proposal, verdict
from panel_fit import validate
from test_panel import fixture


def settings(**overrides):
    defaults = dict(axis="X", speed=20, cycles=1, rounds=4, limit=8, machine="none")
    return checked({**defaults, **overrides})


class SearchTests(unittest.TestCase):
    def test_bounds_and_types(self):
        for k, v in (("speed", float("nan")), ("cycles", True), ("axis", "-X"),
                     ("rounds", 5), ("limit", 0), ("machine", "../models")):
            with self.subTest(field=k), self.assertRaises(ValueError):
                settings(**{k: v})
        for invalid in ("../results", "a"*31, "ABCDEF"*6, None):
            with self.assertRaises(ValueError):
                key(invalid)

    def test_reject_empty_design_space_and_thin_parts(self):
        doc = fixture()
        with self.assertRaisesRegex(ValueError, "pinned"):
            envelope(dict(doc, pins=[5, 6, 9, 10]), settings())
        with self.assertRaisesRegex(ValueError, "coarse cells"):
            envelope(dict(doc, depth=.1), settings())
        with self.assertRaisesRegex(ValueError, "machine travel"):
            envelope(dict(doc, depth=350), settings(machine="H2D-single"))

    def test_pattern_uses_both_sides_of_each_incumbent(self):
        doc = fixture()
        doc["depth"] = 12
        before = deepcopy(doc)
        expected = validate(doc)["expected_volume_mm3"]
        config = settings()
        domain = envelope(doc, config)
        bounds = np.array(domain["size"])/2
        rows = [dict(index=0, drag=2., shift=[0.]*16)]
        for idx, drag in enumerate([1., 3., 1.5, .9, .8, 1.1, 1.2, .7], 1):
            trial, r = proposal(doc, config, rows)
            self.assertEqual(r["origin"], [0, 0, 1, 1, 4, 4, 5, 5][idx-1])
            self.assertEqual(r["index"], idx)
            self.assertLessEqual(max(map(abs,r["shift"])), config["limit"])
            self.assertFalse(any(row["shift"] == r["shift"] for row in rows))
            for k, p in enumerate(trial["points"]):
                if k not in (6, 9, 10):
                    self.assertEqual(p, doc["points"][k])
                for offset in (0, -doc["depth"]):
                    position = np.array(p) + offset*np.array(doc["direction"])
                    self.assertTrue(np.all(abs(position - domain["center"]) <= bounds + 1e-8))
            self.assertAlmostEqual(validate(trial, doc)["expected_volume_mm3"], expected)
            rows.append(dict(r, drag=drag))
        self.assertEqual(doc, before)

    def test_one_free_point_and_clipping(self):
        doc = dict(fixture(), pins=[5, 6, 9])
        rows = [dict(index=0, drag=1., shift=[0.]*16)]
        for i in range(1,9):
            _, r = proposal(doc, settings(), rows)
            self.assertFalse(any(row["shift"] == r["shift"] for row in rows))
            self.assertEqual(sum(v != 0 for v in r["shift"]),1)
            rows.append(dict(r, drag=1./(i+1)))

    def test_run_must_match_parent_grid_and_origin(self):
        flow = dict(width=128, study="a"*32, speed=15)
        state = dict(next=dict(geometry="b"*32,flow=flow),
                     domain=dict(center=[4.,0.,0.],pitch=1.5))
        run = dict(id="c"*32, parent="b"*32,status="tunnel",input=flow,drag=.9,cd=.4,
                   mask=dict(center=[4.,0.,0.],pitch=1.5,volumeChange=.3),
                   drift=1,seconds=4,session="abc")
        self.assertEqual(measured(state,run)["drag"],.9)
        for override in [dict(parent="x"),dict(drag=-1),dict(input=dict(flow,speed=16)),
                         dict(mask=dict(run["mask"],center=[0.,0.,0.])),
                         dict(mask=dict(run["mask"],pitch=1.7))]:
            with self.assertRaises(ValueError):
                measured(state, {**run, **override})

    def test_warning_for_grid_reversal_and_drift(self):
        def row(i, drag):
            return dict(index=i, drag=drag, drift=2)
        coarse = [row(0, 1.), row(1, .9), row(2, .98)]
        fine = [row(0, 1.),row(2, .895),row(1, .9)]
        result = verdict(coarse, fine)
        self.assertEqual((result["leader"], result["coarse"]), (2,1))
        self.assertAlmostEqual(result["saving_pct"],10.5)
        self.assertEqual(len(result["warnings"]),3)
        self.assertEqual(verdict(coarse, coarse)["warnings"], [])

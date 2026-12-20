"""Offline checks for the optional Manifold vehicle benchmark."""
import importlib.util
import struct
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.append(str(Path(__file__).resolve().parents[1]/".work"/"car-lib"))


@unittest.skipUnless(importlib.util.find_spec("manifold3d"),"optional manifold3d car tools")
class VehicleTests(unittest.TestCase):
    def test_watertight_envelope_and_wheels(self):
        from car_shape import car, stl, BASE, BOUNDS
        rng=np.random.default_rng(108)
        for smooth in (False,True):
            for params in [BASE,[1.]*6,*rng.random((5,6)).tolist()]:
                body=car(params,smooth)
                self.assertEqual(len(body.decompose()),1)
                np.testing.assert_allclose(body.bounding_box(),BOUNDS,atol=.001,rtol=0)
                data=stl(body)
                count=struct.unpack_from("<I",data,80)[0]
                self.assertEqual(len(data),84+count*50)
                vertices=np.frombuffer(data,offset=84,dtype=[("normal","<3f4"),("points","<9f4"),("attr","<u2")])
                self.assertTrue(np.all(np.isfinite(vertices["normal"])))
                xyz=vertices["points"].reshape(-1,3)
                for axle in (825,3475):
                    for y in (-900,900):
                        self.assertTrue(np.any(np.all(xyz==[axle,y,0],axis=1)))

    def test_volume_and_crown(self):
        from car_shape import BASE, car
        original=car(BASE)
        params=[.782,.839,.094,.65,.218,.441]
        smooth=car(params,True)
        broad=car(params,True,True)
        self.assertGreater(broad.volume(),smooth.volume())
        self.assertGreater(smooth.volume(),original.volume())
        for bad in ([2]*6,[0]*7,[-1]*6,[np.nan]*6):
            with self.assertRaises(ValueError):
                car(bad)

    def test_reject_smaller_volume_area_and_missing_grid(self):
        from car_study import ranked
        def row(index,drag,vol,area):
            return dict(index=index,volume=vol,runs={"256":dict(drag=drag,frontalMm2=area)})
        base=row(0,100,10,9)
        rows=[base,row(1,70,9.999,9),row(2,75,11,8.99),row(3,81,10,9),dict(volume=11,runs={})]
        self.assertEqual([x["index"] for x in ranked(rows,256)],[3,0])

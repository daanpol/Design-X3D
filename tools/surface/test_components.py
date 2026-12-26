"""Synthetic assembly tests. No scan files or saved revisions required."""
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile
import base64
import json
import subprocess as sp
import unittest

import numpy as np
from scipy.spatial.transform import Rotation

from component_model import Unsupported, audit, layout, measured_map
from worker import FC, digest, surface


def fixture():
    legs = []
    for side in (-1,1):
        extra = dict(end=64,large=15,small=13,step=46,opening=10) if side<0 else None
        legs.append(dict(side=side,station=80,joint=22,join=44,taper=38,phase=.1,
                         flat=16,crest=17.5,r=12,s=15,axis=[0,1,0],bend=27,bias=-.7,
                         start=26,finish=32,rim=17,extra=extra))
    legs[1].update(shoulder=18,waist=16,pads=[
        dict(sign=1,lo=14,hi=21,half=17,face=21,base=12),
        dict(sign=-1,lo=12,hi=22,half=8,face=20,base=13)])
    handle = dict(angle=-.75,height=42,split=48,gauge=3,crown=56,neck=5,head=7,washer=8,
                  phase=.1,width=10,mid=43.5,knee=14,bend=34,upper=63.5,tip=115,
                  tipZ=63.5,tabEnd=17,tabWidth=4,tabZ=29)
    ears = [dict(quarter=i,reach=18,low=-3,high=3,depth=4) for i in (0,3)]
    profile = dict(radius=20,stem=11,root=2,roof=33,edge=9,collar=21,collarSide=-1,
                   ears=ears,gland=8,band=10,seat=38,legs=legs,handle=handle)
    rotation = Rotation.from_euler('xyz',[21,34,72],degrees=True).as_matrix().tolist()
    return dict(profile=profile,frame=dict(rotation=rotation,translation=[31,-127,82]))


class ComponentTests(unittest.TestCase):
    def test_incomplete_fit(self):
        plan = dict(features=[],review=dict(frame=None))
        with self.assertRaisesRegex(Unsupported,'elbow'):
            layout(plan,None,None)

    def test_nearest_and_unassigned(self):
        points = np.array([[0,0,0],[1,0,0],[0,1,0]],float)
        p = np.vstack([points,points+[0,0,3],points+[0,0,8]])
        f = np.arange(9).reshape(3,3)
        labels,gaps = measured_map((p[:6],f[:2]),[1,1],(p,f),.5)
        np.testing.assert_array_equal(labels,[1,2,0])
        np.testing.assert_allclose(gaps,[0,0,5],atol=1e-8)

    def test_reimport_and_corrupt_part(self):
        with TemporaryDirectory() as work:
            root = Path(work)
            data = fixture()
            (root/'assembly.json').write_text(json.dumps(data))
            result = sp.run([FC,str(Path(__file__).with_name('component_cad.py')),work],
                            capture_output=True)
            self.assertEqual(result.returncode,0,result.stderr[-1400:])
            parts = json.loads((root/'checked.json').read_text())
            self.assertEqual(len(parts),10)
            v,f,n = [],[],0
            for part in parts:
                points,faces = surface(root/'parts'/(part['file']+'.stl'))
                v.append(points)
                f.append(faces+n)
                n += len(points)
            mesh = np.vstack(v),np.vstack(f)
            info = audit(root,mesh,mesh,20)
            self.assertEqual(info['pairs'],45)
            self.assertEqual(info['badEdges'],0)
            self.assertAlmostEqual(info['coverage'],1)
            self.assertEqual(info['archiveHash'],digest(root/'parts.zip'))
            self.assertEqual(len(base64.b64decode(info['nearby'])),len(mesh[1]))
            labels = np.frombuffer(base64.b64decode(info['assignment']),np.uint8)
            with ZipFile(root/'parts.zip') as archive:
                self.assertEqual(len(archive.namelist()),21)
                self.assertIsNone(archive.testzip())
                for i,part in enumerate(info['parts'],1):
                    self.assertTrue(part['closed'])
                    self.assertEqual(part['shells'],1)
                    self.assertEqual(part['badEdges'],0)
                    self.assertLess(abs(part['meshVolume']/part['volume']-1),.005)
                    start = part['start']
                    self.assertTrue((labels[start:start+part['count']]==i).all())
                    for ext in ('.step','.stl'):
                        path = root/'parts'/(part['file']+ext)
                        self.assertEqual(archive.read(path.name),path.read_bytes())
            # Removing even one facet must prevent a new success result.
            path = root/'parts'/(parts[0]['file']+'.stl')
            damaged = bytearray(path.read_bytes()[:-50])
            damaged[80:84] = ((len(damaged)-84)//50).to_bytes(4,'little')
            path.write_bytes(damaged)
            with self.assertRaisesRegex(ValueError,'closure'):
                audit(root,mesh,mesh,20)


if __name__=='__main__':
    unittest.main()

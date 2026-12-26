"""Solid edits with independently generated and rotated input, including a failed join."""
import json
from pathlib import Path
import subprocess as sp
from tempfile import TemporaryDirectory
import unittest
from uuid import uuid4

import numpy as np

from component_edit import apply,validate_edit,Unsupported
from component_model import audit
from scan_fit import write_mesh
from test_components import fixture
from worker import FC,digest,surface


class EditTests(unittest.TestCase):
    def test_strict_commands(self):
        for command in [
            {}, {'kind':'start'}, {'kind':'merge','part':1,'other':1},
            {'kind':'merge','part':1,'other':True}, {'kind':'merge','part':1,'other':3},
            {'kind':'merge','part':1,'other':2,'file':'x'},
            {'kind':'split','part':1,'normal':[.8,0,0],'offset':1},
            {'kind':'split','part':1,'normal':[1,0,0],'offset':float('nan')},
            {'kind':'bore','part':1,'through':[[0]*3]*2,'diameter':1},
            {'kind':'bore','part':1,'through':[[1]*3,[0]*3],'diameter':-1},
        ]:
            with self.subTest(command=command), self.assertRaises(Unsupported):
                validate_edit(command,2)
        validate_edit({'kind':'start'},0)

    @classmethod
    def setUpClass(cls):
        temp = TemporaryDirectory()
        cls.addClassCleanup(temp.cleanup)
        cls.jobs = Path(temp.name)
        cls.parent = root = cls.jobs/str(uuid4())
        root.mkdir()
        data = fixture()
        (root/'assembly.json').write_text(json.dumps(data))
        sp.run([FC,str(Path(__file__).with_name('component_cad.py')),str(root)],check=True,capture_output=True)
        v,f,n = [],[],0
        for part in json.loads((root/'checked.json').read_text()):
            points,faces = surface(root/'parts'/(part['file']+'.stl'))
            v.append(points)
            f.append(faces+n)
            n += len(points)
        cls.mesh = np.vstack(v),np.vstack(f)
        write_mesh(root/'source.stl',*cls.mesh)
        cls.fingerprint = digest(root/'source.stl')
        cls.meta = dict(mode='history',sourceHash=cls.fingerprint,cleanHash=cls.fingerprint)
        cls.audit = audit(root,cls.mesh,cls.mesh,20)
        cls.native = digest(root/'model.FCStd')
        cls.save(root,cls.audit,dict(frame=data['frame']))

    @classmethod
    def save(cls,root,result,history):
        history.update(nativeHash=digest(root/'model.FCStd'),title='Synthetic assembly')
        (root/'report.json').write_text(json.dumps(dict(**cls.meta,status='components',audit=result,history=history)))

    def revise(self,parent,command):
        target = self.jobs/str(uuid4())
        target.mkdir()
        (target/'parent.txt').write_text(parent.name)
        result,history = apply(target,self.mesh,self.mesh,self.meta,command)
        self.save(target,result,history)
        self.assertEqual(digest(self.parent/'model.FCStd'),self.native)
        self.assertEqual(result['badEdges'],0)
        self.assertTrue(all(p['closed'] and p['shells']==1 for p in result['parts']))
        self.assertEqual(result['archiveHash'],digest(target/'parts.zip'))
        return target,result,history['operations']

    def test_split_then_join(self):
        # Split the long straight side of the left elbow.
        command = dict(kind='split',part=3,normal=[1,0,0],offset=-52)
        child,result,ops = self.revise(self.parent,command)
        self.assertEqual(result['solids'],11)
        self.assertLess(ops[0]['deltaVolume'],0)
        self.assertEqual(result['pairs'],55)
        _,again,ops = self.revise(child,dict(kind='merge',part=3,other=4))
        self.assertEqual(again['solids'],10)
        self.assertEqual(ops[0]['command'],command)
        self.assertEqual(ops[1]['parent'],child.name)
        self.assertAlmostEqual(again['volume']/self.audit['volume'],1,places=5)

    def test_join_different_groups(self):
        _,result,ops = self.revise(self.parent,dict(kind='merge',part=2,other=3))
        self.assertEqual(result['solids'],9)
        self.assertEqual(result['pairs'],36)
        self.assertGreater(ops[0]['deltaVolume'],0)
        self.assertAlmostEqual(ops[0]['gap'],.032,places=5)

    def test_bore_and_rejections(self):
        command = dict(kind='bore',part=1,through=[[-22,0,0],[22,0,0]],diameter=10)
        _,result,ops = self.revise(self.parent,command)
        self.assertEqual(result['solids'],10)
        self.assertAlmostEqual(-ops[0]['deltaVolume'],np.pi*25*ops[0]['depth'],delta=.1)
        for invalid in [dict(command,diameter=41),dict(kind='merge',part=2,other=6),
                        dict(kind='split',part=1,normal=[1,0,0],offset=5000)]:
            with self.subTest(invalid=invalid), self.assertRaises(Unsupported):
                self.revise(self.parent,invalid)
        self.assertEqual(digest(self.parent/'model.FCStd'),self.native)


if __name__=='__main__':
    unittest.main()

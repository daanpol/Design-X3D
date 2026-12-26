"""Regression cases built independently from FreeCAD geometry, with no supplied fit parameters."""
from pathlib import Path
import math
import unittest
import subprocess as sp
from tempfile import TemporaryDirectory
import numpy as np

from worker import FC, surface
from scan_fit import clean, infer, write_mesh, references
from history_model import parameters, revise
from scan_history import history, read


class HistoryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        temp = TemporaryDirectory()
        cls.addClassCleanup(temp.cleanup)
        cls.root = Path(temp.name)
        sp.run([FC,str(Path(__file__).with_name('history_fixtures.py')),str(cls.root)],check=True)
        v,f = surface(cls.root/'flange.stl')
        v += np.random.default_rng(42).normal(0,.009,v.shape)
        write_mesh(cls.root/'noisy.stl',v,f)

    def plan(self,name):
        v,f,stats = clean(*surface(self.root/(name+'.stl')))
        return parameters(infer(v,f,stats['span']))

    def test_pipe_ends(self):
        for name,run,branch in [('tee',38,21.6),('thin',34,14.4),('barrel',32,0),
                                ('blind',None,None),('blocked',None,None)]:
            v,f = surface(self.root/(name+'.stl'))
            for noise in (0,.02):
                with self.subTest(name=name,noise=noise):
                    q,t,c = clean(v+np.random.default_rng(42).normal(0,noise,v.shape),f)
                    plan = infer(q,t,c['span'])
                    if run is None:
                        self.assertTrue(plan is None or plan['kind']!='joint')
                        continue
                    self.assertEqual(plan['kind'],'joint')
                    self.assertAlmostEqual(plan['runBore'],run,delta=.04)
                    self.assertAlmostEqual(plan['branchBore'],branch,delta=.04)
        for edit in ({'RunBore':52.5},{'RunBore':20},{'BranchBore':31.2},{'BossDiameter':20}):
            with self.assertRaises(ValueError):
                revise(self.plan('tee'),edit)

    def test_pipe_readback(self):
        source = self.root/'tee.stl'
        prior = self.root/'pipe-base'
        for job in (prior,self.root/'pipe-edited'):
            job.mkdir()
            (job/'source.stl').write_bytes(source.read_bytes())
            if job!=prior:
                (job/'plan.json').write_bytes((prior/'plan.json').read_bytes())
                (job/'edits.json').write_text('{"BranchBore":24,"RunBore":36,"StemRootRadius":3}')
                (job/'parent.txt').write_text('pipe-base')
            history(job,surface(source),'fresh')
            report = read(job/'report.json')
            self.assertEqual(report['status'],'solid' if job==prior else 'edited')
            self.assertIn(report['history']['solidcraft'],('parametric','unavailable'))
            audit = report['audit']
            self.assertTrue(audit['closed'])
            self.assertEqual(audit['badEdges'],0)
            self.assertEqual(audit['solids'],1)
            self.assertTrue(audit['saddles'])
            dims = [38,21.6,7,4.7] if job==prior else [36,24,8,3.5]
            a,b = audit['passages']
            self.assertEqual([a['ports'],b['ports']],[2,1])
            np.testing.assert_allclose([a['diameter'],b['diameter'],a['wall'],b['wall']],dims,atol=.01)
            if job==prior:
                self.assertLess(audit['reverse']['p95'],.02)
                self.assertLess(audit['forward']['p95'],.02)

    def test_intersecting_cylinders(self):
        for i,r in enumerate([2.7,1.4,0]):
            v,f = surface(self.root/('joint%d.stl'%i))
            for noise in (0,.01,.02):
                with self.subTest(radius=r,noise=noise):
                    q,t,c = clean(v+np.random.default_rng(42).normal(0,noise,v.shape),f)
                    plan = infer(q,t,c['span'])
                    if not r:
                        self.assertTrue(plan is None or plan['kind']!='joint')
                        continue
                    self.assertEqual(plan['kind'],'joint')
                    self.assertAlmostEqual(plan['radius'],r,delta=.05)
                    self.assertAlmostEqual(plan['stem'],22,delta=.1)
                    self.assertAlmostEqual(plan['barrel'],40,delta=.1)
                    with self.assertRaises(ValueError):
                        revise(parameters(plan),{'StemRootRadius':20})

    def test_saddle_rebuild(self):
        source = self.root/'joint1.stl'
        prior = self.root/'joint-base'
        for job in (prior,self.root/'joint-edited'):
            job.mkdir()
            (job/'source.stl').write_bytes(source.read_bytes())
            if job!=prior:
                (job/'plan.json').write_bytes((prior/'plan.json').read_bytes())
                (job/'edits.json').write_text('{"StemRootRadius":2.1}')
                (job/'parent.txt').write_text('joint-base')
            history(job,surface(source),'fresh')
            report = read(job/'report.json')
            self.assertEqual(report['status'],'solid' if job==prior else 'edited')
            self.assertTrue(report['audit']['closed'])
            self.assertEqual(report['audit']['solids'],1)
            self.assertTrue(report['history']['groups'][-1]['ranges'])
            frame = report['history']['frame']
            np.testing.assert_allclose(frame['translation'],[63,-51,38],atol=.01)
            self.assertAlmostEqual(np.linalg.det(frame['rotation']),1)
            self.assertIn(report['history']['solidcraft'],('parametric','unavailable'))
            for patch in report['audit']['saddles']:
                self.assertAlmostEqual(patch['radius'],1.4 if job==prior else 2.1,delta=.01)

    def test_rounds_and_bevels(self):
        for name,expected in [('noisy',[6,1.5,1,1]),('washer',[2.5,1.2]),('bevel',[4]),
                              ('plate',[]),('spindle',[]),('mount',[9,1.6,2.5,1,1,1,1])]:
            with self.subTest(name=name):
                plan = self.plan(name)
                treatments = plan['finishes']
                np.testing.assert_allclose([x['size'] for x in treatments],expected,atol=.035)
                for x,size in zip(treatments,expected):
                    self.assertEqual(x['type'],'fillet' if size in (2.5,6,9) else 'chamfer')

    def test_sections_and_lofts(self):
        self.assertEqual(self.plan('plate')['kind'],'stack')
        self.assertEqual(len(self.plan('spindle')['features']),3)
        for name in ('horn','oval'):
            self.assertEqual(self.plan(name)['kind'],'loft')

    def test_planar_open_scan_and_debris(self):
        v = np.array([[0,0,0],[20,0,0],[0,20,0],[.001,0,2],[0,.001,2],[0,0,2]],float)
        f = np.array([[0,1,2],[0,1,2],[0,0,1],[3,4,5]])
        q,t,c = clean(v,f)
        self.assertEqual(c['removed'],3)
        self.assertEqual(c['movement'],0)
        self.assertIsNone(infer(q,t,20))
        self.assertIsNone(references(q,t,20))

    def test_quarter_elbows(self):
        from copy import deepcopy
        from quarter_fixture import quarter_scan
        from elbow import guided
        from feature_review import selections
        from scan_history import save
        import base64

        # A rotated reducer, a larger uniform bend and a gap between two straight legs.
        for curved,reduced,scale in [(True,True,1),(True,False,1.7),(False,True,.85)]:
            v,f,c = clean(*quarter_scan(curved,reduced,scale))
            plan = parameters(references(v,f,c['span']))
            bends = [g for g in plan['features'] if g['form']=='elbow']
            self.assertEqual(len(bends),int(curved))
            if not curved:
                self.assertIsNone(guided(plan,v,f,[1,2]))
                continue
            g = bends[0]
            self.assertAlmostEqual(g['radius'],28*scale,delta=.06)
            ids = np.frombuffer(base64.b64decode(g['faces']),'<u4')
            self.assertEqual(g['samples'],len(np.unique(ids)))
            self.assertLess(ids.max(),len(f))
            self.assertLess(g['median'],.025*scale)
            self.assertAlmostEqual(g['angle'],90,delta=.1)
            for pair in ([1,1],[1,0],[1,g['label']],[1,False]):
                with self.assertRaises(ValueError):
                    guided(deepcopy(plan),v,f,pair)
            for include in ([g['run']+1,g['label']],[g['branch']+1,g['label']]):
                with self.assertRaises(ValueError):
                    selections(deepcopy(plan),dict(include=include))
            for edit in ({g['r']:5},{g['bias']:20}):
                with self.assertRaises(ValueError):
                    revise(deepcopy(plan),edit)

        # Start from an earlier interpretation, select the two legs and keep a manual edit.
        prior = self.root/'elbow-source'
        prior.mkdir()
        source = prior/'source.stl'
        write_mesh(source,*quarter_scan())
        v,f,c = clean(*surface(source))
        plan = references(v,f,c['span'])
        g = plan['features'].pop()
        self.assertEqual(g['form'],'elbow')
        parameters(plan)
        saved = self.root/'guided-bend'
        saved.mkdir()
        (saved/'source.stl').write_bytes(source.read_bytes())
        (saved/'parent.txt').write_text('elbow-source')
        save(saved/'plan.json',plan)
        save(saved/'edits.json',dict(include=[1,2],fitElbow=[2,1],Cylinder1Diameter=22))
        history(saved,surface(source),'history')
        draft = read(saved/'report.json')
        self.assertEqual(draft['status'],'reviewing')
        self.assertEqual(draft['history']['focus'],g['label'])
        self.assertFalse((saved/'model.step').exists())
        self.assertTrue(draft['history']['fields']['Cylinder1Diameter']['edited'])
        built = self.root/'built-elbow'
        built.mkdir()
        for filename in ['source.stl','plan.json']:
            (built/filename).write_bytes((saved/filename).read_bytes())
        (built/'parent.txt').write_text('guided-bend')
        save(built/'edits.json',dict(include=[1,2,g['label']],Elbow1Radius=29))
        history(built,surface(source),'history')
        result = read(built/'report.json')
        self.assertEqual(result['status'],'partial')
        self.assertTrue(result['audit']['valid'])
        self.assertEqual(result['audit']['faces'],3)
        self.assertEqual(result['audit']['solids'],0)
        self.assertEqual(result['history']['fields']['Cylinder1Diameter']['value'],22)
        self.assertEqual(result['history']['fields']['Elbow1Radius']['value'],29)

    def test_feature_review(self):
        import base64
        from copy import deepcopy
        from feature_review import selections
        from open_fixture import open_scan
        prior = self.root/'open'
        prior.mkdir()
        source = prior/'source.stl'
        write_mesh(source,*open_scan())
        history(prior,surface(source),'fresh')
        report = read(prior/'report.json')
        self.assertEqual(report['status'],'reviewing')
        self.assertFalse((prior/'model.FCStd').exists())
        plan = read(prior/'plan.json')
        labels = base64.b64decode(plan['review']['labels'])
        self.assertEqual(len(labels),report['triangles']-report['cleanup']['removed'])
        self.assertGreater(plan['review']['coverage'],.90)
        run,branch,plane,blend = plan['features']
        for item in plan['features']:
            self.assertEqual(labels.count(item['label']),item['samples'])
        self.assertAlmostEqual(run['diameter'],44,delta=.05)
        self.assertAlmostEqual(branch['diameter'],22,delta=.05)
        self.assertEqual(plane['form'],'plane')
        self.assertEqual(blend['form'],'blend')
        self.assertEqual(blend['grade'],'check')
        self.assertAlmostEqual(blend['radius'],2.2,delta=.05)
        self.assertEqual((blend['run'],blend['branch']),(0,1))
        for selection in (None,[],[5],[True],[1,1],[1,4],[2,4]):
            with self.assertRaises(ValueError):
                selections(deepcopy(plan),{'include':selection})
        for edit in ({'Saddle1Radius':12},{'Cylinder1Diameter':21},{'origin':2}):
            with self.assertRaises(ValueError):
                revise(deepcopy(plan),edit)

        job = self.root/'open-edited'
        job.mkdir()
        (job/'source.stl').write_bytes(source.read_bytes())
        (job/'plan.json').write_bytes((prior/'plan.json').read_bytes())
        (job/'edits.json').write_text('{"include":[1,2,4],"Saddle1Radius":2.5}')
        (job/'parent.txt').write_text('open')
        history(job,surface(source),'fresh')
        edited = read(job/'report.json')
        self.assertEqual(edited['status'],'partial')
        self.assertEqual(edited['history']['parent'],'open')
        self.assertTrue(edited['audit']['valid'])
        self.assertEqual(edited['audit']['solids'],0)
        self.assertFalse((job/'model.sc').exists())
        self.assertTrue(edited['history']['patches'][2]['skip'])
        self.assertEqual(edited['history']['review'],plan['review'])
        field = edited['history']['fields']['Saddle1Radius']
        self.assertEqual(field['value'],2.5)
        self.assertEqual(field['detected'],plan['fields']['Saddle1Radius']['value'])
        self.assertFalse((prior/'model.step').exists())

    def test_edits(self):
        p = self.plan('flange')
        revise(p,{'Fillet1':7})
        revise(p,{'Chamfer2':1.7})
        self.assertEqual(p['fields']['Fillet1']['value'],7)
        for n in (False,0,-1,math.inf,'100 mm'):
            with self.assertRaises(ValueError):
                revise(p,{'Fillet1':n})

    def test_noisy_reopen_and_edit(self):
        original = self.root/'noisy.stl'
        for i in range(2):
            job = self.root/str(i)
            job.mkdir()
            (job/'source.stl').write_bytes(original.read_bytes())
            if i:
                (job/'plan.json').write_bytes((self.root/'0/plan.json').read_bytes())
                (job/'parent.txt').write_text('0')
                (job/'edits.json').write_text('{"Fillet1":7,"Chamfer2":2}')
            history(job,surface(original),'fresh')
            report = read(job/'report.json')
            self.assertEqual(report['status'],'edited' if i else 'solid')
            self.assertEqual(report['audit']['solids'],1)
            self.assertTrue(report['audit']['closed'])
            self.assertTrue((job/'model.FCStd').is_file())
            sc = report['history']['solidcraft']
            self.assertIn(sc,['parametric','unavailable'])
            if sc=='parametric':
                self.assertTrue((job/'model.sc').is_file())
            if not i:
                self.assertLess(report['audit']['forward']['p95'],.03)
                first = report['audit']['sha256']
            else:
                self.assertNotEqual(first,report['audit']['sha256'])


if __name__=='__main__':
    unittest.main()

"""Regression gates for independent comparison, including the second load case."""
import unittest
from copy import deepcopy
from redesign_check import compare,validate_gpu,Unsupported


class Checks(unittest.TestCase):
    def setUp(self):
        self.spec=dict(loads=[[250,4],[150,3]],saving=30,rise=5,motion=.15,stress=50)
        cases=[dict(maxMove=.1,relative=.0001,imbalance=.00001,peakAt=[0,0,0],p99=20,peak=32,
                    reaction=v) for v in [[0,0,250],[0,-150,0]]]
        levels=[dict(cells=1000*i,cases=deepcopy(cases),solver='WebGPU',h=108/res,res=res,
                     dims=[res,round(46*res/108),round(14*res/108)],fixedFaces=40,loadFaces=40,
                     areas=[1.],corrected=0,depth=0)
                for i,res in enumerate([162,216],1)]
        tet=deepcopy(levels)
        for level in tet:
            for c in level['cases']:
                c['relative']=1e-10
        self.models={k:dict(webgpu=deepcopy(levels),ngsolve=deepcopy(tet)) for k in ['source','design']}

    def test_valid(self):
        self.assertTrue(compare(self.models,self.spec,30)['structural'])
        self.assertFalse(compare(self.models,self.spec,29.99)['structural'])

    def test_bad_grid_and_missing_case(self):
        levels=self.models['source']['webgpu']
        stock=dict(size=[108,46,14],holes=[1])
        validate_gpu(levels,stock,self.spec)
        with self.assertRaises(Unsupported):
            validate_gpu(levels[::-1],stock,self.spec)
        levels[1]['cases'].pop()
        with self.assertRaises(Unsupported):
            validate_gpu(levels,stock,self.spec)

    def test_each_gate(self):
        for solver,level,k,value,why in [
            ('ngsolve',1,'maxMove',.1051,'motion increase'),
            ('webgpu',0,'p99',24,'did not converge'),
            ('webgpu',1,'p99',28,'solver disagreement'),
            ('ngsolve',1,'p99',50,'stress limit'),
            ('webgpu',1,'reaction',[0,-148,0],'imbalance'),
            ('ngsolve',0,'relative',.01,'residual')]:
            data=deepcopy(self.models)
            data['design'][solver][level]['cases'][1][k]=value
            result=compare(data,self.spec,30)
            self.assertFalse(result['structural'])
            self.assertTrue(any(why in s and 'case 2' in s for s in result['issues']))


if __name__=='__main__':
    unittest.main()

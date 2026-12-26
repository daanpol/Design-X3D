"""Independent cases for the separate-shell and coaxial interface gates."""
import unittest
import numpy as np
from shell_fit import interfaces,shells
from component_model import Unsupported


class ShellTests(unittest.TestCase):
    def test_partial_or_reversed(self):
        v=np.array([[x,y,z] for x in (0,1) for y in (0,1) for z in (0,1)],float)
        t=np.array([[0,1,3],[0,3,2],[4,6,7],[4,7,5],[0,4,5],[0,5,1],
                    [2,3,7],[2,7,6],[0,2,6],[0,6,4],[1,5,7],[1,7,3]])
        pts=np.vstack((v,v*2+2))
        two=shells((pts,np.vstack((t,t+8))))
        self.assertEqual([x[-1] for x in two],[8.,1.])
        for bad in (t[1:],t[:,::-1]):
            with self.assertRaises(Unsupported):
                shells((pts,np.vstack((t,bad+8))))

    @staticmethod
    def mate(center,axis,r):
        bore=dict(center=[4,5,2],radius=5,axis=[0,0,1],half=4,cut=True)
        pin=dict(center=center,radius=r,axis=axis,half=6,cut=False)
        interfaces([dict(cylinders=[f]) for f in (bore,pin)])
        return bore

    def test_finite_overlap(self):
        m=self.mate([4.03,5,3],[0,0,-1],4.8)
        self.assertEqual(m['mate'],2)
        self.assertAlmostEqual(m['overlap'],8.)
        self.assertAlmostEqual(m['axisError'],.03)

    def test_near_misses(self):
        for center,axis,r in [([4,5,20],[0,0,1],4.8),([4,5,2],[0,1,0],4.8),
                              ([4,5,2],[0,0,1],5.2),([4.3,5,2],[0,0,1],4.8),
                              ([4,5,2],[0,0,1],1.2),([4.18,5,2],[.02,0,.9998],4.8)]:
            self.assertNotIn('mate',self.mate(center,axis,r))


if __name__=='__main__':
    unittest.main()

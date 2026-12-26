"""Independent passage checks on the two STEP readbacks in scanner coordinates."""
import json
from pathlib import Path
import FreeCAD
import Part


def audit_passages(shape,folder):
    plan = Path(folder)/'plan.json'
    if not plan.is_file():
        return []
    spec = json.loads(plan.read_text())
    if spec.get('kind')!='joint' or 'RunBore' not in spec['fields']:
        return []
    if len(shape.Solids)!=1:
        raise ValueError('A pipe fitting must be one solid.')
    solid = shape.Solids[0]
    def dim(key):
        return spec['fields'][key]['value']
    origin = FreeCAD.Vector(*spec['origin'])
    x,y,z = [FreeCAD.Vector(*axis) for axis in spec['axes']]
    result = []
    def check(key,axis,base,length,outer,stations):
        r = dim(key)/2
        # The complete test cylinder must clear material, including the junction.
        eps = min(.001,r*.01)
        probe = Part.makeCylinder(r-eps,length,base,axis)
        if solid.common(probe).Volume>1e-6:
            raise ValueError('Blocked passage on STEP readback.')
        # Check material on both sides at each port. An absent wall would also
        # pass an empty-volume test, e.g. if the wrong outside body was cut.
        for t in stations:
            center = base+axis*t
            for sign in (-1,1):
                inside = center+y*(sign*(r-eps))
                outside = center+y*(sign*(r+min(eps,(outer-r)/2)))
                if solid.isInside(inside,1e-7,False) or not solid.isInside(outside,1e-7,False):
                    raise ValueError('Passage diameter disagrees with STEP.')
        result.append(dict(key=key,diameter=2*r,wall=outer-r,ports=len(stations)))
    start = origin-x*dim('BossOffset')
    length = dim('BarrelLength')
    inset = min(dim('BossOffset'),length-dim('BossOffset'))*.05
    check('RunBore',x,start,length,dim('BarrelDiameter')/2,[inset,length-inset])
    if 'BranchBore' in spec['fields']:
        h = dim('BossHeight')
        check('BranchBore',z,origin,h,dim('BossDiameter')/2,[(h+dim('BarrelDiameter')/2)/2])
    return result

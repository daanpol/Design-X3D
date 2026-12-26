"""A small shared dimensional plan for the FreeCAD and SolidCraft back ends."""
import math


def parameters(plan):
    fields = {}
    groups = []
    def group(title):
        groups.append(dict(title=title,keys=[]))

    def add(key, label, value, signed=False, unit='mm'):
        fields[key] = dict(label=label,value=round(float(value),7),signed=signed,unit=unit)
        groups[-1]['keys'].append(key)
        return key

    if plan['heights']:
        group('Section spacing')
    plan['layers'] = [add('Rise%d'%(i+1),'Height %02d'%(i+1),h)
                      for i,h in enumerate(plan['heights'])]
    for i,f in enumerate(plan['features'],1):
        if plan['kind']=='stack':
            label = ('Bore' if f['form']=='circle' else 'Pocket') if f['cut'] else (
                'Base' if i==1 else 'Boss')
        else:
            label = 'Profile' if plan['kind']=='loft' else 'Cylinder'
        prefix = label+str(i)
        f['title'] = '%s %02d'%(label,i)
        group(f['title'])
        if f['form']=='surface':
            f['h'] = add(prefix+'Height','Length',f['height'])
            f['d'] = add(prefix+'Diameter','Diameter',f['diameter'])
            f['sweep'] = add(prefix+'Sweep','Arc',f['arc'],unit='deg')
            continue
        if f['form']=='circle':
            f['d'] = add(prefix+'Diameter','Diameter',f['dims'][0])
        if f['form']=='rectangle':
            f['w'] = add(prefix+'Width','Width',f['dims'][0])
            f['l'] = add(prefix+'Depth','Depth',f['dims'][1])
        if plan['kind']=='loft' or i>1:
            for j,k in enumerate(('X','Y')):
                value = f['xy'][j]
                f[k] = add(prefix+k,'Centre '+k,value if abs(value)>.00001 else 0,True)
    for i,finish in enumerate(plan.get('finishes',[]),1):
        name = finish['type'].title()
        target = finish['targets'][0]
        part = plan['features'][target['idx']]['title']
        if 'side' in target:
            n = len(finish['targets'])
            area = '1 corner' if n==1 else str(n)+' corners'
        else:
            area = part+(' upper rim' if target['end']==-1 else ' lower rim')
        finish['title'] = name+' · '+area
        group(finish['title'])
        groups[-1]['finish'] = finish['type']
        finish['key'] = add(name+str(i),'Radius' if name=='Fillet' else 'Distance',finish['size'])
    plan.update(fields=fields,groups=groups)
    return plan


def revise(plan,values):
    if not isinstance(values,dict) or not values:
        raise ValueError('Specify at least one editable dimension.')
    for key,v in values.items():
        field = plan['fields'][key]
        low,high = (-100000 if field['signed'] else .001), (360 if field['unit']=='deg' else 100000)
        if type(v) not in (int,float) or not low<=v<=high or not math.isfinite(v):
            raise ValueError('Invalid dimension.')
        field.update(value=v,edited=True)


def order(plan):
    return sorted(plan['features'],key=lambda f:f['cut'])


def extent(plan,f):
    layers = plan['layers']
    return layers[:f['start']],layers[f['start']:f['end']]


def edge_points(plan,finish):
    """Pick in the current local frame. Recompute after each browser edit."""
    def value(key):
        return plan['fields'][key]['value']
    for target in finish['targets']:
        idx = target['idx']
        f = plan['features'][idx]
        z,h = extent(plan,f)
        base = sum(map(value,z))
        height = sum(map(value,h))
        x,y = (value(f[k]) if k in f else 0 for k in ('X','Y'))
        a = math.radians(f['angle'])
        c,s = math.cos(a),math.sin(a)
        if 'side' in target:
            level = base+height/2
            sides = [target['side']]
        else:
            level = base+(height if target['end']==-1 else 0)
            if f['form']=='circle':
                r = value(f['d'])/2
                yield [x+.6*r,y+.8*r,level]
                continue
            # A tangent chain is followed around previously rounded corners.
            rounded = {tuple(p['side']) for g in plan['finishes'] if g['type']=='fillet'
                       for p in g['targets'] if p['idx']==idx and 'side' in p}
            sides = [(1,0)] if len(rounded)==4 else [(1,0),(-1,0),(0,1),(0,-1)]
        for dx,dy in sides:
            u,v = dx*value(f['w'])/2,dy*value(f['l'])/2
            yield [x+c*u-s*v,y+c*v+s*u,level]

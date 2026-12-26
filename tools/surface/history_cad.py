"""Native, dependency-free document. Called only with a server-generated plan."""
import json
import sys
from pathlib import Path
import FreeCAD as App
import Part
import Sketcher
import PartDesign
from history_model import order,extent,edge_points,saddle_point

V = App.Vector


def placement(spec):
    m = App.Matrix()
    for j,row in enumerate(spec['axes'],1):
        for i,value in enumerate(row,1):
            setattr(m,'A%d%d'%(i,j),value)
    return App.Placement(V(*spec['origin']),App.Rotation(m))


def features(doc,spec):
    sheet = doc.addObject('Spreadsheet::Sheet','Dimensions')
    sheet.Label = '01  |  Dimensions'
    for i,text in enumerate(('Parameter','Value','Origin')):
        col = 'ABC'[i]
        sheet.set(col+'1',text)
        sheet.setColumnWidth(col,(210,130,165)[i])
    sheet.setBackground('A1:C1',(.15,.26,.34))
    sheet.setForeground('A1:C1',(1.,1.,1.))
    skipped = {k for f,g in zip(spec['features'],spec['groups']) if f.get('skip') for k in g['keys']}
    visible = [(k,value) for k,value in spec['fields'].items() if k not in skipped]
    for j,(key,field) in enumerate(visible,2):
        row = str(j)
        sheet.set('A'+row,key)
        sheet.set('B'+row,'=%.9f %s'%(field['value'],field['unit']))
        sheet.setAlias('B'+row,key)
        sheet.setBackground('B'+row,(1.,.86,.66) if field.get('edited') else (.77,.93,.9))
        sheet.set('C'+row,'Manual edit' if field.get('edited') else 'Fitted to scan')
    doc.recompute()
    def ref(name):
        return sheet.Name+'.'+name
    def total(keys):
        return ' + '.join(map(ref,keys)) or '0 mm'
    def item(kind,label):
        obj = doc.addObject(kind,kind.split('::')[-1])
        obj.Label = label
        group.addObject(obj)
        obj.Visibility = False
        return obj
    def position(obj,f,z):
        obj.setExpression('Placement.Base.z',z)
        for k in ('X','Y'):
            if k in f:
                obj.setExpression('Placement.Base.'+k.lower(),ref(f[k]))
    def add_group(spec,name):
        g = doc.addObject('App::Part','Component')
        g.Label = name
        g.Placement = placement(spec)
        return g
    def elbow(f):
        from math import pi,cos,sin
        # The arc endpoints are measurements of the outside skin. Leave the
        # inside open. Every section references the common support diameters.
        r,s = ['('+ref(spec['features'][f[k]]['d'])+' / 2)' for k in ('run','branch')]
        bend,middle = ref(f['r']),ref(f['bias'])
        sections = []
        for i in range(9):
            u = i/8
            theta = u*pi/2
            x,y = -sin(theta),-cos(theta)
            h = u*u*(3-2*u)
            radius = '(%s * %.10f + %s * %.10f + %s * %.10f)'%(r,1-h,s,h,middle,16*(u*(1-u))**2)
            arc = item('Part::Circle','Elbow section %02d'%(i+1))
            # Part::Circle clamps negative start angles to zero. Rotate the
            # local arc frame so both sides of the measured strip survive.
            arc.Angle1,arc.Angle2 = 0,2*f['half']
            frame = App.Rotation(V(x,y,0),V(0,0,1),V(),'XYZ')
            arc.Placement = App.Placement(V(),frame.multiply(App.Rotation(V(0,0,1),-f['half'])))
            arc.setExpression('Radius',radius)
            for axis,leg,d in [('x',s,x),('y',r,y)]:
                expr = '%s - %s - (%s - %s) * %.12f'%(bend,leg,bend,radius,-d)
                arc.setExpression('Placement.Base.'+axis,expr)
            sections.append(arc)
        skin = item('Part::Loft','Elbow · outer surface')
        skin.Sections = sections
        skin.Solid = skin.Ruled = skin.Closed = False
        return skin
    def saddle(f):
        run,branch = [ref(spec['features'][f[k]]['d']) for k in ('run','branch')]
        main = item('Part::Cylinder','Barrel support')
        main.setExpression('Radius',run+' / 2')
        main.setExpression('Height',run+' * 4')
        main.Placement = App.Placement(V(),App.Rotation(V(0,1,0),90))
        main.setExpression('Placement.Base.x','-2 * '+run)
        neck = item('Part::Cylinder','Branch support')
        neck.setExpression('Radius',branch+' / 2')
        neck.setExpression('Height',run+' * 2')
        stock = item('Part::Fuse','Orthogonal supports')
        stock.Base,stock.Tool = main,neck
        body = item('PartDesign::Body','Saddle construction')
        base = body.newObject('PartDesign::FeatureBase','Stock')
        base.BaseFeature = stock
        doc.recompute()
        idx = next(i for i,e in enumerate(base.Shape.Edges,1) if 'BSpline' in e.Curve.TypeId)
        fillet = body.newObject('PartDesign::Fillet','SaddleFillet')
        fillet.Base = (base,['Edge%d'%idx])
        fillet.setExpression('Radius',ref(f['r']))
        base.Visibility = False
        doc.recompute()
        surface = item('PartDesign::SubShapeBinder','Blend surface')
        faces = ['Face%d'%i for i,face in enumerate(fillet.Shape.Faces,1)
                 if isinstance(face.Surface,Part.BSplineSurface)]
        if not faces:
            raise ValueError('No saddle face on the supports.')
        surface.Support = [(body,faces)]
        # Keep only the measured arc in the output, never the temporary solids.
        sector = item('Part::Cylinder','Observed arc')
        sector.setExpression('Radius',run+' * 2')
        sector.setExpression('Height',run+' * 2')
        sector.Angle = f['arc']
        sector.Placement = App.Placement(V(),App.Rotation(V(0,0,1),f['start']))
        result = item('Part::Common','Trimmed saddle')
        result.Base,result.Tool = surface,sector
        return result
    tips = []
    if spec['kind']=='joint':
        group = add_group(spec,'02  |  Barrel and boss')
        barrel = item('Part::Cylinder','Barrel')
        barrel.Placement = App.Placement(V(),App.Rotation(V(0,1,0),90))
        barrel.setExpression('Placement.Base.x','-'+ref('BossOffset'))
        barrel.setExpression('Radius',ref('BarrelDiameter')+' / 2')
        barrel.setExpression('Height',ref('BarrelLength'))
        boss = item('Part::Cylinder','Upright boss')
        boss.setExpression('Radius',ref('BossDiameter')+' / 2')
        boss.setExpression('Height',ref('BossHeight'))
        join = item('Part::Fuse','Intersecting cylinders')
        join.Base,join.Tool = barrel,boss
        join.Refine = True
        body = item('PartDesign::Body','Saddle')
        stock = body.newObject('PartDesign::FeatureBase','Stock')
        stock.BaseFeature = join
        doc.recompute()
        p = Part.Vertex(V(*saddle_point(spec)))
        dist,idx = min((e.distToShape(p)[0],i) for i,e in enumerate(stock.Shape.Edges,1))
        if dist>.001:
            raise ValueError('Could not locate the barrel intersection.')
        blend = body.newObject('PartDesign::Fillet','SaddleFillet')
        blend.Base = (stock,['Edge%d'%idx])
        blend.setExpression('Radius',ref('StemRootRadius'))
        stock.Visibility = False
        blend.Visibility = True
        tip = body
        for key,label in (('RunBore','Barrel passage'),('BranchBore','Branch passage')):
            if key not in spec['fields']:
                continue
            drill = item('Part::Cylinder',label+' tool')
            drill.setExpression('Radius',ref(key)+' / 2')
            if key=='RunBore':
                drill.Placement = App.Placement(V(),App.Rotation(V(0,1,0),90))
                drill.setExpression('Placement.Base.x','-'+ref('BossOffset')+' - 1 mm')
                drill.setExpression('Height',ref('BarrelLength')+' + 2 mm')
            else:
                # The smaller branch ends inside the barrel void at the centre line.
                drill.setExpression('Height',ref('BossHeight')+' + 1 mm')
            cut = item('Part::Cut',label)
            cut.Base,cut.Tool = tip,drill
            cut.Refine = True
            tip = cut
        tips.append((group,tip))
    elif spec['kind']=='references':
        for f in spec['features']:
            if f.get('skip'):
                continue
            group = add_group(f,f['title'])
            if f['form']=='plane':
                tip = item('Part::Plane','Planar reference')
                tip.setExpression('Length',ref(f['w']))
                tip.setExpression('Width',ref(f['h']))
                tip.setExpression('Placement.Base.z',ref(f['offset']))
                tips.append((group,tip))
                continue
            if f['form']=='elbow':
                tips.append((group,elbow(f)))
                continue
            if f['form']=='blend':
                tips.append((group,saddle(f)))
                continue
            edge = item('Part::Circle','Measured arc')
            edge.setExpression('Radius',ref(f['d'])+' / 2')
            edge.Angle1 = 0
            edge.setExpression('Angle2',ref(f['sweep']))
            tip = item('Part::Extrusion','Fitted cylindrical surface')
            tip.Base = edge
            tip.DirMode = 'Custom'
            tip.Dir = V(0,0,1)
            tip.setExpression('LengthFwd',ref(f['h']))
            tip.Solid = False
            tips.append((group,tip))
    elif spec['kind']=='loft':
        group = add_group(spec,'02  |  Loft')
        curves = []
        for i,f in enumerate(spec['features']):
            if f['form']=='circle':
                obj = item('Part::Circle',f['title'])
                obj.setExpression('Radius',ref(f['d'])+' / 2')
            else:
                obj = item('Sketcher::SketchObject',f['title'])
                spline = Part.BSplineCurve()
                spline.interpolate(Points=[V(x,y,0) for x,y in f['pts']],PeriodicFlag=True)
                obj.addGeometry(spline,False)
            position(obj,f,ref('Rise1')+' * %d / %d'%(i,len(spec['features'])-1))
            curves.append(obj)
        tip = item('Part::Loft','Smooth section loft')
        tip.Sections = curves
        tip.Solid = True
        tips.append((group,tip))
    else:
        group = add_group(spec,'02  |  Recovered part')
        tip = None
        for f in order(spec):
            z,h = extent(spec,f)
            offset = total(z)
            if f['form']=='circle':
                o = item('Part::Cylinder',f['title'])
                o.setExpression('Radius',ref(f['d'])+' / 2')
                position(o,f,offset)
            else:
                o = item('Part::Box',f['title'])
                rot = App.Rotation(V(0,0,1),f['angle'])
                o.Placement = App.Placement(V(),rot)
                o.setExpression('Length',ref(f['w']))
                o.setExpression('Width',ref(f['l']))
                o.setExpression('Placement.Base.z',offset)
                for k,dx,dy in zip('XY',rot.multVec(V(1,0,0)),rot.multVec(V(0,1,0))):
                    base = ref(f[k]) if k in f else '0 mm'
                    o.setExpression('Placement.Base.'+k.lower(),
                        '%s - %s * (%.13f) - %s * (%.13f)'%(base,ref(f['w']),dx/2,ref(f['l']),dy/2))
            o.setExpression('Height',total(h))
            if tip is None:
                tip = o
            else:
                op = item('Part::Cut' if f['cut'] else 'Part::Fuse',
                          ('Cut ' if f['cut'] else 'Join ')+f['title'])
                op.Base,op.Tool = tip,o
                op.Refine = True
                tip = op
        if spec.get('finishes'):
            doc.recompute()
            body = item('PartDesign::Body','Edge treatments')
            base = body.newObject('PartDesign::FeatureBase','Stock')
            base.BaseFeature = tip
            # FeatureBase otherwise drops the placement of uncut primitives.
            base.setExpression('Placement',tip.Name+'.Placement')
            tip = base
            for finish in spec['finishes']:
                doc.recompute()
                selections = []
                for p in edge_points(spec,finish):
                    vertex = Part.Vertex(V(*p))
                    distance,index = min((e.distToShape(vertex)[0],i)
                                         for i,e in enumerate(tip.Shape.Edges,1))
                    if distance>.01:
                        raise ValueError('Edge pick lost after edit.')
                    selections.append('Edge%d'%index)
                rounded = finish['type']=='fillet'
                feature = body.newObject('PartDesign::Fillet' if rounded else 'PartDesign::Chamfer',
                                         finish['type'].title())
                feature.Label = finish['title']
                feature.Base = (tip,selections)
                feature.setExpression('Radius' if rounded else 'Size',ref(finish['key']))
                tip.Visibility = False
                tip = feature
            doc.recompute()
            tip.Visibility = True
            tip = body
        tips.append((group,tip))
    doc.recompute()
    for group,tip in tips:
        for obj in group.Group:
            obj.Visibility = obj==tip
    return tips,sheet,visible


def build(folder):
    spec = json.loads((folder/'plan.json').read_text())
    doc = App.newDocument('Reconstruction')
    tips,_,visible = features(doc,spec)
    names = [(g.Name,o.Name) for g,o in tips]
    doc.saveAs(str(folder/'model.FCStd'))
    App.closeDocument(doc.Name)
    doc = App.openDocument(str(folder/'model.FCStd'))
    doc.recompute()
    surfaces = spec['kind']=='references'
    def validate():
        if any('Invalid' in o.State for o in doc.Objects):
            raise ValueError('A history operation did not recompute.')
        shapes = []
        for name,obj in names:
            s = doc.getObject(obj).Shape.copy()
            if s.isNull() or not s.isValid() or not s.Faces or (not surfaces and len(s.Solids)!=1):
                raise ValueError('Invalid feature result.')
            if surfaces and s.Solids:
                raise ValueError('A construction solid escaped the reference group.')
            s.Placement = doc.getObject(name).Placement.multiply(s.Placement)
            shapes.append(s)
        return Part.makeCompound(shapes) if len(shapes)>1 else shapes[0]
    shape = validate()
    if surfaces:
        # A partial circle with a clamped angle can still form a valid loft.
        # Check each end of every bend after reopening the native document.
        from math import radians
        for f,(_,name) in zip((g for g in spec['features'] if not g.get('skip')),names):
            if f['form']!='elbow':
                continue
            sections = doc.getObject(name).Sections
            for arc,key in zip((sections[0],sections[-1]),('run','branch')):
                leg = spec['features'][f[key]]
                expected = spec['fields'][leg['d']]['value']*radians(f['half'])
                if abs(arc.Shape.Length-expected)>.0001:
                    raise ValueError('The elbow profile failed its arc length check.')
    if not surfaces:
        for obj in doc.Objects:
            if obj.TypeId=='Part::Cut' and obj.Shape.Volume>=obj.Base.Shape.Volume-1e-8:
                raise ValueError('A cut missed its stock.')
        shape.check(True)
    # Exercise a spreadsheet change after actual serialization and restore in memory.
    sheet = doc.Dimensions
    before = sheet.getContents('B2')
    amount = visible[0][1]['value']
    sheet.set('B2','%.10f mm'%(amount*1.001))
    doc.recompute()
    if abs(validate().Area-shape.Area)<1e-10:
        raise ValueError('Spreadsheet edit had no effect.')
    sheet.set('B2',before)
    doc.recompute()
    if abs(validate().Area-shape.Area)>max(.0001,shape.Area*1e-6):
        raise ValueError('Spreadsheet undo changed the model.')
    shape.exportStep(str(folder/'model.step'))


if __name__=='__main__':
    build(Path(sys.argv[1]).resolve())

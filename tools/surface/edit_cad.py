"""Parametric component operations, run by the bundled FreeCAD Python."""
import json
from pathlib import Path
import math
import sys

from component_cad import App,Part,V,Z,pose,validate,publish


def ensure(ok, explanation):
    if not ok:
        raise ValueError(explanation)


def faces_for_join(a,b,max_gap):
    # Only bridge the area shared by two close, parallel, opposing planar faces.
    distance = a.distToShape(b)[0]
    ensure(distance<=max_gap,'These parts are too far apart. Choose adjacent mating faces.')
    candidates = []
    for fa in a.Faces:
        if not isinstance(fa.Surface,Part.Plane):
            continue
        n = fa.normalAt(0,0)
        for fb in b.Faces:
            if not isinstance(fb.Surface,Part.Plane) or n.dot(fb.normalAt(0,0))>-.999999999:
                continue
            h = (fb.CenterOfMass-fa.CenterOfMass).dot(n)
            if h<0 or abs(h-distance)>1e-5 or h>max_gap:
                continue
            mate = fb.copy()
            mate.translate(-n*h)
            overlap = fa.common(mate)
            if not overlap.isNull():
                candidates.extend((f,n,h) for f in overlap.Faces if f.Area>1e-4)
    ensure(candidates,'No shared planar interface. Choose two parts with opposed flat faces.')
    # A split across a through hole creates disjoint coplanar contact patches.
    # Join all patches of this plane or a slit survives on one side of the hole.
    anchor,n,h = max(candidates,key=lambda x:x[0].Area)
    faces = [f for f,d,z in candidates if d.dot(n)>.999999999 and abs(z-h)<1e-6
             and abs((f.CenterOfMass-anchor.CenterOfMass).dot(n))<1e-6]
    return faces,n,h


def run(root):
    data = json.loads((root/'operation.json').read_text())
    frame,R,parts,edit = (data[key] for key in ('frame','radius','parts','edit'))
    gap = R*.0008
    mat = App.Matrix()
    for i,row in enumerate(frame['rotation'],1):
        for j,k in enumerate(row,1):
            setattr(mat,'A%d%d'%(i,j),k)
    scan = App.Placement(V(*frame['translation']),App.Rotation(mat))
    kind = edit['kind']
    doc = App.openDocument(str(root/'base.FCStd')) if parts else App.newDocument('Components')
    doc.recompute()
    checks = {}
    detail = {}
    def item(typ,label):
        obj = doc.addObject('Part::'+typ,typ)
        group.addObject(obj)
        obj.Label = label
        obj.Visibility = False
        return obj
    def output(obj,name,direction,note):
        doc.recompute()
        validate(obj.Shape,name)
        obj.Visibility = True
        checks[obj.Name] = obj.Shape.Volume
        return dict(tip=obj.Name,group=group.Name,name=name,direction=list(direction),note=note)
    def boolean(typ,label,stock,tool):
        obj = item(typ,label)
        obj.Base,obj.Tool = stock,tool
        # Refining a split can corrupt a rolling fillet even when isValid() passes.
        obj.Refine = False
        return obj

    if kind=='start':
        group = doc.addObject('App::Part','Component')
        group.Placement = scan
        base = item('Feature','Verified STEP base')
        shape = Part.read(str(root/'base.step'))
        validate(shape,'imported base')
        s = shape.Solids[0].copy()
        s.Placement = scan.inverse().multiply(s.Placement)
        base.Shape = s
        parts.append(output(base,'Scan body',V(),'Reopened solid. Original feature history remains in the parent revision.'))
        detail['title'] = 'Imported checked body'
    else:
        i = edit['part']-1
        part = parts[i]
        group = doc.getObject(part['group'])
        base = doc.getObject(part['tip'])
        base.Visibility = False
        s = base.Shape.Solids[0]
        bounds = s.BoundBox
        span = bounds.DiagonalLength
        centre = bounds.Center
        direction = V(*part['direction'])
        label = part['name']
        for info in parts:
            shape = doc.getObject(info['tip']).Shape
            validate(shape,info['name'])
            ensure(abs(shape.Volume/info['volume']-1)<.0002,'The native geometry no longer matches the parent.')
            checks[info['tip']] = info.pop('volume')

    if kind=='merge':
        j = edit['other']-1
        second = parts[j]
        other = doc.getObject(second['tip'])
        other.Visibility = False
        t = other.Shape.Solids[0]
        faces,n,h = faces_for_join(s,t,min(.25,2.1*gap))
        # All component groups are in the same scan frame. Keep both feature
        # trees in one Part so the fusion and subsequent edits remain local.
        from_group = doc.getObject(second['group'])
        if from_group!=group:
            for obj in list(from_group.Group):
                from_group.removeObject(obj)
                group.addObject(obj)
            for info in parts:
                if info['group']==from_group.Name:
                    info['group'] = group.Name
            doc.removeObject(from_group.Name)
        area = sum(f.Area for f in faces)
        stock = [base,other]
        if h>1e-7:
            for face in faces:
                faceBase = item('Feature','Shared mating face')
                faceBase.Shape = face
                bridge = item('Extrusion','Fill modelling gap')
                bridge.Base = faceBase
                bridge.DirMode = 'Custom'
                bridge.Dir = n
                bridge.LengthFwd = h
                bridge.Solid = True
                stock.append(bridge)
        union = item('MultiFuse','Join components')
        union.Shapes = stock
        union.Refine = False
        name = (label+' + '+second['name'])[:64]
        group.Label = name
        parts[i] = output(union,name,(direction+V(*second['direction']))*.5,
                         'Manual join at a shared flat face. Only the modelling gap was filled.')
        added = union.Shape.Volume-s.Volume-t.Volume
        ensure(abs(added-area*h)<max(.001,area*h*.0005),'The joined volume differs from the shared face extrusion.')
        parts.pop(j)
        detail.update(title='Joined '+name,faceArea=area,patches=len(faces),gap=h)
    elif kind=='split':
        n = V(*edit['normal'])
        n.normalize()
        off = edit['offset']-n.dot(centre)
        ensure(abs(off)<span/2,'The plane misses the selected part.')
        child = []
        for sign,letter in ((-1,'A'),(1,'B')):
            rot = App.Rotation(Z,n*(-sign))
            tool = item('Box','Split plane '+letter)
            tool.Length = tool.Width = tool.Height = 3*span
            p = centre+n*(off+sign*gap)+rot.multVec(V(-1.5*span,-1.5*span,0))
            tool.Placement = App.Placement(p,rot)
            obj = boolean('Cut','Plane split '+letter,base,tool)
            child.append(output(obj,label[:60]+' '+letter,direction+n*(sign*R*.65),
                'Manual split. The new planar face is inferred. A small modelling clearance separates the halves.'))
            ensure(obj.Shape.Volume>.005*s.Volume,'One half is a sliver. Move the plane inward.')
        loss = s.Volume-sum(checks[c['tip']] for c in child)
        ensure(0<loss<s.Volume*.02,'The split removes too much solid. Move the plane or choose a larger part.')
        parts[i:i+1] = child
        detail.update(title='Split '+label,gap=2*gap)
    elif kind=='bore':
        a,b = [V(*p) for p in edit['through']]
        n = b-a
        length = n.Length
        n.normalize()
        r = edit['diameter']/2
        ensure(r<span*.45 and .01<length<=span*1.1 and (a-centre).Length<span*1.1,
               'Check the bore size and both end points.')
        # Require a full supporting ring along the proposed centreline.
        # The user supplies a design diameter. Never infer a bore from a cap.
        mid = (a+b)*.5
        start = mid-n*(span*1.5)
        rot = App.Rotation(Z,n)
        line = Part.makeLine(start,start+n*(span*3)).common(s)
        ensure(len(line.Edges)==1,'Place the bore in one continuous thickness of solid material.')
        u,v = [p.Point for p in line.Edges[0].Vertexes]
        for k in range(1,10):
            c = u+(v-u)*(k/10)
            for m in range(24):
                t = m*math.pi/12
                p = c+rot.multVec(V(math.cos(t),math.sin(t),0))*(r+gap)
                ensure(s.isInside(p,1e-6,False),'This bore would break through a side wall. Reduce the diameter or move the axis.')
        tool = item('Cylinder','Manual bore diameter')
        tool.Radius,tool.Height = r,3*span
        tool.Placement = pose(start,n)
        obj = boolean('Cut','Straight passage',base,tool)
        parts[i] = output(obj,label,direction,'Manual straight bore. Diameter and axis are design inputs. Check both wall sections.')
        removed = s.Volume-obj.Shape.Volume
        ensure(removed>0 and any(isinstance(f.Surface,Part.Cylinder) and abs(f.Surface.Radius-r)<1e-6
                                and abs(n.dot(f.Surface.Axis))>.999999 for f in obj.Shape.Faces),
               'The cut did not create a cylindrical wall.')
        drilled = obj.Name
        probe = Part.makeCylinder(r*.999,3*span,scan.multVec(start),scan.Rotation.multVec(n))
        detail.update(title='Bored '+label,diameter=edit['diameter'],depth=(u-v).Length)
    def verify(info,piece):
        ensure(abs(piece.Volume/checks[info['tip']]-1)<.0003,'A STEP body changed volume unexpectedly.')
        if kind=='bore' and info['tip']==drilled:
            blocked = piece.common(probe)
            ensure(blocked.isNull() or blocked.Volume<1e-6,'STEP passage is obstructed.')
    publish(root,doc,parts,scan,R,verify)
    (root/'applied.json').write_text(json.dumps(detail,allow_nan=False))


if __name__=='__main__':
    folder = Path(sys.argv[1]).resolve()
    try:
        run(folder)
    except ValueError as exc:
        (folder/'edit-error.txt').write_text(str(exc)[:200])
        raise

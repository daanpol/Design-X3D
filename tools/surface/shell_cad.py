"""Build the separate native feature trees in a common scanner frame."""
from pathlib import Path
import json
import sys
from component_cad import App,publish,validate
from history_cad import features


def build(root):
    data=json.loads((root/'sections.json').read_text())
    doc=App.newDocument('Shells')
    parts=[]
    for record in data['parts']:
        name=record['name']
        tips,sheet,_=features(doc,record['plan'])
        (group,tip),=tips
        sheet.Label=name+' dimensions'
        group.Label=name
        # The source primitives retain their fitted local parameters.
        # The compound brings their result into the shared edit frame.
        pose=group.Placement
        group.Placement=App.Placement()
        placed=doc.addObject('Part::Compound','ScannerSolid')
        group.addObject(placed)
        placed.Links=[tip]
        placed.Placement=pose
        placed.Label='Registered '+name
        tip.Visibility=False
        placed.Visibility=True
        doc.recompute()
        validate(placed.Shape,name)
        parts.append(dict(name=name,group=group.Name,tip=placed.Name,direction=record['direction'],
                          cylinders=record['cylinders'],stock=record['stock'],note='Measured closed shell. Features fitted from repeated sections. Check mating surfaces.'))
    publish(root,doc,parts,App.Placement(),data['radius'])


if __name__=='__main__':
    build(Path(sys.argv[1]).resolve())

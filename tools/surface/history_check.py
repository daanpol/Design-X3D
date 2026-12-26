"""Check geometry after SolidCraft save, reopen, STEP export. Preserve positions as well as part count."""
import FreeCAD
import Part
from passage_check import audit_passages

original = Part.read('../model.step')
returned = Part.read('roundtrip.step')
audit_passages(returned,'..')
pending = returned.Solids
if not returned.isValid() or not pending or len(pending)!=len(original.Solids) or sum(len(s.Faces) for s in pending)!=len(returned.Faces):
    raise ValueError('Invalid solid count on round trip.')
for s in original.Solids:
    match = min(pending,key=lambda t:(t.CenterOfMass-s.CenterOfMass).Length+abs(t.Volume/s.Volume-1))
    pending.remove(match)
    if not (match.isValid() and match.isClosed() and (s.CenterOfMass-match.CenterOfMass).Length<.01 and
            abs(match.Volume/s.Volume-1)<.0001 and abs(match.Area/s.Area-1)<.0001):
        raise ValueError('Mass properties or placement changed.')

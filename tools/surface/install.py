"""Build the optional local Meshsmith converter from a pinned, dedicated checkout."""
import hashlib
from pathlib import Path
import subprocess as sp

ROOT = Path(__file__).resolve().parents[2]
REVISION = '942e5a31c2d78a3895e5adb047d18e590a1161e2'
SOURCE = ROOT / '.work/Meshsmith'
REMESHER = 'd668c7629f374e0aa77e000d0e54a27abdb28ed167813c407603e32a3d3d655a'
# Emit the actual fitted cage before packing. One line for each disconnected
# component. The stock CLI output remains unchanged when the variable is unset.
HOOK = """
        // Design X3D local integration
        if (Environment.GetEnvironmentVariable("DX3D_CAGE_FILE") is string file)
        {
            var part = new {
                vertices = finalCage.Vertices.Select(p => new[] {p.X, p.Y, p.Z}),
                quads = finalCage.Quads,
                creases = finalCreases.Select(e => new[] {e.Item1,e.Item2}),
                openEdges = finalCage.OpenEdgeCount,
                nonManifold = finalCage.NonManifoldEdgeCount
            };
            File.AppendAllText(file, System.Text.Json.JsonSerializer.Serialize(part) + Environment.NewLine);
        }
"""

def install():
    if not SOURCE.exists():
        SOURCE.parent.mkdir(exist_ok=True)
        sp.run(['git','clone','--no-checkout','https://github.com/TankTopGorilla/Meshsmith.git', str(SOURCE)],check=True)
        sp.run(['git','checkout','--detach',REVISION],cwd=SOURCE,check=True)
    head = sp.check_output(['git','rev-parse','HEAD'],cwd=SOURCE,text=True).strip()
    if head != REVISION:
        raise SystemExit('Expected pinned Meshsmith revision in .work/Meshsmith')
    native = SOURCE/'native/quadremesh/win-x64/meshsmith-quadremesh.exe'
    if hashlib.sha256(native.read_bytes()).hexdigest()!=REMESHER:
        raise SystemExit('Unexpected remesher binary')
    path=SOURCE/'src/Meshsmith.Core/Freeform/FreeformAutoSurfacingEngine.cs'
    s=path.read_text(encoding="utf-8")
    mark='        var evaluator = new CatmullClarkBezierEvaluator(finalCage, finalCreases);'
    if mark not in s:
        raise SystemExit('Meshsmith integration point changed')
    if 'DX3D_CAGE_FILE' not in s:
        path.write_text(s.replace(mark,HOOK+mark),encoding='utf-8')
    sp.run(['dotnet','build','src/Meshsmith.Cli','-c','Release','--nologo','-clp:ErrorsOnly'],cwd=SOURCE,check=True)
    print('Built optional Meshsmith converter at',head)
    print('See .work/Meshsmith/LICENSE and component notices before distribution.')

if __name__=='__main__':
    install()

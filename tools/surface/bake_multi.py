"""Rebuild the public mixed-surface examples from synthetic triangulations."""

import json
import shutil
import tempfile
from pathlib import Path

import worker
from cover_fixture import cover, encode


def bake():
    root = worker.ROOT / "wwwroot/surface/examples"
    for name in ("cover", "blend", "machined"):
        source = (
            (root / "bearing/source.stl").read_bytes()
            if name == "machined"
            else encode(cover(name))
        )
        with tempfile.TemporaryDirectory(dir=worker.ROOT / ".work") as path:
            folder = Path(path)
            (folder / "source.stl").write_bytes(source)
            worker.convert(folder, "multi", 1200)
            worker.finish(folder, worker.surface(folder / "source.stl"), "multi", 1200)
            meta = json.loads((folder / "report.json").read_text())
            audit = meta["audit"]
            if (
                not audit["regions"]["passed"]
                or meta["status"] == "review"
                or max(audit[d]["maximum"] for d in ["forward", "reverse"]) > 0.1
            ):
                raise ValueError(f"{name} did not pass the readback checks.")
            dest = root / name
            dest.mkdir(exist_ok=True)
            for item in (
                "source.stl",
                "model.step",
                "cad.stl",
                "cage.json",
                "report.json",
                "distance.bin",
            ):
                shutil.copyfile(folder / item, dest / item)
            print(name, meta["status"], audit["faces"], len(audit["regions"]["joins"]))


if __name__ == "__main__":
    bake()

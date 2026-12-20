"""Common axial patch for cross-checking solver drivers. Units are N, mm and MPa."""
import json
from pathlib import Path

LENGTH = 100.0
DEPTH = 10.0
YOUNG = 70000.0


def inputs():
    request = json.loads(Path("request.json").read_text(encoding="utf-8"))
    return request["parameters"]["width"], request["inputs"]["load_N"]


def publish(width, load, extension):
    area = width * DEPTH
    exact = load * LENGTH / (YOUNG * area)
    metrics = {
        "volume": {"value": LENGTH * area / 1000, "unit": "cm³"},
        "extension": {"value": extension, "unit": "mm"},
        "relative_error": {"value": 100 * abs(extension / exact - 1), "unit": "%"},
    }
    Path("result.json").write_text(json.dumps({"ok": True, "metrics": metrics}, allow_nan=False),
                                   encoding="utf-8")

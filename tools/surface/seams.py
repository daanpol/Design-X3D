"""Audit shared edges using only the independently reopened STEP surfaces."""

import base64
import json
import math

import Part


def surface_frame(face, point, tangent):
    s = face.Surface
    u, v = s.parameter(point)
    xyz = s.value(u, v)
    normal = face.normalAt(u, v)
    du, dv = s.getDN(u, v, 1, 0), s.getDN(u, v, 0, 1)
    # A common orthonormal frame on the tangent plane. Convert its vectors
    # to the (generally non-orthogonal, non-unit) native UV coordinates.
    across = normal.cross(tangent)
    across.normalize()
    along = across.cross(normal)
    a, b, c = du.dot(du), du.dot(dv), dv.dot(dv)

    def coordinates(t):
        x, y = t.dot(du), t.dot(dv)
        return (c * x - b * y) / (a * c - b * b), (a * y - b * x) / (a * c - b * b)

    e, f, g = [normal.dot(s.getDN(u, v, i, 2 - i)) for i in (2, 1, 0)]

    def second(x, y):
        return e * x[0] * y[0] + f * (x[0] * y[1] + x[1] * y[0]) + g * x[1] * y[1]

    p, q = coordinates(along), coordinates(across)
    return xyz, normal, [second(p, p), second(p, q), second(q, q)]


def seam(edge, faces, target):
    start, end = edge.ParameterRange
    gaps, angles, jumps = [], [], []
    for i in range(11):
        t = start + (end - start) * (i + 0.5) / 11
        pt, along = edge.valueAt(t), edge.tangentAt(t)
        (a, u, h), (b, v, k) = [surface_frame(face, pt, along) for face in faces]
        gaps.append(max(a.distanceToPoint(b), pt.distanceToPoint(a), pt.distanceToPoint(b)))
        angles.append(math.degrees(math.atan2(u.cross(v).Length, u.dot(v))))
        du, uv, dv = [x - y for x, y in zip(h, k)]
        # Operator norm of the jump in the two normal-curvature forms.
        jumps.append((abs(du + dv) + math.hypot(du - dv, 2 * uv)) / 2)
    gap, angle, jump = max(gaps), max(angles), max(jumps)
    grade = -1 if gap > 0.001 else 0 if angle > 0.1 else 1 if jump > 0.0001 else 2
    pts = 2 if isinstance(edge.Curve, Part.Line) else 65
    path = [list(edge.valueAt(start + (end - start) * i / (pts - 1))) for i in range(pts)]
    return {
        "gap": gap,
        "angle": angle,
        "jump": jump if grade >= 1 else None,
        "grade": grade,
        "target": target,
        "passed": grade >= target,
        "length": edge.Length,
        "path": path,
    }


def audit(folder, shape, mesh):
    data = json.loads((folder / "regions.json").read_text())
    reference = json.loads((folder / "signature.json").read_text())
    faces = shape.Faces
    if len(shape.Shells) != 1 or len(faces) != len(reference) or mesh.countSegments() != len(faces):
        raise ValueError("Reopened face or shell count changed.")
    fitted = []
    match = []
    start = 0
    for i, face in enumerate(faces):
        c = face.CenterOfMass
        score = [
            math.dist(list(c), r["center"])
            + abs(r["area"] - face.Area) / max(1, math.sqrt(face.Area))
            for r in reference
        ]
        index = score.index(min(score))
        if index in match or score[index] > 0.02:
            raise ValueError("Cannot identify a reopened face unambiguously.")
        match.append(index)
        patch = data["pieces"][index]
        kind = patch["kind"]
        expected = {
            "plane": Part.Plane,
            "cylinder": Part.Cylinder,
            "bend": Part.Cylinder,
            "spline": Part.BSplineSurface,
        }
        if not isinstance(face.Surface, expected[kind]) or len(face.Wires) != len(
            patch.get("curves", [None])
        ):
            raise ValueError("A STEP surface or trim changed type.")
        ids = mesh.getSegment(i)
        if list(ids) != list(range(start, start + len(ids))) or not ids:
            raise ValueError("Missing or unordered STEP triangle ranges.")
        record = {
            "kind": kind,
            "area": face.Area,
            "center": list(c),
            "start": start,
            "triangles": len(ids),
        }
        if kind in ("bend", "cylinder"):
            record["radius"] = face.Surface.Radius
            record["degrees"] = math.degrees(face.ParameterRange[1] - face.ParameterRange[0])
        if kind == "spline":
            record["degree"] = [face.Surface.UDegree, face.Surface.VDegree]
            record["fit"] = patch["fit"]
        fitted.append(record)
        start += len(ids)
    if start != mesh.CountFacets:
        raise ValueError("Incomplete surface labelling.")

    expected = {(i, j): order for i, j, order in data["neighbors"]}
    actual = set()
    joins = []
    ports = []
    for edge in shape.Edges:
        near = shape.ancestorsOfType(edge, Part.Face)
        ids = [j for j, f in enumerate(faces) if any(f.isSame(q) for q in near)]
        if len(ids) == 1:
            if edge.isClosed() and isinstance(edge.Curve, Part.Circle):
                ports.append(
                    {
                        "face": ids[0],
                        "diameter": 2 * edge.Curve.Radius,
                        "center": list(edge.Curve.Center),
                    }
                )
            continue
        if len(ids) != 2:
            raise ValueError("Non-manifold CAD edge.")
        pair = tuple(sorted(match[j] for j in ids))
        if pair not in expected:
            raise ValueError("Unexpected face adjacency.")
        actual.add(pair)
        stats = seam(edge, [faces[j] for j in ids], expected[pair])
        joins.append(dict(faces=ids, **stats))
    if actual != set(expected):
        raise ValueError("One or more CAD seams did not survive the round trip.")
    source = (folder / "labels.bin").read_bytes()
    if not source or max(source) >= len(faces):
        raise ValueError("Invalid source triangle labels.")
    mapping = bytes.maketrans(bytes(match), bytes(range(len(match))))
    labels = source.translate(mapping)
    for i, face in enumerate(fitted):
        face["sourceTriangles"] = labels.count(i)
    return {
        "labels": base64.b64encode(labels).decode("ascii"),
        "faces": fitted,
        "joins": joins,
        "ports": ports,
        "samples": 11,
        "passed": all(j["passed"] for j in joins),
        "maxGap": max(j["gap"] for j in joins),
    }

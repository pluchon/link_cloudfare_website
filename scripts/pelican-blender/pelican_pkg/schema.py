"""Canonical `route_splines.json` v1 schema definitions and strict validator.

Coordinate convention: Three.js / glTF Y-up right-handed meters:
  +X = East, +Y = Up, +Z = South (-Z = North).
"""

from __future__ import annotations

import math
from typing import Any

SCHEMA_VERSION = 1

# Exact 16-zone 24h cycle order matching `src/game/pelican/audio/audio.json` slugs.
CANONICAL_ZONES: tuple[tuple[str, str], ...] = (
    ("beach", "海滨晨光"),
    ("flower", "花田风车"),
    ("sakura", "樱花大道"),
    ("balloon", "气球之丘"),
    ("pine", "松林小屋"),
    ("creek", "溪谷飞瀑"),
    ("autumn", "秋日山谷"),
    ("desert", "沙漠峡谷"),
    ("palm", "棕榈晚霞"),
    ("lighthouse", "灯塔夜海"),
    ("neon", "霓虹都市"),
    ("cave", "水晶洞穴"),
    ("aurora", "极光雪原"),
    ("dawn", "雪山黎明"),
    ("cloudbridge", "云海断桥"),
    ("canyon", "高山峡谷"),
)

CANONICAL_SLUGS: frozenset[str] = frozenset(slug for slug, _ in CANONICAL_ZONES)
SURFACE_KINDS: frozenset[str] = frozenset({"ground", "bridge", "tunnel", "launch"})
DAY_PHASES: frozenset[str] = frozenset({"dawn", "day", "sunset", "night", "cave"})
GLIDE_KINDS: frozenset[str] = frozenset({"ramp", "updraft", "ring_arc"})
WATERWAY_KINDS: frozenset[str] = frozenset({"glacial_lake", "waterfall", "river"})
BRANCH_SIDES: frozenset[str] = frozenset({"left", "right"})


def _is_finite_number(val: Any) -> bool:
    return isinstance(val, (int, float)) and not isinstance(val, bool) and math.isfinite(val)


def _assert_vec3(val: Any, label: str, unit: bool = False) -> None:
    if not isinstance(val, list) or len(val) != 3 or not all(_is_finite_number(v) for v in val):
        raise ValueError(f"{label} must be a finite [x, y, z] list")
    if unit:
        norm = math.sqrt(val[0] ** 2 + val[1] ** 2 + val[2] ** 2)
        if abs(norm - 1.0) > 1e-3:
            raise ValueError(f"{label} must be unit-length, got norm={norm:.6f}")


def _validate_sample(sample: Any, label: str) -> None:
    if not isinstance(sample, dict):
        raise ValueError(f"{label} must be a dict")
    required = ("s", "pos", "tan", "up", "width", "zone", "surface")
    for key in required:
        if key not in sample:
            raise ValueError(f"{label} missing required key '{key}'")
    if not _is_finite_number(sample["s"]) or sample["s"] < 0:
        raise ValueError(f"{label}.s must be a non-negative finite number")
    _assert_vec3(sample["pos"], f"{label}.pos")
    _assert_vec3(sample["tan"], f"{label}.tan", unit=True)
    _assert_vec3(sample["up"], f"{label}.up", unit=True)
    dot_tu = sum(a * b for a, b in zip(sample["tan"], sample["up"]))
    if abs(dot_tu) > 1e-2:
        raise ValueError(f"{label} tan and up must be orthogonal, got dot={dot_tu:.5f}")
    if sample["up"][1] <= 0.0:
        raise ValueError(f"{label}.up must point upward (+Y), got {sample['up']}")
    if not _is_finite_number(sample["width"]) or not (4.0 <= sample["width"] <= 20.0):
        raise ValueError(f"{label}.width out of valid range [4, 20]: {sample['width']}")
    if sample["zone"] not in CANONICAL_SLUGS:
        raise ValueError(f"{label}.zone invalid slug: {sample['zone']!r}")
    if sample["surface"] not in SURFACE_KINDS:
        raise ValueError(f"{label}.surface invalid: {sample['surface']!r}")


def validate_route_splines(data: dict[str, Any]) -> None:
    """Strictly validate a `route_splines.json` v1 payload."""
    if not isinstance(data, dict):
        raise ValueError("Root payload must be a dict")

    if data.get("version") != SCHEMA_VERSION:
        raise ValueError(f"Expected version={SCHEMA_VERSION}, got {data.get('version')!r}")

    span = data.get("islandSpanMeters")
    if (
        not isinstance(span, list)
        or len(span) != 2
        or not all(_is_finite_number(v) and v > 0 for v in span)
    ):
        raise ValueError(f"islandSpanMeters must be [widthX, depthZ] positive numbers, got {span!r}")

    # Validate mainLoop
    main = data.get("mainLoop")
    if not isinstance(main, dict):
        raise ValueError("mainLoop must be a dict")
    if main.get("id") != "main":
        raise ValueError(f"mainLoop.id must be 'main', got {main.get('id')!r}")
    if main.get("closed") is not True:
        raise ValueError("mainLoop.closed must be True")

    total_len = main.get("totalLength")
    sample_step = main.get("sampleStep")
    if not _is_finite_number(total_len) or total_len <= 0:
        raise ValueError(f"mainLoop.totalLength must be > 0, got {total_len!r}")
    if not _is_finite_number(sample_step) or sample_step <= 0:
        raise ValueError(f"mainLoop.sampleStep must be > 0, got {sample_step!r}")

    samples = main.get("samples")
    if not isinstance(samples, list) or len(samples) < 32:
        raise ValueError("mainLoop.samples must contain at least 32 samples")

    prev_s = -1.0
    for idx, sample in enumerate(samples):
        _validate_sample(sample, f"mainLoop.samples[{idx}]")
        if sample["s"] <= prev_s:
            raise ValueError(f"mainLoop.samples[{idx}].s not strictly increasing: {sample['s']} <= {prev_s}")
        prev_s = sample["s"]

    if abs(samples[0]["s"]) > 1e-6:
        raise ValueError(f"mainLoop.samples[0].s must be 0, got {samples[0]['s']}")
    if abs(samples[-1]["s"] - total_len) > 1e-3:
        raise ValueError(
            f"mainLoop.samples[-1].s ({samples[-1]['s']}) must match totalLength ({total_len})"
        )

    # C1 closure check on mainLoop seam
    p0, p1 = samples[0]["pos"], samples[-1]["pos"]
    seam_dist = math.dist(p0, p1)
    if seam_dist > 0.05:
        raise ValueError(f"mainLoop seam position gap too large: {seam_dist:.4f}m")
    t0, t1 = samples[0]["tan"], samples[-1]["tan"]
    seam_dot = sum(a * b for a, b in zip(t0, t1))
    if seam_dot < 0.999:
        raise ValueError(f"mainLoop seam tangent not C1 continuous: dot={seam_dot:.6f}")

    # Validate branches
    branches = data.get("branches")
    if not isinstance(branches, list):
        raise ValueError("branches must be a list")
    branch_ids: set[str] = {"main"}
    branch_lengths: dict[str, float] = {"main": float(total_len)}
    branch_samples_map: dict[str, list[dict[str, Any]]] = {"main": samples}
    for b_idx, branch in enumerate(branches):
        lbl = f"branches[{b_idx}]"
        if not isinstance(branch, dict):
            raise ValueError(f"{lbl} must be a dict")
        bid = branch.get("id")
        if not isinstance(bid, str) or not bid or bid in branch_ids:
            raise ValueError(f"{lbl}.id must be a unique non-empty string, got {bid!r}")
        parent_id = branch.get("parent")
        if not isinstance(parent_id, str) or parent_id not in branch_ids:
            raise ValueError(f"{lbl}.parent must be 'main' or an earlier branch, got {parent_id!r}")
        parent_len = branch_lengths[parent_id]
        parent_samples = branch_samples_map[parent_id]
        fork_s = branch.get("forkS")
        merge_s = branch.get("mergeS")
        b_len = branch.get("totalLength")
        if not (_is_finite_number(fork_s) and _is_finite_number(merge_s) and _is_finite_number(b_len)):
            raise ValueError(f"{lbl} forkS/mergeS/totalLength must be finite numbers")
        if not (0.0 < fork_s < merge_s < parent_len):
            raise ValueError(
                f"{lbl} forkS ({fork_s}) and mergeS ({merge_s}) must satisfy 0 < forkS < mergeS < {parent_len}"
            )
        if b_len <= 10.0:
            raise ValueError(f"{lbl}.totalLength too short: {b_len}")
        if branch.get("side") not in BRANCH_SIDES:
            raise ValueError(f"{lbl}.side must be 'left' or 'right', got {branch.get('side')!r}")

        b_samples = branch.get("samples")
        if not isinstance(b_samples, list) or len(b_samples) < 8:
            raise ValueError(f"{lbl}.samples must contain at least 8 samples")
        prev_bs = -1.0
        for s_idx, sample in enumerate(b_samples):
            _validate_sample(sample, f"{lbl}.samples[{s_idx}]")
            if sample["s"] <= prev_bs:
                raise ValueError(f"{lbl}.samples[{s_idx}].s not strictly increasing")
            prev_bs = sample["s"]
        if abs(b_samples[0]["s"]) > 1e-6 or abs(b_samples[-1]["s"] - b_len) > 1e-3:
            raise ValueError(f"{lbl}.samples must span [0, totalLength]")

        # Verify branch endpoints coincide with parent track at forkS / mergeS (<= 0.5m)
        def _parent_pos_at(s_query: float) -> list[float]:
            lo, hi = 0, len(parent_samples) - 1
            while lo + 1 < hi:
                mid = (lo + hi) // 2
                if parent_samples[mid]["s"] <= s_query:
                    lo = mid
                else:
                    hi = mid
            a, b = parent_samples[lo], parent_samples[lo + 1]
            span_s = b["s"] - a["s"]
            u = 0.0 if span_s <= 1e-9 else max(0.0, min(1.0, (s_query - a["s"]) / span_s))
            return [a["pos"][k] + (b["pos"][k] - a["pos"][k]) * u for k in range(3)]

        fork_gap = math.dist(b_samples[0]["pos"], _parent_pos_at(float(fork_s)))
        merge_gap = math.dist(b_samples[-1]["pos"], _parent_pos_at(float(merge_s)))
        if fork_gap > 0.5 or merge_gap > 0.5:
            raise ValueError(
                f"{lbl} endpoints diverge from parent '{parent_id}' (forkGap={fork_gap:.3f}m, mergeGap={merge_gap:.3f}m)"
            )

        branch_ids.add(bid)
        branch_lengths[bid] = float(b_len)
        branch_samples_map[bid] = b_samples

    # Validate zones (16 zones in exact canonical order, partitioning [0, totalLength])
    zones = data.get("zones")
    if not isinstance(zones, list) or len(zones) != 16:
        raise ValueError(f"zones must have exactly 16 entries, got {len(zones) if isinstance(zones, list) else type(zones)}")

    cursor = 0.0
    for idx, zone in enumerate(zones):
        lbl = f"zones[{idx}]"
        if not isinstance(zone, dict):
            raise ValueError(f"{lbl} must be a dict")
        expected_slug, expected_name = CANONICAL_ZONES[idx]
        if zone.get("index") != idx:
            raise ValueError(f"{lbl}.index expected {idx}, got {zone.get('index')!r}")
        if zone.get("slug") != expected_slug:
            raise ValueError(f"{lbl}.slug expected {expected_slug!r}, got {zone.get('slug')!r}")
        if zone.get("name") != expected_name:
            raise ValueError(f"{lbl}.name expected {expected_name!r}, got {zone.get('name')!r}")
        start_s = zone.get("startS")
        end_s = zone.get("endS")
        spawn_s = zone.get("spawnS")
        blend_m = zone.get("blendMeters")
        road_w = zone.get("roadWidth")
        if not all(_is_finite_number(v) for v in (start_s, end_s, spawn_s, blend_m, road_w)):
            raise ValueError(f"{lbl} numeric fields must be finite")
        if abs(start_s - cursor) > 1e-3:
            raise ValueError(f"{lbl}.startS ({start_s}) must equal previous endS ({cursor})")
        if end_s <= start_s:
            raise ValueError(f"{lbl}.endS ({end_s}) must be > startS ({start_s})")
        if not (start_s <= spawn_s <= end_s):
            raise ValueError(f"{lbl}.spawnS ({spawn_s}) must lie inside [{start_s}, {end_s}]")
        if not (20.0 <= blend_m <= 120.0):
            raise ValueError(f"{lbl}.blendMeters out of range [20, 120]: {blend_m}")
        if not (6.5 <= road_w <= 14.0):
            raise ValueError(f"{lbl}.roadWidth out of range [6.5, 14]: {road_w}")
        if zone.get("dayPhase") not in DAY_PHASES:
            raise ValueError(f"{lbl}.dayPhase invalid: {zone.get('dayPhase')!r}")
        if not isinstance(zone.get("asymmetricProfile"), str) or not zone["asymmetricProfile"].strip():
            raise ValueError(f"{lbl}.asymmetricProfile must be a non-empty string")
        cursor = float(end_s)

    if abs(cursor - total_len) > 1e-3:
        raise ValueError(f"Last zone endS ({cursor}) must match mainLoop.totalLength ({total_len})")

    # Validate glideFeatures
    glides = data.get("glideFeatures")
    if not isinstance(glides, list):
        raise ValueError("glideFeatures must be a list")
    glide_ids: set[str] = set()
    for g_idx, g in enumerate(glides):
        lbl = f"glideFeatures[{g_idx}]"
        if not isinstance(g, dict):
            raise ValueError(f"{lbl} must be a dict")
        gid = g.get("id")
        if not isinstance(gid, str) or not gid or gid in glide_ids:
            raise ValueError(f"{lbl}.id must be a unique non-empty string")
        bid = g.get("branchId")
        if bid not in branch_ids:
            raise ValueError(f"{lbl}.branchId unknown: {bid!r}")
        gs = g.get("s")
        if not _is_finite_number(gs) or not (0.0 <= gs <= branch_lengths[bid]):
            raise ValueError(f"{lbl}.s ({gs}) out of bounds for branch {bid!r}")
        if g.get("kind") not in GLIDE_KINDS:
            raise ValueError(f"{lbl}.kind invalid: {g.get('kind')!r}")
        _assert_vec3(g.get("pos"), f"{lbl}.pos")
        if not _is_finite_number(g.get("radius")) or g["radius"] <= 0:
            raise ValueError(f"{lbl}.radius must be > 0")
        if not _is_finite_number(g.get("lift")) or g["lift"] < 0:
            raise ValueError(f"{lbl}.lift must be >= 0")
        glide_ids.add(gid)

    # Validate waterways
    waterways = data.get("waterways")
    if not isinstance(waterways, list) or len(waterways) == 0:
        raise ValueError("waterways must be a non-empty list")
    water_ids: set[str] = set()
    for w_idx, w in enumerate(waterways):
        lbl = f"waterways[{w_idx}]"
        if not isinstance(w, dict):
            raise ValueError(f"{lbl} must be a dict")
        wid = w.get("id")
        if not isinstance(wid, str) or not wid or wid in water_ids:
            raise ValueError(f"{lbl}.id must be a unique non-empty string")
        if w.get("kind") not in WATERWAY_KINDS:
            raise ValueError(f"{lbl}.kind invalid: {w.get('kind')!r}")
        pts = w.get("points")
        if not isinstance(pts, list) or len(pts) < 2:
            raise ValueError(f"{lbl}.points must contain at least 2 [x, y, z, width] points")
        for p_idx, pt in enumerate(pts):
            if (
                not isinstance(pt, list)
                or len(pt) != 4
                or not all(_is_finite_number(v) for v in pt)
                or pt[3] <= 0
            ):
                raise ValueError(f"{lbl}.points[{p_idx}] must be finite [x, y, z, width>0]")
        water_ids.add(wid)

    # Validate overpasses
    overpasses = data.get("overpasses")
    if not isinstance(overpasses, list) or len(overpasses) < 3:
        raise ValueError("overpasses must contain at least 3 verified entries")
    ov_ids: set[str] = set()
    for o_idx, ov in enumerate(overpasses):
        lbl = f"overpasses[{o_idx}]"
        if not isinstance(ov, dict):
            raise ValueError(f"{lbl} must be a dict")
        oid = ov.get("id")
        if not isinstance(oid, str) or not oid or oid in ov_ids:
            raise ValueError(f"{lbl}.id must be a unique non-empty string")
        ub = ov.get("upperBranch")
        lb = ov.get("lowerBranch")
        us = ov.get("upperS")
        ls = ov.get("lowerS")
        cy = ov.get("clearanceY")
        req = ov.get("minRequiredY")
        if ub not in branch_ids or lb not in branch_ids:
            raise ValueError(f"{lbl} references unknown branch: {ub!r}, {lb!r}")
        if not (_is_finite_number(us) and 0.0 <= us <= branch_lengths[ub]):
            raise ValueError(f"{lbl}.upperS out of bounds: {us}")
        if not (_is_finite_number(ls) and 0.0 <= ls <= branch_lengths[lb]):
            raise ValueError(f"{lbl}.lowerS out of bounds: {ls}")
        if not (_is_finite_number(cy) and _is_finite_number(req) and req > 0):
            raise ValueError(f"{lbl} clearanceY / minRequiredY must be finite positive numbers")
        if cy < req:
            raise ValueError(f"{lbl} clearanceY ({cy:.2f}m) < minRequiredY ({req:.2f}m)")
        ov_ids.add(oid)

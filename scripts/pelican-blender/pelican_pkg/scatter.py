"""Deterministic BVH-grounded anti-clipping prop scatter generator (`instances.json`).

Outputs `{ "version": 1, "props": Record<string, Array<{ pos: [x,y,z], rotY, scale, zone }>> }`
in Three.js Y-up right-handed meters (+X East, +Y Up, +Z South).
"""

from __future__ import annotations

import json
import math
import random
from pathlib import Path
from typing import Any

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

from .props_lib import PROP_RADII
from .terrain import from_bl, to_bl

# Per-zone natural scatter recipes: list of (prop_name, weight, scale_min, scale_max)
ZONE_SCATTER_RECIPES: dict[str, tuple[int, list[tuple[str, float, float, float]]]] = {
    "beach": (88, [("palm", 0.56, 0.85, 1.28), ("bush", 0.25, 0.8, 1.3), ("rock_grey", 0.19, 0.7, 1.25)]),
    "flower": (108, [("green_tree", 0.44, 0.85, 1.30), ("bush", 0.46, 0.8, 1.38), ("rock_grey", 0.10, 0.65, 1.1)]),
    "sakura": (132, [("sakura_tree", 0.78, 0.85, 1.34), ("bush", 0.15, 0.8, 1.25), ("rock_grey", 0.07, 0.7, 1.15)]),
    "balloon": (104, [("green_tree", 0.54, 0.85, 1.32), ("bush", 0.32, 0.8, 1.35), ("rock_grey", 0.14, 0.75, 1.25)]),
    "pine": (165, [("pine", 0.76, 0.85, 1.38), ("bush", 0.11, 0.8, 1.25), ("rock_grey", 0.09, 0.8, 1.45), ("cabin", 0.04, 0.95, 1.12)]),
    "creek": (142, [("pine", 0.50, 0.85, 1.38), ("green_tree", 0.22, 0.85, 1.30), ("rock_grey", 0.18, 0.9, 1.65), ("bush", 0.10, 0.8, 1.3)]),
    "autumn": (148, [("autumn_tree", 0.74, 0.85, 1.35), ("bush", 0.13, 0.8, 1.25), ("rock_grey", 0.10, 0.8, 1.35), ("cabin", 0.03, 0.95, 1.10)]),
    "desert": (115, [("cactus", 0.52, 0.85, 1.40), ("rock_red", 0.48, 0.95, 1.9)]),
    "palm": (104, [("palm", 0.70, 0.90, 1.35), ("bush", 0.19, 0.8, 1.25), ("rock_grey", 0.11, 0.75, 1.35)]),
    "lighthouse": (76, [("rock_grey", 0.52, 0.9, 1.75), ("pine", 0.34, 0.80, 1.20), ("bush", 0.14, 0.75, 1.15)]),
    "neon": (34, [("rock_grey", 0.55, 0.8, 1.4), ("bush", 0.45, 0.7, 1.15)]),
    "cave": (32, [("rock_grey", 0.58, 0.9, 1.6), ("pine", 0.42, 0.85, 1.25)]),
    "aurora": (128, [("pine_snow", 0.64, 0.85, 1.38), ("rock_snow", 0.30, 0.85, 1.65), ("cabin_snow", 0.06, 0.95, 1.10)]),
    "dawn": (108, [("pine_snow", 0.58, 0.82, 1.32), ("rock_snow", 0.42, 0.9, 1.75)]),
    "cloudbridge": (72, [("pine", 0.56, 0.85, 1.35), ("rock_grey", 0.44, 0.9, 1.75)]),
    "canyon": (118, [("rock_red", 0.34, 0.95, 1.9), ("rock_grey", 0.30, 0.95, 1.8), ("pine", 0.26, 0.85, 1.32), ("bush", 0.10, 0.8, 1.25)]),
}


def generate_prop_instances(
    data: dict[str, Any],
    terrain_obj: bpy.types.Object,
    out_json: Path,
    seed: int = 20261214,
) -> dict[str, Any]:
    """Generate BVH-grounded anti-clipping `instances.json` for all 21 props."""
    rng = random.Random(seed)
    depsgraph = bpy.context.evaluated_depsgraph_get()
    terrain_bvh = BVHTree.FromObject(terrain_obj, depsgraph)

    main_samples = data["mainLoop"]["samples"][:-1]
    all_road_samples = list(main_samples)
    for br in data["branches"]:
        all_road_samples.extend(br["samples"])

    road_pos = np.array([s["pos"] for s in all_road_samples], dtype=np.float64)
    road_hw = np.array([s["width"] * 0.5 for s in all_road_samples], dtype=np.float64)

    # Waterway exclusion segments (densified along lake + waterfall + river so zero trees ever stand in water!)
    water_pts: list[tuple[float, float, float]] = []
    for ww in data["waterways"]:
        pts_w = ww["points"]
        for i in range(len(pts_w) - 1):
            a, b = pts_w[i], pts_w[i + 1]
            seg_d = math.hypot(float(b[0] - a[0]), float(b[2] - a[2]))
            steps = max(2, int(math.ceil(seg_d / 8.0)))
            for k in range(steps + 1):
                u = k / steps
                wx = float(a[0]) * (1.0 - u) + float(b[0]) * u
                wz = float(a[2]) * (1.0 - u) + float(b[2]) * u
                wr = (float(a[3]) * (1.0 - u) + float(b[3]) * u) * 0.58 + 4.5
                water_pts.append((wx, wz, wr))
    water_arr = np.array(water_pts, dtype=np.float64)

    props_out: dict[str, list[dict[str, Any]]] = {name: [] for name in PROP_RADII}
    placed_spatial: list[tuple[float, float, float]] = []  # (x, z, effective_radius)

    def sample_at_s(s_query: float) -> dict[str, Any]:
        return min(main_samples, key=lambda smp: abs(smp["s"] - s_query))

    def yaw_from_tan(tan: list[float]) -> float:
        return math.atan2(-float(tan[0]), -float(tan[2]))

    # Explicit exclusion zones for all 16 runtime zone entrance gates (`island-world.ts`: s = zone.startS + 2)
    # Prevents ANY tree, rock, bush, cabin, or lamp post from clipping into or blocking entrance gate pillars!
    gate_exclusion_pts: list[tuple[float, float, float]] = []
    for z in data["zones"]:
        gsmp = sample_at_s(float(z["startS"]) + 2.0)
        gp = np.array(gsmp["pos"], dtype=np.float64)
        gt = np.array(gsmp["tan"], dtype=np.float64)
        gu = np.array(gsmp["up"], dtype=np.float64)
        gr = np.cross(gt, gu)
        gr /= max(float(np.linalg.norm(gr)), 1e-6)
        post_half = float(gsmp["width"]) * 0.5 + 1.8
        gate_exclusion_pts.append((float(gp[0]), float(gp[2]), 13.5))
        for side in (-1.0, 1.0):
            pp = gp + side * post_half * gr
            gate_exclusion_pts.append((float(pp[0]), float(pp[2]), 10.5))
    gate_excl_arr = np.array(gate_exclusion_pts, dtype=np.float64)

    building_props = frozenset({
        "windmill",
        "cabin",
        "cabin_snow",
        "lighthouse",
        "neon_tower",
        "neon_spire",
        "neon_arcade",
        "neon_pyramid",
        "neon_cantilever",
    })
    max_slope_deg_building = 25.0
    max_slope_deg_natural = 30.0

    def raycast_terrain(tx: float, tz: float) -> tuple[float, float] | None:
        """Raycast straight down in Blender Z-up; return (Three.js Y, normal_up_cos) or None."""
        origin = to_bl(tx, 420.0, tz)
        direction = Vector((0.0, 0.0, -1.0))
        hit_loc, hit_norm, _, _ = terrain_bvh.ray_cast(origin, direction, 520.0)
        if hit_loc is None or hit_norm is None:
            return None
        _, ty, _ = from_bl(hit_loc)
        return ty, float(hit_norm.z)

    def hits_road_corridor(tx: float, ty: float, tz: float, radius: float, extra_margin: float = 1.6) -> bool:
        dx = road_pos[:, 0] - tx
        dz = road_pos[:, 2] - tz
        dy = np.abs(road_pos[:, 1] - ty)
        d_xz = np.hypot(dx, dz)
        conflict = (dy < 16.0) & (d_xz < (road_hw + radius + extra_margin))
        return bool(np.any(conflict))

    def hits_waterway(tx: float, tz: float, radius: float) -> bool:
        d = np.hypot(water_arr[:, 0] - tx, water_arr[:, 1] - tz)
        return bool(np.any(d < (water_arr[:, 2] + radius)))

    def hits_gate_exclusion(tx: float, tz: float, radius: float) -> bool:
        d = np.hypot(gate_excl_arr[:, 0] - tx, gate_excl_arr[:, 1] - tz)
        return bool(np.any(d < (gate_excl_arr[:, 2] + radius)))

    def hits_existing_prop(tx: float, tz: float, radius: float) -> bool:
        for px, pz, pr in placed_spatial:
            if math.hypot(tx - px, tz - pz) < 0.85 * (radius + pr):
                return True
        return False

    def try_place_grounded(
        prop_name: str,
        tx: float,
        tz: float,
        scale: float,
        rot_y: float,
        zone_slug: str,
        sink: float = 0.15,
        max_slope_cos_override: float | None = None,
        min_y: float = 0.85,
        skip_road_check: bool = False,
    ) -> bool:
        center_hit = raycast_terrain(tx, tz)
        if center_hit is None:
            return False
        center_y, n_up = center_hit

        default_deg = max_slope_deg_building if prop_name in building_props else max_slope_deg_natural
        slope_cos_lim = (
            max_slope_cos_override
            if max_slope_cos_override is not None
            else math.cos(math.radians(default_deg))
        )
        if center_y < min_y or n_up < slope_cos_lim:
            return False

        eff_r = PROP_RADII[prop_name] * scale
        # Sample 4 perimeter footprint corners around (tx, tz) so NO corner ever floats on slopes!
        sample_r = max(0.8, eff_r * 0.85)
        ys = [center_y]
        for ox, oz in ((sample_r, 0.0), (-sample_r, 0.0), (0.0, sample_r), (0.0, -sample_r)):
            ch = raycast_terrain(tx + ox, tz + oz)
            if ch is None:
                return False
            cy, _ = ch
            if cy < min_y - 0.5:
                return False
            ys.append(cy)

        min_corner_y = min(ys)
        max_corner_y = max(ys)
        # Reject excessive height drop across footprint (> 1.45m for natural props, > 1.7m for buildings)
        max_drop = 1.75 if prop_name in building_props else 1.45
        if max_slope_cos_override is None and (max_corner_y - min_corner_y) > max_drop:
            return False

        # Reject narrow drainage ditches / concave gullies for trees & flora so trees never spawn inside gullies!
        is_flora = (
            prop_name not in building_props
            and not prop_name.startswith("rock_")
            and prop_name not in ("crystal_cluster", "lamp_post", "snow_pole")
        )
        if is_flora and max_slope_cos_override is None:
            ring_r = 7.5
            ring_ys: list[float] = []
            for ox, oz in ((ring_r, 0.0), (-ring_r, 0.0), (0.0, ring_r), (0.0, -ring_r)):
                rh = raycast_terrain(tx + ox, tz + oz)
                if rh is not None:
                    ring_ys.append(rh[0])
            if len(ring_ys) >= 3:
                avg_ring = sum(ring_ys) / len(ring_ys)
                max_ring = max(ring_ys)
                # Concave pit / gully / roadside drainage trench detection
                if (avg_ring - center_y) > 1.25 or (max_ring - center_y) > 2.45:
                    return False

        place_y = min(center_y, min_corner_y) - sink
        road_margin = 3.0 if is_flora else 1.6
        if not skip_road_check and hits_road_corridor(tx, center_y, tz, eff_r, extra_margin=road_margin):
            return False
        if hits_gate_exclusion(tx, tz, eff_r):
            return False
        if hits_waterway(tx, tz, eff_r):
            return False
        if hits_existing_prop(tx, tz, eff_r):
            return False

        props_out[prop_name].append(
            {
                "pos": [round(tx, 3), round(place_y, 3), round(tz, 3)],
                "rotY": round(rot_y, 4),
                "scale": round(scale, 3),
                "zone": zone_slug,
            }
        )
        placed_spatial.append((tx, tz, eff_r))
        return True

    # -----------------------------------------------------------------------
    # 1. Intentional Road-Spanning Props (Torii in Sakura, Neon Arch in Neon)
    # -----------------------------------------------------------------------
    sakura_z = next(z for z in data["zones"] if z["slug"] == "sakura")
    for frac in (0.18, 0.42, 0.66, 0.86):
        smp = sample_at_s(sakura_z["startS"] + (sakura_z["endS"] - sakura_z["startS"]) * frac)
        p = np.array(smp["pos"], dtype=np.float64)
        t = np.array(smp["tan"], dtype=np.float64)
        u = np.array(smp["up"], dtype=np.float64)
        r = np.cross(t, u)
        r /= max(float(np.linalg.norm(r)), 1e-6)
        props_out["torii"].append(
            {
                "pos": [round(float(p[0]), 3), round(float(p[1]) - 0.15, 3), round(float(p[2]), 3)],
                "rotY": round(yaw_from_tan(smp["tan"]), 4),
                "scale": 1.0,
                "zone": "sakura",
            }
        )
        for side in (-7.4, 7.4):
            pp = p + side * r
            placed_spatial.append((float(pp[0]), float(pp[2]), 6.5))

    neon_z = next(z for z in data["zones"] if z["slug"] == "neon")
    for frac in (0.16, 0.40, 0.64, 0.86):
        smp = sample_at_s(neon_z["startS"] + (neon_z["endS"] - neon_z["startS"]) * frac)
        p = np.array(smp["pos"], dtype=np.float64)
        t = np.array(smp["tan"], dtype=np.float64)
        u = np.array(smp["up"], dtype=np.float64)
        r = np.cross(t, u)
        r /= max(float(np.linalg.norm(r)), 1e-6)
        props_out["neon_arch"].append(
            {
                "pos": [round(float(p[0]), 3), round(float(p[1]) - 0.15, 3), round(float(p[2]), 3)],
                "rotY": round(yaw_from_tan(smp["tan"]), 4),
                "scale": 1.0,
                "zone": "neon",
            }
        )
        for side in (-7.8, 7.8):
            pp = p + side * r
            placed_spatial.append((float(pp[0]), float(pp[2]), 6.5))

    # -----------------------------------------------------------------------
    # 2. Hero Landmarks: Lighthouse, Windmills, Hot-Air Balloons, Neon Towers, Crystal Veins
    # -----------------------------------------------------------------------
    # Hero Lighthouse perched atop enlarged NE Headland promontory overlooking the sea & night bay
    lh_scale = 1.46 / 1.24
    for lx, lz in ((586.0, -256.0), (610.0, -246.0), (602.0, -276.0), (630.0, -264.0), (576.0, -236.0), (620.0, -224.0)):
        if try_place_grounded("lighthouse", lx * lh_scale, lz * lh_scale, 1.22, 0.4, "lighthouse", sink=1.5, max_slope_cos_override=0.35):
            break

    # 5 iconic Windmills across Flower terraced hills
    flower_z = next(z for z in data["zones"] if z["slug"] == "flower")
    wm_placed = 0
    for frac, side, dist_lat in ((0.18, 1.0, 26.0), (0.36, -1.0, 24.0), (0.54, 1.0, 32.0), (0.72, 1.0, 28.0), (0.88, -1.0, 26.0)):
        smp = sample_at_s(flower_z["startS"] + (flower_z["endS"] - flower_z["startS"]) * frac)
        t = np.array(smp["tan"], dtype=np.float64)
        u = np.array(smp["up"], dtype=np.float64)
        r = np.cross(t, u)
        r /= np.linalg.norm(r)
        p = np.array(smp["pos"], dtype=np.float64) + side * dist_lat * r
        if try_place_grounded("windmill", float(p[0]), float(p[2]), rng.uniform(0.92, 1.12), rng.uniform(0, 6.28), "flower", sink=0.35):
            wm_placed += 1

    # 10 Floating Hot-Air Balloons soaring above Balloon Ridge (BVH terrain-cleared so ZERO clip into mountains!)
    balloon_z = next(z for z in data["zones"] if z["slug"] == "balloon")
    for idx in range(10):
        frac = 0.08 + 0.84 * (idx / 9.0)
        smp = sample_at_s(balloon_z["startS"] + (balloon_z["endS"] - balloon_z["startS"]) * frac)
        t = np.array(smp["tan"], dtype=np.float64)
        u = np.array(smp["up"], dtype=np.float64)
        r = np.cross(t, u)
        r /= np.linalg.norm(r)
        pref_side = -1.0 if idx % 2 == 0 else 1.0
        lat_mag = rng.uniform(24.0, 74.0)
        alt = rng.uniform(26.0, 56.0)
        road_y = float(smp["pos"][1])

        best_bp: np.ndarray | None = None
        best_terr = 1e9
        for cand_side in (pref_side, -pref_side):
            cand_xz = np.array(smp["pos"], dtype=np.float64) + (cand_side * lat_mag) * r
            bx, bz = float(cand_xz[0]), float(cand_xz[2])
            terr_max = -999.0
            for ox, oz in ((0.0, 0.0), (14.0, 0.0), (-14.0, 0.0), (0.0, 14.0), (0.0, -14.0)):
                th = raycast_terrain(bx + ox, bz + oz)
                if th is not None:
                    terr_max = max(terr_max, th[0])
            # Prefer open valley side (terrain well below high mountain walls)
            if terr_max < best_terr:
                best_terr = terr_max
                safe_y = max(road_y + alt, terr_max + 28.0)
                best_bp = np.array([bx, safe_y, bz], dtype=np.float64)
            if terr_max <= road_y + 24.0:
                break

        if best_bp is None:
            continue
        props_out["balloon"].append(
            {
                "pos": [round(float(best_bp[0]), 3), round(float(best_bp[1]), 3), round(float(best_bp[2]), 3)],
                "rotY": round(rng.uniform(0.0, math.tau), 4),
                "scale": round(rng.uniform(0.90, 1.30), 3),
                "zone": "balloon",
            }
        )

    # Varied Fantastical Cyberpunk Neon Skyline flanking BOTH sides of the harbor boulevard & bay bridge!
    neon_archetypes = ("neon_tower", "neon_spire", "neon_arcade", "neon_pyramid", "neon_cantilever")
    for idx in range(26):
        frac = 0.04 + 0.92 * (idx / 25.0)
        smp = sample_at_s(neon_z["startS"] + (neon_z["endS"] - neon_z["startS"]) * frac)
        t = np.array(smp["tan"], dtype=np.float64)
        u = np.array(smp["up"], dtype=np.float64)
        r = np.cross(t, u)
        r /= np.linalg.norm(r)
        road_y = float(smp["pos"][1])
        sides = (1.0, -1.0) if idx % 2 == 0 else (-1.0, 1.0)
        for s_ord, side in enumerate(sides):
            b_kind = neon_archetypes[(idx * 2 + s_ord + rng.randint(0, 2)) % len(neon_archetypes)]
            b_scale = rng.uniform(0.84, 1.42)
            b_rot = yaw_from_tan(smp["tan"]) + (0.0 if side > 0 else math.pi) + rng.uniform(-0.22, 0.22)
            placed_side = False
            for lat_d in (20.5, 29.5, 39.0):
                cand = np.array(smp["pos"], dtype=np.float64) + (side * lat_d) * r
                tx, tz = float(cand[0]), float(cand[2])
                hit_t = raycast_terrain(tx, tz)
                if hit_t is not None and hit_t[0] > road_y + 11.5:
                    continue
                if try_place_grounded(
                    b_kind,
                    tx,
                    tz,
                    b_scale,
                    b_rot,
                    "neon",
                    sink=0.6,
                    max_slope_cos_override=0.62,
                    min_y=-4.0,
                ):
                    placed_side = True
                    break
            # Over deep harbor bay water (where terrain_bvh < -4m), seat waterfront tower piers cleanly at sea level
            if not placed_side and smp["surface"] == "bridge":
                cand = np.array(smp["pos"], dtype=np.float64) + (side * 22.5) * r
                tx, tz = float(cand[0]), float(cand[2])
                eff_r = PROP_RADII[b_kind] * b_scale
                if (
                    not hits_road_corridor(tx, road_y, tz, eff_r, extra_margin=2.2)
                    and not hits_existing_prop(tx, tz, eff_r)
                ):
                    props_out[b_kind].append(
                        {
                            "pos": [round(tx, 3), round(min(road_y - 4.0, -1.0), 3), round(tz, 3)],
                            "rotY": round(b_rot, 4),
                            "scale": round(b_scale, 3),
                            "zone": "neon",
                        }
                    )
                    placed_spatial.append((tx, tz, eff_r))

    # Note: Crystal Cave interior crystal bouquets are sculpted directly onto rocky subterranean river islets
    # inside `Island_Cave` (`terrain.py`), so we do NOT scatter loose `crystal_cluster` props beside the cave bridge!

    # Rhythmic Roadside Lamp Posts along Beach, Palm, Lighthouse, and Neon
    for l_slug, count in (("beach", 10), ("palm", 12), ("lighthouse", 10), ("neon", 12)):
        lz = next(z for z in data["zones"] if z["slug"] == l_slug)
        for k in range(count):
            frac = (k + 0.5) / count
            smp = sample_at_s(lz["startS"] + (lz["endS"] - lz["startS"]) * frac)
            if smp["surface"] in ("bridge", "launch"):
                continue
            t = np.array(smp["tan"], dtype=np.float64)
            u = np.array(smp["up"], dtype=np.float64)
            r = np.cross(t, u)
            r /= np.linalg.norm(r)
            side = 1.0 if k % 2 == 0 else -1.0
            hw = float(smp["width"]) * 0.5
            lp = np.array(smp["pos"], dtype=np.float64) + side * (hw + 2.6) * r
            rot = yaw_from_tan(smp["tan"]) + (math.pi if side > 0 else 0.0)
            try_place_grounded("lamp_post", float(lp[0]), float(lp[2]), 1.0, rot, l_slug, sink=0.22)

    # Rhythmic Alpine Red-and-White Snow Marker Poles flanking `dawn` & `aurora` roadsides!
    for sp_slug, count in (("aurora", 16), ("dawn", 20)):
        sz = next(z for z in data["zones"] if z["slug"] == sp_slug)
        for k in range(count):
            frac = (k + 0.45) / count
            smp = sample_at_s(sz["startS"] + (sz["endS"] - sz["startS"]) * frac)
            if smp["surface"] != "ground":
                continue
            t = np.array(smp["tan"], dtype=np.float64)
            u = np.array(smp["up"], dtype=np.float64)
            r = np.cross(t, u)
            r /= max(float(np.linalg.norm(r)), 1e-6)
            hw = float(smp["width"]) * 0.5
            for side in (-1.0, 1.0):
                if (k + (0 if side < 0 else 1)) % 2 != 0 and sp_slug == "aurora":
                    continue
                sp_pos = np.array(smp["pos"], dtype=np.float64) + side * (hw + 2.45) * r
                try_place_grounded(
                    "snow_pole", float(sp_pos[0]), float(sp_pos[2]), 1.0, rng.uniform(0.0, math.tau),
                    sp_slug, sink=0.14, max_slope_cos_override=0.68,
                )

    # -----------------------------------------------------------------------
    # 3. Biome-Aware Natural Scatter Across All 16 Zones (~1650-1900 total)
    # -----------------------------------------------------------------------
    for z in data["zones"]:
        slug = z["slug"]
        target_count, recipe = ZONE_SCATTER_RECIPES[slug]
        z_samples = [s for s in all_road_samples if s["zone"] == slug and s["surface"] != "tunnel"]
        if not z_samples:
            continue

        weights = [item[1] for item in recipe]
        placed = 0
        attempts = 0
        max_attempts = target_count * 14

        while placed < target_count and attempts < max_attempts:
            attempts += 1
            smp = rng.choice(z_samples)
            # Desert sub-scenes: open Desert Plains & Oasis Dunes (first 38%) vs Red-Rock Desert Canyon (last 62%)
            if slug == "desert":
                z_span = max(1.0, float(z["endS"]) - float(z["startS"]))
                u_z = (float(smp["s"]) - float(z["startS"])) / z_span
                if u_z < 0.38:
                    sub_recipe = [
                        ("cactus", 0.40, 0.85, 1.40),
                        ("palm", 0.22, 0.82, 1.22),
                        ("tumbleweed", 0.20, 0.85, 1.35),
                        ("rock_red", 0.18, 0.75, 1.25),
                    ]
                else:
                    sub_recipe = [
                        ("rock_red", 0.54, 1.15, 2.25),
                        ("cactus", 0.28, 0.85, 1.35),
                        ("tumbleweed", 0.18, 0.85, 1.35),
                    ]
                sub_w = [item[1] for item in sub_recipe]
                prop_name, _, s_min, s_max = rng.choices(sub_recipe, weights=sub_w, k=1)[0]
            else:
                prop_name, _, s_min, s_max = rng.choices(recipe, weights=weights, k=1)[0]
            scale = rng.uniform(s_min, s_max)
            eff_r = PROP_RADII[prop_name] * scale
            hw = float(smp["width"]) * 0.5

            t = np.array(smp["tan"], dtype=np.float64)
            u = np.array(smp["up"], dtype=np.float64)
            r = np.cross(t, u)
            r /= max(float(np.linalg.norm(r)), 1e-6)

            # Bias lateral distance nicely along roadside corridors & mid-distance slopes
            side = -1.0 if rng.random() < 0.5 else 1.0
            if slug == "creek" and side < 0:
                # Across wide river on far LEFT (towards Central Mountain Spine)
                lat = side * rng.uniform(hw + eff_r + 28.0, 112.0)
            else:
                lat = side * rng.uniform(hw + eff_r + 2.2, 84.0)

            along = rng.uniform(-6.0, 6.0)
            cand = np.array(smp["pos"], dtype=np.float64) + lat * r + along * t
            rot_y = rng.uniform(0.0, math.tau)
            sink = 0.58 if prop_name.startswith("rock_") else 0.30

            if try_place_grounded(prop_name, float(cand[0]), float(cand[2]), scale, rot_y, slug, sink=sink):
                placed += 1

    # -----------------------------------------------------------------------
    # 4. Rich Roadside Micro-Ecology (grass tufts, wildflowers, tumbleweeds, snow deadwood)
    #    & Mountain Flank Outcrops so roadsides and slopes feel handcrafted & alive!
    # -----------------------------------------------------------------------
    micro_recipes: dict[str, tuple[int, list[tuple[str, float, float, float]]]] = {
        "beach": (76, [("starfish", 0.34, 0.85, 1.45), ("seashell", 0.32, 0.85, 1.45), ("beach_umbrella", 0.14, 0.90, 1.18), ("grass_tuft", 0.12, 0.85, 1.30), ("rock_grey", 0.08, 0.50, 0.85)]),
        "flower": (84, [("wildflower_patch", 0.48, 0.90, 1.45), ("grass_tuft", 0.36, 0.90, 1.40), ("mushroom_cluster", 0.16, 0.85, 1.35)]),
        "sakura": (62, [("grass_tuft", 0.48, 0.85, 1.35), ("wildflower_patch", 0.40, 0.85, 1.30), ("mushroom_cluster", 0.12, 0.80, 1.25)]),
        "balloon": (76, [("grass_tuft", 0.54, 0.90, 1.45), ("wildflower_patch", 0.34, 0.90, 1.40), ("bush", 0.12, 0.65, 1.0)]),
        "pine": (74, [("grass_tuft", 0.42, 0.85, 1.35), ("mushroom_cluster", 0.28, 0.85, 1.40), ("snow_deadwood", 0.16, 0.85, 1.20), ("rock_grey", 0.14, 0.55, 0.95)]),
        "creek": (76, [("grass_tuft", 0.44, 0.90, 1.45), ("mushroom_cluster", 0.24, 0.85, 1.35), ("wildflower_patch", 0.18, 0.85, 1.30), ("rock_grey", 0.14, 0.55, 1.0)]),
        "autumn": (68, [("grass_tuft", 0.46, 0.85, 1.35), ("mushroom_cluster", 0.26, 0.85, 1.38), ("rock_grey", 0.16, 0.55, 0.95), ("snow_deadwood", 0.12, 0.80, 1.15)]),
        "desert": (68, [("tumbleweed", 0.52, 0.80, 1.35), ("cactus", 0.26, 0.65, 1.10), ("rock_red", 0.22, 0.55, 1.05)]),
        "palm": (68, [("starfish", 0.30, 0.85, 1.40), ("seashell", 0.28, 0.85, 1.40), ("beach_umbrella", 0.14, 0.90, 1.16), ("grass_tuft", 0.18, 0.85, 1.30), ("rock_grey", 0.10, 0.50, 0.90)]),
        "lighthouse": (34, [("grass_tuft", 0.55, 0.85, 1.30), ("rock_grey", 0.45, 0.60, 1.10)]),
        "aurora": (52, [("snow_deadwood", 0.56, 0.85, 1.30), ("rock_snow", 0.44, 0.55, 1.15)]),
        "dawn": (48, [("snow_deadwood", 0.54, 0.85, 1.30), ("rock_snow", 0.46, 0.60, 1.20)]),
        "cloudbridge": (32, [("snow_deadwood", 0.40, 0.85, 1.25), ("rock_grey", 0.60, 0.65, 1.25)]),
        "canyon": (56, [("grass_tuft", 0.42, 0.85, 1.35), ("rock_red", 0.32, 0.60, 1.15), ("tumbleweed", 0.26, 0.80, 1.25)]),
    }
    for z in data["zones"]:
        slug = z["slug"]
        m_cfg = micro_recipes.get(slug)
        if m_cfg is None:
            continue
        m_target, m_recipe = m_cfg
        z_samples = [s for s in all_road_samples if s["zone"] == slug and s["surface"] == "ground"]
        if not z_samples:
            continue
        m_weights = [item[1] for item in m_recipe]
        m_placed = 0
        m_attempts = 0
        while m_placed < m_target and m_attempts < m_target * 10:
            m_attempts += 1
            smp = rng.choice(z_samples)
            prop_name, _, s_min, s_max = rng.choices(m_recipe, weights=m_weights, k=1)[0]
            scale = rng.uniform(s_min, s_max)
            eff_r = PROP_RADII[prop_name] * scale
            hw = float(smp["width"]) * 0.5
            t = np.array(smp["tan"], dtype=np.float64)
            u = np.array(smp["up"], dtype=np.float64)
            r = np.cross(t, u)
            r /= max(float(np.linalg.norm(r)), 1e-6)
            side = -1.0 if rng.random() < 0.5 else 1.0
            # Hug the roadside grass & lower hillside slopes closely (hw + 2.0m .. hw + 22m)
            lat = side * rng.uniform(hw + eff_r + 1.8, hw + 22.0)
            cand = np.array(smp["pos"], dtype=np.float64) + lat * r + rng.uniform(-5.0, 5.0) * t
            sink = 0.04 if prop_name in ("starfish", "seashell") else (
                0.18 if prop_name in ("grass_tuft", "wildflower_patch", "tumbleweed", "mushroom_cluster") else (
                    0.56 if prop_name.startswith("rock_") else 0.32
                )
            )
            min_y_val = 0.25 if prop_name in ("starfish", "seashell", "beach_umbrella") else 0.85
            if try_place_grounded(
                prop_name, float(cand[0]), float(cand[2]), scale, rng.uniform(0.0, math.tau), slug,
                sink=sink, max_slope_cos_override=0.72, min_y=min_y_val,
            ):
                m_placed += 1

    # Mountain-flank rocky outcrops & lush slope conifers (dresses tall mountain flanks so ZERO mountains look bald!)
    slope_recipes: dict[str, list[tuple[str, float, float, float]]] = {
        "balloon": [("green_tree", 0.46, 0.90, 1.45), ("rock_grey", 0.36, 1.2, 2.3), ("bush", 0.18, 0.9, 1.5)],
        "flower": [("green_tree", 0.46, 0.90, 1.40), ("rock_grey", 0.34, 1.1, 2.1), ("bush", 0.20, 0.9, 1.5)],
        "sakura": [("sakura_tree", 0.56, 0.90, 1.42), ("green_tree", 0.24, 0.85, 1.30), ("rock_grey", 0.20, 1.1, 2.0)],
        "creek": [("pine", 0.58, 0.95, 1.55), ("rock_grey", 0.42, 1.3, 2.5)],
        "pine": [("pine", 0.68, 0.95, 1.55), ("rock_grey", 0.32, 1.2, 2.4)],
        "autumn": [("autumn_tree", 0.64, 0.90, 1.45), ("pine", 0.16, 0.85, 1.30), ("rock_grey", 0.20, 1.2, 2.3)],
        "desert": [("rock_red", 0.78, 1.5, 2.8), ("cactus", 0.22, 0.9, 1.35)],
        "aurora": [("pine_snow", 0.55, 0.90, 1.45), ("rock_snow", 0.45, 1.3, 2.5)],
        "dawn": [("pine_snow", 0.52, 0.85, 1.40), ("rock_snow", 0.48, 1.3, 2.6)],
        "cloudbridge": [("pine", 0.54, 0.90, 1.45), ("rock_grey", 0.46, 1.3, 2.6)],
        "canyon": [("rock_red", 0.42, 1.4, 2.6), ("rock_grey", 0.32, 1.3, 2.4), ("pine", 0.26, 0.85, 1.35)],
    }
    for slug, s_recipe in slope_recipes.items():
        z_samples = [s for s in all_road_samples if s["zone"] == slug and s["surface"] != "tunnel"]
        if not z_samples:
            continue
        s_weights = [item[1] for item in s_recipe]
        s_placed = 0
        s_attempts = 0
        while s_placed < 64 and s_attempts < 560:
            s_attempts += 1
            smp = rng.choice(z_samples)
            prop_name, _, s_min, s_max = rng.choices(s_recipe, weights=s_weights, k=1)[0]
            scale = rng.uniform(s_min, s_max)
            t = np.array(smp["tan"], dtype=np.float64)
            u = np.array(smp["up"], dtype=np.float64)
            r = np.cross(t, u)
            r /= max(float(np.linalg.norm(r)), 1e-6)
            side = -1.0 if rng.random() < 0.5 else 1.0
            lat = side * rng.uniform(22.0, 125.0)
            cand = np.array(smp["pos"], dtype=np.float64) + lat * r + rng.uniform(-8.0, 8.0) * t
            # Allow steeper mountain flanks (up to ~47 deg slope) with deeper rock sink so zero outcrops float!
            if try_place_grounded(
                prop_name, float(cand[0]), float(cand[2]), scale, rng.uniform(0.0, math.tau), slug,
                sink=0.88 if prop_name.startswith("rock_") else 0.62,
                max_slope_cos_override=0.66,
            ):
                s_placed += 1

    payload = {
        "version": 1,
        "props": props_out,
    }
    out_json.parent.mkdir(parents=True, exist_ok=True)
    out_json.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return payload

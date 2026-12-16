"""Single-source-of-truth 3D island spline layout, waterways, overpasses, and heightfield.

Generates `scripts/pelican-blender/out/route_splines.json` (v1 contract) in
Three.js / glTF Y-up right-handed meters (+X East, +Y Up, +Z South).
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np

from .schema import CANONICAL_ZONES, SCHEMA_VERSION, validate_route_splines

OUT_DIR = Path(__file__).resolve().parent.parent / "out"
DEFAULT_JSON_PATH = OUT_DIR / "route_splines.json"


@dataclass(frozen=True)
class ZoneSpec:
    slug: str
    name: str
    day_phase: str
    road_width: float
    blend_meters: float
    asymmetric_profile: str
    # Control points along this zone (first point is zone entry; last point connects to next zone's first point).
    waypoints: tuple[tuple[float, float, float], ...]


# Horizontal scale factor expanding the island (~1.46x) so multi-peak mountain ranges,
# wide multi-valley forks + nested sub-forks, desert canyons, and cliff tunnels have ample scale.
ISLAND_XZ_SCALE = 1.46
_BASE_REF_SCALE = 1.24


def _scale_wp(pts: tuple[tuple[float, float, float], ...]) -> tuple[tuple[float, float, float], ...]:
    return tuple((round(x * ISLAND_XZ_SCALE, 2), y, round(z * ISLAND_XZ_SCALE, 2)) for x, y, z in pts)


# ---------------------------------------------------------------------------
# 16-Zone Closed Loop Design (Enlarged Irregular Two-Wing Figure-8 Island)
#
# Topology:
# - West Wing (Lobe A, Clockwise): Sunny SW Day Side
#     cloudbridge -> canyon -> beach -> flower -> sakura -> balloon -> pine -> creek
# - East & North Wing (Lobe B, Counter-Clockwise): Sunset -> Shielded NE Night Bay -> Alpine Summit
#     creek -> autumn -> desert (self-overpass) -> palm -> lighthouse -> neon -> cave -> aurora -> dawn (over cave) -> cloudbridge (over creek)
# - Central Multi-Peak Alpine Range (~Z = -215..-255, Y = 175..215m) + Lighthouse Headland (~(+615,-255), Y = 132m)
#   completely shield NE Night Bay (`neon`) from EVERY daytime vista!
# ---------------------------------------------------------------------------
ZONE_SPECS: tuple[ZoneSpec, ...] = (
    ZoneSpec(
        slug="beach",
        name="海滨晨光",
        day_phase="day",
        road_width=12.0,
        blend_meters=72.0,
        asymmetric_profile="open_sea_left_dunes_right",
        waypoints=_scale_wp((
            (-130.0, 6.5, 425.0),
            (-222.0, 5.5, 448.0),
            (-326.0, 6.0, 438.0),
        )),
    ),
    ZoneSpec(
        slug="flower",
        name="花田风车",
        day_phase="day",
        road_width=11.0,
        blend_meters=72.0,
        asymmetric_profile="terraced_meadow_both_river_right",
        waypoints=_scale_wp((
            (-418.0, 8.5, 382.0),
            (-482.0, 17.0, 292.0),
            (-496.0, 26.0, 188.0),
        )),
    ),
    ZoneSpec(
        slug="sakura",
        name="樱花大道",
        day_phase="day",
        road_width=9.5,
        blend_meters=68.0,
        asymmetric_profile="blossom_slope_right_sea_cliff_left",
        waypoints=_scale_wp((
            (-478.0, 33.0, 90.0),
            (-500.0, 46.0, -8.0),
            (-456.0, 57.0, -92.0),
        )),
    ),
    ZoneSpec(
        slug="balloon",
        name="气球之丘",
        day_phase="day",
        road_width=10.5,
        blend_meters=72.0,
        asymmetric_profile="open_panoramic_ridge_spine_left",
        waypoints=_scale_wp((
            (-372.0, 67.0, -108.0),
            (-272.0, 76.0, -92.0),
            (-210.0, 69.0, -24.0),
        )),
    ),
    ZoneSpec(
        slug="pine",
        name="松林小屋",
        day_phase="day",
        road_width=8.5,
        blend_meters=68.0,
        asymmetric_profile="shaded_pine_ravine_both",
        waypoints=_scale_wp((
            (-236.0, 56.0, 52.0),
            (-230.0, 42.0, 146.0),
            (-140.0, 34.0, 144.0),
        )),
    ),
    ZoneSpec(
        slug="creek",
        name="溪谷飞瀑",
        day_phase="day",
        road_width=8.5,
        blend_meters=68.0,
        asymmetric_profile="river_left_cliff_right_peaks_far_left",
        waypoints=_scale_wp((
            (-96.0, 30.0, 88.0),
            (5.0, 26.0, 32.0),      # Overpass #3 LOWER (under cloudbridge)
            (116.0, 25.0, 52.0),
        )),
    ),
    ZoneSpec(
        slug="autumn",
        name="秋日山谷",
        day_phase="sunset",
        road_width=8.5,
        blend_meters=72.0,
        asymmetric_profile="golden_maple_valley_cliff_left",
        waypoints=_scale_wp((
            (206.0, 31.0, 108.0),
            (256.0, 40.0, 212.0),
            (268.0, 40.0, 316.0),
        )),
    ),
    ZoneSpec(
        slug="desert",
        name="沙漠峡谷",
        day_phase="sunset",
        road_width=8.8,
        blend_meters=72.0,
        asymmetric_profile="desert_plains_to_redrock_canyon_overpass",
        waypoints=_scale_wp((
            (318.0, 32.0, 354.0),   # Sub-scene 1: Open golden Desert Plains & oasis dunes
            (366.0, 28.0, 396.0),   # Overpass #1 LOWER (entering Red-Rock Desert Canyon under arch)
            (446.0, 33.5, 452.0),   # Sub-scene 2: Winding Red-Rock Canyon floor
            (386.0, 42.0, 514.0),   # High canyon rim overlook
            (310.0, 47.0, 458.0),   # Canyon sandstone ridge
            (366.0, 45.5, 396.0),   # Overpass #1 UPPER (red-rock natural arch + launch, +17.5m)
        )),
    ),
    ZoneSpec(
        slug="palm",
        name="棕榈晚霞",
        day_phase="sunset",
        road_width=11.5,
        blend_meters=72.0,
        asymmetric_profile="open_sunset_sea_right_palms_left",
        waypoints=_scale_wp((
            (414.0, 38.0, 352.0),
            (510.0, 15.0, 198.0),
            (542.0, 6.5, 50.0),
        )),
    ),
    ZoneSpec(
        slug="lighthouse",
        name="灯塔夜海",
        day_phase="night",
        road_width=8.5,
        blend_meters=68.0,
        asymmetric_profile="headland_cliff_left_moonlit_sea_right",
        waypoints=_scale_wp((
            (544.0, 9.0, -28.0),
            (536.0, 27.0, -178.0),
            (464.0, 19.0, -296.0),
        )),
    ),
    ZoneSpec(
        slug="neon",
        name="霓虹都市",
        day_phase="night",
        road_width=11.0,
        blend_meters=62.0,
        asymmetric_profile="shielded_harbor_deck_bay_left_towers_right",
        waypoints=_scale_wp((
            (392.0, 13.0, -376.0),
            (288.0, 17.5, -422.0),  # Elevated harbor bay deck
            (194.0, 16.5, -384.0),
        )),
    ),
    ZoneSpec(
        slug="cave",
        name="水晶洞穴",
        day_phase="cave",
        road_width=8.5,
        blend_meters=56.0,
        asymmetric_profile="enclosed_crystal_tunnel",
        waypoints=_scale_wp((
            (132.0, 17.5, -322.0),
            (48.0, 32.0, -246.0),   # Overpass #2 LOWER (crystal tunnel under dawn spine)
            (-64.0, 48.0, -242.0),
        )),
    ),
    ZoneSpec(
        slug="aurora",
        name="极光雪原",
        day_phase="night",
        road_width=9.0,
        blend_meters=72.0,
        asymmetric_profile="open_polar_snowfield_aurora_north",
        waypoints=_scale_wp((
            (-164.0, 64.0, -318.0),
            (-236.0, 82.0, -412.0),
            (-144.0, 98.0, -464.0),
        )),
    ),
    ZoneSpec(
        slug="dawn",
        name="雪山黎明",
        day_phase="dawn",
        road_width=8.5,
        blend_meters=72.0,
        asymmetric_profile="alpine_cirque_glacial_lake_right",
        waypoints=_scale_wp((
            (-36.0, 113.0, -424.0),
            (22.0, 119.0, -334.0),
            (48.0, 107.0, -246.0),  # Overpass #2 UPPER (summit pass over cave, +75m rock massif)
        )),
    ),
    ZoneSpec(
        slug="cloudbridge",
        name="云海断桥",
        day_phase="dawn",
        road_width=7.5,
        blend_meters=72.0,
        asymmetric_profile="multi_canyon_broken_sky_bridges_over_gorges",
        waypoints=_scale_wp((
            (84.0, 96.0, -152.0),   # Mountain cliff tunnel exit into Canyon #1
            (66.0, 82.0, -76.0),    # Span 1 -> Chasm #1 downward plunge onto lower canyon bridge
            (32.0, 84.5, -10.0),    # Span 2 -> Spring climb across Chasm #2 into mid-canyon trestle
            (5.0, 72.0, 32.0),      # Overpass #3 UPPER (Chasm #3 grand sky-leap over Creek Gorge, +46m)
        )),
    ),
    ZoneSpec(
        slug="canyon",
        name="高山峡谷",
        day_phase="day",
        road_width=8.5,
        blend_meters=72.0,
        asymmetric_profile="sheer_cliff_left_open_valley_right",
        waypoints=_scale_wp((
            (-40.0, 56.0, 144.0),
            (-62.0, 36.0, 264.0),
            (-84.0, 18.0, 370.0),
        )),
    ),
)


# ---------------------------------------------------------------------------
# Periodic C2 Cubic Spline (Pure NumPy)
# ---------------------------------------------------------------------------
class PeriodicCubicSpline3D:
    """Exact C2 periodic cubic spline over 3D waypoints, parameterized by chord length."""

    def __init__(self, points: np.ndarray) -> None:
        self.pts = np.asarray(points, dtype=np.float64)
        n = len(self.pts)
        if n < 4:
            raise ValueError("Need at least 4 waypoints for periodic cubic spline")
        self.n = n

        diffs = np.roll(self.pts, -1, axis=0) - self.pts
        h = np.linalg.norm(diffs, axis=1)
        if np.any(h <= 1e-6):
            raise ValueError("Duplicate consecutive waypoints detected")
        self.h = h
        self.t_knots = np.concatenate(([0.0], np.cumsum(h)))
        self.period = float(self.t_knots[-1])

        # Solve cyclic tridiagonal system A * M = rhs for 2nd derivatives M (shape n x 3)
        a_mat = np.zeros((n, n), dtype=np.float64)
        rhs = np.zeros((n, 3), dtype=np.float64)
        for i in range(n):
            im1 = (i - 1) % n
            ip1 = (i + 1) % n
            h_prev = h[im1]
            h_curr = h[i]
            a_mat[i, im1] = h_prev
            a_mat[i, i] = 2.0 * (h_prev + h_curr)
            a_mat[i, ip1] = h_curr
            rhs[i] = 6.0 * (
                (self.pts[ip1] - self.pts[i]) / h_curr
                - (self.pts[i] - self.pts[im1]) / h_prev
            )

        self.m = np.linalg.solve(a_mat, rhs)

    def eval_pos_deriv(self, t_vals: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """Evaluate position and first derivative dP/dt at parameter array t_vals."""
        t = np.mod(np.asarray(t_vals, dtype=np.float64), self.period)
        idx = np.searchsorted(self.t_knots, t, side="right") - 1
        idx = np.clip(idx, 0, self.n - 1)
        idx_next = (idx + 1) % self.n

        h = self.h[idx]
        dt = t - self.t_knots[idx]
        a = (h - dt) / h
        b = dt / h

        p0 = self.pts[idx]
        p1 = self.pts[idx_next]
        m0 = self.m[idx]
        m1 = self.m[idx_next]

        h2 = (h * h)[:, None]
        pos = (
            a[:, None] * p0
            + b[:, None] * p1
            + ((a**3 - a)[:, None] * m0 + (b**3 - b)[:, None] * m1) * (h2 / 6.0)
        )
        deriv = (
            (p1 - p0) / h[:, None]
            + (-(3.0 * a**2 - 1.0)[:, None] * m0 + (3.0 * b**2 - 1.0)[:, None] * m1)
            * (h[:, None] / 6.0)
        )
        return pos, deriv


def _orthonormal_frame(tan: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Compute Three.js Y-up right-handed frame (T, R, U) where R = norm(T x Y), U = norm(R x T)."""
    t_norm = tan / np.linalg.norm(tan, axis=-1, keepdims=True)
    world_up = np.broadcast_to(np.array([0.0, 1.0, 0.0]), t_norm.shape)
    right = np.cross(t_norm, world_up)
    r_len = np.linalg.norm(right, axis=-1, keepdims=True)
    if np.any(r_len < 1e-5):
        raise ValueError("Spline tangent became nearly vertical; cannot form Y-up frame")
    right = right / r_len
    up = np.cross(right, t_norm)
    up = up / np.linalg.norm(up, axis=-1, keepdims=True)
    return t_norm, right, up


def _smoothstep(edge0: float, edge1: float, x: float) -> float:
    if edge1 <= edge0:
        return 1.0 if x >= edge1 else 0.0
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def _quintic_bump(u: float) -> float:
    """C2 smooth bell curve on [0, 1] peaking at 1.0 at u=0.5 with zero 1st/2nd derivs at 0 and 1."""
    if u <= 0.0 or u >= 1.0:
        return 0.0
    s = math.sin(math.pi * u)
    return s * s * s


def _round_list(arr: np.ndarray, ndigits: int = 3) -> list[float]:
    return [round(float(v), ndigits) for v in arr]


def _interp_main_at_s(
    s_vals: np.ndarray,
    pos: np.ndarray,
    tan: np.ndarray,
    right: np.ndarray,
    up: np.ndarray,
    widths: np.ndarray,
    s_query: float,
    total_len: float,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, float]:
    sq = s_query % total_len
    i = int(np.searchsorted(s_vals, sq, side="right")) - 1
    i = max(0, min(i, len(s_vals) - 2))
    s0, s1 = float(s_vals[i]), float(s_vals[i + 1])
    u = 0.0 if s1 <= s0 else (sq - s0) / (s1 - s0)
    p = (1.0 - u) * pos[i] + u * pos[i + 1]
    t = (1.0 - u) * tan[i] + u * tan[i + 1]
    t = t / np.linalg.norm(t)
    r = np.cross(t, np.array([0.0, 1.0, 0.0]))
    r = r / np.linalg.norm(r)
    up_v = np.cross(r, t)
    up_v = up_v / np.linalg.norm(up_v)
    w = float((1.0 - u) * widths[i] + u * widths[i + 1])
    return p, t, r, up_v, w


# ---------------------------------------------------------------------------
# Procedural Irregular Two-Wing Island Heightfield (Vectorized NumPy)
# Shared by blueprint renderer, sightline occlusion checks, and future P1 Blender terrain.
# ---------------------------------------------------------------------------
def _gauss2d(x: np.ndarray, z: np.ndarray, cx: float, cz: float, sx: float, sz: float, angle_deg: float = 0.0) -> np.ndarray:
    rad = math.radians(angle_deg)
    ca, sa = math.cos(rad), math.sin(rad)
    dx = x - cx
    dz = z - cz
    rx = ca * dx + sa * dz
    rz = -sa * dx + ca * dz
    return np.exp(-0.5 * ((rx / sx) ** 2 + (rz / sz) ** 2))


def _smax(a: np.ndarray, b: np.ndarray, k: float = 16.0) -> np.ndarray:
    """Polynomial C1 smooth-max union: keeps neighboring peaks distinct with natural saddles."""
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0.0, 1.0)
    return a * (1.0 - h) + b * h + k * h * (1.0 - h)


def _ridged_peak(
    xx: np.ndarray,
    zz: np.ndarray,
    cx: float,
    cz: float,
    height: float,
    rx: float,
    rz: float,
    angle_deg: float = 0.0,
    spurs: int = 4,
    phase: float = 0.0,
) -> np.ndarray:
    """Sculpted alpine peak with sharp arête ridges, stratified cliff shoulders & broad talus aprons."""
    # Multi-scale domain warp breaks symmetry so peaks look organically eroded rather than smooth cones
    wx = xx + 20.0 * np.sin(zz * 0.0056 + phase) + 9.0 * np.cos(xx * 0.012 - zz * 0.0085 + phase * 0.6)
    wz = zz + 20.0 * np.cos(xx * 0.0056 - phase) + 9.0 * np.sin(zz * 0.012 + xx * 0.0085 - phase * 0.6)

    rad = math.radians(angle_deg)
    ca, sa = math.cos(rad), math.sin(rad)
    dx = wx - cx
    dz = wz - cz
    u = ca * dx + sa * dz
    v = -sa * dx + ca * dz

    ang = np.arctan2(v, u)
    # Sharp ridged multifractal arête spurs (1 - |sin|) create crisp alpine ridgelines & valley gullies
    arete_primary = 1.0 - np.abs(np.sin(0.5 * spurs * ang + phase))
    arete_secondary = 1.0 - np.abs(np.sin(0.5 * (spurs + 3) * ang - phase * 1.3))
    spur_mod = 0.86 + 0.24 * (arete_primary ** 1.35) + 0.09 * (arete_secondary ** 1.6)
    d = np.hypot(u / (rx * spur_mod), v / (rz * spur_mod))
    core = np.clip(1.0 - d, 0.0, 1.0)

    # Combine broad natural concave talus skirt (smooth 32-46 deg mountain base!) + steep faceted alpine horn
    skirt = (core ** 2.45) * 0.38
    horn = (core ** 1.24) * 0.62 * np.exp(-0.22 * d * d)
    raw = np.clip(skirt + horn, 0.0, 1.0)
    # Subtle stepped cliff strata along mid-upper flanks (gives rocky mountain ledges without jagged noise)
    strata = raw + 0.024 * np.sin(raw * 18.0 + phase) * np.clip(raw * 2.4, 0.0, 1.0) * np.clip((1.0 - raw) * 3.0, 0.0, 1.0)
    return height * np.clip(strata, 0.0, 1.04)


def evaluate_island_heightfield(x: np.ndarray, z: np.ndarray) -> np.ndarray:
    """Evaluate enlarged irregular two-wing island with 24+ distinct layered multi-peak ranges (`群山连绵`)."""
    xx = np.asarray(x, dtype=np.float64)
    zz = np.asarray(z, dtype=np.float64)
    s = ISLAND_XZ_SCALE

    # 1. Irregular multi-lobe landmass mask (scaled 1.24x + expanded north & west mountain wings)
    land = (
        1.06 * _gauss2d(xx, zz, -285.0 * s, 200.0 * s, 325.0 * s, 295.0 * s, -18.0)   # SW Day Wing
        + 0.96 * _gauss2d(xx, zz, -185.0 * s, -30.0 * s, 315.0 * s, 225.0 * s, 12.0)  # West-Central Uplands (supports Flower->Sakura cliffway)
        + 0.52 * _gauss2d(xx, zz, -525.0 * s, 130.0 * s, 125.0 * s, 185.0 * s, -10.0) # Western Coastal Cliff Ledge (Flower->Sakura scenic spur)
        + 1.08 * _gauss2d(xx, zz, 330.0 * s, 305.0 * s, 240.0 * s, 215.0 * s, 28.0)   # SE Desert Peninsula
        + 0.90 * _gauss2d(xx, zz, 478.0 * s, 50.0 * s, 148.0 * s, 245.0 * s, -10.0)   # Far-East Palm Coast
        + 0.98 * _gauss2d(xx, zz, 492.0 * s, -195.0 * s, 138.0 * s, 140.0 * s, -25.0) # NE Lighthouse Headland
        + 0.90 * _gauss2d(xx, zz, 300.0 * s, -435.0 * s, 218.0 * s, 128.0 * s, 8.0)   # North Harbor Rim
        + 1.18 * _gauss2d(xx, zz, -185.0 * s, -370.0 * s, 285.0 * s, 215.0 * s, -15.0)# NW Aurora & Dawn Wing
        + 1.06 * _gauss2d(xx, zz, 55.0 * s, -165.0 * s, 275.0 * s, 190.0 * s, -6.0)   # Central Spine Core
        + 0.88 * _gauss2d(xx, zz, -60.0 * s, -555.0 * s, 360.0 * s, 165.0 * s, 4.0)   # Far Northern Back-Range Land
        + 0.74 * _gauss2d(xx, zz, -70.0 * s, 310.0 * s, 185.0 * s, 200.0 * s, 6.0)    # South Canyon / Beach Bridge
    )

    # Carve dramatic coastal indentations:
    land -= 0.76 * _gauss2d(xx, zz, 315.0 * s, -330.0 * s, 126.0 * s, 76.0 * s, -14.0)  # Neon Harbor Cove
    land -= 0.80 * _gauss2d(xx, zz, 110.0 * s, 485.0 * s, 150.0 * s, 128.0 * s, 10.0)   # South-Central Bay
    land -= 0.66 * _gauss2d(xx, zz, -610.0 * s, -240.0 * s, 148.0 * s, 125.0 * s, -12.0)# West Inlet Bay

    ang = np.arctan2(zz, xx)
    land += 0.042 * np.sin(5.0 * ang + 0.6) + 0.028 * np.cos(7.0 * ang - 0.9)

    sea_threshold = 0.42
    base_y = np.where(
        land >= sea_threshold,
        4.2 + 28.0 * np.clip((land - sea_threshold) / 0.98, 0.0, 1.35) ** 0.88,
        -28.0 * np.clip((sea_threshold - land) / sea_threshold, 0.0, 1.0) ** 0.75,
    )

    # 2. 24 Distinct Layered Mountain Peaks combined via Smooth-Max (ZERO merged Play-Doh blobs!)
    # Each tuple: (cx, cz, height, rx, rz, angle_deg, spurs, phase)
    peak_defs: tuple[tuple[float, float, float, float, float, float, int, float], ...] = (
        # --- Range A: Far Northern Snow-Capped Back Range (towering layered alpine horizon) ---
        (-540.0, -640.0, 198.0, 225.0, 178.0, -20.0, 4, 0.3),
        (-315.0, -715.0, 252.0, 240.0, 190.0, -10.0, 5, 1.1),
        (-75.0, -735.0, 272.0, 248.0, 196.0, 6.0, 5, 2.0),
        (165.0, -710.0, 246.0, 232.0, 184.0, 14.0, 4, 2.8),
        (395.0, -660.0, 196.0, 215.0, 168.0, 22.0, 4, 3.6),
        # --- Range B: Central Grand Alpine Spine (multi-use massifs: Crystal Cave lower flank, Dawn summit, Cloudbridge cliff tunnels!) ---
        (-510.0, -258.0, 166.0, 192.0, 148.0, -18.0, 4, 0.7),   # West Spine Peak (behind Sakura/Balloon)
        (-345.0, -258.0, 192.0, 198.0, 152.0, -8.0, 5, 1.5),    # Balloon Backdrop Summit
        (-168.0, -228.0, 208.0, 204.0, 156.0, -4.0, 4, 2.4),    # Central Cathedral Massif (broad talus base sweeping to Creek & Dawn!)
        (118.0, -184.0, 174.0, 186.0, 154.0, -14.0, 5, 3.1),    # Multi-Use Cloudbridge Massif #1 (Crystal Cave lower N flank + Tunnel #1 high S cliff!)
        (268.0, -226.0, 212.0, 204.0, 154.0, 10.0, 5, 4.0),     # East Spine Summit (shields Neon!)
        (196.0, -338.0, 182.0, 158.0, 130.0, 18.0, 4, 2.7),     # East Cathedral Peak (between Dawn & Neon; seals high Balloon sightline!)
        (445.0, -236.0, 198.0, 196.0, 148.0, 16.0, 4, 4.9),     # Night-Bay Shield Summit (shields Neon!)
        (618.0, -254.0, 130.0, 158.0, 138.0, -22.0, 4, 5.5),    # Lighthouse Headland Promontory
        # --- Range C: Mid-Island Layered Foothills & Canyon Massifs (framing deep gorges with natural sloping bases!) ---
        (-745.0, -55.0, 118.0, 165.0, 142.0, -14.0, 4, 0.5),    # Far-West Coastal Crag outside Sakura
        (-445.0, 132.0, 98.0, 158.0, 134.0, -22.0, 4, 1.8),     # Mid-West Flower/Pine Dividing Peak
        (-285.0, 315.0, 88.0, 150.0, 126.0, -26.0, 4, 2.9),     # SW Canyon-Flower Foothill Peak
        (134.0, 218.0, 124.0, 176.0, 148.0, 14.0, 5, 3.7),      # Creek-Autumn-Canyon Divide Massif (carved by Creek->Autumn canyon fork!)
        (378.0, 108.0, 128.0, 172.0, 140.0, -8.0, 4, 4.4),      # East-Central Peak (between Creek & Palm)
        (505.0, 312.0, 94.0, 144.0, 128.0, 18.0, 4, 5.1),       # Autumn-Palm Saddle Peak
        # --- Range D: Aurora / Dawn Alpine Framing & Desert Red-Rock Buttes ---
        (-420.0, -455.0, 164.0, 182.0, 148.0, -16.0, 4, 1.2),   # Aurora Western Snow Peak
        (-20.0, -565.0, 196.0, 190.0, 152.0, 8.0, 5, 2.3),      # Dawn North-Center Alpine Horn
        (178.0, -485.0, 178.0, 174.0, 142.0, 14.0, 4, 3.4),     # Dawn East Glacial Horn
        (465.0, 500.0, 78.0, 172.0, 148.0, 22.0, 5, 4.2),       # Desert Red-Rock Mesa Plateau
        (635.0, 445.0, 104.0, 152.0, 132.0, 16.0, 4, 5.0),      # SE Desert Red-Rock Spire
        (-215.0, -565.0, 188.0, 180.0, 146.0, -12.0, 4, 0.9),   # Aurora-Dawn Saddle North Peak
    )

    mountains = np.zeros_like(xx)
    pk_scale = s / _BASE_REF_SCALE
    for cx, cz, h_p, rx, rz, ang_p, spurs, ph in peak_defs:
        pk = _ridged_peak(
            xx,
            zz,
            cx * pk_scale,
            cz * pk_scale,
            h_p * 1.06,
            rx * pk_scale,
            rz * pk_scale,
            ang_p,
            spurs=spurs,
            phase=ph,
        )
        mountains = _smax(mountains, pk, k=14.0)

    # Extra layered distant foothills & canyon sentinel crags for richer multi-depth mountain ranges
    sentinel_peaks: tuple[tuple[float, float, float, float, float, float, int, float], ...] = (
        (-670.0, -455.0, 182.0, 208.0, 166.0, -24.0, 5, 1.4),   # Far NW Alpine Sentinel
        (560.0, -560.0, 178.0, 202.0, 162.0, 26.0, 4, 2.2),     # Far NE Harbor Backdrop Range
        (68.0, -82.0, 158.0, 168.0, 144.0, -18.0, 5, 3.8),      # Cloudbridge Mid-Canyon Massif #2 (embeds Tunnel #2 seamlessly inside natural sloped mountain!)
        (208.0, -52.0, 142.0, 152.0, 128.0, 12.0, 4, 1.9),      # East Creek Gorge Wall Massif (frames deep canyon panorama from Cloudbridge!)
        (-102.0, -56.0, 122.0, 132.0, 112.0, -22.0, 4, 4.1),    # West Creek Gorge Wall Peak (opposite steep cliff across Creek River!)
        (520.0, 585.0, 96.0, 156.0, 134.0, 18.0, 5, 4.7),       # Desert Red-Rock Cathedral Mesa
        (-480.0, -340.0, 156.0, 174.0, 144.0, -12.0, 4, 5.2),   # Balloon/Aurora Intermediate Ridge
        (-625.0, 175.0, 116.0, 162.0, 140.0, -16.0, 4, 0.8),    # Far-West Sakura/Flower Layered Mountain Backdrop
        (255.0, 390.0, 102.0, 154.0, 132.0, 14.0, 4, 3.1),      # Autumn/Desert Rolling Ridge Backdrop
    )
    for cx, cz, h_p, rx, rz, ang_p, spurs, ph in sentinel_peaks:
        pk = _ridged_peak(
            xx,
            zz,
            cx * pk_scale,
            cz * pk_scale,
            h_p,
            rx * pk_scale,
            rz * pk_scale,
            ang_p,
            spurs=spurs,
            phase=ph,
        )
        mountains = _smax(mountains, pk, k=14.0)

    # Gentle high-altitude shelf beneath Aurora & Dawn snowfields so roads sit naturally on an alpine pass
    alpine_shelf = (
        66.0 * _gauss2d(xx, zz, -180.0 * s, -355.0 * s, 210.0 * s, 145.0 * s, -10.0)
        + 42.0 * _gauss2d(xx, zz, -310.0 * s, -75.0 * s, 145.0 * s, 100.0 * s, 8.0)
    )
    relief = _smax(mountains, alpine_shelf, k=22.0)

    # Subtle multi-octave faceted ridge modulation (zero harsh needle noise)
    ridge_mod = (
        0.93
        + 0.045 * np.cos(xx * 0.011 + zz * 0.008 + 0.4)
        + 0.032 * np.cos(xx * 0.022 - zz * 0.018 - 0.7)
    )
    relief = relief * ridge_mod

    # 3. Carve wide panoramic hydrological valleys & scenic saddles (keep Cloudbridge Massif #2 grounded!)
    creek_cut = (
        34.0 * _gauss2d(xx, zz, -18.0 * s, -12.0 * s, 162.0 * s, 68.0 * s, -14.0)
        + 36.0 * _gauss2d(xx, zz, 22.0 * s, -14.0 * s, 88.0 * s, 66.0 * s, 10.0)
        + 38.0 * _gauss2d(xx, zz, 10.0 * s, 32.0 * s, 108.0 * s, 76.0 * s, -8.0)
    )
    valley_cut = (
        24.0 * _gauss2d(xx, zz, -210.0 * s, 150.0 * s, 130.0 * s, 72.0 * s, -45.0)
        + 20.0 * _gauss2d(xx, zz, -345.0 * s, 305.0 * s, 112.0 * s, 74.0 * s, -55.0)
        + 18.0 * _gauss2d(xx, zz, -340.0 * s, 445.0 * s, 82.0 * s, 74.0 * s, -10.0)
    )
    # Wide open Dawn Glacial Lake alpine bowl & road pass (zero pinched peaks next to road!)
    lake_cut = (
        34.0 * _gauss2d(xx, zz, -86.0 * s, -348.0 * s, 96.0 * s, 68.0 * s, -14.0)
        + 40.0 * _gauss2d(xx, zz, 14.0 * s, -346.0 * s, 102.0 * s, 88.0 * s, -8.0)
    )
    neon_cove_cut = 58.0 * _gauss2d(xx, zz, 310.0 * s, -365.0 * s, 132.0 * s, 74.0 * s, -8.0)

    elev = base_y + np.where(land > sea_threshold - 0.06, relief, 0.0)
    elev -= creek_cut + valley_cut + lake_cut + neon_cove_cut

    # Keep Neon harbor water cleanly below sea level inside the inner cove
    inner_cove = _gauss2d(xx, zz, 312.0 * s, -372.0 * s, 96.0 * s, 48.0 * s, -10.0)
    elev = np.where(inner_cove > 0.52, np.minimum(elev, -6.5 * inner_cove), elev)

    # Guarantee inland valleys NEVER accidentally dip below sea level (prevents ocean disc flooding inland basins!)
    inland_mask = (land > sea_threshold + 0.06) & (inner_cove < 0.35) & (zz < 280.0 * s)
    elev = np.where(inland_mask, np.maximum(elev, 7.5), elev)

    return elev


# ---------------------------------------------------------------------------
# Main Generator
# ---------------------------------------------------------------------------
def build_route_splines() -> dict[str, Any]:
    """Build and verify the complete 16-zone island spline graph, waterways, and overpasses."""
    # Assemble waypoints and zone index map
    all_pts: list[tuple[float, float, float]] = []
    zone_start_wp_indices: list[int] = []
    for zspec in ZONE_SPECS:
        zone_start_wp_indices.append(len(all_pts))
        all_pts.extend(zspec.waypoints)

    pts_arr = np.array(all_pts, dtype=np.float64)
    spline = PeriodicCubicSpline3D(pts_arr)

    # Dense arc-length table for exact uniform arc-length reparameterization
    n_dense = 24000
    t_dense = np.linspace(0.0, spline.period, n_dense + 1)
    pos_dense, _ = spline.eval_pos_deriv(t_dense)
    seg_lens = np.linalg.norm(np.diff(pos_dense, axis=0), axis=1)
    s_dense = np.concatenate(([0.0], np.cumsum(seg_lens)))
    total_len = float(s_dense[-1])

    # Exact zone startS / endS from knot parameters
    zone_starts: list[float] = []
    for wp_idx in zone_start_wp_indices:
        tk = float(spline.t_knots[wp_idx])
        sk = float(np.interp(tk, t_dense, s_dense))
        zone_starts.append(sk)
    zone_starts[0] = 0.0
    zone_ends = zone_starts[1:] + [total_len]

    # Choose uniform sample step (~4.0m) so s[-1] == totalLength exactly
    target_step = 4.0
    n_intervals = int(round(total_len / target_step))
    sample_step = total_len / n_intervals
    s_samples = np.linspace(0.0, total_len, n_intervals + 1)

    t_samples = np.interp(s_samples, s_dense, t_dense)
    pos_samples, deriv_samples = spline.eval_pos_deriv(t_samples)
    # Enforce exact periodic closure on final closure sample
    pos_samples[-1] = pos_samples[0]
    deriv_samples[-1] = deriv_samples[0]

    tan_samples, right_samples, up_samples = _orthonormal_frame(deriv_samples)

    # Helper to find zone index for any s in [0, total_len]
    def zone_idx_at(s_val: float) -> int:
        sw = s_val % total_len
        for idx in range(16):
            if zone_starts[idx] <= sw < zone_ends[idx]:
                return idx
        return 0

    # Smooth dynamic road widths across zone transitions (24m half-blend)
    def width_at(s_val: float) -> float:
        sw = s_val % total_len
        zi = zone_idx_at(sw)
        w_curr = ZONE_SPECS[zi].road_width
        z0, z1 = zone_starts[zi], zone_ends[zi]
        half_blend = 22.0
        if sw - z0 < half_blend:
            prev_w = ZONE_SPECS[(zi - 1) % 16].road_width
            t = _smoothstep(-half_blend, half_blend, sw - z0)
            return prev_w * (1.0 - t) + w_curr * t
        if z1 - sw < half_blend:
            next_w = ZONE_SPECS[(zi + 1) % 16].road_width
            t = _smoothstep(-half_blend, half_blend, z1 - sw)
            return next_w * (1.0 - t) + w_curr * t
        return w_curr

    widths_samples = np.array([width_at(float(sv)) for sv in s_samples], dtype=np.float64)
    widths_samples[-1] = widths_samples[0]

    # Locate exact crossing arc lengths on the dense spline (~0.22m resolution) for the 3 intentional overpasses
    def find_closest_pair_in_zones(upper_slug: str, lower_slug: str) -> tuple[float, float, float, float]:
        u_idx = next(i for i, z in enumerate(ZONE_SPECS) if z.slug == upper_slug)
        l_idx = next(i for i, z in enumerate(ZONE_SPECS) if z.slug == lower_slug)
        u_mask = np.where((s_samples >= zone_starts[u_idx]) & (s_samples < zone_ends[u_idx]))[0]
        l_mask = np.where((s_samples >= zone_starts[l_idx]) & (s_samples < zone_ends[l_idx]))[0]

        # Coarse search on 4m samples
        best_iu, best_il, best_d = 0, 0, 1e9
        for iu in u_mask:
            pu = pos_samples[iu]
            for il in l_mask:
                arc_sep = abs(s_samples[iu] - s_samples[il])
                arc_sep = min(arc_sep, total_len - arc_sep)
                if arc_sep < 80.0:
                    continue
                pl = pos_samples[il]
                dxz = math.hypot(float(pu[0] - pl[0]), float(pu[2] - pl[2]))
                dy = float(pu[1] - pl[1])
                if dy > 5.0 and dxz < best_d:
                    best_iu, best_il, best_d = int(iu), int(il), dxz

        # Fine continuous refinement on dense spline (+/- 6m around coarse hit)
        su0, sl0 = float(s_samples[best_iu]), float(s_samples[best_il])
        du_idx = np.where(np.abs(s_dense - su0) <= 6.0)[0]
        dl_idx = np.where(np.abs(s_dense - sl0) <= 6.0)[0]
        pu_d = pos_dense[du_idx]
        pl_d = pos_dense[dl_idx]
        dx = pu_d[:, 0:1] - pl_d[None, :, 0]
        dz = pu_d[:, 2:3] - pl_d[None, :, 2]
        dist_mat = np.hypot(dx, dz)
        flat_best = int(np.argmin(dist_mat))
        ri, ci = divmod(flat_best, dist_mat.shape[1])
        iu_f, il_f = int(du_idx[ri]), int(dl_idx[ci])
        dxz_f = float(dist_mat[ri, ci])
        dy_f = float(pos_dense[iu_f, 1] - pos_dense[il_f, 1])
        return float(s_dense[iu_f]), float(s_dense[il_f]), dxz_f, dy_f

    ov_desert = find_closest_pair_in_zones("desert", "desert")
    ov_cave = find_closest_pair_in_zones("dawn", "cave")
    ov_cloud = find_closest_pair_in_zones("cloudbridge", "creek")

    ov_specs = [
        ("desert_redrock_arch", ov_desert, 12.0),
        ("dawn_over_cave", ov_cave, 10.0),
        ("cloudbridge_over_creek", ov_cloud, 12.0),
    ]
    overpasses: list[dict[str, Any]] = []
    for ov_id, (us, ls, dxz, dy), min_req in ov_specs:
        if dxz > 1.0:
            raise AssertionError(f"Overpass {ov_id} XZ misalignment too large: {dxz:.2f}m")
        if dy < min_req:
            raise AssertionError(f"Overpass {ov_id} clearance {dy:.2f}m < required {min_req:.2f}m")
        overpasses.append(
            {
                "id": ov_id,
                "upperBranch": "main",
                "upperS": round(float(us), 3),
                "lowerBranch": "main",
                "lowerS": round(float(ls), 3),
                "clearanceY": round(float(dy), 3),
                "minRequiredY": float(min_req),
            }
        )

    # Surface classification along mainLoop
    desert_arch_s = float(ov_desert[0])
    cloud_over_s = float(ov_cloud[0])
    beach_z0, beach_z1 = zone_starts[0], zone_ends[0]
    neon_z0, neon_z1 = zone_starts[10], zone_ends[10]
    cave_z0, cave_z1 = zone_starts[11], zone_ends[11]
    dawn_z0, dawn_z1 = zone_starts[13], zone_ends[13]
    cloud_z0, cloud_z1 = zone_starts[14], zone_ends[14]

    beach_scale = ISLAND_XZ_SCALE / _BASE_REF_SCALE
    dawn_len = dawn_z1 - dawn_z0
    dawn_ice_chasm_s = dawn_z0 + dawn_len * 0.54
    cloud_len = cloud_z1 - cloud_z0
    # Two Grand Cliff-Tunnel -> Broken-Bridge Canyon Crossings along Cloudbridge (ZERO short floating slabs!):
    # 1) Cliff Tunnel #1 (0.03..0.18) -> 36m solid cliff-apron -> Broken Stone Arch Bridge over Narrow Canyon #1 (~17m chasm) -> 56m solid arch landing
    # 2) Cliff Tunnel #2 (0.44..0.58) -> 52m solid viaduct apron -> Grand Broken Viaduct over Creek Gorge (~24m sky-chasm) -> 80m+ viaduct landing
    cb_tun1_start = cloud_z0 + cloud_len * 0.03
    cb_tun1_end = cloud_z0 + cloud_len * 0.18
    cb_arch_chasm_s = cloud_z0 + cloud_len * 0.28
    cb_tun2_start = cloud_z0 + cloud_len * 0.44
    cb_tun2_end = cloud_z0 + cloud_len * 0.58
    cb_viaduct_chasm_s = max(cb_tun2_end + 48.0, cloud_over_s - 6.0)

    def surface_at(s_val: float, slug: str) -> str:
        sw = s_val % total_len
        if slug == "beach" and (beach_z0 + 230.0 * beach_scale <= sw <= beach_z0 + 272.0 * beach_scale):
            return "bridge"  # Low coastal timber bridge over turquoise river estuary
        if slug == "desert":
            if desert_arch_s - 24.0 <= sw <= desert_arch_s + 20.0:
                return "bridge"  # Red-rock natural arch overpass deck
            if desert_arch_s + 20.0 < sw <= desert_arch_s + 44.0:
                return "launch"  # Auto-glide launch lip descending toward palm
        if slug == "neon" and (neon_z0 + 84.0 * beach_scale <= sw <= neon_z1 - 60.0 * beach_scale):
            return "bridge"  # Elevated Neon Harbor bay deck over water
        if slug == "cave" and (cave_z0 + 26.0 <= sw <= cave_z1 - 26.0):
            return "tunnel"  # Full-occlusion crystal tunnel through Central Spine
        if slug == "dawn":
            if dawn_ice_chasm_s - 9.0 <= sw <= dawn_ice_chasm_s - 1.0:
                return "launch"  # Wooden alpine ski-jump takeoff ramp over glacial ice crevasse!
            if dawn_ice_chasm_s - 1.0 < sw <= dawn_ice_chasm_s + 28.0:
                return "bridge"  # Open glacial crevasse gap + landing timber trestle apron
        if slug == "cloudbridge":
            if (cb_tun1_start <= sw <= cb_tun1_end) or (cb_tun2_start <= sw <= cb_tun2_end):
                return "tunnel"  # Twin mid-mountain cliff tunnels bored through canyon rock spurs!
            if (
                (cb_arch_chasm_s - 8.0 <= sw <= cb_arch_chasm_s - 1.0)
                or (cb_viaduct_chasm_s - 8.5 <= sw <= cb_viaduct_chasm_s - 1.5)
            ):
                return "launch"  # Generous cliff-protruding broken-bridge takeoff lips!
            if cb_tun1_end < sw <= cloud_z1 - 22.0:
                return "bridge"  # Long anchored broken stone arch bridge & grand viaduct spans
        return "ground"

    main_samples: list[dict[str, Any]] = []
    for i in range(len(s_samples)):
        sv = float(s_samples[i])
        zi = 0 if i == len(s_samples) - 1 else zone_idx_at(sv)
        slug = ZONE_SPECS[zi].slug
        surf = surface_at(0.0 if i == len(s_samples) - 1 else sv, slug)
        main_samples.append(
            {
                "s": round(sv, 3),
                "pos": _round_list(pos_samples[i]),
                "tan": _round_list(tan_samples[i], 6),
                "up": _round_list(up_samples[i], 6),
                "width": round(float(widths_samples[i]), 3),
                "zone": slug,
                "surface": surf,
            }
        )

    # -----------------------------------------------------------------------
    # Build Wide-Separated & Cross-Zone Scenic Canyon Y-Branches (C2 smooth fork & merge)
    # -----------------------------------------------------------------------
    def build_branch(
        branch_id: str,
        zone_slug: str,
        fork_offset: float,
        merge_offset: float,
        side: str,
        max_lateral: float,
        max_lift: float,
        branch_width: float,
        launch_u_range: tuple[float, float] | None = None,
        bridge_u_range: tuple[float, float] | None = None,
        merge_zone_slug: str | None = None,
    ) -> dict[str, Any]:
        z_fork_idx = next(i for i, z in enumerate(ZONE_SPECS) if z.slug == zone_slug)
        z_merge_idx = (
            z_fork_idx
            if merge_zone_slug is None
            else next(i for i, z in enumerate(ZONE_SPECS) if z.slug == merge_zone_slug)
        )
        fork_s = zone_starts[z_fork_idx] + fork_offset
        merge_s = zone_starts[z_merge_idx] + merge_offset
        if not (0.0 < fork_s < merge_s < total_len):
            raise ValueError(f"Branch {branch_id} fork/merge out of mainLoop bounds: {fork_s}..{merge_s}")

        sign = -1.0 if side == "left" else 1.0
        n_dense_b = 520 if merge_zone_slug else 400
        u_dense = np.linspace(0.0, 1.0, n_dense_b + 1)
        pts_b = np.zeros((n_dense_b + 1, 3), dtype=np.float64)
        for k, u in enumerate(u_dense):
            sm = fork_s + float(u) * (merge_s - fork_s)
            p_m, _, r_m, _, _ = _interp_main_at_s(
                s_samples, pos_samples, tan_samples, right_samples, up_samples, widths_samples, sm, total_len
            )
            s_sin = math.sin(math.pi * float(u))
            # For long cross-zone single-track canyon/cliff forks, hold a broad scenic plateau (sin^1.45)
            # instead of immediately pinching back toward main!
            lat_bump = (s_sin ** 1.45) if merge_zone_slug else (s_sin * s_sin)
            # Keep Y-fork [0..0.14] and Y-merge [0.86..1.0] 100% coplanar with main road; lift only once separated!
            u_lift = max(0.0, min(1.0, (float(u) - 0.14) / 0.72))
            lift_s = math.sin(math.pi * u_lift)
            lift_bump = lift_s * lift_s * lift_s
            pts_b[k] = p_m + (sign * max_lateral * lat_bump) * r_m + np.array([0.0, max_lift * lift_bump, 0.0])

        seg_b = np.linalg.norm(np.diff(pts_b, axis=0), axis=1)
        sb_dense = np.concatenate(([0.0], np.cumsum(seg_b)))
        b_total = float(sb_dense[-1])

        n_b_int = max(16, int(round(b_total / target_step)))
        sb_samples = np.linspace(0.0, b_total, n_b_int + 1)
        pos_b = np.column_stack(
            [np.interp(sb_samples, sb_dense, pts_b[:, axis]) for axis in range(3)]
        )

        # Compute exact smooth derivatives (and lock endpoints to main tangent for exact C1 fork/merge)
        tan_b = np.gradient(pos_b, sb_samples, axis=0)
        p_fork, t_fork, _, _, w_fork = _interp_main_at_s(
            s_samples, pos_samples, tan_samples, right_samples, up_samples, widths_samples, fork_s, total_len
        )
        p_merge, t_merge, _, _, w_merge = _interp_main_at_s(
            s_samples, pos_samples, tan_samples, right_samples, up_samples, widths_samples, merge_s, total_len
        )
        pos_b[0] = p_fork
        pos_b[-1] = p_merge
        tan_b[0] = t_fork
        tan_b[-1] = t_merge

        tan_b, _, up_b = _orthonormal_frame(tan_b)

        b_samples_out: list[dict[str, Any]] = []
        for k in range(len(sb_samples)):
            u = float(sb_samples[k] / b_total)
            bump = _quintic_bump(u)
            w_end = (1.0 - u) * w_fork + u * w_merge
            w_val = w_end * (1.0 - bump) + branch_width * bump
            surf = "ground"
            if bridge_u_range and bridge_u_range[0] <= u <= bridge_u_range[1]:
                surf = "bridge"
            if launch_u_range and launch_u_range[0] <= u <= launch_u_range[1]:
                surf = "launch"
            sm_eq = fork_s + u * (merge_s - fork_s)
            sample_zone = ZONE_SPECS[zone_idx_at(sm_eq)].slug if merge_zone_slug else zone_slug
            b_samples_out.append(
                {
                    "s": round(float(sb_samples[k]), 3),
                    "pos": _round_list(pos_b[k]),
                    "tan": _round_list(tan_b[k], 6),
                    "up": _round_list(up_b[k], 6),
                    "width": round(float(w_val), 3),
                    "zone": sample_zone,
                    "surface": surf,
                }
            )

        return {
            "id": branch_id,
            "parent": "main",
            "forkS": round(float(fork_s), 3),
            "mergeS": round(float(merge_s), 3),
            "side": side,
            "totalLength": round(float(b_total), 3),
            "samples": b_samples_out,
        }

    def build_sub_branch(
        branch_id: str,
        parent_br: dict[str, Any],
        fork_u: float,
        merge_u: float,
        side: str,
        max_lateral: float,
        max_lift: float,
        branch_width: float,
    ) -> dict[str, Any]:
        """Build a genuine nested sub-fork ('岔中岔') starting & merging C1-flush on a parent branch."""
        p_samples = parent_br["samples"]
        p_s = np.array([float(smp["s"]) for smp in p_samples], dtype=np.float64)
        p_pos = np.array([smp["pos"] for smp in p_samples], dtype=np.float64)
        p_tan = np.array([smp["tan"] for smp in p_samples], dtype=np.float64)
        p_up = np.array([smp["up"] for smp in p_samples], dtype=np.float64)
        p_w = np.array([float(smp["width"]) for smp in p_samples], dtype=np.float64)
        p_len = float(parent_br["totalLength"])
        z_slug = p_samples[len(p_samples) // 2]["zone"]

        fork_s = p_len * fork_u
        merge_s = p_len * merge_u

        def _interp_parent(sq: float) -> tuple[np.ndarray, np.ndarray, np.ndarray, float]:
            pos_v = np.array([np.interp(sq, p_s, p_pos[:, k]) for k in range(3)], dtype=np.float64)
            tan_v = np.array([np.interp(sq, p_s, p_tan[:, k]) for k in range(3)], dtype=np.float64)
            tan_v /= max(float(np.linalg.norm(tan_v)), 1e-6)
            up_v = np.array([np.interp(sq, p_s, p_up[:, k]) for k in range(3)], dtype=np.float64)
            up_v /= max(float(np.linalg.norm(up_v)), 1e-6)
            r_v = np.cross(tan_v, up_v)
            r_v /= max(float(np.linalg.norm(r_v)), 1e-6)
            w_v = float(np.interp(sq, p_s, p_w))
            return pos_v, tan_v, r_v, w_v

        sign = -1.0 if side == "left" else 1.0
        n_dense_b = 260
        u_dense = np.linspace(0.0, 1.0, n_dense_b + 1)
        pts_b = np.zeros((n_dense_b + 1, 3), dtype=np.float64)
        for k, u in enumerate(u_dense):
            sp = fork_s + float(u) * (merge_s - fork_s)
            p_m, _, r_m, _ = _interp_parent(sp)
            s_sin = math.sin(math.pi * float(u))
            lat_bump = s_sin * s_sin
            u_lift = max(0.0, min(1.0, (float(u) - 0.18) / 0.64))
            lift_s = math.sin(math.pi * u_lift)
            lift_bump = lift_s * lift_s * lift_s
            pts_b[k] = p_m + (sign * max_lateral * lat_bump) * r_m + np.array([0.0, max_lift * lift_bump, 0.0])

        seg_b = np.linalg.norm(np.diff(pts_b, axis=0), axis=1)
        sb_dense = np.concatenate(([0.0], np.cumsum(seg_b)))
        b_total = float(sb_dense[-1])

        n_b_int = max(16, int(round(b_total / target_step)))
        sb_samples = np.linspace(0.0, b_total, n_b_int + 1)
        pos_b = np.column_stack(
            [np.interp(sb_samples, sb_dense, pts_b[:, axis]) for axis in range(3)]
        )
        tan_b = np.gradient(pos_b, sb_samples, axis=0)
        p_fork, t_fork, _, w_fork = _interp_parent(fork_s)
        p_merge, t_merge, _, w_merge = _interp_parent(merge_s)
        pos_b[0] = p_fork
        pos_b[-1] = p_merge
        tan_b[0] = t_fork
        tan_b[-1] = t_merge
        tan_b, _, up_b = _orthonormal_frame(tan_b)

        b_samples_out: list[dict[str, Any]] = []
        for k in range(len(sb_samples)):
            u = float(sb_samples[k] / b_total)
            bump = _quintic_bump(u)
            w_end = (1.0 - u) * w_fork + u * w_merge
            w_val = w_end * (1.0 - bump) + branch_width * bump
            b_samples_out.append(
                {
                    "s": round(float(sb_samples[k]), 3),
                    "pos": _round_list(pos_b[k]),
                    "tan": _round_list(tan_b[k], 6),
                    "up": _round_list(up_b[k], 6),
                    "width": round(float(w_val), 3),
                    "zone": z_slug,
                    "surface": "ground",
                }
            )

        return {
            "id": branch_id,
            "parent": str(parent_br["id"]),
            "forkS": round(float(fork_s), 3),
            "mergeS": round(float(merge_s), 3),
            "side": side,
            "totalLength": round(float(b_total), 3),
            "samples": b_samples_out,
        }

    # Verify zone lengths before placing branch offsets
    z_lens = {ZONE_SPECS[i].slug: zone_ends[i] - zone_starts[i] for i in range(16)}

    b_balloon_ridge = build_branch(
        branch_id="balloon_ridge",
        zone_slug="balloon",
        fork_offset=38.0,
        merge_offset=z_lens["balloon"] - 36.0,
        side="left",
        max_lateral=56.0,
        max_lift=11.0,
        branch_width=7.4,
    )
    # Nested sub-fork ("岔中岔") splitting further out from `balloon_ridge` into an upper panoramic hilltop!
    b_balloon_spur = build_sub_branch(
        branch_id="balloon_sky_spur",
        parent_br=b_balloon_ridge,
        fork_u=0.22,
        merge_u=0.78,
        side="left",
        max_lateral=38.0,
        max_lift=7.0,
        branch_width=6.8,
    )

    branches: list[dict[str, Any]] = [
        # Cross-Zone Single-Track #1: Flower -> Sakura Coastal Cliffside Trail (LEFT = sheer ocean cliff, RIGHT = blossom hill!)
        build_branch(
            branch_id="flower_sakura_cliffway",
            zone_slug="flower",
            merge_zone_slug="sakura",
            fork_offset=z_lens["flower"] * 0.56,
            merge_offset=z_lens["sakura"] * 0.78,
            side="left",
            max_lateral=72.0,
            max_lift=10.5,
            branch_width=6.4,
            bridge_u_range=(0.42, 0.60),
        ),
        # Y-Branch #2: Balloon Ridge wide valley overlook (LEFT = outer North-West crest)
        b_balloon_ridge,
        # Nested Sub-Fork #2B: Balloon Sky Spur forking off `balloon_ridge`!
        b_balloon_spur,
        # Cross-Zone Single-Track #3: Creek -> Autumn Deep Canyon Rim Trail (far separated 76m across the gorge massif!)
        build_branch(
            branch_id="creek_autumn_gorge",
            zone_slug="creek",
            merge_zone_slug="autumn",
            fork_offset=z_lens["creek"] * 0.62,
            merge_offset=z_lens["autumn"] * 0.82,
            side="right",
            max_lateral=76.0,
            max_lift=14.0,
            branch_width=6.4,
            bridge_u_range=(0.38, 0.58),
        ),
        # Y-Branch #4: Desert outer red-rock mesa glide terrace (LEFT = outer South-East rim)
        build_branch(
            branch_id="desert_mesa_glide",
            zone_slug="desert",
            fork_offset=z_lens["desert"] * 0.24,
            merge_offset=z_lens["desert"] * 0.64,
            side="left",
            max_lateral=54.0,
            max_lift=9.0,
            branch_width=7.0,
            launch_u_range=(0.40, 0.56),
        ),
        # Y-Branch #5: Canyon sky-ledge overlooking the sunny SW valley (RIGHT = West open valley cliff)
        build_branch(
            branch_id="canyon_skyledge",
            zone_slug="canyon",
            fork_offset=44.0,
            merge_offset=z_lens["canyon"] - 44.0,
            side="right",
            max_lateral=54.0,
            max_lift=8.5,
            branch_width=6.6,
            bridge_u_range=(0.30, 0.70),
        ),
    ]

    # -----------------------------------------------------------------------
    # Zones Metadata (exact 16 zones, safe ground spawnS)
    # -----------------------------------------------------------------------
    spawn_ratios = {
        "beach": 0.25,
        "flower": 0.35,
        "sakura": 0.35,
        "balloon": 0.12,
        "pine": 0.35,
        "creek": 0.28,
        "autumn": 0.35,
        "desert": 0.12,
        "palm": 0.35,
        "lighthouse": 0.30,
        "neon": 0.22,
        "cave": 0.45,
        "aurora": 0.35,
        "dawn": 0.32,
        "cloudbridge": 0.10,
        "canyon": 0.15,
    }
    zones_out: list[dict[str, Any]] = []
    for idx, zspec in enumerate(ZONE_SPECS):
        z0, z1 = zone_starts[idx], zone_ends[idx]
        spawn_s = z0 + (z1 - z0) * spawn_ratios[zspec.slug]
        zones_out.append(
            {
                "index": idx,
                "slug": zspec.slug,
                "name": zspec.name,
                "startS": round(float(z0), 3),
                "endS": round(float(z1), 3),
                "spawnS": round(float(spawn_s), 3),
                "blendMeters": float(zspec.blend_meters),
                "roadWidth": float(zspec.road_width),
                "dayPhase": zspec.day_phase,
                "asymmetricProfile": zspec.asymmetric_profile,
            }
        )

    # -----------------------------------------------------------------------
    # Glide Features (ramps, updrafts, ring arcs in desert, cloudbridge, branches)
    # -----------------------------------------------------------------------
    def sample_branch_pos(branch_id: str, s_val: float, y_offset: float = 0.0) -> list[float]:
        if branch_id == "main":
            p, _, _, _, _ = _interp_main_at_s(
                s_samples, pos_samples, tan_samples, right_samples, up_samples, widths_samples, s_val, total_len
            )
            return _round_list(p + np.array([0.0, y_offset, 0.0]))
        br = next(b for b in branches if b["id"] == branch_id)
        bs = np.array([smp["s"] for smp in br["samples"]], dtype=np.float64)
        bp = np.array([smp["pos"] for smp in br["samples"]], dtype=np.float64)
        px = float(np.interp(s_val, bs, bp[:, 0]))
        py = float(np.interp(s_val, bs, bp[:, 1])) + y_offset
        pz = float(np.interp(s_val, bs, bp[:, 2]))
        return [round(px, 3), round(py, 3), round(pz, 3)]

    b_desert = next(b for b in branches if b["id"] == "desert_mesa_glide")
    b_balloon = next(b for b in branches if b["id"] == "balloon_ridge")
    b_canyon = next(b for b in branches if b["id"] == "canyon_skyledge")

    glide_features: list[dict[str, Any]] = [
        # Balloon ridge scenic aerial ring arc
        {
            "id": "balloon_ridge_rings",
            "branchId": "balloon_ridge",
            "s": round(b_balloon["totalLength"] * 0.50, 3),
            "kind": "ring_arc",
            "pos": sample_branch_pos("balloon_ridge", b_balloon["totalLength"] * 0.50, 3.0),
            "radius": 6.0,
            "lift": 4.5,
        },
        # Desert main red-rock arch jump ramp + golden ring arc
        {
            "id": "desert_arch_ramp",
            "branchId": "main",
            "s": round(desert_arch_s + 16.0, 3),
            "kind": "ramp",
            "pos": sample_branch_pos("main", desert_arch_s + 16.0, 0.0),
            "radius": 7.5,
            "lift": 11.0,
        },
        {
            "id": "desert_chasm_rings",
            "branchId": "main",
            "s": round(desert_arch_s + 62.0, 3),
            "kind": "ring_arc",
            "pos": sample_branch_pos("main", desert_arch_s + 62.0, 4.5),
            "radius": 6.5,
            "lift": 3.5,
        },
        # Desert Y-branch mesa jump ramp
        {
            "id": "desert_mesa_ramp",
            "branchId": "desert_mesa_glide",
            "s": round(b_desert["totalLength"] * 0.45, 3),
            "kind": "ramp",
            "pos": sample_branch_pos("desert_mesa_glide", b_desert["totalLength"] * 0.45, 0.0),
            "radius": 6.5,
            "lift": 10.0,
        },
        # Dawn Alpine Snow-Cliff Wooden Ski-Jump Ramp + Golden Ring Arc over Glacial Ice Crevasse!
        {
            "id": "dawn_snow_ramp",
            "branchId": "main",
            "s": round(dawn_ice_chasm_s - 3.5, 3),
            "kind": "ramp",
            "pos": sample_branch_pos("main", dawn_ice_chasm_s - 3.5, 0.0),
            "radius": 7.5,
            "lift": 11.2,
        },
        {
            "id": "dawn_ice_rings",
            "branchId": "main",
            "s": round(dawn_ice_chasm_s + 8.0, 3),
            "kind": "ring_arc",
            "pos": sample_branch_pos("main", dawn_ice_chasm_s + 8.0, 4.2),
            "radius": 6.8,
            "lift": 3.8,
        },
        # Cloudbridge Twin Cliff-Tunnel -> Broken-Bridge Canyon Crossings:
        # 1) Tunnel #1 exit -> generous 36m cliff apron -> Broken Stone Arch Bridge across Narrow Canyon #1 (spring/plunge leap)
        {
            "id": "cloudbridge_arch_ramp",
            "branchId": "main",
            "s": round(cb_arch_chasm_s - 3.5, 3),
            "kind": "ramp",
            "pos": sample_branch_pos("main", cb_arch_chasm_s - 3.5, 0.0),
            "radius": 7.5,
            "lift": 11.5,
        },
        {
            "id": "cloudbridge_arch_rings",
            "branchId": "main",
            "s": round(cb_arch_chasm_s + 9.0, 3),
            "kind": "ring_arc",
            "pos": sample_branch_pos("main", cb_arch_chasm_s + 9.0, 4.2),
            "radius": 7.0,
            "lift": 3.8,
        },
        # 2) Tunnel #2 exit -> generous 52m viaduct apron -> Grand Broken Viaduct flight high over Creek Gorge!
        {
            "id": "cloudbridge_creek_ramp",
            "branchId": "main",
            "s": round(cb_viaduct_chasm_s - 4.0, 3),
            "kind": "ramp",
            "pos": sample_branch_pos("main", cb_viaduct_chasm_s - 4.0, 0.0),
            "radius": 8.0,
            "lift": 15.5,
        },
        {
            "id": "cloudbridge_sky_rings",
            "branchId": "main",
            "s": round(cb_viaduct_chasm_s + 13.0, 3),
            "kind": "ring_arc",
            "pos": sample_branch_pos("main", cb_viaduct_chasm_s + 13.0, 5.4),
            "radius": 7.5,
            "lift": 4.6,
        },
    ]

    # -----------------------------------------------------------------------
    # Coherent Karst & Subterranean Hydrological Network:
    # Summit Glacial Lake (dawn alpine cirque, 114m) drains into a rocky karst sinkhole
    # -> subterranean river flows inside the Central Mountain Spine
    # -> emerges from a sculpted Underground River Karst Cave Mouth at the head of Creek Valley (22m)
    # -> wide recessed Creek Valley River (LEFT of creek, 22m -> 14m)
    # -> Sunny Valley River past Flower (11m -> 3m) -> Beach Estuary (0m)
    # (Eliminates hillside-draping waterfall ribbons that clipped mountain flanks!)
    # -----------------------------------------------------------------------
    s = ISLAND_XZ_SCALE
    waterways: list[dict[str, Any]] = [
        {
            "id": "dawn_glacial_lake",
            "kind": "glacial_lake",
            "points": [
                [round(-146.0 * s, 2), 114.0, round(-366.0 * s, 2), 54.0],
                [round(-90.0 * s, 2), 114.0, round(-350.0 * s, 2), 82.0],
                [round(-38.0 * s, 2), 114.0, round(-326.0 * s, 2), 62.0],
                [round(-16.0 * s, 2), 113.8, round(-294.0 * s, 2), 34.0],
            ],
        },
        {
            "id": "creek_valley_river",
            "kind": "river",
            "points": [
                [round(-18.0 * s, 2), 21.5, round(-86.0 * s, 2), 24.0],  # Underground River Karst Cave Mouth (clear of cloudbridge piers!)
                [round(-24.0 * s, 2), 20.2, round(-52.0 * s, 2), 36.0],  # Emerald Plunge Pool right outside cave
                [round(-34.0 * s, 2), 18.6, round(-18.0 * s, 2), 30.0],  # Runs cleanly on LEFT (North) of creek road
                [round(-78.0 * s, 2), 16.2, round(10.0 * s, 2), 30.0],
                [round(-146.0 * s, 2), 13.8, round(50.0 * s, 2), 28.0],
                [round(-216.0 * s, 2), 11.2, round(132.0 * s, 2), 28.0],
                [round(-282.0 * s, 2), 8.2, round(212.0 * s, 2), 30.0],
                [round(-348.0 * s, 2), 5.2, round(296.0 * s, 2), 32.0],  # Flows beside Flower windmills
                [round(-362.0 * s, 2), 2.4, round(386.0 * s, 2), 38.0],
                [round(-324.0 * s, 2), 0.5, round(468.0 * s, 2), 48.0],  # Passes under Beach coastal bridge
                [round(-310.0 * s, 2), 0.0, round(548.0 * s, 2), 66.0],  # Opens into SW Ocean Bay
            ],
        },
    ]

    # Measure enlarged island landmass span from heightfield (land >= 0m)
    gx = np.linspace(-1450.0, 1450.0, 381)
    gz = np.linspace(-1300.0, 1300.0, 341)
    gxx, gzz = np.meshgrid(gx, gz)
    gyy = evaluate_island_heightfield(gxx, gzz)
    land_mask = gyy >= 0.0
    land_x = gxx[land_mask]
    land_z = gzz[land_mask]
    span_x = round(float(land_x.max() - land_x.min()), 1)
    span_z = round(float(land_z.max() - land_z.min()), 1)

    payload: dict[str, Any] = {
        "version": SCHEMA_VERSION,
        "islandSpanMeters": [span_x, span_z],
        "mainLoop": {
            "id": "main",
            "closed": True,
            "totalLength": round(float(total_len), 3),
            "sampleStep": round(float(sample_step), 6),
            "samples": main_samples,
        },
        "branches": branches,
        "zones": zones_out,
        "glideFeatures": glide_features,
        "waterways": waterways,
        "overpasses": overpasses,
    }

    # Run schema + strict geometric topology assertions
    validate_route_splines(payload)
    _assert_topology_invariants(payload, pos_samples, tan_samples, s_samples, total_len)

    return payload


# ---------------------------------------------------------------------------
# Strict Geometric, Clearance, Self-Intersection & Sightline Assertions
# ---------------------------------------------------------------------------
def _assert_topology_invariants(
    data: dict[str, Any],
    pos_samples: np.ndarray,
    tan_samples: np.ndarray,
    s_samples: np.ndarray,
    total_len: float,
) -> None:
    # 1. Enlarged span & total loop length bounds
    span_x, span_z = data["islandSpanMeters"]
    if not (1600.0 <= span_x <= 2750.0 and 1500.0 <= span_z <= 2550.0):
        raise AssertionError(f"Island span {span_x}m x {span_z}m out of enlarged 1.6-2.75km envelope")
    if not (6200.0 <= total_len <= 9200.0):
        raise AssertionError(f"Main loop totalLength {total_len:.1f}m outside target [6200, 9200]m")

    # 2. Per-zone lengths
    for z in data["zones"]:
        zlen = z["endS"] - z["startS"]
        if not (300.0 <= zlen <= 860.0):
            raise AssertionError(f"Zone {z['slug']} length {zlen:.1f}m outside [300, 860]m")

    # 3. Grade & curvature limits on mainLoop
    horiz = np.hypot(tan_samples[:, 0], tan_samples[:, 2])
    grades = np.abs(tan_samples[:, 1]) / np.maximum(horiz, 1e-6)
    max_grade = float(grades.max())
    if max_grade > 0.22:
        bad_i = int(np.argmax(grades))
        raise AssertionError(
            f"Max road grade {max_grade*100:.1f}% exceeds 22% at s={s_samples[bad_i]:.1f}m"
        )

    dtan = np.linalg.norm(np.diff(tan_samples, axis=0), axis=1)
    ds = np.diff(s_samples)
    curv = dtan / np.maximum(ds, 1e-6)
    min_radius = float(1.0 / max(float(curv.max()), 1e-6))
    if min_radius < 22.0:
        bad_i = int(np.argmax(curv))
        raise AssertionError(
            f"Minimum turning radius {min_radius:.1f}m < 22m at s={s_samples[bad_i]:.1f}m"
        )

    # 4. Zero unintended self-intersections on mainLoop
    # Every non-adjacent pair with dist_XZ < 18m must lie within 42m arc of one of the 3 declared overpasses.
    ov_pairs = [(ov["upperS"], ov["lowerS"]) for ov in data["overpasses"]]
    n_pts = len(pos_samples) - 1
    xz = pos_samples[:n_pts, [0, 2]]
    yy = pos_samples[:n_pts, 1]
    ss = s_samples[:n_pts]

    def near_declared_overpass(sa: float, sb: float) -> bool:
        for us, ls in ov_pairs:
            d1 = min(abs(sa - us), total_len - abs(sa - us))
            d2 = min(abs(sb - ls), total_len - abs(sb - ls))
            if d1 < 48.0 and d2 < 48.0:
                return True
            d3 = min(abs(sa - ls), total_len - abs(sa - ls))
            d4 = min(abs(sb - us), total_len - abs(sb - us))
            if d3 < 48.0 and d4 < 48.0:
                return True
        return False

    for i in range(0, n_pts, 2):
        dx = xz[:, 0] - xz[i, 0]
        dz = xz[:, 1] - xz[i, 1]
        dist_xz = np.hypot(dx, dz)
        arc = np.abs(ss - ss[i])
        arc = np.minimum(arc, total_len - arc)
        hits = np.where((arc > 75.0) & (dist_xz < 18.0))[0]
        for j in hits:
            if j <= i:
                continue
            if near_declared_overpass(float(ss[i]), float(ss[j])):
                continue
            dy = abs(float(yy[i] - yy[j]))
            raise AssertionError(
                f"Unintended mainLoop near-collision between s={ss[i]:.1f}m and s={ss[j]:.1f}m "
                f"(dist_XZ={dist_xz[j]:.1f}m, dY={dy:.1f}m)"
            )

    # 5. Zero unintended branch collisions against non-parent segments of mainLoop
    br_by_id = {b["id"]: b for b in data["branches"]}
    for br in data["branches"]:
        root_br = br
        while root_br["parent"] != "main":
            root_br = br_by_id[root_br["parent"]]
        fork_s, merge_s = float(root_br["forkS"]), float(root_br["mergeS"])
        b_pts = np.array([smp["pos"] for smp in br["samples"]], dtype=np.float64)
        for k in range(2, len(b_pts) - 2, 2):
            bx, by, bz = float(b_pts[k, 0]), float(b_pts[k, 1]), float(b_pts[k, 2])
            dist_xz = np.hypot(xz[:, 0] - bx, xz[:, 1] - bz)
            # Exclude parent window [forkS - 30, mergeS + 30]
            outside_parent = (ss < fork_s - 30.0) | (ss > merge_s + 30.0)
            hits = np.where(outside_parent & (dist_xz < 16.0))[0]
            for j in hits:
                dy = abs(by - float(yy[j]))
                if dy < 12.0:
                    raise AssertionError(
                        f"Branch {br['id']} collides with mainLoop at s={ss[j]:.1f}m "
                        f"(dist_XZ={dist_xz[j]:.1f}m, dY={dy:.1f}m)"
                    )

    # 6. Verify asymmetric Creek Valley geometry: river lies strictly on LEFT of Creek road
    creek_z = next(z for z in data["zones"] if z["slug"] == "creek")
    creek_mid_s = 0.5 * (creek_z["startS"] + creek_z["endS"])
    p_ck, t_ck, r_ck, _, _ = _interp_main_at_s(
        s_samples, pos_samples, tan_samples, np.zeros_like(tan_samples), np.zeros_like(tan_samples),
        np.ones(len(s_samples)), creek_mid_s, total_len
    )
    river = next(w for w in data["waterways"] if w["id"] == "creek_valley_river")
    riv_pts = np.array([pt[:3] for pt in river["points"]], dtype=np.float64)
    dists_riv = np.linalg.norm(riv_pts[:, [0, 2]] - p_ck[[0, 2]], axis=1)
    nearest_riv = riv_pts[int(np.argmin(dists_riv))]
    lateral_proj = float(np.dot(nearest_riv - p_ck, r_ck))
    if lateral_proj >= -10.0:
        raise AssertionError(
            f"Creek river must lie on the LEFT (-right) of Creek road, got lateral={lateral_proj:.1f}m"
        )

    # 7. Verify Daytime -> Neon City line-of-sight occlusion via Central Mountain Spine / Lighthouse Headland
    neon_z = next(z for z in data["zones"] if z["slug"] == "neon")
    neon_mid_idx = int(np.argmin(np.abs(s_samples - neon_z["spawnS"])))
    neon_target = pos_samples[neon_mid_idx] + np.array([0.0, 22.0, 0.0])  # High neon skyline target

    day_slugs = ("beach", "flower", "sakura", "balloon", "pine", "creek", "autumn", "desert", "palm")
    for slug in day_slugs:
        z = next(zz for zz in data["zones"] if zz["slug"] == slug)
        for frac in (0.25, 0.5, 0.75):
            qs = z["startS"] + (z["endS"] - z["startS"]) * frac
            qi = int(np.argmin(np.abs(s_samples - qs)))
            eye = pos_samples[qi] + np.array([0.0, 4.0, 0.0])
            ts = np.linspace(0.08, 0.92, 64)
            ray_x = eye[0] + ts * (neon_target[0] - eye[0])
            ray_y = eye[1] + ts * (neon_target[1] - eye[1])
            ray_z = eye[2] + ts * (neon_target[2] - eye[2])
            terrain_y = evaluate_island_heightfield(ray_x, ray_z)
            max_block = float((terrain_y - ray_y).max())
            if max_block < 8.0:
                raise AssertionError(
                    f"Daytime sightline from {slug} (s={qs:.0f}m) to Neon City is NOT sufficiently occluded "
                    f"(max terrain clearance over sightline = {max_block:.1f}m)"
                )


def write_route_splines(out_path: Path = DEFAULT_JSON_PATH) -> dict[str, Any]:
    """Generate, validate, and write `route_splines.json`."""
    payload = build_route_splines()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return payload


def main() -> None:
    payload = write_route_splines()
    main_loop = payload["mainLoop"]
    print(f"Wrote {DEFAULT_JSON_PATH}")
    print(
        f"Island span: {payload['islandSpanMeters'][0]}m x {payload['islandSpanMeters'][1]}m | "
        f"Main loop: {main_loop['totalLength']:.1f}m ({len(main_loop['samples'])} samples, "
        f"step={main_loop['sampleStep']:.3f}m)"
    )
    print("Zones:")
    for z in payload["zones"]:
        zlen = z["endS"] - z["startS"]
        print(
            f"  {z['index']:02d} {z['slug']:12s} ({z['name']}) "
            f"[{z['startS']:6.1f}..{z['endS']:6.1f}] len={zlen:5.1f}m "
            f"w={z['roadWidth']:4.1f}m phase={z['dayPhase']}"
        )
    print("Branches:")
    for b in payload["branches"]:
        print(
            f"  {b['id']:20s} side={b['side']:5s} forkS={b['forkS']:6.1f} "
            f"mergeS={b['mergeS']:6.1f} len={b['totalLength']:5.1f}m"
        )
    print("Overpasses:")
    for ov in payload["overpasses"]:
        print(
            f"  {ov['id']:24s} upperS={ov['upperS']:6.1f} lowerS={ov['lowerS']:6.1f} "
            f"clearanceY={ov['clearanceY']:5.1f}m (req>={ov['minRequiredY']:.0f}m)"
        )
    print(f"Glide features: {len(payload['glideFeatures'])} | Waterways: {len(payload['waterways'])}")
    print("ALL TOPOLOGY, CLEARANCE, SELF-INTERSECTION & OCCLUSION ASSERTIONS PASSED.")


if __name__ == "__main__":
    main()

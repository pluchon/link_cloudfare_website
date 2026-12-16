"""Blender 5.3 procedural 16-zone stylized island terrain, 16 pave.ts road meshes, bridges, cave, and water.

Coordinate convention:
- Input JSON / Three.js / glTF: Y-up right-handed meters (+X East, +Y Up, +Z South).
- Blender internal: Z-up right-handed meters (+X East, +Y North = -tz, +Z Up = +ty).
- `to_bl(tx, ty, tz) = Vector((tx, -tz, ty))` has det = +1 (preserves winding & outward normals).
"""

from __future__ import annotations

import math
from typing import Any

import bmesh
import bpy
import numpy as np
from mathutils import Vector

from .layout import evaluate_island_heightfield
from .schema import CANONICAL_ZONES


def to_bl(tx: float, ty: float, tz: float) -> Vector:
    """Three.js Y-up (tx, ty, tz) -> Blender Z-up (tx, -tz, ty)."""
    return Vector((tx, -tz, ty))


def from_bl(v: Vector) -> tuple[float, float, float]:
    """Blender Z-up (bx, by, bz) -> Three.js Y-up (bx, bz, -by)."""
    return (float(v.x), float(v.z), float(-v.y))


def _hex_to_srgb(h: int) -> tuple[float, float, float]:
    return (((h >> 16) & 0xFF) / 255.0, ((h >> 8) & 0xFF) / 255.0, (h & 0xFF) / 255.0)


def _srgb_to_linear(c: float) -> float:
    c = max(0.0, min(1.0, c))
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _srgb_rgb_to_linear_rgba(r: float, g: float, b: float, a: float = 1.0) -> tuple[float, float, float, float]:
    return (_srgb_to_linear(r), _srgb_to_linear(g), _srgb_to_linear(b), a)


def _srgb_arr_to_linear(rgb: np.ndarray) -> np.ndarray:
    c = np.clip(rgb, 0.0, 1.0)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def _link_obj(obj: bpy.types.Object) -> bpy.types.Object:
    bpy.context.collection.objects.link(obj)
    return obj


def _set_smooth(mesh: bpy.types.Mesh, smooth: bool = True) -> None:
    if len(mesh.polygons) > 0:
        mesh.polygons.foreach_set("use_smooth", [smooth] * len(mesh.polygons))
    mesh.update()


def _make_vertex_color_material(
    name: str,
    roughness: float = 0.90,
    metallic: float = 0.0,
    emission_strength: float = 0.0,
    alpha: float = 1.0,
) -> bpy.types.Material:
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out_node = nt.nodes.new("ShaderNodeOutputMaterial")
    out_node.location = (400, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (120, 0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.12 if roughness > 0.85 else 0.35
    if alpha < 0.999:
        bsdf.inputs["Alpha"].default_value = alpha
        if hasattr(mat, "blend_method"):
            mat.blend_method = "BLEND"

    vcol = nt.nodes.new("ShaderNodeVertexColor")
    vcol.layer_name = "Col"
    vcol.location = (-180, 40)

    nt.links.new(vcol.outputs["Color"], bsdf.inputs["Base Color"])
    if emission_strength > 0.0:
        nt.links.new(vcol.outputs["Color"], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    nt.links.new(bsdf.outputs["BSDF"], out_node.inputs["Surface"])
    return mat


def _make_road_material(name: str, road_srgb: tuple[float, float, float]) -> bpy.types.Material:
    """Clean matte material for each `Road_<slug>` (replaced at runtime by `pave.ts` in Three.js)."""
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out_node = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = _srgb_rgb_to_linear_rgba(*road_srgb)
    bsdf.inputs["Roughness"].default_value = 0.88
    bsdf.inputs["Metallic"].default_value = 0.0
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.14
    nt.links.new(bsdf.outputs["BSDF"], out_node.inputs["Surface"])
    return mat


def _assign_point_vcol(mesh: bpy.types.Mesh, linear_rgba: np.ndarray) -> None:
    """Assign linear RGBA (N x 4 float32) to a POINT-domain FLOAT_COLOR attribute 'Col'."""
    attr = mesh.color_attributes.get("Col")
    if attr is None:
        attr = mesh.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="POINT")
    arr = np.asarray(linear_rgba, dtype=np.float32).reshape(-1)
    attr.data.foreach_set("color", arr)


# ---------------------------------------------------------------------------
# Exact 16-Zone Harmonious Palettes directly from `src/game/pelican/scenes.ts`
# ---------------------------------------------------------------------------
ZONE_GROUND_SRGB: dict[str, tuple[float, float, float]] = {
    "beach": _hex_to_srgb(0xF1DDA8),
    "flower": _hex_to_srgb(0x98CC75),
    "sakura": _hex_to_srgb(0xB8D698),
    "balloon": _hex_to_srgb(0xA3D585),
    "pine": _hex_to_srgb(0x589465),
    "creek": _hex_to_srgb(0x88BF74),
    "autumn": _hex_to_srgb(0xCEAC5F),
    "desert": _hex_to_srgb(0xE2AA64),
    "palm": _hex_to_srgb(0xD8AF82),
    "lighthouse": _hex_to_srgb(0x566080),
    "neon": _hex_to_srgb(0x393A52),
    "cave": _hex_to_srgb(0x423E5B),
    "aurora": _hex_to_srgb(0xC2D9E9),
    "dawn": _hex_to_srgb(0xE8EEF6),
    "cloudbridge": _hex_to_srgb(0x8EA37D),
    "canyon": _hex_to_srgb(0x80B06A),
}

ZONE_SHOULDER_SRGB: dict[str, tuple[float, float, float]] = {
    "beach": _hex_to_srgb(0xF1DCAE),
    "flower": _hex_to_srgb(0xC9D99A),
    "sakura": _hex_to_srgb(0xF3D6DC),
    "balloon": _hex_to_srgb(0xDFE4A8),
    "pine": _hex_to_srgb(0x8AA57A),
    "creek": _hex_to_srgb(0xC9D6A0),
    "autumn": _hex_to_srgb(0xD9BD84),
    "desert": _hex_to_srgb(0xE7C088),
    "palm": _hex_to_srgb(0xE9C08E),
    "lighthouse": _hex_to_srgb(0x6B6A86),
    "neon": _hex_to_srgb(0x47465F),
    "cave": _hex_to_srgb(0x3D3A56),
    "aurora": _hex_to_srgb(0xA9C4D8),
    "dawn": _hex_to_srgb(0xD6DCEA),
    "cloudbridge": _hex_to_srgb(0xA9A29A),
    "canyon": _hex_to_srgb(0xB9C79A),
}

# Warm biome-harmonized cliff/rock colors (no pale cold grey!)
ZONE_CLIFF_SRGB: dict[str, tuple[float, float, float]] = {
    "beach": _hex_to_srgb(0xC9B48A),
    "flower": _hex_to_srgb(0x899B74),
    "sakura": _hex_to_srgb(0x9E968E),
    "balloon": _hex_to_srgb(0x8E9D76),
    "pine": _hex_to_srgb(0x5E7A5E),
    "creek": _hex_to_srgb(0x74986A),       # Mossy verdant creek cliff from scenes.ts!
    "autumn": _hex_to_srgb(0xA6845C),
    "desert": _hex_to_srgb(0xC66E44),      # Warm terracotta red-rock strata
    "palm": _hex_to_srgb(0xB88B64),
    "lighthouse": _hex_to_srgb(0x4A5470),
    "neon": _hex_to_srgb(0x34364E),
    "cave": _hex_to_srgb(0x58576E),
    "aurora": _hex_to_srgb(0x7D9BB4),
    "dawn": _hex_to_srgb(0x9EA8BC),
    "cloudbridge": _hex_to_srgb(0x7E9674), # Mossy granite peaks
    "canyon": _hex_to_srgb(0x8A8B7A),      # Warm limestone + moss
}

ZONE_ROAD_SRGB: dict[str, tuple[float, float, float]] = {
    "beach": _hex_to_srgb(0xD4BA8A),
    "flower": _hex_to_srgb(0xB69066),
    "sakura": _hex_to_srgb(0xC2B8C4),
    "balloon": _hex_to_srgb(0xB89C72),
    "pine": _hex_to_srgb(0x8D7254),
    "creek": _hex_to_srgb(0xA29076),
    "autumn": _hex_to_srgb(0x947456),
    "desert": _hex_to_srgb(0xC99C66),
    "palm": _hex_to_srgb(0xAA8E76),
    "lighthouse": _hex_to_srgb(0x6C5446),
    "neon": _hex_to_srgb(0x1B1D34),
    "cave": _hex_to_srgb(0x6F513C),
    "aurora": _hex_to_srgb(0xB2CFE6),
    "dawn": _hex_to_srgb(0xDCE6F5),
    "cloudbridge": _hex_to_srgb(0x88827A),
    "canyon": _hex_to_srgb(0x8E7C6A),
}

# Natural trail zones use low organic terrain-blended shoulders instead of rigid highway curbs
NATURAL_TRAIL_ZONES: frozenset[str] = frozenset({
    "beach",
    "flower",
    "balloon",
    "pine",
    "creek",
    "autumn",
    "desert",
    "aurora",
    "dawn",
})

ZONE_CURB_SRGB: dict[str, tuple[float, float, float]] = {
    "beach": _hex_to_srgb(0xEAD49E),
    "flower": _hex_to_srgb(0x9EBD76),
    "sakura": _hex_to_srgb(0xF3A3BD),
    "balloon": _hex_to_srgb(0xA8C87A),
    "pine": _hex_to_srgb(0x6B885E),
    "creek": _hex_to_srgb(0x86A872),
    "autumn": _hex_to_srgb(0xB88C54),
    "desert": _hex_to_srgb(0xD8A86C),
    "palm": _hex_to_srgb(0xD8AE82),
    "lighthouse": _hex_to_srgb(0x8C5F86),
    "neon": _hex_to_srgb(0xE0569A),
    "cave": _hex_to_srgb(0x8F6FE0),
    "aurora": _hex_to_srgb(0xD8EAF6),
    "dawn": _hex_to_srgb(0xEFF4FC),
    "cloudbridge": _hex_to_srgb(0xB6A88E),
    "canyon": _hex_to_srgb(0xB89C76),
}


def _collect_all_samples(data: dict[str, Any]) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    main_s = list(data["mainLoop"]["samples"][:-1])
    branch_s: list[dict[str, Any]] = []
    for br in data["branches"]:
        branch_s.extend(br["samples"])
    return main_s, branch_s


def _catmull_rom_polyline(pts: list[list[float]] | np.ndarray, steps_per_seg: int = 8) -> np.ndarray:
    """Smooth Catmull-Rom densification of an (N, 4) waterway polyline [x, y, z, width]."""
    arr = np.asarray(pts, dtype=np.float64)
    n = len(arr)
    if n < 2:
        return arr.copy()
    out: list[np.ndarray] = []
    for i in range(n - 1):
        p0 = arr[max(i - 1, 0)]
        p1 = arr[i]
        p2 = arr[i + 1]
        p3 = arr[min(i + 2, n - 1)]
        for k in range(steps_per_seg):
            t = k / steps_per_seg
            t2 = t * t
            t3 = t2 * t
            pt = 0.5 * (
                (2.0 * p1)
                + (-p0 + p2) * t
                + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
                + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
            )
            # Keep width and height strictly monotonic/bounded between endpoints to avoid overshoot
            pt[1] = float(np.clip(pt[1], min(p1[1], p2[1]) - 0.5, max(p1[1], p2[1]) + 0.5))
            pt[3] = float(np.clip(pt[3], min(p1[3], p2[3]) * 0.92, max(p1[3], p2[3]) * 1.08))
            out.append(pt)
    out.append(arr[-1].copy())
    return np.asarray(out, dtype=np.float64)


def cloudbridge_chasm_specs(data: dict[str, Any]) -> list[tuple[float, float, str]]:
    """Return all open broken-bridge chasms `(s_start, s_end, style)` along Cloudbridge:
    - `'arch'`: Narrow Canyon #1 broken stone arch bridge (curved arch ribs springing into canyon cliffs)
    - `'viaduct'`: Grand Creek Gorge tall broken viaduct (paired octagonal piers + fractured abutments)
    """
    glides = {g.get("id"): g for g in data.get("glideFeatures", [])}
    specs: list[tuple[float, float, str]] = []

    g_arch = glides.get("cloudbridge_arch_ramp")
    if g_arch is not None:
        s1 = float(g_arch["s"])
        specs.append((s1 + 3.0, s1 + 20.0, "arch"))

    g_via = glides.get("cloudbridge_creek_ramp")
    if g_via is not None:
        s2 = float(g_via["s"])
        specs.append((s2 + 3.5, s2 + 27.5, "viaduct"))
    else:
        ov = next((o for o in data.get("overpasses", []) if o.get("id") == "cloudbridge_over_creek"), None)
        if ov is not None:
            us = float(ov["upperS"])
            specs.append((us - 2.0, us + 22.0, "viaduct"))

    return specs


def cloudbridge_chasms(data: dict[str, Any]) -> list[tuple[float, float]]:
    """Return `(s_start, s_end)` intervals for all Cloudbridge open broken-bridge chasms."""
    return [(c0, c1) for c0, c1, _ in cloudbridge_chasm_specs(data)]


def cloudbridge_chasm_bounds(data: dict[str, Any]) -> tuple[float, float] | None:
    """Return the widest open broken-bridge chasm (legacy single-chasm helper)."""
    chasm_specs = cloudbridge_chasm_specs(data)
    chasms = [(c0, c1) for c0, c1, _ in chasm_specs]
    return chasms[-1] if chasms else None


def dawn_ice_chasm_spec(data: dict[str, Any]) -> tuple[float, float] | None:
    """Return `(s_start, s_end)` for the Dawn alpine snow-cliff wooden ski-jump ice crevasse."""
    g_dawn = next((g for g in data.get("glideFeatures", []) if g.get("id") == "dawn_snow_ramp"), None)
    if g_dawn is None:
        return None
    s0 = float(g_dawn["s"])
    return (s0 + 3.0, s0 + 17.5)


# ---------------------------------------------------------------------------
# 1. Island_Terrain (Heightfield + Road-Grading SDF + scenes.ts Palettes + AO)
# ---------------------------------------------------------------------------
def build_island_terrain(data: dict[str, Any]) -> bpy.types.Object:
    """Build enlarged stylized 16-zone terrain mesh `Island_Terrain` with stratified cliffs, natural road valleys & AO."""
    grid_step = 7.2
    xs = np.arange(-1440.0, 1441.0, grid_step, dtype=np.float64)
    zs = np.arange(-1360.0, 1361.0, grid_step, dtype=np.float64)
    nx, nz = len(xs), len(zs)
    xx, zz = np.meshgrid(xs, zs)

    elev = evaluate_island_heightfield(xx, zz)

    main_s, branch_s = _collect_all_samples(data)
    ground_samples = [s for s in (main_s + branch_s) if s["surface"] == "ground"]
    g_pos = np.array([s["pos"] for s in ground_samples], dtype=np.float64)
    g_hw = np.array([s["width"] * 0.5 for s in ground_samples], dtype=np.float64)
    g_tan = np.array([s["tan"] for s in ground_samples], dtype=np.float64)
    g_zone = [s["zone"] for s in ground_samples]

    bridge_samples = [s for s in (main_s + branch_s) if s["surface"] in ("bridge", "launch")]
    br_pos = np.array([s["pos"] for s in bridge_samples], dtype=np.float64) if bridge_samples else np.zeros((0, 3))
    br_hw = np.array([s["width"] * 0.5 for s in bridge_samples], dtype=np.float64) if bridge_samples else np.zeros((0,))

    tunnel_samples = [s for s in main_s if s["surface"] == "tunnel"]
    tun_pos = np.array([s["pos"] for s in tunnel_samples], dtype=np.float64)
    tun_hw = np.array([s["width"] * 0.5 for s in tunnel_samples], dtype=np.float64)
    tun_is_cliff = np.array([s["zone"] == "cloudbridge" for s in tunnel_samples], dtype=bool)
    tun_is_cave = np.array([s["zone"] == "cave" for s in tunnel_samples], dtype=bool)

    all_main_pos = np.array([s["pos"] for s in main_s], dtype=np.float64)
    all_main_ground = np.array([ZONE_GROUND_SRGB[s["zone"]] for s in main_s], dtype=np.float64)
    all_main_shoulder = np.array([ZONE_SHOULDER_SRGB[s["zone"]] for s in main_s], dtype=np.float64)
    all_main_cliff = np.array([ZONE_CLIFF_SRGB[s["zone"]] for s in main_s], dtype=np.float64)
    all_main_is_desert = np.array([1.0 if s["zone"] == "desert" else 0.0 for s in main_s], dtype=np.float64)

    graded = elev.copy()
    biome_ground = np.zeros((nz, nx, 3), dtype=np.float64)
    biome_shoulder = np.zeros((nz, nx, 3), dtype=np.float64)
    biome_cliff = np.zeros((nz, nx, 3), dtype=np.float64)
    desert_w_grid = np.zeros((nz, nx), dtype=np.float64)
    road_dist_grid = np.full((nz, nx), 999.0, dtype=np.float64)
    road_hw_grid = np.full((nz, nx), 5.0, dtype=np.float64)
    river_ao_grid = np.zeros((nz, nx), dtype=np.float64)

    creek_mask_g = np.array([z == "creek" for z in g_zone], dtype=bool)
    creek_pos = g_pos[creek_mask_g]
    creek_tan = g_tan[creek_mask_g]
    creek_right = np.cross(creek_tan, np.array([0.0, 1.0, 0.0]))
    creek_right /= np.maximum(np.linalg.norm(creek_right, axis=1, keepdims=True), 1e-6)

    river_pts = _catmull_rom_polyline(
        next(w["points"] for w in data["waterways"] if w["id"] == "creek_valley_river"),
        steps_per_seg=6,
    )
    lake_pts = _catmull_rom_polyline(
        next(w["points"] for w in data["waterways"] if w["id"] == "dawn_glacial_lake"),
        steps_per_seg=6,
    )
    # Underground River Karst Cave head point & outflow direction at the head of Creek Valley
    spring_head = river_pts[0]
    spring_dir = river_pts[2, :3] - river_pts[0, :3]
    spring_dir_xz = np.array([spring_dir[0], spring_dir[2]], dtype=np.float64)
    spring_dir_xz /= max(float(np.linalg.norm(spring_dir_xz)), 1e-6)
    # Collect portal mouth samples at the start & end of EVERY contiguous tunnel run (Cave + Cloudbridge cliff tunnel)
    portal_list: list[list[float]] = []
    n_ms = len(main_s)
    for idx_m, smp_m in enumerate(main_s):
        if smp_m["surface"] != "tunnel":
            continue
        prev_is = main_s[(idx_m - 1) % n_ms]["surface"] == "tunnel"
        next_is = main_s[(idx_m + 1) % n_ms]["surface"] == "tunnel"
        if not prev_is or not next_is:
            for d_k in range(-2, 3):
                cand_s = main_s[(idx_m + d_k) % n_ms]
                if cand_s["surface"] == "tunnel":
                    portal_list.append(cand_s["pos"])
    portal_mouth_pts = np.array(portal_list, dtype=np.float64) if portal_list else tun_pos

    for r in range(nz):
        rx = xx[r]
        rz = zz[r]

        # 1. Ground road corridor SDF (wide smooth embankment apron prevents hills slicing across curbs!)
        dx = rx[:, None] - g_pos[None, :, 0]
        dz = rz[:, None] - g_pos[None, :, 2]
        dist2 = dx * dx + dz * dz
        nearest_i = np.argmin(dist2, axis=1)
        min_d = np.sqrt(dist2[np.arange(nx), nearest_i])
        road_y = g_pos[nearest_i, 1]
        half_w = g_hw[nearest_i]
        road_dist_grid[r] = min_d
        road_hw_grid[r] = half_w

        inner = half_w + 5.8
        outer = half_w + 52.0
        t = np.clip((min_d - inner) / (outer - inner), 0.0, 1.0)
        # Quintic C2 smoothstep eliminates harsh "sliced" vertical edges along road valleys
        blend = 1.0 - (t * t * t * (10.0 - 15.0 * t + 6.0 * t * t))
        # -0.34m below road deck (road skirt extends down to -1.25m) -> zero gap under curbs & zero sawtooth!
        target_y = road_y - 0.34
        row_y = graded[r] * (1.0 - blend) + target_y * blend

        # 2. Asymmetric Creek Valley: open river terrace on LEFT (-right), rocky cliff on RIGHT (+right)
        if len(creek_pos) > 0:
            cdx = rx[:, None] - creek_pos[None, :, 0]
            cdz = rz[:, None] - creek_pos[None, :, 2]
            cd2 = cdx * cdx + cdz * cdz
            ci = np.argmin(cd2, axis=1)
            cd = np.sqrt(cd2[np.arange(nx), ci])
            lat = (rx - creek_pos[ci, 0]) * creek_right[ci, 0] + (rz - creek_pos[ci, 2]) * creek_right[ci, 2]
            right_wall = np.clip((lat - 12.0) / 34.0, 0.0, 1.0) * np.exp(-0.5 * ((lat - 48.0) / 32.0) ** 2)
            near_creek = np.exp(-0.5 * (cd / 82.0) ** 2)
            row_y += 32.0 * right_wall * near_creek * (1.0 - blend)
            left_open = np.exp(-0.5 * ((lat + 32.0) / 26.0) ** 2) * near_creek * (1.0 - blend * 0.85)
            row_y = np.where(left_open > 0.05, row_y * (1.0 - left_open) + np.minimum(row_y, creek_pos[ci, 1] - 5.4) * left_open, row_y)

        # 3. Sculpt coherent subterranean karst spring + recessed river valley + alpine cirque lake
        # 3a. Solid granite cliff backing behind the Underground River Karst Cave Mouth so water visibly gushes out of rock!
        sp_dx = rx - spring_head[0]
        sp_dz = rz - spring_head[2]
        sp_along = sp_dx * spring_dir_xz[0] + sp_dz * spring_dir_xz[1]
        sp_lat = -sp_dx * spring_dir_xz[1] + sp_dz * spring_dir_xz[0]
        behind_spring = np.exp(-0.5 * ((sp_along + 18.0) / 22.0) ** 2) * np.exp(-0.5 * (sp_lat / 28.0) ** 2)
        spring_cliff_y = spring_head[1] + 24.0
        row_y = np.where(
            (behind_spring > 0.04) & (row_y < spring_cliff_y),
            row_y * (1.0 - behind_spring * (1.0 - blend)) + spring_cliff_y * (behind_spring * (1.0 - blend)),
            row_y,
        )

        # 3b. Creek Valley River: wide lush banks + strictly wider carved riverbed (ZERO hillside water clipping!)
        riv_min_d = np.full(nx, 999.0, dtype=np.float64)
        riv_y = np.zeros(nx, dtype=np.float64)
        riv_hw = np.full(nx, 14.0, dtype=np.float64)
        for seg_idx in range(len(river_pts) - 1):
            p0, p1 = river_pts[seg_idx], river_pts[seg_idx + 1]
            vx, vz = p1[0] - p0[0], p1[2] - p0[2]
            seg_l2 = vx * vx + vz * vz + 1e-6
            proj = np.clip(((rx - p0[0]) * vx + (rz - p0[2]) * vz) / seg_l2, 0.0, 1.0)
            cx, cz = p0[0] + proj * vx, p0[2] + proj * vz
            cy = p0[1] + proj * (p1[1] - p0[1])
            chw = (p0[3] + proj * (p1[3] - p0[3])) * 0.56
            d_riv = np.hypot(rx - cx, rz - cz)
            closer = d_riv < riv_min_d
            riv_min_d = np.where(closer, d_riv, riv_min_d)
            riv_y = np.where(closer, cy, riv_y)
            riv_hw = np.where(closer, chw, riv_hw)

        # Raise below-water valley banks for inland segments (cy > 2m) so river never floats over ocean
        inland_fac = np.clip((riv_y - 2.0) / 4.5, 0.0, 1.0)
        bank_u = np.clip(1.0 - np.maximum(riv_min_d - (riv_hw + 18.0), 0.0) / 48.0, 0.0, 1.0)
        bank_w = (bank_u * bank_u * (3.0 - 2.0 * bank_u)) * inland_fac * (1.0 - blend * 0.96)
        bank_floor = riv_y + 1.95
        row_y = np.where(
            (bank_w > 0.01) & (row_y < bank_floor),
            row_y * (1.0 - bank_w) + bank_floor * bank_w,
            row_y,
        )

        # Generous recessed riverbed strictly wider than water ribbon (full bed to riv_hw * 1.04, smooth slope to riv_hw * 1.55)
        bed_u = np.clip(1.0 - np.maximum(riv_min_d - riv_hw * 1.04, 0.0) / (riv_hw * 0.52 + 8.0), 0.0, 1.0)
        bed_s = bed_u * bed_u * (3.0 - 2.0 * bed_u)
        # Carve interior spring channel up to -18m inside the Karst Cave Arch (Island_Cave forms the mossy roof overhead!)
        in_cave_bore = (sp_along > -20.0) & (sp_along <= 4.0) & (np.abs(sp_lat) < 13.5)
        in_front_of_cave = np.where(in_cave_bore, 1.0, np.clip((sp_along + 2.0) / 10.0, 0.0, 1.0))
        near_head = np.exp(-0.5 * (np.hypot(sp_dx, sp_dz) / 36.0) ** 2)
        bed_s = np.where(in_cave_bore, 1.0, bed_s * (1.0 - near_head * (1.0 - in_front_of_cave)))
        river_ao_grid[r] = bed_s
        bed_w = bed_s * (1.0 - blend * 0.94)
        bed_target = riv_y - 3.6
        bed_goal = np.where(inland_fac > 0.15, bed_target, np.minimum(row_y, bed_target))
        row_y = np.where(bed_w > 0.01, row_y * (1.0 - bed_w) + bed_goal * bed_w, row_y)

        # 3c. Summit Glacial Lake: broad alpine cirque snow bowl + strictly wider submerged lakebed (zero wall clipping!)
        lake_min_u = np.full(nx, 99.0, dtype=np.float64)
        lake_surf_y = np.full(nx, float(lake_pts[0][1]), dtype=np.float64)
        for seg_idx in range(len(lake_pts) - 1):
            p0, p1 = lake_pts[seg_idx], lake_pts[seg_idx + 1]
            vx, vz = p1[0] - p0[0], p1[2] - p0[2]
            seg_l2 = vx * vx + vz * vz + 1e-6
            proj = np.clip(((rx - p0[0]) * vx + (rz - p0[2]) * vz) / seg_l2, 0.0, 1.0)
            cx, cz = p0[0] + proj * vx, p0[2] + proj * vz
            cy = p0[1] + proj * (p1[1] - p0[1])
            rl = (p0[3] + proj * (p1[3] - p0[3])) * 0.56
            dl = np.hypot(rx - cx, rz - cz)
            norm_d = dl / np.maximum(rl, 1.0)
            closer = norm_d < lake_min_u
            lake_min_u = np.where(closer, norm_d, lake_min_u)
            lake_surf_y = np.where(closer, cy, lake_surf_y)

        # Gentle snowy cirque shoreline rim [1.10..1.72] + smooth bowl carve [0..1.04] so lake NEVER slices into steep cliffs
        rim_u = np.clip(1.0 - np.maximum(lake_min_u - 1.55, 0.0) / 1.15, 0.0, 1.0)
        rim_w = (rim_u * rim_u * (3.0 - 2.0 * rim_u)) * (1.0 - blend)
        rim_floor = lake_surf_y + 1.85
        row_y = np.where(
            (rim_w > 0.01) & (row_y < rim_floor),
            row_y * (1.0 - rim_w) + rim_floor * rim_w,
            row_y,
        )
        # Keep surrounding shore smoothly sloped down into water instead of towering sheer cliffs right on the water's edge
        shore_cap_u = np.clip(1.0 - np.maximum(lake_min_u - 1.06, 0.0) / 0.52, 0.0, 1.0)
        shore_cap_w = (shore_cap_u * shore_cap_u * (3.0 - 2.0 * shore_cap_u)) * (1.0 - blend)
        shore_max_y = lake_surf_y + 2.4
        row_y = np.where(
            (shore_cap_w > 0.01) & (row_y > shore_max_y),
            row_y * (1.0 - shore_cap_w) + shore_max_y * shore_cap_w,
            row_y,
        )

        # Solid submerged glacial basin bed (-4.4m below water, strictly wider than water mesh's 0.48*w contour)
        ul = np.clip(1.0 - np.maximum(lake_min_u - 0.96, 0.0) / 0.28, 0.0, 1.0)
        sl = (ul * ul * (3.0 - 2.0 * ul)) * (1.0 - blend)
        row_y = np.where(sl > 0.01, row_y * (1.0 - sl) + (lake_surf_y - 4.4) * sl, row_y)

        # 4. Ensure bridge/launch corridors NEVER have terrain poking above deck or pinching vertical knife-walls
        near_bridge_mask = np.zeros(nx, dtype=bool)
        if len(br_pos) > 0:
            bdx = rx[:, None] - br_pos[None, :, 0]
            bdz = rz[:, None] - br_pos[None, :, 2]
            bd2 = bdx * bdx + bdz * bdz
            bi = np.argmin(bd2, axis=1)
            bd = np.sqrt(bd2[np.arange(nx), bi])
            b_hw = br_hw[bi]
            in_br = bd < (b_hw + 26.0)
            near_bridge_mask = in_br
            if np.any(in_br):
                ub = np.clip(1.0 - np.maximum(bd - (b_hw + 2.0), 0.0) / 24.0, 0.0, 1.0)
                sb = ub * ub * (3.0 - 2.0 * ub)
                clearance = 6.0 * (1.0 - blend) + 0.45 * blend
                cap_y = br_pos[bi, 1] - clearance
                too_high = in_br & (row_y > cap_y)
                row_y = np.where(too_high, row_y * (1.0 - sb) + cap_y * sb, row_y)
                under_deck = bd < (b_hw + 4.5)
                row_y = np.where(under_deck, np.minimum(row_y, br_pos[bi, 1] - 0.38), row_y)

        # 5. Ground cliff-tunnel mountain flanks + open portal mouths + bore clearance guard
        near_portal_mask = np.zeros(nx, dtype=bool)
        if len(portal_mouth_pts) > 0:
            pdx = rx[:, None] - portal_mouth_pts[None, :, 0]
            pdz = rz[:, None] - portal_mouth_pts[None, :, 2]
            pd2 = pdx * pdx + pdz * pdz
            pi = np.argmin(pd2, axis=1)
            pd = np.sqrt(pd2[np.arange(nx), pi])
            near_portal_mask = pd < 24.0
            near_p = pd < 14.5
            if np.any(near_p):
                up_p = np.clip(1.0 - pd / 14.5, 0.0, 1.0)
                sp_p = up_p * up_p * (3.0 - 2.0 * up_p)
                py_target = portal_mouth_pts[pi, 1] - 0.45
                row_y = np.where(near_p & (row_y < py_target + 24.0), row_y * (1.0 - sp_p) + py_target * sp_p, row_y)

        # Raise natural alpine mountainside cleanly OVER & AROUND Cloudbridge cliff tunnels (ZERO floating rock shells!),
        # and guarantee terrain NEVER slices through the interior bore of ANY tunnel (or Crystal Cave's wide river!).
        if len(tun_pos) > 0:
            tdx = rx[:, None] - tun_pos[None, :, 0]
            tdz = rz[:, None] - tun_pos[None, :, 2]
            td2 = tdx * tdx + tdz * tdz
            ti = np.argmin(td2, axis=1)
            td = np.sqrt(td2[np.arange(nx), ti])
            t_hw = tun_hw[ti]
            tun_y = tun_pos[ti, 1]
            t_cliff = tun_is_cliff[ti]
            t_cave = tun_is_cave[ti]

            # Gently blend natural alpine talus shoulders outside Cloudbridge cliff tunnels
            # (wide 12..88m sloping transition — NO abrupt vertical cliff box-walls! Main peak height comes from layout.py)
            cliff_flank = t_cliff & (~near_bridge_mask) & (td >= (t_hw + 12.0)) & (td < (t_hw + 88.0)) & (blend < 0.08)
            if np.any(cliff_flank):
                u_in = np.clip((td - (t_hw + 12.0)) / 20.0, 0.0, 1.0)
                s_in = u_in * u_in * (3.0 - 2.0 * u_in)
                u_out = np.clip(1.0 - np.maximum(td - (t_hw + 32.0), 0.0) / 56.0, 0.0, 1.0)
                s_out = u_out * u_out * (3.0 - 2.0 * u_out)
                s_ridge = s_in * s_out
                ridge_target = tun_y + 10.5 * s_ridge - 4.0 * (1.0 - s_ridge)
                row_y = np.where(
                    cliff_flank & (row_y < ridge_target),
                    row_y * (1.0 - s_ridge * 0.62) + ridge_target * (s_ridge * 0.62),
                    row_y,
                )

            # Depress slicing terrain cleanly beneath tunnel bores (full grid-cell margin on both sides!)
            bore_pad = np.where(t_cave, 18.5, 13.5)
            in_bore_band = td < (t_hw + bore_pad)
            if np.any(in_bore_band):
                ceil_cut = np.where(t_cave, 17.5, 45.0)
                floor_drop = np.where(t_cave, 3.8, 0.50)
                slicing = in_bore_band & (row_y > tun_y - floor_drop + 0.15) & (row_y < tun_y + ceil_cut)
                if np.any(slicing):
                    inner_pad = np.where(t_cave, 13.0, 9.5)
                    fade_w = np.where(t_cave, 5.5, 4.0)
                    ut_b = np.clip(1.0 - np.maximum(td - (t_hw + inner_pad), 0.0) / fade_w, 0.0, 1.0)
                    st_b = ut_b * ut_b * (3.0 - 2.0 * ut_b)
                    row_y = np.where(slicing, row_y * (1.0 - st_b) + (tun_y - floor_drop) * st_b, row_y)

        graded[r] = row_y

        # 6. Smooth scenes.ts biome color blending (log-sum-exp stabilized so outer coast NEVER underflows to black!)
        mdx = rx[:, None] - all_main_pos[None, :, 0]
        mdz = rz[:, None] - all_main_pos[None, :, 2]
        md2 = mdx * mdx + mdz * mdz
        min_md2 = np.min(md2, axis=1, keepdims=True)
        w_m = np.exp(-(md2 - min_md2) / (2.0 * 96.0 * 96.0))
        w_sum = np.maximum(np.sum(w_m, axis=1, keepdims=True), 1e-8)
        biome_ground[r] = (w_m @ all_main_ground) / w_sum
        biome_shoulder[r] = (w_m @ all_main_shoulder) / w_sum
        biome_cliff[r] = (w_m @ all_main_cliff) / w_sum
        desert_w_grid[r] = (w_m @ all_main_is_desert) / w_sum[:, 0]

    # Broad organic rock-ledge cliff sculpting on mid-elevation sheer cliffs (no corrugated waffle rings on snow cones!)
    gy0, gx0 = np.gradient(graded, grid_step, grid_step)
    slope0 = np.hypot(gx0, gy0)
    cliff_terrace_mask = (
        np.clip((slope0 - 0.44) / 0.34, 0.0, 1.0)
        * np.clip((road_dist_grid - (road_hw_grid + 14.0)) / 22.0, 0.0, 1.0)
        * np.clip((graded - 10.0) / 14.0, 0.0, 1.0)
        * np.clip((122.0 - graded) / 36.0, 0.15, 1.0)
    )
    strata_warp = 12.0 * np.sin(xx * 0.0085 + zz * 0.0065) + 9.0 * np.cos(xx * 0.006 - zz * 0.0095)
    terrace_phase = (graded + strata_warp) * (2.0 * math.pi / 28.0)
    graded = graded + cliff_terrace_mask * (0.78 * np.sin(terrace_phase) + 0.24 * np.sin(2.0 * terrace_phase + 0.9))

    # Painterly slope, stratified cliff rock, talus scree, shoulder, snow & vertex crevice AO shading
    gy, gx = np.gradient(graded, grid_step, grid_step)
    slope = np.hypot(gx, gy)
    talus_mask = np.clip((slope - 0.25) / 0.24, 0.0, 1.0) * (1.0 - np.clip((slope - 0.48) / 0.22, 0.0, 1.0))
    rock_mask = np.clip((slope - 0.36) / 0.34, 0.0, 1.0)
    # High alpine snow dusts peaks & ledges while steep sheer cliff faces expose dramatic granite rock ribs!
    snow_mask = np.clip((graded - 110.0) / 34.0, 0.0, 1.0) * np.clip(1.0 - np.maximum(slope - 0.32, 0.0) * 0.72, 0.16, 1.0)
    sand_mask = np.clip((6.2 - graded) / 5.5, 0.0, 1.0) * (graded > -5.0)
    seabed_mask = np.clip((-graded - 2.0) / 14.0, 0.0, 1.0)

    # Roadside warm shoulder transition (harmonizes road edge with surrounding biome!)
    shoulder_w = np.clip(1.0 - np.maximum(road_dist_grid - road_hw_grid, 0.0) / 17.0, 0.0, 1.0)
    shoulder_w = shoulder_w * shoulder_w * (3.0 - 2.0 * shoulder_w)

    # Multi-scale organic hillside tonal + elevation rock-ledge banding & alpine ridge highlights
    hill_strata = 0.5 + 0.5 * np.sin(graded * 0.36 + xx * 0.009 - zz * 0.008)
    tonal = (
        0.95
        + 0.072 * np.sin(xx * 0.019 + zz * 0.014)
        + 0.052 * np.cos(xx * 0.036 - zz * 0.029)
        + 0.115 * (hill_strata - 0.5) * np.clip(slope * 1.65, 0.25, 1.0)
    )

    # Layered rock cliff strata (light weathered ledge + darker recessed rock band; warm terracotta in Desert)
    strata = 0.5 + 0.5 * np.sin(graded * 0.48 + xx * 0.012 - zz * 0.010)
    desert_strata = np.stack(
        [
            0.85 - 0.17 * strata,
            0.46 - 0.11 * strata,
            0.26 - 0.07 * strata,
        ],
        axis=-1,
    )
    rock_band_mod = 0.80 + 0.32 * strata
    biome_cliff_banded = np.clip(biome_cliff * rock_band_mod[:, :, None], 0.0, 1.0)
    cliff_col = biome_cliff_banded * (1.0 - desert_w_grid[:, :, None]) + desert_strata * desert_w_grid[:, :, None]
    talus_col = biome_ground * 0.48 + biome_cliff * 0.52

    sand_col = np.array(_hex_to_srgb(0xF2DFB2), dtype=np.float64)
    snow_col = np.array(_hex_to_srgb(0xEEF3FA), dtype=np.float64)
    seabed_col = np.array([0.16, 0.42, 0.50], dtype=np.float64)

    rgb = biome_ground * (1.0 - shoulder_w[:, :, None] * 0.65) + biome_shoulder * (shoulder_w[:, :, None] * 0.65)
    rgb = rgb * (1.0 - talus_mask[:, :, None] * 0.66) + talus_col * (talus_mask[:, :, None] * 0.66)
    rgb = rgb * (1.0 - rock_mask[:, :, None] * 0.90) + cliff_col * (rock_mask[:, :, None] * 0.90)
    rgb = rgb * (1.0 - sand_mask[:, :, None] * 0.72) + sand_col * (sand_mask[:, :, None] * 0.72)
    # Natural alpine snow clings to gentler slopes & ridges while steep rocky cliffs poke through!
    snow_rock_blend = snow_mask * np.clip(1.0 - np.maximum(slope - 0.58, 0.0) * 1.45, 0.25, 1.0)
    rgb = rgb * (1.0 - snow_rock_blend[:, :, None] * 0.92) + snow_col * (snow_rock_blend[:, :, None] * 0.92)
    rgb = rgb * (1.0 - seabed_mask[:, :, None] * 0.90) + seabed_col * (seabed_mask[:, :, None] * 0.90)

    # Multi-scale vertex Ambient Occlusion + convex ridge-crest highlight (sculpts crisp alpine arêtes!)
    lap1 = (
        np.roll(graded, 1, axis=0)
        + np.roll(graded, -1, axis=0)
        + np.roll(graded, 1, axis=1)
        + np.roll(graded, -1, axis=1)
        - 4.0 * graded
    )
    lap2 = (
        np.roll(graded, 3, axis=0)
        + np.roll(graded, -3, axis=0)
        + np.roll(graded, 3, axis=1)
        + np.roll(graded, -3, axis=1)
        - 4.0 * graded
    )
    crevice_ao = np.clip(1.0 - np.maximum(lap1, 0.0) * 0.052 - np.maximum(lap2, 0.0) * 0.015, 0.64, 1.0)
    ridge_lift = np.clip(1.0 + np.maximum(-lap1, 0.0) * 0.022, 1.0, 1.12)
    # Subtle curb-edge contact AO along road shoulder & riverbank darkening
    curb_edge = np.exp(-0.5 * ((road_dist_grid - (road_hw_grid + 1.2)) / 2.6) ** 2)
    contact_ao = 1.0 - 0.09 * curb_edge - 0.15 * river_ao_grid
    rgb = np.clip(rgb * tonal[:, :, None] * (crevice_ao * ridge_lift * contact_ao)[:, :, None], 0.0, 1.0)

    # Build Blender mesh with deep-sea pruning and cave portal cutouts
    bm = bmesh.new()
    vert_grid: list[list[bmesh.types.BMVert | None]] = [[None] * nx for _ in range(nz)]

    active_cell = (
        (graded[:-1, :-1] > -14.0)
        | (graded[:-1, 1:] > -14.0)
        | (graded[1:, :-1] > -14.0)
        | (graded[1:, 1:] > -14.0)
    )

    cell_cx = 0.25 * (xx[:-1, :-1] + xx[:-1, 1:] + xx[1:, :-1] + xx[1:, 1:])
    cell_cz = 0.25 * (zz[:-1, :-1] + zz[:-1, 1:] + zz[1:, :-1] + zz[1:, 1:])
    cell_min_y = np.minimum(
        np.minimum(graded[:-1, :-1], graded[:-1, 1:]),
        np.minimum(graded[1:, :-1], graded[1:, 1:]),
    )
    cell_max_y = np.maximum(
        np.maximum(graded[:-1, :-1], graded[:-1, 1:]),
        np.maximum(graded[1:, :-1], graded[1:, 1:]),
    )

    portal_cut = np.zeros((nz - 1, nx - 1), dtype=bool)
    if len(tun_pos) > 0:
        for r in range(nz - 1):
            dx = cell_cx[r, :, None] - tun_pos[None, :, 0]
            dz = cell_cz[r, :, None] - tun_pos[None, :, 2]
            d_xz = np.hypot(dx, dz)
            min_ti = np.argmin(d_xz, axis=1)
            min_dxz = d_xz[np.arange(nx - 1), min_ti]
            ty_ref = tun_pos[min_ti, 1]
            thw = tun_hw[min_ti]
            in_bore = (min_dxz < thw + 3.2) & (cell_max_y[r] > ty_ref - 1.5) & (cell_min_y[r] < ty_ref + 14.5)
            portal_cut[r] = in_bore

    keep_cell = active_cell & (~portal_cut)

    vert_lin_colors: list[tuple[float, float, float, float]] = []
    lin_rgb = _srgb_arr_to_linear(rgb)

    for r in range(nz - 1):
        for c in range(nx - 1):
            if not keep_cell[r, c]:
                continue
            corners = [(r, c), (r, c + 1), (r + 1, c + 1), (r + 1, c)]
            bverts = []
            for cr, cc in corners:
                v = vert_grid[cr][cc]
                if v is None:
                    v = bm.verts.new(to_bl(float(xx[cr, cc]), float(graded[cr, cc]), float(zz[cr, cc])))
                    vert_grid[cr][cc] = v
                    lr, lg, lb = lin_rgb[cr, cc]
                    vert_lin_colors.append((float(lr), float(lg), float(lb), 1.0))
                bverts.append(v)
            try:
                bm.faces.new((bverts[0], bverts[3], bverts[2], bverts[1]))
            except ValueError:
                pass

    bm.normal_update()
    me = bpy.data.meshes.new("Island_Terrain")
    bm.to_mesh(me)
    bm.free()
    _set_smooth(me, True)

    _assign_point_vcol(me, np.array(vert_lin_colors, dtype=np.float32))
    mat = _make_vertex_color_material("Mat_Island_Terrain", roughness=0.86, metallic=0.0)
    me.materials.append(mat)

    return _link_obj(bpy.data.objects.new("Island_Terrain", me))


# ---------------------------------------------------------------------------
# 2. 16 Zone-Split `Road_<slug>` Meshes with Exact `pave.ts` UVs & Seamless Y-Junctions
#    U = 0.5 + lateral_meters / 16.0 (16m wide centered), V = s / 8.0
# ---------------------------------------------------------------------------
def _make_road_profile_ring(
    bm: bmesh.types.BMesh,
    p: np.ndarray,
    r: np.ndarray,
    u: np.ndarray,
    lat_left: float,
    lat_right: float,
    curb_left_scale: float,
    curb_right_scale: float,
    surf: str,
    snap_left_pt: np.ndarray | None = None,
    snap_right_pt: np.ndarray | None = None,
    natural_trail: bool = False,
    uv_origin_pt: np.ndarray | None = None,
    uv_right_vec: np.ndarray | None = None,
) -> tuple[list[bmesh.types.BMVert], list[float], bool, bool]:
    """Create an 8-vert road cross-section ring supporting seamless Y-junction curb suppression & UV continuity.

    Returns (verts[8], u_vals[8], has_left_curb, has_right_curb).
    """
    if surf == "launch":
        base_curb_h = 0.06
    elif natural_trail and surf == "ground":
        base_curb_h = 0.045
    else:
        base_curb_h = 0.19
    skirt_d = -1.25 if surf not in ("bridge", "launch") else -0.78

    has_l = curb_left_scale > 0.02 and snap_left_pt is None
    has_r = curb_right_scale > 0.02 and snap_right_pt is None
    ch_l = base_curb_h * max(0.0, min(1.0, curb_left_scale))
    ch_r = base_curb_h * max(0.0, min(1.0, curb_right_scale))

    p_left_edge = snap_left_pt if snap_left_pt is not None else (p + lat_left * r)
    p_right_edge = snap_right_pt if snap_right_pt is not None else (p + lat_right * r)

    uv_o = uv_origin_pt if uv_origin_pt is not None else p
    uv_r = uv_right_vec if uv_right_vec is not None else r

    def u_of(pt: np.ndarray) -> float:
        return 0.5 + float(np.dot(pt - uv_o, uv_r)) / 16.0

    outer_flare = 0.68 if surf in ("bridge", "launch") else (1.75 if natural_trail else 1.35)
    curb_in = 0.18 if (natural_trail and surf == "ground") else 0.06
    curb_out = 0.62 if (natural_trail and surf == "ground") else 0.44

    if has_l:
        pts_l = [
            p + (lat_left - outer_flare) * r + skirt_d * u,
            p + (lat_left - curb_out) * r + ch_l * u,
            p + (lat_left - curb_in) * r + ch_l * u,
            p_left_edge,
        ]
    else:
        pts_l = [p_left_edge + skirt_d * u, p_left_edge, p_left_edge, p_left_edge]

    if has_r:
        pts_r = [
            p_right_edge,
            p + (lat_right + curb_in) * r + ch_r * u,
            p + (lat_right + curb_out) * r + ch_r * u,
            p + (lat_right + outer_flare) * r + skirt_d * u,
        ]
    else:
        pts_r = [p_right_edge, p_right_edge, p_right_edge, p_right_edge + skirt_d * u]

    all_pts = pts_l + pts_r
    all_us = [u_of(wp) for wp in all_pts]
    verts = [bm.verts.new(to_bl(float(wp[0]), float(wp[1]), float(wp[2]))) for wp in all_pts]
    return verts, all_us, has_l, has_r


def _connect_road_rings(
    bm: bmesh.types.BMesh,
    uv_lay: Any,
    col_lay: Any,
    r0: list[bmesh.types.BMVert],
    u0: list[float],
    has_l0: bool,
    has_r0: bool,
    r1: list[bmesh.types.BMVert],
    u1: list[float],
    has_l1: bool,
    has_r1: bool,
    v0: float,
    v1: float,
    z_slug: str,
    surf: str,
    suppress_left_skirt: bool = False,
    suppress_right_skirt: bool = False,
) -> None:
    road_c = ZONE_ROAD_SRGB[z_slug]
    curb_c = ZONE_CURB_SRGB[z_slug]
    if surf == "launch":
        road_c = (0.86, 0.72, 0.40)
        curb_c = (0.98, 0.80, 0.34)
    road_lin = _srgb_rgb_to_linear_rgba(*road_c)
    curb_lin = _srgb_rgb_to_linear_rgba(*curb_c)
    skirt_lin = _srgb_rgb_to_linear_rgba(curb_c[0] * 0.62, curb_c[1] * 0.62, curb_c[2] * 0.62)

    emit_l_curb = has_l0 or has_l1
    emit_r_curb = has_r0 or has_r1

    for k in range(7):
        if k in (1, 2) and not emit_l_curb:
            continue
        if k in (4, 5) and not emit_r_curb:
            continue
        if k == 0 and suppress_left_skirt:
            continue
        if k == 6 and suppress_right_skirt:
            continue
        quad = (r0[k], r0[k + 1], r1[k + 1], r1[k])
        if len({v.index if v.index >= 0 else id(v) for v in quad}) < 3:
            continue
        # Skip degenerate zero-width quads cleanly
        if (quad[0].co - quad[1].co).length < 1e-4 and (quad[2].co - quad[3].co).length < 1e-4:
            continue
        try:
            f = bm.faces.new(quad)
        except ValueError:
            continue
        f_col = road_lin if k == 3 else (skirt_lin if k in (0, 6) else curb_lin)
        uvs = [(u0[k], v0), (u0[k + 1], v0), (u1[k + 1], v1), (u1[k], v1)]
        for lp, uv in zip(f.loops, uvs):
            lp[uv_lay].uv = uv
            lp[col_lay] = f_col

    if surf in ("bridge", "launch") and not suppress_left_skirt and not suppress_right_skirt:
        try:
            f_bot = bm.faces.new((r0[7], r0[0], r1[0], r1[7]))
            for lp in f_bot.loops:
                lp[uv_lay].uv = (0.5, v0)
                lp[col_lay] = skirt_lin
        except ValueError:
            pass


def build_zone_roads(data: dict[str, Any]) -> dict[str, bpy.types.Object]:
    """Build 16 separate named road meshes (`Road_<slug>`) with exact `pave.ts` UVs and seamless Y-junctions."""
    bms: dict[str, tuple[bmesh.types.BMesh, Any, Any]] = {}
    for slug, _ in CANONICAL_ZONES:
        bm = bmesh.new()
        uv_lay = bm.loops.layers.uv.new("UVMap")
        col_lay = bm.loops.layers.float_color.new("Col")
        bms[slug] = (bm, uv_lay, col_lay)

    main_samples = data["mainLoop"]["samples"]
    n_main = len(main_samples) - 1
    total_len = float(data["mainLoop"]["totalLength"])

    # Unified track lookup table for main loop AND every branch (supports nested sub-forks like `balloon_sky_spur`!)
    track_tables: dict[str, dict[str, Any]] = {}

    def _register_track(tid: str, samples: list[dict[str, Any]], t_len: float, closed: bool) -> None:
        track_tables[tid] = {
            "closed": closed,
            "total_len": max(t_len, 1e-3),
            "n_seg": max(len(samples) - 1, 1),
            "s": np.array([float(s["s"]) for s in samples], dtype=np.float64),
            "pos": np.array([s["pos"] for s in samples], dtype=np.float64),
            "tan": np.array([s["tan"] for s in samples], dtype=np.float64),
            "up": np.array([s["up"] for s in samples], dtype=np.float64),
            "hw": np.array([float(s["width"]) * 0.5 for s in samples], dtype=np.float64),
            "curb_l": np.ones(len(samples), dtype=np.float64),
            "curb_r": np.ones(len(samples), dtype=np.float64),
        }

    _register_track("main", main_samples, total_len, closed=True)
    for br in data["branches"]:
        _register_track(br["id"], br["samples"], float(br["totalLength"]), closed=False)

    def interp_track(track_id: str, s_query: float) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, float]:
        tb = track_tables[track_id]
        tlen = tb["total_len"]
        sq = (s_query % tlen) if tb["closed"] else max(0.0, min(tlen, s_query))
        s_arr = tb["s"]
        idx = int(np.searchsorted(s_arr, sq, side="right")) - 1
        idx = max(0, min(idx, tb["n_seg"] - 1))
        s0_v, s1_v = float(s_arr[idx]), float(s_arr[idx + 1])
        t_u = 0.0 if s1_v <= s0_v else (sq - s0_v) / (s1_v - s0_v)
        p = (1.0 - t_u) * tb["pos"][idx] + t_u * tb["pos"][idx + 1]
        tan = (1.0 - t_u) * tb["tan"][idx] + t_u * tb["tan"][idx + 1]
        tan /= max(float(np.linalg.norm(tan)), 1e-6)
        up = (1.0 - t_u) * tb["up"][idx] + t_u * tb["up"][idx + 1]
        up /= max(float(np.linalg.norm(up)), 1e-6)
        right = np.cross(tan, up)
        right /= max(float(np.linalg.norm(right)), 1e-6)
        hw = float((1.0 - t_u) * tb["hw"][idx] + t_u * tb["hw"][idx + 1])
        return p, tan, right, up, hw

    def project_onto_track_window(
        track_id: str, pt: np.ndarray, hint_s: float
    ) -> tuple[float, np.ndarray, np.ndarray, np.ndarray, float]:
        """Find exact closest point on parent track within +/-32m of hint_s (supports main & parent branches)."""
        tb = track_tables[track_id]
        tlen = tb["total_len"]
        s_arr = tb["s"]
        lo_s = max(0.0, hint_s - 32.0)
        hi_s = min(tlen, hint_s + 32.0)
        mask = np.where((s_arr >= lo_s) & (s_arr <= hi_s))[0]
        if len(mask) == 0:
            p, _, r, u, hw = interp_track(track_id, hint_s)
            return hint_s, p, r, u, hw
        sub = tb["pos"][mask]
        d2 = (sub[:, 0] - pt[0]) ** 2 + (sub[:, 2] - pt[2]) ** 2
        best_i = int(mask[int(np.argmin(d2))])
        s_best = float(s_arr[best_i])
        p0, t0, _, _, _ = interp_track(track_id, s_best)
        proj_ds = float(np.dot(pt - p0, t0))
        s_ref = max(0.0, min(tlen - 1e-3, s_best + max(-4.0, min(4.0, proj_ds))))
        p, _, r, u, hw = interp_track(track_id, s_ref)
        return s_ref, p, r, u, hw

    # Precompute parent curb suppression scales [0..1] on left & right for EVERY parent track (main & parent branches!)
    for br in data["branches"]:
        parent_id = br.get("parent", "main")
        ptb = track_tables[parent_id]
        side = br["side"]
        sign = -1.0 if side == "left" else 1.0
        fork_s, merge_s = float(br["forkS"]), float(br["mergeS"])
        b_samples = br["samples"]
        b_pos = np.array([s["pos"] for s in b_samples], dtype=np.float64)
        b_hw = np.array([float(s["width"]) * 0.5 for s in b_samples], dtype=np.float64)

        p_s_arr = ptb["s"]
        for mi in range(len(p_s_arr)):
            ms = float(p_s_arr[mi])
            if not (fork_s - 14.0 <= ms <= merge_s + 14.0):
                continue
            pm, _, rm, _, hwm = interp_track(parent_id, ms)
            d_xz = np.hypot(b_pos[:, 0] - pm[0], b_pos[:, 2] - pm[2])
            bi = int(np.argmin(d_xz))
            lat_sep = float(np.dot(b_pos[bi] - pm, sign * rm))
            edge_gap = (lat_sep - float(b_hw[bi])) - hwm
            if edge_gap < 2.85:
                scale = max(0.0, min(1.0, (edge_gap - 0.65) / 2.2))
                if side == "left":
                    ptb["curb_l"][mi] = min(ptb["curb_l"][mi], scale)
                else:
                    ptb["curb_r"][mi] = min(ptb["curb_r"][mi], scale)

    main_curb_l = track_tables["main"]["curb_l"]
    main_curb_r = track_tables["main"]["curb_r"]

    # 1. Emit mainLoop segments cleanly partitioned by zone (opening Cloudbridge & Dawn snow-cliff chasms!)
    chasm_specs = cloudbridge_chasm_specs(data)
    chasms = [(c0, c1) for c0, c1, _ in chasm_specs]
    dawn_chasm = dawn_ice_chasm_spec(data)
    for i in range(n_main):
        s0 = main_samples[i]
        s1 = main_samples[(i + 1) % n_main]
        i1 = (i + 1) % n_main
        mid_s = 0.5 * (float(s0["s"]) + (total_len if i == n_main - 1 else float(s1["s"])))
        if s0["zone"] == "cloudbridge" and any(c0 <= mid_s <= c1 for c0, c1 in chasms):
            continue
        if s0["zone"] == "dawn" and dawn_chasm is not None and dawn_chasm[0] <= mid_s <= dawn_chasm[1]:
            continue
        v0 = float(s0["s"]) / 8.0
        v1 = (total_len if i == n_main - 1 else float(s1["s"])) / 8.0
        bm, uv_lay, col_lay = bms[s0["zone"]]

        p0, t0, r0_v, u0_v, hw0 = interp_track("main", float(s0["s"]))
        p1, t1, r1_v, u1_v, hw1 = interp_track("main", float(s1["s"]))

        # Inside Crystal Cave, elevate the path as a clean rustic wooden plank bridge over the subterranean river!
        surf_eff = "bridge" if (s0["zone"] == "cave" and s0["surface"] == "tunnel") else s0["surface"]
        cl0, cr0 = float(main_curb_l[i]), float(main_curb_r[i])
        cl1, cr1 = float(main_curb_l[i1]), float(main_curb_r[i1])
        is_nat = s0["zone"] in NATURAL_TRAIL_ZONES
        ring0, uv0, hl0, hr0 = _make_road_profile_ring(
            bm, p0, r0_v, u0_v, -hw0, hw0, cl0, cr0, surf_eff, natural_trail=is_nat
        )
        ring1, uv1, hl1, hr1 = _make_road_profile_ring(
            bm, p1, r1_v, u1_v, -hw1, hw1, cl1, cr1, surf_eff, natural_trail=is_nat
        )
        _connect_road_rings(
            bm, uv_lay, col_lay,
            ring0, uv0, hl0, hr0,
            ring1, uv1, hl1, hr1,
            v0, v1, s0["zone"], surf_eff,
            suppress_left_skirt=(cl0 < 0.05 and cl1 < 0.05),
            suppress_right_skirt=(cr0 < 0.05 and cr1 < 0.05),
        )

    # 2. Emit Y-branch & nested sub-branch segments with TRUE SEAMLESS Y-JUNCTION edge clipping & curb suppression!
    for br in data["branches"]:
        br_id = br["id"]
        parent_id = br.get("parent", "main")
        br_curb_l = track_tables[br_id]["curb_l"]
        br_curb_r = track_tables[br_id]["curb_r"]
        bs = br["samples"]
        side = br["side"]
        sign = -1.0 if side == "left" else 1.0
        fork_s, merge_s = float(br["forkS"]), float(br["mergeS"])
        b_len = max(float(br["totalLength"]), 1.0)
        z_slug = bs[len(bs) // 2]["zone"]
        bm, uv_lay, col_lay = bms[z_slug]

        # Precompute ring geometry descriptor for every branch sample
        ring_specs: list[dict[str, Any] | None] = []
        for s_idx, smp in enumerate(bs):
            sv = float(smp["s"])
            pb = np.array(smp["pos"], dtype=np.float64)
            tb = np.array(smp["tan"], dtype=np.float64)
            tb /= max(float(np.linalg.norm(tb)), 1e-6)
            ub = np.array(smp["up"], dtype=np.float64)
            ub /= max(float(np.linalg.norm(ub)), 1e-6)
            rb = np.cross(tb, ub)
            rb /= max(float(np.linalg.norm(rb)), 1e-6)
            hwb = float(smp["width"]) * 0.5

            hint_s = fork_s + (sv / b_len) * (merge_s - fork_s)
            s_ref_m, pm, rm, _, hwm = project_onto_track_window(parent_id, pb, hint_s)
            lat_sep = float(np.dot(pb - pm, sign * rm))

            # Region 1: Completely inside parent's asphalt -> skip (zero overlapping polygons!)
            if lat_sep + hwb <= hwm + 0.06:
                ring_specs.append(None)
                continue

            # Edge gap between parent's outer edge and branch's inner edge
            inner_edge_dist = lat_sep - hwb
            edge_gap = inner_edge_dist - hwm

            # Region 2: Flare/split zone -> snap branch's inner edge FLUSH onto parent's outer edge
            # AND inherit parent's UV frame so road texture continues across the fork with ZERO seam!
            snap_l = None
            snap_r = None
            suppress_inner_skirt = False
            if edge_gap < 0.08:
                parent_outer_edge = pm + (sign * (hwm - 0.02)) * rm
                if side == "left":
                    snap_r = parent_outer_edge
                else:
                    snap_l = parent_outer_edge
                inner_curb = 0.0
                suppress_inner_skirt = True
                uv_blend = 0.0
            else:
                # Region 3: Fully separated -> smoothly ramp inner curb & UV frame from parent to branch over 3.2m
                inner_curb = max(0.0, min(1.0, (edge_gap - 0.12) / 1.8))
                uv_blend = max(0.0, min(1.0, (edge_gap - 0.08) / 3.2))

            uv_o = pm * (1.0 - uv_blend) + pb * uv_blend
            uv_r = rm * (1.0 - uv_blend) + rb * uv_blend
            uv_r /= max(float(np.linalg.norm(uv_r)), 1e-6)
            v_cont = (s_ref_m * (1.0 - uv_blend) + (fork_s + sv) * uv_blend) / 8.0

            cl = (1.0 if side == "left" else inner_curb) * float(br_curb_l[s_idx])
            cr = (inner_curb if side == "left" else 1.0) * float(br_curb_r[s_idx])
            ring_specs.append(
                {
                    "s": sv,
                    "v": v_cont,
                    "p": pb,
                    "r": rb,
                    "u": ub,
                    "hw": hwb,
                    "cl": cl,
                    "cr": cr,
                    "snap_l": snap_l,
                    "snap_r": snap_r,
                    "uv_o": uv_o,
                    "uv_r": uv_r,
                    "surf": smp["surface"],
                    "zone": smp["zone"],
                    "suppress_l_skirt": (side == "right" and suppress_inner_skirt) or (float(br_curb_l[s_idx]) < 0.05),
                    "suppress_r_skirt": (side == "left" and suppress_inner_skirt) or (float(br_curb_r[s_idx]) < 0.05),
                    "main_edge": pm + (sign * hwm) * rm,
                }
            )

        # Build connected rings across active external segments, partitioned cleanly per-zone for cross-zone branches!
        active_indices = [idx for idx, spec in enumerate(ring_specs) if spec is not None]
        if len(active_indices) < 2:
            continue

        seq_specs: list[dict[str, Any]] = []

        # Insert flush zero-width nose anchor right before first active ring on parent's outer edge
        first_i = active_indices[0]
        if first_i > 0:
            prev_smp = bs[first_i - 1]
            hint_s = fork_s + (float(prev_smp["s"]) / b_len) * (merge_s - fork_s)
            s_ref_a, pm, rm, um, hwm = project_onto_track_window(parent_id, np.array(prev_smp["pos"], dtype=np.float64), hint_s)
            me_pt = pm + (sign * hwm) * rm
            spec0 = ring_specs[first_i]
            assert spec0 is not None
            seq_specs.append(
                {
                    "s": float(prev_smp["s"]),
                    "v": s_ref_a / 8.0,
                    "p": me_pt,
                    "r": rm,
                    "u": um,
                    "hw": 0.0,
                    "cl": 0.0,
                    "cr": 0.0,
                    "snap_l": me_pt,
                    "snap_r": me_pt,
                    "uv_o": pm,
                    "uv_r": rm,
                    "surf": spec0["surf"],
                    "zone": spec0["zone"],
                    "suppress_l_skirt": True,
                    "suppress_r_skirt": True,
                }
            )

        for idx in active_indices:
            sp = ring_specs[idx]
            assert sp is not None
            seq_specs.append(sp)

        # Insert flush zero-width merge anchor right after last active ring on parent's outer edge
        last_i = active_indices[-1]
        if last_i < len(bs) - 1:
            next_smp = bs[last_i + 1]
            hint_s = fork_s + (float(next_smp["s"]) / b_len) * (merge_s - fork_s)
            s_ref_b, pm, rm, um, hwm = project_onto_track_window(parent_id, np.array(next_smp["pos"], dtype=np.float64), hint_s)
            me_pt = pm + (sign * hwm) * rm
            spec_l = ring_specs[last_i]
            assert spec_l is not None
            seq_specs.append(
                {
                    "s": float(next_smp["s"]),
                    "v": s_ref_b / 8.0,
                    "p": me_pt,
                    "r": rm,
                    "u": um,
                    "hw": 0.0,
                    "cl": 0.0,
                    "cr": 0.0,
                    "snap_l": me_pt,
                    "snap_r": me_pt,
                    "uv_o": pm,
                    "uv_r": rm,
                    "surf": spec_l["surf"],
                    "zone": spec_l["zone"],
                    "suppress_l_skirt": True,
                    "suppress_r_skirt": True,
                }
            )

        for k in range(len(seq_specs) - 1):
            sp0 = seq_specs[k]
            sp1 = seq_specs[k + 1]
            seg_zone = str(sp0["zone"])
            bm_z, uv_z, col_z = bms[seg_zone]
            is_nat_seg = seg_zone in NATURAL_TRAIL_ZONES
            r0, u0, hl0, hr0 = _make_road_profile_ring(
                bm_z, sp0["p"], sp0["r"], sp0["u"], -sp0["hw"], sp0["hw"],
                sp0["cl"], sp0["cr"], sp0["surf"],
                snap_left_pt=sp0["snap_l"], snap_right_pt=sp0["snap_r"],
                natural_trail=is_nat_seg, uv_origin_pt=sp0["uv_o"], uv_right_vec=sp0["uv_r"],
            )
            r1, u1, hl1, hr1 = _make_road_profile_ring(
                bm_z, sp1["p"], sp1["r"], sp1["u"], -sp1["hw"], sp1["hw"],
                sp1["cl"], sp1["cr"], sp1["surf"],
                snap_left_pt=sp1["snap_l"], snap_right_pt=sp1["snap_r"],
                natural_trail=is_nat_seg, uv_origin_pt=sp1["uv_o"], uv_right_vec=sp1["uv_r"],
            )
            _connect_road_rings(
                bm_z, uv_z, col_z,
                r0, u0, hl0, hr0,
                r1, u1, hl1, hr1,
                float(sp0["v"]), float(sp1["v"]),
                seg_zone, sp0["surf"],
                suppress_left_skirt=bool(sp0["suppress_l_skirt"] or sp1["suppress_l_skirt"]),
                suppress_right_skirt=bool(sp0["suppress_r_skirt"] or sp1["suppress_r_skirt"]),
            )

    road_objs: dict[str, bpy.types.Object] = {}
    for slug, _ in CANONICAL_ZONES:
        bm, _, _ = bms[slug]
        bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=0.002)
        bm.normal_update()
        obj_name = f"Road_{slug}"
        me = bpy.data.meshes.new(obj_name)
        bm.to_mesh(me)
        bm.free()
        _set_smooth(me, False)
        mat = _make_road_material(f"Mat_Road_{slug}", ZONE_ROAD_SRGB[slug])
        me.materials.append(mat)
        road_objs[obj_name] = _link_obj(bpy.data.objects.new(obj_name, me))

    return road_objs


# ---------------------------------------------------------------------------
# 3. Island_Bridges (Red-rock Arch, Cloudbridge Trestles, Neon Viaduct, Ramps)
# ---------------------------------------------------------------------------
def _add_prism_between(
    bm: bmesh.types.BMesh,
    col_lay: Any,
    p_bot: np.ndarray,
    p_top: np.ndarray,
    radius_bot: float,
    radius_top: float,
    sides: int,
    lin_col: tuple[float, float, float, float],
) -> None:
    axis = p_top - p_bot
    length = float(np.linalg.norm(axis))
    if length < 0.2:
        return
    u_ax = axis / length
    ref = np.array([1.0, 0.0, 0.0]) if abs(u_ax[0]) < 0.85 else np.array([0.0, 0.0, 1.0])
    b1 = np.cross(u_ax, ref)
    b1 /= np.linalg.norm(b1)
    b2 = np.cross(u_ax, b1)

    ring_b = []
    ring_t = []
    for k in range(sides):
        ang = 2.0 * math.pi * k / sides
        ca, sa = math.cos(ang), math.sin(ang)
        dir_v = ca * b1 + sa * b2
        pb = p_bot + radius_bot * dir_v
        pt = p_top + radius_top * dir_v
        ring_b.append(bm.verts.new(to_bl(float(pb[0]), float(pb[1]), float(pb[2]))))
        ring_t.append(bm.verts.new(to_bl(float(pt[0]), float(pt[1]), float(pt[2]))))

    for k in range(sides):
        kn = (k + 1) % sides
        try:
            f = bm.faces.new((ring_b[k], ring_b[kn], ring_t[kn], ring_t[k]))
            for lp in f.loops:
                lp[col_lay] = lin_col
        except ValueError:
            pass
    try:
        ft = bm.faces.new(tuple(ring_t))
        for lp in ft.loops:
            lp[col_lay] = lin_col
    except ValueError:
        pass


def _add_extruded_rail_run(
    bm: bmesh.types.BMesh,
    col_lay: Any,
    centers: list[np.ndarray],
    rights: list[np.ndarray],
    half_w: float,
    half_h: float,
    lin_col: tuple[float, float, float, float],
) -> None:
    """Sweep a continuous 4-sided rectangular rail beam along a sequence of 3D Three.js points."""
    if len(centers) < 2:
        return
    rings: list[list[bmesh.types.BMVert]] = []
    up_v = np.array([0.0, 1.0, 0.0], dtype=np.float64)
    for c, r in zip(centers, rights):
        pts = [
            c - half_w * r - half_h * up_v,
            c + half_w * r - half_h * up_v,
            c + half_w * r + half_h * up_v,
            c - half_w * r + half_h * up_v,
        ]
        rings.append([bm.verts.new(to_bl(float(q[0]), float(q[1]), float(q[2]))) for q in pts])

    for i in range(len(rings) - 1):
        a0, a1 = rings[i], rings[i + 1]
        for k in range(4):
            kn = (k + 1) % 4
            try:
                f = bm.faces.new((a0[k], a0[kn], a1[kn], a1[k]))
                for lp in f.loops:
                    lp[col_lay] = lin_col
            except ValueError:
                pass
    for end_ring, rev in ((rings[0], True), (rings[-1], False)):
        try:
            f_cap = bm.faces.new(tuple(reversed(end_ring)) if rev else tuple(end_ring))
            for lp in f_cap.loops:
                lp[col_lay] = lin_col
        except ValueError:
            pass


def build_island_bridges(data: dict[str, Any]) -> bpy.types.Object:
    """Build sculptural bridges with continuous railings/fascia, scenic roadside guardrails, arch, trestles & viaducts."""
    bm = bmesh.new()
    col_lay = bm.loops.layers.float_color.new("Col")

    main_samples = data["mainLoop"]["samples"]
    all_main_pos = np.array([s["pos"] for s in main_samples[:-1]], dtype=np.float64)
    all_main_s = np.array([s["s"] for s in main_samples[:-1]], dtype=np.float64)
    total_l = float(data["mainLoop"]["totalLength"])

    def pier_hits_lower_road(px: float, pz: float, my_s: float) -> bool:
        dx = all_main_pos[:, 0] - px
        dz = all_main_pos[:, 2] - pz
        d_xz = np.hypot(dx, dz)
        arc = np.abs(all_main_s - my_s)
        arc = np.minimum(arc, total_l - arc)
        return bool(np.any((arc > 60.0) & (d_xz < 13.5)))

    stone_col = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x9C958A))
    stone_cap_col = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0xC2B9A8))
    wood_col = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x9C724A))
    wood_rail_col = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0xB88A5E))
    redrock_col = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0xC96E42))
    redrock_rail_col = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0xDC8458))
    neon_pier_col = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x30344A))
    neon_trim_col = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x52A8BC))
    ramp_col = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0xF2B844))

    def bridge_palette(zone: str) -> tuple[
        tuple[float, float, float, float],
        tuple[float, float, float, float],
        float,
    ]:
        if zone == "desert":
            return redrock_col, redrock_rail_col, 0.92
        if zone == "neon":
            return neon_pier_col, neon_trim_col, 1.06
        if zone == "cloudbridge":
            # Warm rustic cedar timber canyon deck railings over monumental stone arches/piers!
            return wood_col, wood_rail_col, 1.04
        return wood_col, wood_rail_col, 1.02

    chasm_specs = cloudbridge_chasm_specs(data)
    chasms = [(c0, c1) for c0, c1, _ in chasm_specs]
    dawn_chasm = dawn_ice_chasm_spec(data)

    def in_cloudbridge_chasm(zone: str, sv: float) -> bool:
        if zone == "dawn" and dawn_chasm is not None:
            return dawn_chasm[0] <= sv <= dawn_chasm[1]
        return zone == "cloudbridge" and any(c0 <= sv <= c1 for c0, c1 in chasms)

    def build_bridge_railings_for_track(samples: list[dict[str, Any]], closed: bool) -> None:
        n = len(samples) - 1 if closed else len(samples)
        for side in (-1.0, 1.0):
            top_pts: list[np.ndarray] = []
            mid_pts: list[np.ndarray] = []
            fascia_pts: list[np.ndarray] = []
            run_rights: list[np.ndarray] = []
            run_zone = "beach"

            def flush_run() -> None:
                if len(top_pts) >= 2:
                    post_c, rail_c, _ = bridge_palette(run_zone)
                    _add_extruded_rail_run(bm, col_lay, top_pts, run_rights, 0.085, 0.065, rail_c)
                    _add_extruded_rail_run(bm, col_lay, mid_pts, run_rights, 0.055, 0.045, post_c)
                    _add_extruded_rail_run(bm, col_lay, fascia_pts, run_rights, 0.16, 0.34, post_c)
                top_pts.clear()
                mid_pts.clear()
                fascia_pts.clear()
                run_rights.clear()

            for i in range(n):
                smp = samples[i]
                if smp["surface"] != "bridge" or in_cloudbridge_chasm(smp["zone"], float(smp["s"])):
                    flush_run()
                    continue
                p = np.array(smp["pos"], dtype=np.float64)
                t = np.array(smp["tan"], dtype=np.float64)
                u = np.array(smp["up"], dtype=np.float64)
                r = np.cross(t, u)
                r /= max(float(np.linalg.norm(r)), 1e-6)
                hw = float(smp["width"]) * 0.5
                zone = smp["zone"]
                if top_pts and zone != run_zone:
                    flush_run()
                run_zone = zone
                post_c, rail_c, post_h = bridge_palette(zone)

                edge = p + side * (hw + 0.28) * r
                top_pts.append(edge + np.array([0.0, post_h - 0.04, 0.0]))
                mid_pts.append(edge + np.array([0.0, post_h * 0.48, 0.0]))
                fascia_pts.append(p + side * (hw + 0.30) * r + np.array([0.0, -0.22, 0.0]))
                run_rights.append(r)

                if i % 2 == 0:
                    pb = edge + np.array([0.0, -0.20, 0.0])
                    pt = edge + np.array([0.0, post_h + 0.04, 0.0])
                    _add_prism_between(bm, col_lay, pb, pt, 0.14, 0.11, 6, post_c)
                    # Sculpted post cap finial
                    _add_prism_between(
                        bm, col_lay,
                        pt + np.array([0.0, -0.02, 0.0]),
                        pt + np.array([0.0, 0.10, 0.0]),
                        0.16, 0.12, 6, rail_c,
                    )
            flush_run()

    # Build continuous bridge railings & deck fascia on main loop + every branch
    build_bridge_railings_for_track(main_samples, closed=True)
    for br in data["branches"]:
        build_bridge_railings_for_track(br["samples"], closed=False)

    # Build scenic roadside guardrails on cliff drop-offs & coastal overlooks (avoiding gates & ANY branch apron!)
    branch_sample_xz_list: list[tuple[float, float]] = []
    junction_pts: list[tuple[float, float]] = []
    for br in data["branches"]:
        if br["samples"]:
            s0, s1 = br["samples"][0]["pos"], br["samples"][-1]["pos"]
            junction_pts.append((float(s0[0]), float(s0[2])))
            junction_pts.append((float(s1[0]), float(s1[2])))
            for bsmp in br["samples"]:
                branch_sample_xz_list.append((float(bsmp["pos"][0]), float(bsmp["pos"][2])))
    branch_xz_arr = np.array(branch_sample_xz_list, dtype=np.float64) if branch_sample_xz_list else np.zeros((0, 2))
    gate_s_vals = [float(z["startS"]) for z in data["zones"]]

    def near_junction_or_gate(px: float, pz: float, sv: float, edge_x: float, edge_z: float) -> bool:
        for gx, gz in junction_pts:
            if math.hypot(px - gx, pz - gz) < 34.0:
                return True
        if len(branch_xz_arr) > 0:
            d_br = np.hypot(branch_xz_arr[:, 0] - edge_x, branch_xz_arr[:, 1] - edge_z)
            if float(np.min(d_br)) < 11.5:
                return True
        for gs in gate_s_vals:
            ds = abs(sv - gs)
            if min(ds, total_l - ds) < 10.0:
                return True
        return False

    scenic_rail_zones = {"creek", "canyon", "cloudbridge", "dawn", "lighthouse", "palm", "beach", "pine", "autumn"}
    n_main = len(main_samples) - 1
    for side in (-1.0, 1.0):
        g_top: list[np.ndarray] = []
        g_mid: list[np.ndarray] = []
        g_rights: list[np.ndarray] = []
        g_posts: list[tuple[np.ndarray, np.ndarray]] = []
        g_zone = "beach"

        def flush_guardrail() -> None:
            if len(g_top) >= 4:
                is_stone = g_zone in ("canyon", "cloudbridge", "lighthouse")
                pc = stone_col if is_stone else wood_col
                rc = stone_cap_col if is_stone else wood_rail_col
                _add_extruded_rail_run(bm, col_lay, g_top, g_rights, 0.068, 0.055, rc)
                _add_extruded_rail_run(bm, col_lay, g_mid, g_rights, 0.048, 0.038, pc)
                for pb, pt in g_posts:
                    _add_prism_between(bm, col_lay, pb, pt, 0.11, 0.09, 6, pc)
            g_top.clear()
            g_mid.clear()
            g_rights.clear()
            g_posts.clear()

        for i in range(n_main):
            smp = main_samples[i]
            surf = smp["surface"]
            zone = smp["zone"]
            if surf != "ground" or zone not in scenic_rail_zones:
                flush_guardrail()
                continue
            p = np.array(smp["pos"], dtype=np.float64)
            sv = float(smp["s"])
            t = np.array(smp["tan"], dtype=np.float64)
            u = np.array(smp["up"], dtype=np.float64)
            r = np.cross(t, u)
            r /= max(float(np.linalg.norm(r)), 1e-6)
            hw = float(smp["width"]) * 0.5
            edge = p + side * (hw + 0.44) * r
            if near_junction_or_gate(float(p[0]), float(p[2]), sv, float(edge[0]), float(edge[2])):
                flush_guardrail()
                continue
            probe = p + side * (hw + 7.0) * r
            side_ground_y = float(evaluate_island_heightfield(np.array([probe[0]]), np.array([probe[2]]))[0])
            drop_m = float(p[1]) - side_ground_y
            # Russian Far East snow road (`dawn`) keeps wide open snowbanks unless on a genuine cliff drop!
            need_guard = (drop_m > 3.6) if zone == "dawn" else (drop_m > 1.95 or (zone in ("creek", "canyon") and drop_m > 1.25))
            if not need_guard:
                flush_guardrail()
                continue
            if g_top and zone != g_zone:
                flush_guardrail()
            g_zone = zone
            g_top.append(edge + np.array([0.0, 0.78, 0.0]))
            g_mid.append(edge + np.array([0.0, 0.40, 0.0]))
            g_rights.append(r)
            if len(g_top) % 2 == 1:
                g_posts.append((edge + np.array([0.0, -0.35, 0.0]), edge + np.array([0.0, 0.86, 0.0])))
        flush_guardrail()

    # Scenic rustic wooden cliff-edge guardrails along the outer drop-off side of narrow single-track scenic forks!
    for br in data["branches"]:
        if br["id"] not in ("flower_sakura_cliffway", "creek_autumn_gorge", "canyon_skyledge"):
            continue
        br_samples = br["samples"]
        br_len = max(float(br["totalLength"]), 1.0)
        outer_sign = -1.0 if br["side"] == "left" else 1.0
        b_top: list[np.ndarray] = []
        b_mid: list[np.ndarray] = []
        b_rights: list[np.ndarray] = []
        b_posts: list[tuple[np.ndarray, np.ndarray]] = []

        def flush_branch_guard() -> None:
            if len(b_top) >= 4:
                _add_extruded_rail_run(bm, col_lay, b_top, b_rights, 0.068, 0.055, wood_rail_col)
                _add_extruded_rail_run(bm, col_lay, b_mid, b_rights, 0.048, 0.038, wood_col)
                for pb, pt in b_posts:
                    _add_prism_between(bm, col_lay, pb, pt, 0.11, 0.09, 6, wood_col)
            b_top.clear()
            b_mid.clear()
            b_rights.clear()
            b_posts.clear()

        for smp in br_samples:
            u_b = float(smp["s"]) / br_len
            if smp["surface"] != "ground" or not (0.16 <= u_b <= 0.84):
                flush_branch_guard()
                continue
            p = np.array(smp["pos"], dtype=np.float64)
            t = np.array(smp["tan"], dtype=np.float64)
            u = np.array(smp["up"], dtype=np.float64)
            r = np.cross(t, u)
            r /= max(float(np.linalg.norm(r)), 1e-6)
            hw = float(smp["width"]) * 0.5
            edge = p + outer_sign * (hw + 0.42) * r
            b_top.append(edge + np.array([0.0, 0.78, 0.0]))
            b_mid.append(edge + np.array([0.0, 0.40, 0.0]))
            b_rights.append(r)
            if len(b_top) % 2 == 1:
                b_posts.append((edge + np.array([0.0, -0.35, 0.0]), edge + np.array([0.0, 0.86, 0.0])))
        flush_branch_guard()

    # Architectural bridge piers (tapered columns + stepped base plinths + flared capitals + cross-bracing)
    for i in range(0, len(main_samples) - 1, 1):
        smp = main_samples[i]
        surf = smp["surface"]
        zone = smp["zone"]
        sv = float(smp["s"])
        pier_step = 4 if zone == "cloudbridge" else 7
        if surf != "bridge" or i % pier_step != 0 or in_cloudbridge_chasm(zone, sv):
            continue
        p = np.array(smp["pos"], dtype=np.float64)
        t = np.array(smp["tan"], dtype=np.float64)
        u = np.array(smp["up"], dtype=np.float64)
        r = np.cross(t, u)
        r /= max(float(np.linalg.norm(r)), 1e-6)
        hw = float(smp["width"]) * 0.5

        if zone == "desert":
            for side in (-1.0, 1.0):
                cand = p + side * (hw + 2.2) * r
                if pier_hits_lower_road(float(cand[0]), float(cand[2]), sv):
                    continue
                g_y = float(evaluate_island_heightfield(np.array([cand[0]]), np.array([cand[2]]))[0])
                p_bot = np.array([cand[0], min(g_y - 10.0, p[1] - 20.0), cand[2]])
                p_top = p + side * (hw * 0.85) * r + np.array([0.0, -0.55, 0.0])
                _add_prism_between(bm, col_lay, p_bot, p_top, 4.0, 2.1, 7, redrock_col)
        elif zone == "cloudbridge":
            if not pier_hits_lower_road(float(p[0]), float(p[2]), sv):
                pier_tops = []
                pier_mids = []
                for side in (-1.0, 1.0):
                    cand = p + side * (hw * 0.65) * r
                    if pier_hits_lower_road(float(cand[0]), float(cand[2]), sv):
                        continue
                    g_y = float(evaluate_island_heightfield(np.array([cand[0]]), np.array([cand[2]]))[0])
                    p_bot = np.array([cand[0], min(g_y - 14.0, p[1] - 34.0, -4.0), cand[2]])
                    p_top = cand + np.array([0.0, -0.58, 0.0])
                    # Main tapered octagonal viaduct column rooted cleanly deep into canyon floor
                    _add_prism_between(bm, col_lay, p_bot, p_top, 2.2, 1.12, 8, stone_col)
                    # Flared pier capital corbel supporting bridge deck
                    _add_prism_between(
                        bm, col_lay,
                        p_top + np.array([0.0, -2.6, 0.0]),
                        p_top + np.array([0.0, -0.15, 0.0]),
                        1.25, 1.95, 8, stone_cap_col,
                    )
                    # Architectural collar band 14m below deck (strictly beneath bridge, never above!)
                    collar_y = p_top[1] - 14.0
                    if collar_y > p_bot[1] + 6.0:
                        _add_prism_between(
                            bm, col_lay,
                            np.array([cand[0], collar_y - 1.1, cand[2]]),
                            np.array([cand[0], collar_y + 1.1, cand[2]]),
                            1.58, 1.48, 8, stone_cap_col,
                        )
                        pier_mids.append(np.array([cand[0], collar_y, cand[2]]))
                    pier_tops.append(p_top)
                if len(pier_tops) == 2:
                    # Sculpted horizontal cross-beam cap tying paired trestle piers
                    _add_prism_between(
                        bm, col_lay,
                        pier_tops[0] + np.array([0.0, -0.9, 0.0]),
                        pier_tops[1] + np.array([0.0, -0.9, 0.0]),
                        0.82, 0.82, 6, stone_cap_col,
                    )
                if len(pier_mids) == 2:
                    # Mid-height architectural tie-beam strut on tall viaduct bents
                    _add_prism_between(bm, col_lay, pier_mids[0], pier_mids[1], 0.65, 0.65, 6, stone_col)
        elif zone == "neon":
            pier_tops = []
            for side in (-1.0, 1.0):
                cand = p + side * (hw * 0.62) * r
                p_bot = np.array([cand[0], -10.0, cand[2]])
                p_top = cand + np.array([0.0, -0.58, 0.0])
                _add_prism_between(bm, col_lay, p_bot, p_top, 1.25, 0.96, 8, neon_pier_col)
                # Sleek cyberpunk pier collar at water/deck interface
                _add_prism_between(
                    bm, col_lay,
                    p_top + np.array([0.0, -1.8, 0.0]),
                    p_top + np.array([0.0, -0.2, 0.0]),
                    1.05, 1.48, 8, neon_trim_col,
                )
                pier_tops.append(p_top)
            if len(pier_tops) == 2:
                _add_prism_between(
                    bm, col_lay,
                    pier_tops[0] + np.array([0.0, -0.75, 0.0]),
                    pier_tops[1] + np.array([0.0, -0.75, 0.0]),
                    0.62, 0.62, 6, neon_pier_col,
                )
        elif zone == "beach":
            pier_tops = []
            for side in (-1.0, 1.0):
                cand = p + side * (hw * 0.72) * r
                p_bot = np.array([cand[0], -4.5, cand[2]])
                p_top = cand + np.array([0.0, -0.48, 0.0])
                _add_prism_between(bm, col_lay, p_bot, p_top, 0.72, 0.56, 6, wood_col)
                # Timber piling base collar
                _add_prism_between(
                    bm, col_lay,
                    np.array([cand[0], -1.2, cand[2]]),
                    np.array([cand[0], 0.65, cand[2]]),
                    0.96, 0.82, 6, stone_col,
                )
                pier_tops.append(p_top)
            if len(pier_tops) == 2:
                _add_prism_between(
                    bm, col_lay,
                    pier_tops[0] + np.array([0.0, -0.45, 0.0]),
                    pier_tops[1] + np.array([0.0, -0.45, 0.0]),
                    0.40, 0.40, 6, wood_rail_col,
                )

    # Dramatic Broken-Bridge Architecture:
    # - `'arch'` (Narrow Canyon #1): sweeping twin stone masonry arch ribs curving down into cliff walls on BOTH broken halves
    # - `'viaduct'` (Grand Creek Gorge): guaranteed twin abutment viaduct piers + cantilevered broken girder stubs
    for c0, c1, c_style in chasm_specs:
        for lip_s, dir_sign in ((c0 - 0.5, 1.0), (c1 + 0.5, -1.0)):
            lip_smp = min(main_samples[:-1], key=lambda s: abs(float(s["s"]) - lip_s))
            lp = np.array(lip_smp["pos"], dtype=np.float64)
            lt = np.array(lip_smp["tan"], dtype=np.float64)
            lt /= max(float(np.linalg.norm(lt)), 1e-6)
            lu = np.array(lip_smp["up"], dtype=np.float64)
            lr = np.cross(lt, lu)
            lr /= max(float(np.linalg.norm(lr)), 1e-6)
            lhw = float(lip_smp["width"]) * 0.5
            # Transverse heavy timber abutment ledger beam under cantilevered broken deck lip
            _add_prism_between(
                bm, col_lay,
                lp - (lhw + 0.55) * lr + np.array([0.0, -0.62, 0.0]),
                lp + (lhw + 0.55) * lr + np.array([0.0, -0.62, 0.0]),
                0.76, 0.76, 6, wood_col,
            )
            # 4 staggered broken wooden plank stringers jutting dramatically out over the deep gorge!
            for idx_g, lat_f in enumerate((-0.78, -0.28, 0.26, 0.76)):
                stub_len = 2.8 + (idx_g % 2) * 1.65
                drop_y = -0.32 - (idx_g % 3) * 0.22
                g0 = lp + (lat_f * lhw) * lr + np.array([0.0, -0.44, 0.0])
                g1 = g0 + dir_sign * stub_len * lt + np.array([0.0, drop_y, 0.0])
                _add_prism_between(bm, col_lay, g0, g1, 0.36, 0.18, 6, wood_rail_col)
            # Heavy diagonal cantilevered timber knee-braces anchored cleanly into real pier/arch support!
            for side in (-1.0, 1.0):
                if c_style == "viaduct":
                    brace_top = lp + side * (lhw * 0.72) * lr + dir_sign * 0.9 * lt + np.array([0.0, -0.62, 0.0])
                    brace_bot = lp + side * (lhw * 0.68) * lr - dir_sign * 2.8 * lt + np.array([0.0, -6.2, 0.0])
                else:
                    brace_top = lp + side * (lhw * 0.76) * lr + dir_sign * 1.1 * lt + np.array([0.0, -0.62, 0.0])
                    brace_bot = lp + side * (lhw * 0.74) * lr - dir_sign * 5.0 * lt + np.array([0.0, -5.4, 0.0])
                _add_prism_between(bm, col_lay, brace_bot, brace_top, 0.46, 0.38, 6, wood_col)
                post_b = lp + side * (lhw + 0.30) * lr + np.array([0.0, -0.6, 0.0])
                post_t = lp + side * (lhw + 0.30) * lr + np.array([0.0, 1.24, 0.0])
                _add_prism_between(bm, col_lay, post_b, post_t, 0.26, 0.20, 6, wood_rail_col)

            if c_style == "arch":
                # Sculpted Twin Broken Stone Arch Ribs springing smoothly back & down into the canyon cliff walls!
                back_dir = -dir_sign
                for side in (-1.0, 1.0):
                    rib_pts: list[np.ndarray] = []
                    for step_a in range(8):
                        u_a = step_a / 7.0
                        along_m = u_a * 24.0
                        drop_m = 0.85 + 21.0 * (u_a ** 1.85)
                        rib_pt = (
                            lp
                            + side * (lhw * 0.72) * lr
                            + back_dir * along_m * lt
                            + np.array([0.0, -drop_m, 0.0])
                        )
                        rib_pts.append(rib_pt)
                    for seg_a in range(len(rib_pts) - 1):
                        r_rad = 0.62 + 0.42 * (seg_a / 6.0)
                        _add_prism_between(
                            bm, col_lay,
                            rib_pts[seg_a], rib_pts[seg_a + 1],
                            r_rad, r_rad * 1.08, 6, stone_col,
                        )
                    # Vertical stone spandrel columns tying the arch rib up into the bridge deck!
                    for step_s in (2, 4, 6):
                        rp = rib_pts[step_s]
                        top_p = np.array([rp[0], lp[1] - 0.55, rp[2]])
                        _add_prism_between(bm, col_lay, rp, top_p, 0.46, 0.42, 6, stone_cap_col)
                    # Deep rock-anchored springing footing block
                    foot_top = rib_pts[-1] + np.array([0.0, 1.8, 0.0])
                    foot_bot = rib_pts[-1] + np.array([0.0, -14.0, 0.0])
                    _add_prism_between(bm, col_lay, foot_bot, foot_top, 2.2, 1.45, 7, stone_col)
            else:
                # Guaranteed solid twin viaduct abutment piers right behind BOTH broken viaduct lips!
                abut_s = lip_s - dir_sign * 2.8
                abut_smp = min(main_samples[:-1], key=lambda s: abs(float(s["s"]) - abut_s))
                ap = np.array(abut_smp["pos"], dtype=np.float64)
                at = np.array(abut_smp["tan"], dtype=np.float64)
                at /= max(float(np.linalg.norm(at)), 1e-6)
                au = np.array(abut_smp["up"], dtype=np.float64)
                ar = np.cross(at, au)
                ar /= max(float(np.linalg.norm(ar)), 1e-6)
                ahw = float(abut_smp["width"]) * 0.5
                abut_tops = []
                for side in (-1.0, 1.0):
                    cand = ap + side * (ahw * 0.68) * ar
                    if pier_hits_lower_road(float(cand[0]), float(cand[2]), float(abut_smp["s"])):
                        continue
                    g_y = float(evaluate_island_heightfield(np.array([cand[0]]), np.array([cand[2]]))[0])
                    p_bot = np.array([cand[0], min(g_y - 14.0, ap[1] - 36.0, -4.0), cand[2]])
                    p_top = cand + np.array([0.0, -0.58, 0.0])
                    _add_prism_between(bm, col_lay, p_bot, p_top, 2.35, 1.25, 8, stone_col)
                    _add_prism_between(
                        bm, col_lay,
                        p_top + np.array([0.0, -2.8, 0.0]),
                        p_top + np.array([0.0, -0.15, 0.0]),
                        1.35, 2.1, 8, stone_cap_col,
                    )
                    abut_tops.append(p_top)
                if len(abut_tops) == 2:
                    _add_prism_between(
                        bm, col_lay,
                        abut_tops[0] + np.array([0.0, -0.95, 0.0]),
                        abut_tops[1] + np.array([0.0, -0.95, 0.0]),
                        0.92, 0.92, 6, stone_cap_col,
                    )

    # Heavy Timber Canyon Portal Frames flanking every Cloudbridge cliff tunnel mouth (matching alpine concept!)
    n_ms = len(main_samples) - 1
    for i in range(n_ms):
        cur_s = main_samples[i]
        prv_s = main_samples[(i - 1) % n_ms]
        nxt_s = main_samples[(i + 1) % n_ms]
        if cur_s["zone"] != "cloudbridge" or cur_s["surface"] != "tunnel":
            continue
        is_mouth = (prv_s["surface"] != "tunnel") or (nxt_s["surface"] != "tunnel")
        if not is_mouth:
            continue
        mp = np.array(cur_s["pos"], dtype=np.float64)
        mt = np.array(cur_s["tan"], dtype=np.float64)
        mt /= max(float(np.linalg.norm(mt)), 1e-6)
        mu = np.array(cur_s["up"], dtype=np.float64)
        mr = np.cross(mt, mu)
        mr /= max(float(np.linalg.norm(mr)), 1e-6)
        mhw = float(cur_s["width"]) * 0.5 + 1.05
        # Polygonal heavy timber portal arch (>= 10.2m center clearance!) + sturdy posts + diagonal corner knee-braces
        p_bl = mp - (mhw + 0.65) * mr + np.array([0.0, -1.6, 0.0])
        p_tl = mp - (mhw + 0.45) * mr + np.array([0.0, 7.6, 0.0])
        p_ml = mp - (mhw * 0.52) * mr + np.array([0.0, 10.4, 0.0])
        p_mr = mp + (mhw * 0.52) * mr + np.array([0.0, 10.4, 0.0])
        p_tr = mp + (mhw + 0.45) * mr + np.array([0.0, 7.6, 0.0])
        p_br = mp + (mhw + 0.65) * mr + np.array([0.0, -1.6, 0.0])
        frame_pts = (p_bl, p_tl, p_ml, p_mr, p_tr, p_br)
        for k_f in range(len(frame_pts) - 1):
            _add_prism_between(bm, col_lay, frame_pts[k_f], frame_pts[k_f + 1], 0.56, 0.52, 6, wood_col)
        # Diagonal timber corner knee-braces reinforcing the portal arch
        _add_prism_between(bm, col_lay, mp - (mhw + 0.52) * mr + np.array([0.0, 5.2, 0.0]), p_ml, 0.34, 0.32, 6, wood_rail_col)
        _add_prism_between(bm, col_lay, mp + (mhw + 0.52) * mr + np.array([0.0, 5.2, 0.0]), p_mr, 0.34, 0.32, 6, wood_rail_col)

    # Dawn Alpine Snow-Cliff Wooden Ski-Jump Ramp, Landing Apron & Faceted Glacial-Blue Ice Crevasse Cliffs!
    if dawn_chasm is not None:
        dc0, dc1 = dawn_chasm
        ice_deep = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x4CAAD6))
        ice_mid = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x76D6F0))
        ice_bright = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0xB4F0FF))
        snow_top_c = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0xEFF5FD))
        for is_takeoff, lip_s, dir_sign in ((True, dc0 - 0.5, 1.0), (False, dc1 + 0.5, -1.0)):
            lip_smp = min(main_samples[:-1], key=lambda s: abs(float(s["s"]) - lip_s))
            lp = np.array(lip_smp["pos"], dtype=np.float64)
            lt = np.array(lip_smp["tan"], dtype=np.float64)
            lt /= max(float(np.linalg.norm(lt)), 1e-6)
            lu = np.array(lip_smp["up"], dtype=np.float64)
            lr = np.cross(lt, lu)
            lr /= max(float(np.linalg.norm(lr)), 1e-6)
            lhw = float(lip_smp["width"]) * 0.5

            # Rustic wooden ski-jump trestle apron flush with drivable deck (keeps 0.35..4.5m lane clearance 100% clear!)
            # with proud timber launch side-cheeks, cross-trestles & overhanging plank tips jutting over the ice crevasse!
            ramp_len = 8.4 if is_takeoff else 6.6
            back_p = lp - dir_sign * ramp_len * lt
            front_p = lp + dir_sign * 1.45 * lt + np.array([0.0, 0.04, 0.0])
            # 5 heavy wooden ramp deck stringers tucked right underneath the launch deck
            for lat_f in (-0.84, -0.42, 0.0, 0.42, 0.84):
                _add_prism_between(
                    bm, col_lay,
                    back_p + (lat_f * lhw) * lr + np.array([0.0, -0.48, 0.0]),
                    front_p + (lat_f * lhw) * lr + np.array([0.0, -0.36, 0.0]),
                    0.32, 0.28, 6, wood_col,
                )
            # Transverse overhanging rustic wooden plank lip right at the crevasse edge (flush <= +0.08m)
            for k_p in range(4):
                u_p = k_p / 3.0
                pc = lp + dir_sign * (u_p * 1.35) * lt
                _add_prism_between(
                    bm, col_lay,
                    pc - (lhw + 0.22) * lr + np.array([0.0, -0.22, 0.0]),
                    pc + (lhw + 0.22) * lr + np.array([0.0, -0.22, 0.0]),
                    0.24, 0.24, 6, wood_rail_col if k_p == 3 else wood_col,
                )
            # Sloping timber ski-jump side-cheek rails, sturdy vertical trestle legs & diagonal ice-cliff braces!
            for side in (-1.0, 1.0):
                cheek_back = back_p + side * (lhw + 0.36) * lr + np.array([0.0, 0.10, 0.0])
                cheek_front = front_p + side * (lhw + 0.36) * lr + np.array([0.0, 1.05 if is_takeoff else 0.72, 0.0])
                _add_prism_between(bm, col_lay, cheek_back, cheek_front, 0.24, 0.22, 6, wood_rail_col)
                leg_top = front_p + side * (lhw + 0.32) * lr + np.array([0.0, 0.95 if is_takeoff else 0.65, 0.0])
                leg_bot = lp + side * (lhw + 0.32) * lr + np.array([0.0, -5.2, 0.0])
                _add_prism_between(bm, col_lay, leg_bot, leg_top, 0.34, 0.26, 6, wood_col)
                brace_b = lp + side * (lhw * 0.72) * lr - dir_sign * 4.4 * lt + np.array([0.0, -5.6, 0.0])
                brace_t = front_p + side * (lhw * 0.78) * lr + np.array([0.0, -0.38, 0.0])
                _add_prism_between(bm, col_lay, brace_b, brace_t, 0.28, 0.24, 6, wood_col)

            # Faceted glistening glacial-blue ice cliff wall dropping dramatically beneath both crevasse rims!
            for idx_ic, lat_m in enumerate((-11.0, -6.6, -2.2, 2.2, 6.6, 11.0)):
                ic_h = 16.5 + (idx_ic % 3) * 3.5
                ic_col = (ice_deep, ice_mid, ice_bright)[idx_ic % 3]
                ic_top = lp + lat_m * lr + dir_sign * 0.3 * lt + np.array([0.0, -0.65, 0.0])
                ic_bot = lp + lat_m * lr - dir_sign * 1.6 * lt + np.array([0.0, -ic_h, 0.0])
                _add_prism_between(bm, col_lay, ic_bot, ic_top, 3.3, 2.4, 6, ic_col)

    # Monolithic Continuous Sculpted Red-Rock Natural Arch framing Overpass #1 (Desert)
    desert_ov = next(ov for ov in data["overpasses"] if ov["id"] == "desert_redrock_arch")
    ov_idx = min(range(len(main_samples)), key=lambda k: abs(main_samples[k]["s"] - desert_ov["upperS"]))
    smp_ov = main_samples[ov_idx]
    p_ov = np.array(smp_ov["pos"], dtype=np.float64)
    t_ov = np.array(smp_ov["tan"], dtype=np.float64)
    u_ov = np.array(smp_ov["up"], dtype=np.float64)
    r_ov = np.cross(t_ov, u_ov)
    r_ov /= np.linalg.norm(r_ov)
    arch_hw = float(smp_ov["width"]) * 0.55 + 1.2
    arch_rings: list[list[bmesh.types.BMVert]] = []
    for step_k in range(-6, 7):
        frac = step_k / 6.0
        along = frac * 28.0
        top_y = -0.65 - 14.5 * (frac * frac) * (1.0 - 0.15 * abs(frac))
        thick = 2.6 + 2.4 * (frac * frac)
        bot_y = top_y - thick
        flare = arch_hw + 2.2 * (frac * frac)
        ring_pts = [
            p_ov + along * t_ov - flare * r_ov + np.array([0.0, bot_y, 0.0]),
            p_ov + along * t_ov - arch_hw * r_ov + np.array([0.0, top_y, 0.0]),
            p_ov + along * t_ov + arch_hw * r_ov + np.array([0.0, top_y, 0.0]),
            p_ov + along * t_ov + flare * r_ov + np.array([0.0, bot_y, 0.0]),
        ]
        arch_rings.append([bm.verts.new(to_bl(float(q[0]), float(q[1]), float(q[2]))) for q in ring_pts])
    for ri in range(len(arch_rings) - 1):
        a0, a1 = arch_rings[ri], arch_rings[ri + 1]
        for k in range(4):
            kn = (k + 1) % 4
            try:
                f = bm.faces.new((a0[k], a0[kn], a1[kn], a1[k]))
                for lp in f.loops:
                    lp[col_lay] = redrock_col
            except ValueError:
                pass

    # Cantilever timber braces & cliff trestle piers under narrow scenic cliffside branch bridges
    for br_name in ("flower_sakura_cliffway", "creek_autumn_gorge", "canyon_skyledge"):
        scenic_br = next((b for b in data["branches"] if b["id"] == br_name), None)
        if scenic_br is None:
            continue
        out_sign = -1.0 if scenic_br["side"] == "left" else 1.0
        for i, smp in enumerate(scenic_br["samples"]):
            if smp["surface"] != "bridge" or i % 5 != 0:
                continue
            p = np.array(smp["pos"], dtype=np.float64)
            t = np.array(smp["tan"], dtype=np.float64)
            u = np.array(smp["up"], dtype=np.float64)
            r = np.cross(t, u)
            r /= max(float(np.linalg.norm(r)), 1e-6)
            p_top = p + out_sign * float(smp["width"]) * 0.38 * r + np.array([0.0, -0.55, 0.0])
            p_bot = p - out_sign * 9.5 * r + np.array([0.0, -10.5, 0.0])
            _add_prism_between(bm, col_lay, p_bot, p_top, 0.85, 0.65, 6, wood_col)
            # Paired timber trestle legs anchored down into coastal/canyon bedrock
            for side in (-1.0, 1.0):
                cand = p + side * float(smp["width"]) * 0.36 * r
                g_y = float(evaluate_island_heightfield(np.array([cand[0]]), np.array([cand[2]]))[0])
                leg_bot = np.array([cand[0], min(g_y - 6.0, p[1] - 16.0), cand[2]])
                leg_top = cand + np.array([0.0, -0.52, 0.0])
                _add_prism_between(bm, col_lay, leg_bot, leg_top, 0.82, 0.56, 6, wood_col)

    # Stylized side marker pylons at glide ramps
    for gf in data["glideFeatures"]:
        if gf["kind"] != "ramp":
            continue
        p = np.array(gf["pos"], dtype=np.float64)
        if gf["branchId"] == "main":
            idx = min(range(len(main_samples)), key=lambda k: abs(main_samples[k]["s"] - gf["s"]))
            smp = main_samples[idx]
        else:
            br = next(b for b in data["branches"] if b["id"] == gf["branchId"])
            idx = min(range(len(br["samples"])), key=lambda k: abs(br["samples"][k]["s"] - gf["s"]))
            smp = br["samples"][idx]
        t = np.array(smp["tan"], dtype=np.float64)
        u = np.array(smp["up"], dtype=np.float64)
        r = np.cross(t, u)
        r /= np.linalg.norm(r)
        hw = float(smp["width"]) * 0.5
        for side in (-1.0, 1.0):
            pb = p + side * (hw + 0.55) * r + np.array([0.0, -0.2, 0.0])
            pt = pb + np.array([0.0, 2.4, 0.0]) + 0.5 * t
            _add_prism_between(bm, col_lay, pb, pt, 0.34, 0.14, 5, ramp_col)

    bm.normal_update()
    me = bpy.data.meshes.new("Island_Bridges")
    bm.to_mesh(me)
    bm.free()
    _set_smooth(me, False)

    mat = _make_vertex_color_material("Mat_Island_Bridges", roughness=0.88, metallic=0.02)
    me.materials.append(mat)
    return _link_obj(bpy.data.objects.new("Island_Bridges", me))


# ---------------------------------------------------------------------------
# 4. Island_Cave (Full-Occlusion Crystal Cave Vault >= 11.8m clearance + Floor)
# ---------------------------------------------------------------------------
def build_island_cave(data: dict[str, Any]) -> bpy.types.Object:
    """Build true enclosed inward-normal tunnel vaults for EVERY contiguous `tunnel` run:
    - `cave`: sculpted dark obsidian-amethyst crystal cavern with hanging ceiling stalactites & glowing wall veins
    - `cloudbridge`: rugged mid-mountain granite cliff tunnel carved straight through the narrow canyon spur
    """
    bm = bmesh.new()
    col_lay = bm.loops.layers.float_color.new("Col")

    # Partition `surface == "tunnel"` samples into contiguous runs (supports Cave + Cloudbridge cliff tunnel!)
    main_s = data["mainLoop"]["samples"][:-1]
    tunnel_runs: list[list[dict[str, Any]]] = []
    cur_run: list[dict[str, Any]] = []
    for smp in main_s:
        if smp["surface"] == "tunnel":
            cur_run.append(smp)
        else:
            if len(cur_run) >= 3:
                tunnel_runs.append(cur_run)
            cur_run = []
    if len(cur_run) >= 3:
        tunnel_runs.append(cur_run)

    if not tunnel_runs:
        raise ValueError("Insufficient tunnel samples for Island_Cave")

    n_arc = 14
    angles = np.linspace(0.0, math.pi, n_arc + 1)

    # Crystal cavern palette (cool faceted slate-indigo rock + luminous ice-cyan & amethyst crystal bouquets!)
    cave_inner_c = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x28324E))
    cave_rib_c = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x364366))
    cave_outer_c = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x474E64))
    cave_floor_c = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x142238))
    cave_islet_c = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x2F3B58))
    cave_stal_c = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x33405E))

    # Concept-art crystal palette: crisp ice-cyan & soft amethyst-lavender bouquets (zero messy rainbow clutter!)
    cyan_crystals = (
        _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x4EE6FF)),
        _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x88F6FF)),
        _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x2ECDF0)),
    )
    amethyst_crystals = (
        _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0xC278FF)),
        _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0xDFA2FF)),
        _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0xA462F2)),
    )

    # Rustic wooden plank bridge timber, rope railings & warm golden glowing lanterns!
    wood_post_c = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x634530))
    wood_dark_c = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x4B3424))
    rope_hemp_c = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0xB4976C))
    lantern_warm_c = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0xFFD26A))
    lantern_amber_c = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0xFFA83E))

    # Subterranean glowing turquoise-cyan / amethyst-tinted crystal river & waterfall palette
    cave_river_deep = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x1C7DA8))
    cave_river_cyan = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x42D8EE))
    cave_river_vio = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x7B68DC))
    cave_fall_foam = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0xB8F6FF))

    # Mid-mountain alpine cliff tunnel palette (granite crest blending naturally down into mossy alpine slopes!)
    cliff_inner_c = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x5E5B57))
    cliff_rib_c = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x78736D))
    cliff_outer_c = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x7A8084))
    cliff_slope_c = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x617362))
    cliff_moss_c = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x4E7246))
    cliff_floor_c = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x474544))

    # Lower non-cloudbridge road XZ lookup so flared cliff-tunnel mountain skirts NEVER encroach on Creek road below!
    lower_road_pts: list[list[float]] = []
    for s_m in main_s:
        if s_m["zone"] != "cloudbridge":
            lower_road_pts.append([float(s_m["pos"][0]), float(s_m["pos"][2])])
    for br in data["branches"]:
        for s_b in br["samples"]:
            if s_b["zone"] != "cloudbridge":
                lower_road_pts.append([float(s_b["pos"][0]), float(s_b["pos"][2])])
    lower_road_xz = np.array(lower_road_pts, dtype=np.float64) if lower_road_pts else np.zeros((0, 2), dtype=np.float64)

    def _safe_mountain_flare(base_p: np.ndarray, dir_xz: np.ndarray, desired: float, min_clear: float = 14.5) -> float:
        if desired <= 0.5 or len(lower_road_xz) == 0:
            return desired
        for scale_f in (1.0, 0.78, 0.58, 0.40, 0.24, 0.12):
            cand_f = desired * scale_f
            cx = float(base_p[0] + dir_xz[0] * cand_f)
            cz = float(base_p[2] + dir_xz[2] * cand_f)
            d2 = (lower_road_xz[:, 0] - cx) ** 2 + (lower_road_xz[:, 1] - cz) ** 2
            if float(np.min(d2)) >= min_clear * min_clear:
                return cand_f
        return 0.0

    def _add_crystal_prism(
        p_bot: np.ndarray,
        p_top: np.ndarray,
        r_bot: float,
        r_top: float,
        sides: int,
        lin_col: tuple[float, float, float, float],
        mat_index: int = 1,
    ) -> None:
        axis = p_top - p_bot
        length = float(np.linalg.norm(axis))
        if length < 0.14:
            return
        u_ax = axis / length
        ref = np.array([1.0, 0.0, 0.0]) if abs(u_ax[0]) < 0.85 else np.array([0.0, 0.0, 1.0])
        b1 = np.cross(u_ax, ref)
        b1 /= np.linalg.norm(b1)
        b2 = np.cross(u_ax, b1)

        # True faceted quartz geometry: hexagonal shaft + sharp 6-sided pyramidal termination!
        is_crystal = mat_index == 1
        q_sides = 6 if is_crystal else sides
        p_shoulder = p_bot + axis * (0.72 if is_crystal else 0.88)
        r_sh = max(r_bot * 0.88, r_top * 1.45) if is_crystal else r_top

        col_root = (lin_col[0] * 0.56, lin_col[1] * 0.58, lin_col[2] * 0.72, 1.0) if is_crystal else lin_col
        col_tip = (
            min(1.0, lin_col[0] * 0.76 + 0.30),
            min(1.0, lin_col[1] * 0.76 + 0.30),
            min(1.0, lin_col[2] * 0.78 + 0.32),
            1.0,
        ) if is_crystal else lin_col

        rb_v, rs_v = [], []
        for k in range(q_sides):
            ang = 2.0 * math.pi * k / q_sides
            dv = math.cos(ang) * b1 + math.sin(ang) * b2
            pb = p_bot + r_bot * dv
            ps = p_shoulder + r_sh * dv
            rb_v.append(bm.verts.new(to_bl(float(pb[0]), float(pb[1]), float(pb[2]))))
            rs_v.append(bm.verts.new(to_bl(float(ps[0]), float(ps[1]), float(ps[2]))))
        v_apex = bm.verts.new(to_bl(float(p_top[0]), float(p_top[1]), float(p_top[2])))

        for k in range(q_sides):
            kn = (k + 1) % q_sides
            f_shift = 1.0 + (0.14 if (k % 2 == 0) else -0.09) if is_crystal else 1.0
            c_r = (min(1.0, col_root[0] * f_shift), min(1.0, col_root[1] * f_shift), min(1.0, col_root[2] * f_shift), 1.0)
            c_m = (min(1.0, lin_col[0] * f_shift), min(1.0, lin_col[1] * f_shift), min(1.0, lin_col[2] * f_shift), 1.0)
            try:
                f = bm.faces.new((rb_v[k], rb_v[kn], rs_v[kn], rs_v[k]))
                f.material_index = mat_index
                f.loops[0][col_lay] = c_r
                f.loops[1][col_lay] = c_r
                f.loops[2][col_lay] = c_m
                f.loops[3][col_lay] = c_m
            except ValueError:
                pass
            try:
                ft = bm.faces.new((rs_v[k], rs_v[kn], v_apex))
                ft.material_index = mat_index
                ft.loops[0][col_lay] = c_m
                ft.loops[1][col_lay] = c_m
                ft.loops[2][col_lay] = col_tip
            except ValueError:
                pass

    def _add_crystal_bouquet(
        center: np.ndarray,
        r_vec: np.ndarray,
        t_vec: np.ndarray,
        scale: float,
        palette: tuple[tuple[float, float, float, float], ...],
        seed: int,
    ) -> None:
        """Sculpt an organic radiating crystal bouquet (1 tall spire + 5 angled companion shards) perched on a rocky islet."""
        # Dark faceted rocky pedestal emerging out of the river beneath the crystal cluster
        ped_bot = center + np.array([0.0, -2.6, 0.0])
        ped_top = center + np.array([0.0, 0.55 * scale, 0.0])
        _add_crystal_prism(ped_bot, ped_top, 2.35 * scale, 1.55 * scale, 7, cave_islet_c, mat_index=0)

        # Central tall faceted spire
        main_h = 3.8 * scale
        main_tilt = 0.25 * math.sin(seed * 1.7) * r_vec + 0.18 * math.cos(seed * 2.1) * t_vec
        _add_crystal_prism(
            center + np.array([0.0, -0.25, 0.0]),
            center + np.array([0.0, main_h, 0.0]) + main_tilt,
            0.68 * scale,
            0.06 * scale,
            6,
            palette[0],
            mat_index=1,
        )
        # 5 fanning companion crystal shards radiating outward like real quartz geodes
        for k in range(5):
            az = (k * 1.2566) + (seed % 7) * 0.45
            tilt_r = 0.46 + (k % 2) * 0.22
            dir_v = (
                math.cos(az) * tilt_r * r_vec
                + math.sin(az) * tilt_r * t_vec
                + np.array([0.0, 0.86, 0.0])
            )
            dir_v /= max(float(np.linalg.norm(dir_v)), 1e-6)
            sh_h = (1.9 + (k % 3) * 0.65) * scale
            sh_base = center + 0.42 * scale * (math.cos(az) * r_vec + math.sin(az) * t_vec) + np.array([0.0, -0.15, 0.0])
            _add_crystal_prism(
                sh_base,
                sh_base + dir_v * sh_h,
                (0.38 + (k % 2) * 0.10) * scale,
                0.04 * scale,
                6,
                palette[(k + 1) % len(palette)],
                mat_index=1,
            )

    for run_idx, run_samples in enumerate(tunnel_runs):
        run_zone = run_samples[len(run_samples) // 2]["zone"]
        is_crystal_cave = run_zone == "cave"
        col_in_base = cave_inner_c if is_crystal_cave else cliff_inner_c
        col_in_rib = cave_rib_c if is_crystal_cave else cliff_rib_c
        col_outer = cave_outer_c if is_crystal_cave else cliff_outer_c
        col_floor = cave_floor_c if is_crystal_cave else cliff_floor_c

        inner_rings: list[list[bmesh.types.BMVert]] = []
        outer_rings: list[list[bmesh.types.BMVert]] = []
        river_rings: list[tuple[list[bmesh.types.BMVert], int]] = []

        for i, smp in enumerate(run_samples):
            p = np.array(smp["pos"], dtype=np.float64)
            t = np.array(smp["tan"], dtype=np.float64)
            u = np.array(smp["up"], dtype=np.float64)
            r = np.cross(t, u)
            r /= max(float(np.linalg.norm(r)), 1e-6)
            road_hw = float(smp["width"]) * 0.5
            # Wide dramatic cavern for Crystal Cave so glowing subterranean river flanks BOTH sides of the wooden bridge!
            hw = road_hw + (15.0 if is_crystal_cave else 2.8)
            crown_h = 17.5 if is_crystal_cave else 10.2

            is_end = i == 0 or i == len(run_samples) - 1
            # Pinch Crystal Cave entrance/exit gently down toward portal width so portal transitions into mountainside cleanly
            end_pinch = 1.0
            if is_crystal_cave:
                d_end = min(i, len(run_samples) - 1 - i)
                if d_end < 4:
                    end_pinch = 0.42 + 0.58 * (d_end / 4.0)
            rib = 0.0 if is_end else (1.35 if is_crystal_cave else 0.72) * math.sin(i * 1.15 + run_idx)
            w_in = (road_hw + 3.2) + (hw - (road_hw + 3.2)) * end_pinch + rib * 0.65
            h_in = (11.2 + (crown_h - 11.2) * end_pinch) + rib * 0.55
            # Grounded rock mantle: broad 7.6m rock mantle for cliff tunnels fusing into flanking mountain ridges!
            mantle = 4.6 if is_crystal_cave else 7.6
            w_out = w_in + mantle
            h_out = h_in + mantle

            i_ring = []
            o_ring = []
            # Precompute safe outward alpine talus skirt flare for BOTH flanks of cliff tunnels (zero sheer grey towers!)
            flank_flare: dict[float, float] = {-1.0: 0.0, 1.0: 0.0}
            if not is_crystal_cave:
                for side_s in (-1.0, 1.0):
                    p_ref_f = p + (side_s * w_out) * r
                    g_y_f = float(evaluate_island_heightfield(np.array([p_ref_f[0]]), np.array([p_ref_f[2]]))[0])
                    drop_h = max(10.5, float(p[1]) - g_y_f + 4.5)
                    desired_f = min(max(8.5, drop_h * 0.62), 26.0)
                    flank_flare[side_s] = _safe_mountain_flare(p_ref_f, side_s * r, desired_f)

            for ak, ang in enumerate(angles):
                ca, sa = math.cos(ang), math.sin(ang)
                rock_bump = 0.0 if (is_end or sa < 0.12) else (
                    (0.95 if is_crystal_cave else 0.58) * math.sin(i * 1.7 + ak * 2.1)
                    + (0.55 if is_crystal_cave else 0.34) * math.cos(i * 2.9 - ak * 1.5)
                )
                rw_in = w_in + rock_bump
                rh_in = h_in + rock_bump * 0.75
                dy_in = (-4.2 if is_crystal_cave else -1.8) if sa < 0.05 else rh_in * sa
                pin = p + (ca * rw_in) * r + dy_in * u
                side_s = 1.0 if ca >= 0.0 else -1.0
                if is_crystal_cave:
                    pout_xz = p + (ca * w_out) * r
                    dy_out = -12.5 if sa < 0.05 else (h_out * sa + 0.65 * math.sin(i * 0.9 + ak * 1.3))
                else:
                    # Natural broad-shouldered alpine mountain cross-section flaring gracefully down to valley terrain!
                    f_max = flank_flare[side_s]
                    if sa < 0.05:
                        lat_out = w_out + f_max
                        pout_xz = p + (side_s * lat_out) * r
                        g_y = float(evaluate_island_heightfield(np.array([pout_xz[0]]), np.array([pout_xz[2]]))[0])
                        dy_out = min(g_y - p[1] - 5.5, -10.5)
                    else:
                        shoulder_t = max(0.0, 1.0 - sa / 0.56) ** 1.35
                        crag_out = 1.15 * math.sin(i * 1.1 + ak * 1.7)
                        lat_out = w_out + f_max * 0.62 * shoulder_t + crag_out
                        pout_xz = p + (ca * lat_out) * r
                        # Slightly lower broad sloped shoulders (organic mountain ridge rather than tall cylindrical chimney)
                        dy_out = (h_out * (0.94 + 0.08 * math.sin(i * 0.65)) * sa) + 0.65 * math.sin(i * 0.9 + ak * 1.3)
                pout = pout_xz + dy_out * u
                i_ring.append(bm.verts.new(to_bl(float(pin[0]), float(pin[1]), float(pin[2]))))
                o_ring.append(bm.verts.new(to_bl(float(pout[0]), float(pout[1]), float(pout[2]))))
            inner_rings.append(i_ring)
            outer_rings.append(o_ring)

            # Subterranean glowing crystal river spanning the entire Crystal Cave floor under & beside the wooden bridge!
            if is_crystal_cave:
                riv_hw = max(road_hw + 3.0, w_in + 1.4)
                riv_lats = (-riv_hw, -(road_hw + 3.5), 0.0, (road_hw + 3.5), riv_hw)
                r_verts = [
                    bm.verts.new(
                        to_bl(
                            float((p + lat * r + np.array([0.0, -2.35, 0.0]))[0]),
                            float((p + lat * r + np.array([0.0, -2.35, 0.0]))[1]),
                            float((p + lat * r + np.array([0.0, -2.35, 0.0]))[2]),
                        )
                    )
                    for lat in riv_lats
                ]
                river_rings.append((r_verts, i))

        for i in range(len(run_samples) - 1):
            ir0, ir1 = inner_rings[i], inner_rings[i + 1]
            or0, or1 = outer_rings[i], outer_rings[i + 1]
            col_in = col_in_rib if (i % 2 == 0) else col_in_base
            for k in range(n_arc):
                # CRITICAL: Winding `(ir0[k], ir0[k+1], ir1[k+1], ir1[k])` makes inner vault normals face INWARD toward the rider!
                try:
                    fi = bm.faces.new((ir0[k], ir0[k + 1], ir1[k + 1], ir1[k]))
                    fi.material_index = 0
                    for lp in fi.loops:
                        lp[col_lay] = col_in
                except ValueError:
                    pass
                try:
                    fo = bm.faces.new((or0[k], or1[k], or1[k + 1], or0[k + 1]))
                    fo.material_index = 0
                    if is_crystal_cave:
                        for lp in fo.loops:
                            lp[col_lay] = col_outer
                    else:
                        # Smooth altitude color blend: granite ridge crest -> mossy alpine green mountain base!
                        is_foot_l = k == 0
                        is_foot_r = k == n_arc - 1
                        is_mid = k in (1, 2, n_arc - 2, n_arc - 3)
                        if is_foot_l:
                            fo.loops[0][col_lay] = cliff_moss_c
                            fo.loops[1][col_lay] = cliff_moss_c
                            fo.loops[2][col_lay] = cliff_slope_c
                            fo.loops[3][col_lay] = cliff_slope_c
                        elif is_foot_r:
                            fo.loops[0][col_lay] = cliff_slope_c
                            fo.loops[1][col_lay] = cliff_slope_c
                            fo.loops[2][col_lay] = cliff_moss_c
                            fo.loops[3][col_lay] = cliff_moss_c
                        elif is_mid:
                            for lp in fo.loops:
                                lp[col_lay] = cliff_slope_c
                        else:
                            for lp in fo.loops:
                                lp[col_lay] = col_outer
                except ValueError:
                    pass
            # Deep sealed sub-river rock bed beneath cavern floor
            try:
                ff = bm.faces.new((ir0[0], ir0[-1], ir1[-1], ir1[0]))
                ff.material_index = 0
                for lp in ff.loops:
                    lp[col_lay] = col_floor
            except ValueError:
                pass

        # Connect luminous subterranean river surface faces inside Crystal Cave!
        if is_crystal_cave and len(river_rings) >= 2:
            for ri in range(len(river_rings) - 1):
                rv0, s_i0 = river_rings[ri]
                rv1, _ = river_rings[ri + 1]
                # Alternate subtle cyan & violet crystal reflections along the subterranean riverbanks
                bank_l = cave_river_cyan if (s_i0 % 4 < 2) else cave_river_vio
                bank_r = cave_river_vio if (s_i0 % 4 < 2) else cave_river_cyan
                strip_cols = (bank_l, cave_river_cyan, cave_river_deep, cave_river_cyan, bank_r)
                for k in range(4):
                    try:
                        fr = bm.faces.new((rv0[k], rv1[k], rv1[k + 1], rv0[k + 1]))
                        fr.material_index = 2
                        fr.loops[0][col_lay] = strip_cols[k]
                        fr.loops[1][col_lay] = strip_cols[k]
                        fr.loops[2][col_lay] = strip_cols[k + 1]
                        fr.loops[3][col_lay] = strip_cols[k + 1]
                    except ValueError:
                        pass

        # Portal arch face caps + deep-grounded rocky cliff wing-buttresses at entrance & exit
        for end_i, is_exit in ((0, False), (-1, True)):
            ir = inner_rings[end_i]
            orr = outer_rings[end_i]
            for k in range(n_arc):
                verts = (ir[k], orr[k], orr[k + 1], ir[k + 1]) if not is_exit else (ir[k], ir[k + 1], orr[k + 1], orr[k])
                try:
                    fc = bm.faces.new(verts)
                    fc.material_index = 0
                    for lp in fc.loops:
                        lp[col_lay] = col_in_rib
                except ValueError:
                    pass

            end_smp = run_samples[end_i]
            ep = np.array(end_smp["pos"], dtype=np.float64)
            et = np.array(end_smp["tan"], dtype=np.float64)
            et /= max(float(np.linalg.norm(et)), 1e-6)
            eu = np.array(end_smp["up"], dtype=np.float64)
            er = np.cross(et, eu)
            er /= max(float(np.linalg.norm(er)), 1e-6)
            out_dir = et if is_exit else -et
            ehw = float(end_smp["width"]) * 0.5 + (5.2 if is_crystal_cave else 2.8)
            for side in (-1.0, 1.0):
                p_ref = ep + side * (ehw + 3.8) * er
                g_y_end = float(evaluate_island_heightfield(np.array([p_ref[0]]), np.array([p_ref[2]]))[0])
                root_y = min(g_y_end - ep[1] - 5.0, -14.0)
                if is_crystal_cave:
                    p_b1 = p_ref - 1.2 * out_dir + np.array([0.0, root_y, 0.0])
                    p_t1 = ep + side * (ehw + 2.4) * er + 1.8 * out_dir + np.array([0.0, 9.5, 0.0])
                    _add_crystal_prism(p_b1, p_t1, 5.4, 3.0, 7, col_outer, mat_index=0)
                    p_b2 = ep + side * (ehw + 9.2) * er - 2.5 * out_dir + np.array([0.0, root_y - 2.0, 0.0])
                    p_t2 = ep + side * (ehw + 7.2) * er + 2.8 * out_dir + np.array([0.0, 5.6, 0.0])
                    _add_crystal_prism(p_b2, p_t2, 6.8, 3.6, 7, col_outer, mat_index=0)
                else:
                    # Naturally sloping mountain talus shoulder flaring outward into the steep mountainside
                    # (clamped safely away from lower Creek road & moss-tinted to merge with alpine hills!)
                    f_wing = _safe_mountain_flare(ep + side * (ehw + 3.0) * er, side * er, 14.5)
                    p_b1 = ep + side * (ehw + 3.0 + f_wing) * er - 4.0 * out_dir + np.array([0.0, root_y - 4.0, 0.0])
                    p_t1 = ep + side * (ehw + 2.8) * er + 0.8 * out_dir + np.array([0.0, 8.6, 0.0])
                    _add_crystal_prism(p_b1, p_t1, 10.2, 3.2, 7, cliff_slope_c, mat_index=0)

            # Natural flared rock ledge tapering back into the mountainside beneath Cloudbridge cliff-tunnel mouth
            if not is_crystal_cave:
                g_y_mid = float(evaluate_island_heightfield(np.array([ep[0]]), np.array([ep[2]]))[0])
                ab_root = min(g_y_mid - ep[1] - 6.0, -20.0)
                for lat_frac in (-0.55, 0.0, 0.55):
                    # Slopes naturally backward & outward into the mountain slope (not a vertical tube!)
                    ab_base = ep + (lat_frac * (ehw + 9.0)) * er - 11.0 * out_dir + np.array([0.0, ab_root, 0.0])
                    ab_head = ep + (lat_frac * (ehw + 1.6)) * er - 1.2 * out_dir + np.array([0.0, -0.85, 0.0])
                    _add_crystal_prism(ab_base, ab_head, 8.2, 3.2, 7, cliff_slope_c, mat_index=0)

        # Concept-Art Crystal Cave Interior:
        # 1) Rustic wooden trestle bridge piers, railing posts, sagging hemp ropes & warm golden hanging lanterns!
        # 2) Natural faceted slate stone stalactites & sweeping cathedral stone pillars (ZERO ceiling crystals!)
        # 3) Radiating ice-cyan & amethyst crystal bouquets on rocky river islets + cascading cave waterfalls!
        if is_crystal_cave:
            n_run = len(run_samples)
            prev_post_top: dict[float, np.ndarray] = {}

            for i in range(1, n_run - 1):
                smp = run_samples[i]
                p = np.array(smp["pos"], dtype=np.float64)
                t = np.array(smp["tan"], dtype=np.float64)
                t /= max(float(np.linalg.norm(t)), 1e-6)
                u = np.array(smp["up"], dtype=np.float64)
                r = np.cross(t, u)
                r /= max(float(np.linalg.norm(r)), 1e-6)
                road_hw = float(smp["width"]) * 0.5
                d_end = min(i, n_run - 1 - i)
                end_pinch = 0.42 + 0.58 * (d_end / 4.0) if d_end < 4 else 1.0
                w_in = (road_hw + 3.2) + (11.8) * end_pinch

                # A. Wooden trestle piers, bridge railing posts & sagging catenary hemp ropes every 2nd sample
                if i % 2 == 0:
                    for side in (-1.0, 1.0):
                        edge_p = p + side * (road_hw + 0.34) * r
                        # Sturdy wooden trestle pier descending from deck into the glowing subterranean river
                        _add_crystal_prism(
                            edge_p + np.array([0.0, -3.6, 0.0]),
                            edge_p + np.array([0.0, -0.18, 0.0]),
                            0.24, 0.21, 6, wood_dark_c, mat_index=3,
                        )
                        # Diagonal timber brace under deck
                        brace_b = edge_p + np.array([0.0, -1.9, 0.0])
                        brace_t = p + side * (road_hw - 1.1) * r + np.array([0.0, -0.30, 0.0])
                        _add_crystal_prism(brace_b, brace_t, 0.11, 0.11, 5, wood_dark_c, mat_index=3)

                        # Round wooden railing post rising along bridge edge
                        post_bot = edge_p + np.array([0.0, -0.25, 0.0])
                        post_top = edge_p + np.array([0.0, 1.08, 0.0])
                        _add_crystal_prism(post_bot, post_top, 0.16, 0.14, 6, wood_post_c, mat_index=3)

                        # Sagging catenary hemp rope railing connecting consecutive wooden posts!
                        rope_anchor = edge_p + np.array([0.0, 0.88, 0.0])
                        if side in prev_post_top:
                            p_prev = prev_post_top[side]
                            seg_n = 4
                            for ks in range(seg_n):
                                a0 = ks / seg_n
                                a1 = (ks + 1) / seg_n
                                sag0 = -0.18 * 4.0 * a0 * (1.0 - a0)
                                sag1 = -0.18 * 4.0 * a1 * (1.0 - a1)
                                q0 = p_prev * (1.0 - a0) + rope_anchor * a0 + np.array([0.0, sag0, 0.0])
                                q1 = p_prev * (1.0 - a1) + rope_anchor * a1 + np.array([0.0, sag1, 0.0])
                                _add_crystal_prism(q0, q1, 0.055, 0.055, 5, rope_hemp_c, mat_index=3)
                        prev_post_top[side] = rope_anchor

                    # Cross timber girder spanning underneath the bridge between left & right piers
                    _add_crystal_prism(
                        p - (road_hw + 0.35) * r + np.array([0.0, -0.45, 0.0]),
                        p + (road_hw + 0.35) * r + np.array([0.0, -0.45, 0.0]),
                        0.18, 0.18, 6, wood_dark_c, mat_index=3,
                    )

                # B. Curved wooden lantern brackets + warm glowing golden lanterns flanking the wooden bridge!
                if i >= 2 and i <= n_run - 3 and i % 4 == 0:
                    for side in (-1.0, 1.0):
                        # Stagger left/right gently so lantern pools rhythmically lead the eye down the curving bridge
                        if (i // 4) % 2 == 0 and side < 0:
                            continue
                        if (i // 4) % 2 == 1 and side > 0:
                            continue
                        post_base = p + side * (road_hw + 0.56) * r + np.array([0.0, -0.25, 0.0])
                        post_head = p + side * (road_hw + 0.56) * r + np.array([0.0, 3.65, 0.0])
                        arm_tip = p + side * (road_hw + 0.08) * r + np.array([0.0, 3.55, 0.0])
                        # Tall timber lamp post + horizontal cantilever bracket + angled knee brace
                        _add_crystal_prism(post_base, post_head, 0.14, 0.11, 6, wood_post_c, mat_index=3)
                        _add_crystal_prism(post_head + np.array([0.0, -0.10, 0.0]), arm_tip, 0.09, 0.08, 5, wood_post_c, mat_index=3)
                        _add_crystal_prism(
                            post_head + np.array([0.0, -0.68, 0.0]),
                            arm_tip + side * 0.20 * r + np.array([0.0, -0.04, 0.0]),
                            0.07, 0.07, 5, wood_dark_c, mat_index=3,
                        )
                        # Hanging warm golden lantern globe + dark bronze roof cap
                        l_top = arm_tip + np.array([0.0, -0.18, 0.0])
                        l_bot = arm_tip + np.array([0.0, -0.72, 0.0])
                        _add_crystal_prism(l_top + np.array([0.0, 0.14, 0.0]), l_top + np.array([0.0, -0.02, 0.0]), 0.12, 0.28, 6, wood_dark_c, mat_index=3)
                        _add_crystal_prism(l_bot, l_top, 0.19, 0.22, 6, lantern_warm_c, mat_index=4)
                        _add_crystal_prism(l_bot + np.array([0.0, -0.08, 0.0]), l_bot + np.array([0.0, 0.04, 0.0]), 0.14, 0.20, 6, lantern_amber_c, mat_index=4)

                # Skip interior cathedral details right inside the pinched portal throat
                if d_end < 3:
                    continue

                # C. Natural faceted stone ceiling stalactites (ONLY natural slate stone — ZERO ceiling crystals!)
                #    Anchored deeply into the curved vault roof so zero stalactites ever detach!
                if i % 2 == 1:
                    for j_off, (off_lat, drop_l) in enumerate((
                        (-7.5, 4.4),
                        (-3.4, 3.8),
                        (0.6, 3.5),
                        (4.2, 4.1),
                        (8.0, 4.5),
                    )):
                        if (i + j_off) % 2 != 0:
                            continue
                        arch_h = (17.5 + 1.4) * math.sqrt(max(0.28, 1.0 - (off_lat / max(w_in, 1.0)) ** 2))
                        roof_p = p + off_lat * r + np.array([0.0, arch_h + 2.4, 0.0])
                        tip_p = roof_p + np.array([0.0, -(drop_l + 2.4), 0.0])
                        _add_crystal_prism(roof_p, tip_p, 0.92, 0.08, 6, cave_stal_c, mat_index=0)

                # D. Towering irregular cathedral stone pillars arching from cavern ceiling down into the river!
                if i % 6 == 3:
                    for side in (-1.0, 1.0):
                        pil_b = p + side * (w_in - 2.6) * r + np.array([0.0, -3.6, 0.0])
                        pil_t = p + side * (w_in - 4.4) * r + np.array([0.0, 15.8, 0.0])
                        _add_crystal_prism(pil_b, pil_t, 2.25, 1.55, 7, cave_rib_c, mat_index=0)

                # E. Radiating Ice-Cyan & Amethyst Crystal Bouquets sprouting on rocky river islets!
                if i % 3 == 0:
                    for side in (-1.0, 1.0):
                        is_cyan = ((i // 3) + (0 if side > 0 else 1)) % 2 == 0
                        pal = cyan_crystals if is_cyan else amethyst_crystals
                        lat_dist = road_hw + 5.8 + ((i * 7 + (1 if side > 0 else 3)) % 5) * 1.45
                        lat_dist = min(lat_dist, w_in - 3.2)
                        islet_c = p + side * lat_dist * r + np.array([0.0, -1.65, 0.0])
                        scale_b = 0.92 + ((i + (1 if side > 0 else 0)) % 3) * 0.24
                        _add_crystal_bouquet(islet_c, r, t, scale_b, pal, i * 11 + int(side + 2))

                # F. Cascading Cave Waterfalls pouring out of rocky side ledges into the subterranean crystal river
                #    + a dramatic glowing crystal cluster perched on the rocky alcove right above!
                if i % 7 == 4:
                    wf_side = 1.0 if ((i // 7) % 2 == 0) else -1.0
                    ledge_lat = min(road_hw + 11.2, w_in - 2.4)
                    pool_lat = ledge_lat - 3.0
                    wf_w = 2.6
                    wf_top_c = p + wf_side * ledge_lat * r + np.array([0.0, 2.4, 0.0])
                    wf_bot_c = p + wf_side * pool_lat * r + np.array([0.0, -2.35, 0.0])
                    # Dark rocky waterfall sill beneath the lip
                    _add_crystal_prism(
                        wf_top_c + np.array([0.0, -4.8, 0.0]) + wf_side * 1.4 * r,
                        wf_top_c + np.array([0.0, 0.3, 0.0]) + wf_side * 0.8 * r,
                        3.8, 2.8, 7, cave_islet_c, mat_index=0,
                    )
                    # Curved foamy cyan waterfall curtain (4 vertical strips)
                    prev_wf_row: list[bmesh.types.BMVert] | None = None
                    for ws in range(5):
                        u_w = ws / 4.0
                        cur_c = wf_top_c * (1.0 - u_w) + wf_bot_c * u_w + wf_side * (-0.85 * math.sin(u_w * math.pi)) * r
                        row_v = [
                            bm.verts.new(to_bl(float(q[0]), float(q[1]), float(q[2])))
                            for q in (cur_c - wf_w * t, cur_c, cur_c + wf_w * t)
                        ]
                        if prev_wf_row is not None:
                            c_wf = cave_fall_foam if ws in (1, 4) else cave_river_cyan
                            for wk in range(2):
                                try:
                                    fwf = bm.faces.new((prev_wf_row[wk], prev_wf_row[wk + 1], row_v[wk + 1], row_v[wk]))
                                    fwf.material_index = 2
                                    for lp in fwf.loops:
                                        lp[col_lay] = c_wf
                                except ValueError:
                                    pass
                        prev_wf_row = row_v
                    # Hero crystal bouquet glowing dramatically above the waterfall ledge!
                    hero_pal = amethyst_crystals if ((i // 7) % 2 == 0) else cyan_crystals
                    _add_crystal_bouquet(
                        wf_top_c + wf_side * 1.2 * r + np.array([0.0, 0.6, 0.0]),
                        r, t, 1.38, hero_pal, i * 19,
                    )
        else:
            # Heavy Timber Canyon Tunnel Support Frames & Wall X-Braces inside Cloudbridge Cliff Tunnels!
            # (Matches rugged wooden alpine cliff tunnel aesthetic with >= 9.4m overhead clearance!)
            n_run = len(run_samples)
            prev_post_pair: dict[float, tuple[np.ndarray, np.ndarray]] = {}
            for i in range(0, n_run, 2):
                smp = run_samples[i]
                p = np.array(smp["pos"], dtype=np.float64)
                t = np.array(smp["tan"], dtype=np.float64)
                t /= max(float(np.linalg.norm(t)), 1e-6)
                u = np.array(smp["up"], dtype=np.float64)
                r = np.cross(t, u)
                r /= max(float(np.linalg.norm(r)), 1e-6)
                road_hw = float(smp["width"]) * 0.5
                f_hw = road_hw + 1.45
                p_bl = p - f_hw * r + np.array([0.0, -0.4, 0.0])
                p_tl = p - (f_hw - 0.15) * r + np.array([0.0, 6.8, 0.0])
                p_ml = p - (f_hw * 0.52) * r + np.array([0.0, 9.4, 0.0])
                p_mr = p + (f_hw * 0.52) * r + np.array([0.0, 9.4, 0.0])
                p_tr = p + (f_hw - 0.15) * r + np.array([0.0, 6.8, 0.0])
                p_br = p + f_hw * r + np.array([0.0, -0.4, 0.0])
                # Vertical posts + polygonal angled overhead timber arch beams
                for a_pt, b_pt in ((p_bl, p_tl), (p_tl, p_ml), (p_ml, p_mr), (p_mr, p_tr), (p_tr, p_br)):
                    _add_crystal_prism(a_pt, b_pt, 0.34, 0.32, 6, wood_post_c, mat_index=3)
                # Diagonal timber wall X-braces connecting consecutive timber bents along both canyon rock walls!
                for side, cur_b, cur_t in ((-1.0, p_bl, p_tl), (1.0, p_br, p_tr)):
                    prev_pair = prev_post_pair.get(side)
                    if prev_pair is not None:
                        pb_prev, pt_prev = prev_pair
                        # Top longitudinal stringer + X-brace diagonals tucked flush against rock wall
                        _add_crystal_prism(pt_prev, cur_t, 0.22, 0.22, 5, wood_dark_c, mat_index=3)
                        _add_crystal_prism(
                            pb_prev + np.array([0.0, 1.0, 0.0]),
                            cur_t + np.array([0.0, -1.2, 0.0]),
                            0.16, 0.16, 5, wood_dark_c, mat_index=3,
                        )
                        _add_crystal_prism(
                            pt_prev + np.array([0.0, -1.2, 0.0]),
                            cur_b + np.array([0.0, 1.0, 0.0]),
                            0.16, 0.16, 5, wood_dark_c, mat_index=3,
                        )
                    prev_post_pair[side] = (cur_b, cur_t)

    # Sculpted Underground River Karst Cave Arch (`地下河涌出岩洞`) at the head of `creek_valley_river`!
    river_ww = next((w for w in data["waterways"] if w["id"] == "creek_valley_river"), None)
    if river_ww and len(river_ww["points"]) >= 2:
        p_head = np.array(river_ww["points"][0][:3], dtype=np.float64)
        p_next = np.array(river_ww["points"][1][:3], dtype=np.float64)
        flow_t = p_next - p_head
        flow_t[1] = 0.0
        flow_t /= max(float(np.linalg.norm(flow_t)), 1e-6)
        flow_r = np.cross(flow_t, np.array([0.0, 1.0, 0.0]))
        flow_r /= max(float(np.linalg.norm(flow_r)), 1e-6)
        karst_dark = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x16242C))
        karst_rock = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x526458))
        karst_moss = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x63825C))
        spring_glow = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x4EE6E2))

        # Deep shadowed rocky karst cave vault extending 22m back into the granite mountainside
        k_in_rings: list[list[bmesh.types.BMVert]] = []
        k_out_rings: list[list[bmesh.types.BMVert]] = []
        k_steps = 5
        for ki in range(k_steps):
            along_d = -22.0 + (ki / (k_steps - 1)) * 28.0  # -22m inside cliff -> +6m overhanging mouth
            taper = 1.0 - 0.22 * (1.0 - ki / (k_steps - 1))
            kw_in = 13.5 * taper
            kh_in = 12.2 * taper
            kw_out = kw_in + 8.5
            kh_out = kh_in + 8.5
            kp = p_head + along_d * flow_t
            ir_k, or_k = [], []
            for ak, ang in enumerate(angles):
                ca, sa = math.cos(ang), math.sin(ang)
                crag = 0.85 * math.sin(ki * 1.9 + ak * 1.7)
                dy_i = -4.5 if sa < 0.06 else kh_in * sa + crag * 0.5
                dy_o = -8.5 if sa < 0.06 else kh_out * sa + crag
                pin = kp + (ca * (kw_in + crag * 0.6)) * flow_r + np.array([0.0, dy_i, 0.0])
                pout = kp + (ca * kw_out) * flow_r + np.array([0.0, dy_o, 0.0])
                ir_k.append(bm.verts.new(to_bl(float(pin[0]), float(pin[1]), float(pin[2]))))
                or_k.append(bm.verts.new(to_bl(float(pout[0]), float(pout[1]), float(pout[2]))))
            k_in_rings.append(ir_k)
            k_out_rings.append(or_k)

        for ki in range(k_steps - 1):
            for k in range(n_arc):
                try:
                    fi = bm.faces.new((k_in_rings[ki][k], k_in_rings[ki][k + 1], k_in_rings[ki + 1][k + 1], k_in_rings[ki + 1][k]))
                    fi.material_index = 0
                    for lp in fi.loops:
                        lp[col_lay] = karst_dark
                except ValueError:
                    pass
                try:
                    fo = bm.faces.new((k_out_rings[ki][k], k_out_rings[ki + 1][k], k_out_rings[ki + 1][k + 1], k_out_rings[ki][k + 1]))
                    fo.material_index = 0
                    for lp in fo.loops:
                        lp[col_lay] = karst_moss if k in (5, 6, 7, 8) else karst_rock
                except ValueError:
                    pass
        # Dark recessed back wall sealing the subterranean grotto interior + front rocky brow face
        try:
            f_back = bm.faces.new(tuple(k_in_rings[0]))
            f_back.material_index = 0
            for lp in f_back.loops:
                lp[col_lay] = karst_dark
        except ValueError:
            pass
        for k in range(n_arc):
            try:
                f_mouth = bm.faces.new((k_in_rings[-1][k], k_in_rings[-1][k + 1], k_out_rings[-1][k + 1], k_out_rings[-1][k]))
                f_mouth.material_index = 0
                for lp in f_mouth.loops:
                    lp[col_lay] = karst_rock
            except ValueError:
                pass
        # Twin flanking rocky karst piers + subtle luminous aqua mineral stalactites framing the underground spring!
        for side in (-1.0, 1.0):
            pb = p_head + side * 16.5 * flow_r + 3.0 * flow_t + np.array([0.0, -9.0, 0.0])
            pt = p_head + side * 14.5 * flow_r + 4.5 * flow_t + np.array([0.0, 11.5, 0.0])
            _add_crystal_prism(pb, pt, 6.2, 3.8, 7, karst_rock, mat_index=0)
            s_top = p_head + side * 6.5 * flow_r + 4.0 * flow_t + np.array([0.0, 10.6, 0.0])
            s_tip = s_top + np.array([0.0, -2.6, 0.0])
            _add_crystal_prism(s_top, s_tip, 0.65, 0.08, 6, spring_glow, mat_index=1)

    bm.normal_update()
    me = bpy.data.meshes.new("Island_Cave")
    bm.to_mesh(me)
    bm.free()
    _set_smooth(me, False)

    # 5 dedicated materials on Island_Cave:
    # 0: Faceted slate-indigo rock vault/stalactites/pillars
    # 1: Translucent luminous ice-cyan & amethyst crystal bouquets
    # 2: Glowing subterranean turquoise/violet crystal river & waterfalls
    # 3: Rustic dark timber bridge trestles, railing posts & hemp ropes
    # 4: Warm golden glowing bridge lanterns
    mat_rock = _make_vertex_color_material("Mat_Island_Cave_Rock", roughness=0.88, metallic=0.04, emission_strength=0.0)
    mat_crystal = _make_vertex_color_material("Mat_Island_Cave_Crystal", roughness=0.22, metallic=0.10, emission_strength=0.82)
    mat_river = _make_vertex_color_material("Mat_Island_Cave_River", roughness=0.14, metallic=0.16, emission_strength=0.45, alpha=0.94)
    mat_wood = _make_vertex_color_material("Mat_Island_Cave_Wood", roughness=0.86, metallic=0.02, emission_strength=0.0)
    mat_lantern = _make_vertex_color_material("Mat_Island_Cave_Lantern", roughness=0.26, metallic=0.04, emission_strength=1.55)
    me.materials.append(mat_rock)
    me.materials.append(mat_crystal)
    me.materials.append(mat_river)
    me.materials.append(mat_wood)
    me.materials.append(mat_lantern)
    return _link_obj(bpy.data.objects.new("Island_Cave", me))


# ---------------------------------------------------------------------------
# 5. Island_Water (Ocean + Dawn Glacial Lake + Waterfall + Creek Valley River)
# ---------------------------------------------------------------------------
def build_island_water(data: dict[str, Any]) -> bpy.types.Object:
    """Build turquoise stylized ocean, summit glacial lake, waterfall ribbons, and creek river."""
    bm = bmesh.new()
    col_lay = bm.loops.layers.float_color.new("Col")

    ocean_inner = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x4CB4C8))
    ocean_outer = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x23648A))
    lake_deep = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x1E789C))
    lake_col = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x42ACC2))
    lake_edge = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x88D4DE))
    river_mid = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0x329EB0))
    river_foam = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0xA6E0E8))
    wf_col = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0xD2F0F8))

    radii = [0.0, 420.0, 820.0, 1280.0, 1880.0, 3000.0]
    n_seg = 72
    center_v = bm.verts.new(to_bl(0.0, 0.0, 0.0))
    rings_o: list[list[bmesh.types.BMVert]] = []
    for rad in radii[1:]:
        ring = []
        for k in range(n_seg):
            ang = 2.0 * math.pi * k / n_seg
            ring.append(bm.verts.new(to_bl(rad * math.cos(ang), 0.0, rad * math.sin(ang))))
        rings_o.append(ring)

    for k in range(n_seg):
        kn = (k + 1) % n_seg
        f = bm.faces.new((center_v, rings_o[0][kn], rings_o[0][k]))
        for lp in f.loops:
            lp[col_lay] = ocean_inner
    for r_idx in range(len(rings_o) - 1):
        ra, rb = rings_o[r_idx], rings_o[r_idx + 1]
        c_in = ocean_inner if r_idx == 0 else (
            tuple(ocean_inner[c] * 0.5 + ocean_outer[c] * 0.5 for c in range(4)) if r_idx == 1 else ocean_outer
        )
        c_out = ocean_outer
        for k in range(n_seg):
            kn = (k + 1) % n_seg
            f = bm.faces.new((ra[k], ra[kn], rb[kn], rb[k]))
            for lp, lcol in zip(f.loops, (c_in, c_in, c_out, c_out)):
                lp[col_lay] = lcol

    def add_water_ribbon(
        pts: list[list[float]],
        mid_c: tuple[float, float, float, float],
        edge_c: tuple[float, float, float, float],
        y_lift: float = 0.0,
    ) -> None:
        d_arr = _catmull_rom_polyline(pts, steps_per_seg=8)

        left_skirt_v, left_v, mid_v, right_v, right_skirt_v = [], [], [], [], []
        for i in range(len(d_arr)):
            p = d_arr[i, :3]
            # Strictly narrower than the carved riverbed (0.48 vs 0.56) so water NEVER pokes through hillsides!
            hw = d_arr[i, 3] * 0.48
            if i == 0:
                t = d_arr[1, :3] - d_arr[0, :3]
            elif i == len(d_arr) - 1:
                t = d_arr[-1, :3] - d_arr[-2, :3]
            else:
                t = d_arr[i + 1, :3] - d_arr[i - 1, :3]
            t_xz = np.array([t[0], 0.0, t[2]])
            t_len = float(np.linalg.norm(t_xz))
            t_xz = t_xz / t_len if t_len > 1e-5 else np.array([1.0, 0.0, 0.0])
            right = np.cross(t_xz, np.array([0.0, 1.0, 0.0]))
            # Seal river margins with vertical downward skirts tucked cleanly inside the carved channel
            pl_s = p - (hw + 0.55) * right + np.array([0.0, y_lift - 2.8, 0.0])
            pl = p - hw * right + np.array([0.0, y_lift - 0.14, 0.0])
            pm = p + np.array([0.0, y_lift + 0.04, 0.0])
            pr = p + hw * right + np.array([0.0, y_lift - 0.14, 0.0])
            pr_s = p + (hw + 0.55) * right + np.array([0.0, y_lift - 2.8, 0.0])
            left_skirt_v.append(bm.verts.new(to_bl(float(pl_s[0]), float(pl_s[1]), float(pl_s[2]))))
            left_v.append(bm.verts.new(to_bl(float(pl[0]), float(pl[1]), float(pl[2]))))
            mid_v.append(bm.verts.new(to_bl(float(pm[0]), float(pm[1]), float(pm[2]))))
            right_v.append(bm.verts.new(to_bl(float(pr[0]), float(pr[1]), float(pr[2]))))
            right_skirt_v.append(bm.verts.new(to_bl(float(pr_s[0]), float(pr_s[1]), float(pr_s[2]))))

        for i in range(len(d_arr) - 1):
            for quad, cols in (
                ((left_skirt_v[i], left_v[i], left_v[i + 1], left_skirt_v[i + 1]), (mid_c, edge_c, edge_c, mid_c)),
                ((left_v[i], mid_v[i], mid_v[i + 1], left_v[i + 1]), (edge_c, mid_c, mid_c, edge_c)),
                ((mid_v[i], right_v[i], right_v[i + 1], mid_v[i + 1]), (mid_c, edge_c, edge_c, mid_c)),
                ((right_v[i], right_skirt_v[i], right_skirt_v[i + 1], right_v[i + 1]), (edge_c, mid_c, mid_c, edge_c)),
            ):
                try:
                    f = bm.faces.new(quad)
                    for lp, c in zip(f.loops, cols):
                        lp[col_lay] = c
                except ValueError:
                    pass

    for ww in data["waterways"]:
        kind = ww["kind"]
        if kind == "glacial_lake":
            # Build ONE unified seamless organic lake surface (Catmull-Rom matched to cirque basin)
            d_arr = _catmull_rom_polyline(ww["points"], steps_per_seg=8)

            # Build smooth outer perimeter contour (left shore -> rounded outlet end -> right shore -> rounded head end)
            left_shore: list[np.ndarray] = []
            right_shore: list[np.ndarray] = []
            for i in range(len(d_arr)):
                p = d_arr[i, :3]
                hw = d_arr[i, 3] * 0.48
                t = (
                    d_arr[1, :3] - d_arr[0, :3]
                    if i == 0
                    else (d_arr[-1, :3] - d_arr[-2, :3] if i == len(d_arr) - 1 else d_arr[i + 1, :3] - d_arr[i - 1, :3])
                )
                t_xz = np.array([t[0], 0.0, t[2]])
                t_xz /= max(float(np.linalg.norm(t_xz)), 1e-5)
                right = np.cross(t_xz, np.array([0.0, 1.0, 0.0]))
                surf_y = float(p[1]) - 0.14
                left_shore.append(np.array([p[0] - hw * right[0], surf_y, p[2] - hw * right[2]]))
                right_shore.append(np.array([p[0] + hw * right[0], surf_y, p[2] + hw * right[2]]))

            # Add semicircular rounded head & tail arcs so contour is one closed smooth shoreline
            def end_arc(center_pt: np.ndarray, tan_vec: np.ndarray, rad: float, surf_y: float, steps: int = 8) -> list[np.ndarray]:
                t_xz = np.array([tan_vec[0], 0.0, tan_vec[2]])
                t_xz /= max(float(np.linalg.norm(t_xz)), 1e-5)
                right = np.cross(t_xz, np.array([0.0, 1.0, 0.0]))
                arc_pts = []
                for k in range(1, steps):
                    ang = math.pi * k / steps
                    dir_v = -math.cos(ang) * right + math.sin(ang) * t_xz
                    arc_pts.append(np.array([center_pt[0] + rad * dir_v[0], surf_y, center_pt[2] + rad * dir_v[2]]))
                return arc_pts

            tail_arc = end_arc(d_arr[-1, :3], d_arr[-1, :3] - d_arr[-2, :3], float(d_arr[-1, 3]) * 0.48, float(d_arr[-1, 1]) - 0.14)
            head_arc = end_arc(d_arr[0, :3], d_arr[0, :3] - d_arr[1, :3], float(d_arr[0, 3]) * 0.48, float(d_arr[0, 1]) - 0.14)
            contour = left_shore + tail_arc + list(reversed(right_shore)) + head_arc

            # Deep jewel-sapphire centroid -> turquoise mid ring -> shallow shore rim -> downward-sealed -3.8m water skirt!
            ctr_xz = np.mean(np.array(contour, dtype=np.float64), axis=0)
            ctr_y = float(np.mean(d_arr[:, 1])) - 0.12
            ctr_v = bm.verts.new(to_bl(float(ctr_xz[0]), ctr_y, float(ctr_xz[2])))
            inner_verts = []
            outer_verts = []
            skirt_verts = []
            for pt in contour:
                mid_p = 0.45 * np.array([ctr_xz[0], ctr_y, ctr_xz[2]]) + 0.55 * pt
                out_dir = pt - np.array([ctr_xz[0], pt[1], ctr_xz[2]])
                out_len = max(float(np.hypot(out_dir[0], out_dir[2])), 1e-4)
                sk_p = pt + np.array([out_dir[0] / out_len * 2.2, -3.8, out_dir[2] / out_len * 2.2])
                inner_verts.append(bm.verts.new(to_bl(float(mid_p[0]), float(mid_p[1]), float(mid_p[2]))))
                outer_verts.append(bm.verts.new(to_bl(float(pt[0]), float(pt[1]), float(pt[2]))))
                skirt_verts.append(bm.verts.new(to_bl(float(sk_p[0]), float(sk_p[1]), float(sk_p[2]))))

            n_c = len(contour)
            for k in range(n_c):
                kn = (k + 1) % n_c
                try:
                    fi = bm.faces.new((ctr_v, inner_verts[kn], inner_verts[k]))
                    for lp, c in zip(fi.loops, (lake_deep, lake_col, lake_col)):
                        lp[col_lay] = c
                except ValueError:
                    pass
                try:
                    fo = bm.faces.new((inner_verts[k], inner_verts[kn], outer_verts[kn], outer_verts[k]))
                    for lp, c in zip(fo.loops, (lake_col, lake_col, lake_edge, lake_edge)):
                        lp[col_lay] = c
                except ValueError:
                    pass
                # Downward shoreline skirt guarantees zero hollow gap beneath lake rim from ANY camera angle
                try:
                    fs = bm.faces.new((outer_verts[k], outer_verts[kn], skirt_verts[kn], skirt_verts[k]))
                    for lp, c in zip(fs.loops, (lake_edge, lake_edge, lake_deep, lake_deep)):
                        lp[col_lay] = c
                except ValueError:
                    pass
        elif kind == "waterfall":
            add_water_ribbon(ww["points"], wf_col, river_foam, y_lift=0.25)
        elif kind == "river":
            r_pts = list(ww["points"])
            # Extend subterranean spring water 20m back INSIDE the Karst Cave Arch so river visibly gushes from dark grotto!
            if ww.get("id") == "creek_valley_river" and len(r_pts) >= 2:
                p0 = np.array(r_pts[0][:3], dtype=np.float64)
                p1 = np.array(r_pts[1][:3], dtype=np.float64)
                ft = p1 - p0
                ft[1] = 0.0
                ft /= max(float(np.linalg.norm(ft)), 1e-6)
                p_in = p0 - 20.0 * ft
                r_pts = [[float(p_in[0]), float(p0[1]), float(p_in[2]), float(r_pts[0][3]) * 0.72]] + r_pts
            add_water_ribbon(r_pts, river_mid, river_foam, y_lift=0.08)

    bm.normal_update()
    me = bpy.data.meshes.new("Island_Water")
    bm.to_mesh(me)
    bm.free()
    _set_smooth(me, True)

    mat = _make_vertex_color_material("Mat_Island_Water", roughness=0.20, metallic=0.04)
    me.materials.append(mat)
    return _link_obj(bpy.data.objects.new("Island_Water", me))


def build_all_terrain_meshes(data: dict[str, Any]) -> dict[str, bpy.types.Object]:
    """Build Island_Terrain, Island_Bridges, Island_Cave, Island_Water, and all 16 `Road_<slug>` meshes."""
    meshes: dict[str, bpy.types.Object] = {
        "Island_Terrain": build_island_terrain(data),
        "Island_Bridges": build_island_bridges(data),
        "Island_Cave": build_island_cave(data),
        "Island_Water": build_island_water(data),
    }
    meshes.update(build_zone_roads(data))
    return meshes

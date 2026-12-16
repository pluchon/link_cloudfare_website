"""Blender 5.3 headless sculpted faceted low-poly roadside wildlife builder (`pelican_fauna.glb`).

Art Direction (Step 3 — Articulated Storybook Wildlife):
- Matches Step 1 `props_lib.py` unified visual language:
  * Crisp flat-shaded (`smooth=False`) faceted low-poly sculptures.
  * Warm sunlit top / cool underside painterly vertex shading + gentle ground-contact AO near y = 0.
  * Single unified matte clay PBR material (`roughness = 0.86`, `metallic = 0.0`, vertex color `Col`).
  * Feet/hooves cleanly grounded at `y = 0.0` with a subtle `-0.12m` underground anchor pad so
    zero animals ever float on gentle hillside slopes.

Exported Scene Contract (Three.js Y-up meters, -Z Forward, +Y Up, +X Right):
1. `fauna_deer` (root mesh at (0, 0, 0), ~1.58m tall)
   - child `fauna_deer_head` (pivot at neck base `(0.0, 0.94, -0.34)`)
     * Animate: `rotation.x` in `[0.0, -0.82]` (grazing down), `rotation.y` in `[-0.45, +0.45]` (look-around).
2. `fauna_flamingo` (root mesh at (0, 0, 0), ~1.44m tall)
   - child `fauna_flamingo_head` (pivot at neck base `(0.0, 0.84, -0.22)`)
     * Animate: `rotation.x` in `[-0.42, +0.12]` (preen/bob), `rotation.y` in `[-0.40, +0.40]`, `rotation.z` in `[-0.14, +0.14]`.
3. `fauna_heron` (root mesh at (0, 0, 0), ~1.40m tall)
   - child `fauna_heron_head` (pivot at neck base `(0.0, 0.88, -0.18)`)
     * Animate: `rotation.x` in `[-0.55, +0.10]` (riverbank scan/dip), `rotation.y` in `[-0.48, +0.48]`.
4. `fauna_penguin` (root mesh at (0, 0, 0), ~1.02m tall)
   - child `fauna_penguin_wing_l` (pivot at left shoulder `(-0.175, 0.62, -0.01)`)
     * Animate: `rotation.z` in `[-0.65, -0.05]` (flaps left flipper outward-up!).
   - child `fauna_penguin_wing_r` (pivot at right shoulder `(+0.175, 0.62, -0.01)`)
     * Animate: `rotation.z` in `[+0.05, +0.65]` (flaps right flipper outward-up!).

Run (ONLY when holding exclusive Blender slot):
    "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" --background --python-exit-code 1 --python scripts/pelican-blender/build_fauna.py
"""

from __future__ import annotations

import math
import sys
from pathlib import Path
from typing import Any, Callable

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from pelican_pkg.layout import OUT_DIR
from pelican_pkg.terrain import _hex_to_srgb, _make_vertex_color_material, _set_smooth, _srgb_rgb_to_linear_rgba, to_bl

PREVIEW_DIR = OUT_DIR / "preview"

_P_MAT = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
_P_INV = _P_MAT.inverted()


def _paint_verts(bm: bmesh.types.BMesh, verts: list[bmesh.types.BMVert], col_lay: Any, hex_col: int) -> None:
    lin = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(hex_col))
    vset = {v for v in verts if v.is_valid}
    for f in bm.faces:
        if f.is_valid and all(v in vset for v in f.verts):
            f.material_index = 0
            for lp in f.loops:
                lp[col_lay] = lin


def _add_beveled_box(
    bm: bmesh.types.BMesh,
    col_lay: Any,
    center: tuple[float, float, float],
    size: tuple[float, float, float],
    hex_col: int,
    rot_xyz: tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel: float = 0.0,
) -> None:
    ret = bmesh.ops.create_cube(bm, size=1.0)
    verts = ret["verts"]
    bmesh.ops.transform(bm, matrix=Matrix.Diagonal((size[0], size[2], size[1], 1.0)), verts=verts)
    vset = set(verts)

    if bevel > 1e-4:
        edges = [e for e in bm.edges if e.verts[0] in vset and e.verts[1] in vset]
        max_b = min(size[0], size[1], size[2]) * 0.28
        b_res = bmesh.ops.bevel(
            bm,
            geom=edges,
            offset=min(bevel, max_b),
            offset_type="OFFSET",
            segments=1,
            profile=0.5,
            affect="EDGES",
            clamp_overlap=True,
        )
        vset = {v for v in b_res.get("verts", []) if v.is_valid} | {v for v in vset if v.is_valid}

    live = [v for v in vset if v.is_valid]
    r_three = Euler(rot_xyz, "XYZ").to_matrix().to_4x4()
    m_bl = Matrix.Translation(to_bl(*center)) @ _P_MAT @ r_three @ _P_INV
    bmesh.ops.transform(bm, matrix=m_bl, verts=live)
    _paint_verts(bm, live, col_lay, hex_col)


def _add_rod(
    bm: bmesh.types.BMesh,
    col_lay: Any,
    a: tuple[float, float, float],
    b: tuple[float, float, float],
    r1: float,
    r2: float,
    hex_col: int,
    segs: int = 6,
) -> None:
    va, vb = to_bl(*a), to_bl(*b)
    diff = vb - va
    length = float(diff.length)
    if length < 1e-5:
        return
    ret = bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r1, radius2=r2, depth=length
    )
    verts = ret["verts"]
    mid = (va + vb) * 0.5
    quat = Vector((0.0, 0.0, 1.0)).rotation_difference(diff.normalized())
    bmesh.ops.transform(bm, matrix=Matrix.Translation(mid) @ quat.to_matrix().to_4x4(), verts=verts)
    _paint_verts(bm, verts, col_lay, hex_col)


def _add_faceted_tube(
    bm: bmesh.types.BMesh,
    col_lay: Any,
    pts: list[tuple[float, float, float]],
    radii: list[float] | list[tuple[float, float]],
    hex_col: int,
    segs: int = 6,
    cap_start: bool = True,
    cap_end: bool = True,
    face_color_fn: Callable[[int, int], int] | None = None,
) -> None:
    bl_pts = [to_bl(*p) for p in pts]
    if len(bl_pts) < 2:
        return
    rings: list[list[bmesh.types.BMVert]] = []
    t0 = (bl_pts[1] - bl_pts[0]).normalized()
    ref = Vector((1.0, 0.0, 0.0)) if abs(t0.x) < 0.85 else Vector((0.0, 0.0, 1.0))
    prev_n = (ref - t0 * ref.dot(t0)).normalized()

    for i, bp in enumerate(bl_pts):
        if i == 0:
            tan = (bl_pts[1] - bl_pts[0]).normalized()
        elif i == len(bl_pts) - 1:
            tan = (bl_pts[-1] - bl_pts[-2]).normalized()
        else:
            tan = (bl_pts[i + 1] - bl_pts[i - 1]).normalized()
        n = prev_n - tan * prev_n.dot(tan)
        if n.length < 1e-4:
            fb = Vector((0.0, 1.0, 0.0)) if abs(tan.y) < 0.85 else Vector((1.0, 0.0, 0.0))
            n = (fb - tan * fb.dot(tan)).normalized()
        else:
            n.normalize()
        b = tan.cross(n).normalized()
        prev_n = n

        rad_item = radii[i]
        rx, ry = rad_item if isinstance(rad_item, tuple) else (rad_item, rad_item)
        ring = [
            bm.verts.new(bp + n * (math.cos(math.tau * k / segs) * rx) + b * (math.sin(math.tau * k / segs) * ry))
            for k in range(segs)
        ]
        rings.append(ring)

    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for k in range(segs):
            kn = (k + 1) % segs
            try:
                f = bm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
                col = face_color_fn(i, k) if face_color_fn else hex_col
                lin = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(col))
                f.material_index = 0
                for lp in f.loops:
                    lp[col_lay] = lin
            except ValueError:
                pass

    lin = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(hex_col))
    if cap_start:
        try:
            f = bm.faces.new(tuple(reversed(rings[0])))
            f.material_index = 0
            for lp in f.loops:
                lp[col_lay] = lin
        except ValueError:
            pass
    if cap_end:
        try:
            f = bm.faces.new(tuple(rings[-1]))
            f.material_index = 0
            for lp in f.loops:
                lp[col_lay] = lin
        except ValueError:
            pass


def _add_sculpt_loft(
    bm: bmesh.types.BMesh,
    col_lay: Any,
    rings_3d: list[list[tuple[float, float, float]]],
    default_hex: int,
    face_color_fn: Callable[[int, int], int] | None = None,
    cap_start_hex: int | None = None,
    cap_end_hex: int | None = None,
    cap_start: bool = True,
    cap_end: bool = True,
) -> None:
    if len(rings_3d) < 2:
        return
    segs = len(rings_3d[0])
    bm_rings = [[bm.verts.new(to_bl(*p)) for p in ring] for ring in rings_3d]

    for i in range(len(bm_rings) - 1):
        r0, r1 = bm_rings[i], bm_rings[i + 1]
        for k in range(segs):
            kn = (k + 1) % segs
            try:
                f = bm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
                col = face_color_fn(i, k) if face_color_fn else default_hex
                lin = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(col))
                f.material_index = 0
                for lp in f.loops:
                    lp[col_lay] = lin
            except ValueError:
                pass

    if cap_start:
        try:
            f = bm.faces.new(tuple(reversed(bm_rings[0])))
            lin = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(cap_start_hex if cap_start_hex is not None else default_hex))
            f.material_index = 0
            for lp in f.loops:
                lp[col_lay] = lin
        except ValueError:
            pass
    if cap_end:
        try:
            f = bm.faces.new(tuple(bm_rings[-1]))
            lin = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(cap_end_hex if cap_end_hex is not None else default_hex))
            f.material_index = 0
            for lp in f.loops:
                lp[col_lay] = lin
        except ValueError:
            pass


def _ring_xy_at_z(
    cx: float,
    cy: float,
    cz: float,
    rx: float,
    ry_top: float,
    ry_bot: float,
    segs: int = 8,
) -> list[tuple[float, float, float]]:
    pts: list[tuple[float, float, float]] = []
    for k in range(segs):
        a = (math.tau * k) / segs
        sx = math.sin(a) * rx
        cy_raw = math.cos(a)
        sy = cy_raw * (ry_top if cy_raw >= 0.0 else ry_bot)
        pts.append((cx + sx, cy + sy, cz))
    return pts


def _ring_xz_at_y(
    cx: float,
    cy: float,
    cz: float,
    rx: float,
    rz_front: float,
    rz_back: float,
    segs: int = 8,
) -> list[tuple[float, float, float]]:
    pts: list[tuple[float, float, float]] = []
    for k in range(segs):
        a = (math.tau * k) / segs
        sx = math.sin(a) * rx
        cf = math.cos(a)
        sz = -cf * rz_front if cf >= 0.0 else -cf * rz_back
        pts.append((cx + sx, cy, cz + sz))
    return pts


def _add_feather_blade(
    bm: bmesh.types.BMesh,
    col_lay: Any,
    origin: tuple[float, float, float],
    length: float,
    width: float,
    thick: float,
    hex_col: int,
    rot_xyz: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> None:
    raw_rings = [
        [(0.0, thick * 0.45, 0.0), (width * 0.45, 0.0, 0.0), (0.0, -thick * 0.35, 0.0), (-width * 0.45, 0.0, 0.0)],
        [(0.0, thick * 0.55, length * 0.38), (width * 0.95, 0.0, length * 0.38), (0.0, -thick * 0.40, length * 0.38), (-width * 0.95, 0.0, length * 0.38)],
        [(0.0, thick * 0.40, length * 0.78), (width * 0.68, 0.0, length * 0.78), (0.0, -thick * 0.28, length * 0.78), (-width * 0.68, 0.0, length * 0.78)],
        [(0.0, thick * 0.12, length), (width * 0.14, 0.0, length), (0.0, -thick * 0.10, length), (-width * 0.14, 0.0, length)],
    ]
    r_three = Euler(rot_xyz, "XYZ").to_matrix()
    ox, oy, oz = origin
    rings_3d = [
        [(ox + float((r_three @ Vector(p)).x), oy + float((r_three @ Vector(p)).y), oz + float((r_three @ Vector(p)).z)) for p in ring]
        for ring in raw_rings
    ]
    _add_sculpt_loft(bm, col_lay, rings_3d, hex_col)


def _add_eye_bead(bm: bmesh.types.BMesh, col_lay: Any, pos: tuple[float, float, float], r: float, ring_hex: int | None = None) -> None:
    sx = 1.0 if pos[0] >= 0.0 else -1.0
    if ring_hex is not None:
        _add_beveled_box(bm, col_lay, (pos[0] - sx * 0.004, pos[1], pos[2] + 0.004), (r * 1.3, r * 2.4, r * 2.4), ring_hex, bevel=r * 0.35)
    _add_beveled_box(bm, col_lay, pos, (r * 1.6, r * 1.9, r * 1.7), 0x24262E, bevel=r * 0.45)
    _add_beveled_box(bm, col_lay, (pos[0] + sx * r * 0.28, pos[1] + r * 0.34, pos[2] - r * 0.56), (r * 0.55, r * 0.55, r * 0.38), 0xFFFFFF, bevel=r * 0.10)


def _add_anchor_pad(bm: bmesh.types.BMesh, col_lay: Any, x: float, z: float, radius: float, hex_col: int) -> None:
    """Subtle -0.12m underground anchor pad beneath standing hooves/feet so nothing ever floats on slopes."""
    _add_rod(bm, col_lay, (x, 0.005, z), (x, -0.12, z), radius, radius * 0.72, hex_col, segs=6)


def _finalize_fauna_mesh(
    name: str,
    bm: bmesh.types.BMesh,
    col_lay: Any,
    mat_std: bpy.types.Material,
    parent: bpy.types.Object | None = None,
    local_pos_three: tuple[float, float, float] = (0.0, 0.0, 0.0),
    ground_ao: bool = True,
    ao_height: float = 0.55,
) -> bpy.types.Object:
    """Finalize faceted (`smooth=False`) wildlife mesh matching Step 1 `props_lib.py` painterly shading."""
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.normal_update()

    for f in bm.faces:
        nz = float(f.normal.z)
        if nz >= 0.0:
            wr = 1.0 + 0.075 * nz
            wg = 1.0 + 0.055 * nz
            wb = 1.0 + 0.015 * nz
        else:
            cool = -nz
            wr = 1.0 - 0.145 * cool
            wg = 1.0 - 0.118 * cool
            wb = 1.0 - 0.055 * cool

        for lp in f.loops:
            z_up = float(lp.vert.co.z)
            c = lp[col_lay]
            ao = 1.0
            if ground_ao and z_up < ao_height:
                u = max(0.0, min(1.0, z_up / ao_height))
                ao = 0.74 + 0.26 * (u * u * (3.0 - 2.0 * u))
            lp[col_lay] = (
                max(0.0, min(1.0, c[0] * ao * wr)),
                max(0.0, min(1.0, c[1] * ao * wg)),
                max(0.0, min(1.0, c[2] * ao * wb)),
                c[3],
            )

    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    _set_smooth(me, False)
    me.materials.append(mat_std)
    obj = bpy.data.objects.new(name, me)
    if parent is not None:
        obj.parent = parent
    obj.location = to_bl(*local_pos_three)
    bpy.context.collection.objects.link(obj)
    return obj


# ---------------------------------------------------------------------------
# 1. `fauna_deer` + child `fauna_deer_head` (Warm Fawn Stag w/ Branching Antlers)
# ---------------------------------------------------------------------------
def _build_deer(mat_std: bpy.types.Material) -> bpy.types.Object:
    FAWN = 0xC6834D
    FAWN_BACK = 0xAD6B3A
    FAWN_LIGHT = 0xD89A64
    CREAM = 0xF2E5CF
    SPOT = 0xEFE0C6
    HOOF = 0x3E332C
    ANTLER = 0xE3D2B6
    EAR_IN = 0xE6C2A8

    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")

    # Sculpted slender storybook deer torso (graceful chest depth & tucked flank)
    torso_rings = [
        _ring_xy_at_z(0.0, 0.84, -0.46, 0.092, 0.100, 0.095, segs=8),
        _ring_xy_at_z(0.0, 0.83, -0.32, 0.178, 0.172, 0.180, segs=8),  # full graceful chest & shoulders
        _ring_xy_at_z(0.0, 0.82, -0.10, 0.170, 0.158, 0.170, segs=8),  # ribcage
        _ring_xy_at_z(0.0, 0.84, 0.14, 0.154, 0.148, 0.132, segs=8),   # graceful tucked flank
        _ring_xy_at_z(0.0, 0.85, 0.34, 0.172, 0.160, 0.156, segs=8),   # rump/haunch
        _ring_xy_at_z(0.0, 0.84, 0.48, 0.096, 0.090, 0.095, segs=8),
    ]

    def _deer_body_col(ring_i: int, seg_k: int) -> int:
        if seg_k in (3, 4):
            return CREAM
        if seg_k in (0, 7):
            return FAWN_BACK
        if ring_i in (1, 2) and seg_k in (1, 6):
            return FAWN_LIGHT
        return FAWN

    _add_sculpt_loft(bm, cl, torso_rings, FAWN, face_color_fn=_deer_body_col, cap_start_hex=CREAM, cap_end_hex=CREAM)

    # Subtle flush cream fawn spots along upper flanks
    for sx in (-1.0, 1.0):
        for dy, dz in ((0.92, 0.02), (0.89, 0.14), (0.93, 0.23)):
            _add_beveled_box(bm, cl, (sx * 0.160, dy, dz), (0.008, 0.032, 0.040), SPOT, bevel=0.002)

    # Perky uplifted fluffy cream-underside white-tailed deer tail!
    _add_feather_blade(bm, cl, (0.0, 0.88, 0.44), length=0.19, width=0.058, thick=0.046, hex_col=CREAM, rot_xyz=(-0.48, 0.0, 0.0))
    _add_feather_blade(bm, cl, (0.0, 0.90, 0.45), length=0.15, width=0.042, thick=0.022, hex_col=FAWN_BACK, rot_xyz=(-0.48, 0.0, 0.0))

    # 4 slender faceted legs (natural standing stance: front-left & rear-right slightly stepped!)
    leg_specs = (
        # (name_hint, pts, radii)
        [(-0.115, 0.80, -0.30), (-0.120, 0.56, -0.32), (-0.122, 0.32, -0.34), (-0.122, 0.06, -0.35), (-0.122, 0.00, -0.36)],
        [(0.115, 0.80, -0.28), (0.120, 0.56, -0.27), (0.122, 0.32, -0.26), (0.122, 0.06, -0.26), (0.122, 0.00, -0.26)],
        [(-0.118, 0.82, 0.32), (-0.125, 0.58, 0.36), (-0.125, 0.34, 0.39), (-0.125, 0.06, 0.36), (-0.125, 0.00, 0.35)],
        [(0.118, 0.82, 0.30), (0.125, 0.58, 0.32), (0.125, 0.34, 0.33), (0.125, 0.06, 0.28), (0.125, 0.00, 0.27)],
    )
    leg_rads = [0.062, 0.036, 0.026, 0.024, 0.028]
    for pts in leg_specs:
        def _leg_col(ri: int, sk: int) -> int:
            return HOOF if ri >= 3 else (FAWN_LIGHT if ri == 0 else FAWN)

        _add_faceted_tube(bm, cl, pts, leg_rads, FAWN, segs=6, face_color_fn=_leg_col)
        fx, _, fz = pts[-1]
        _add_anchor_pad(bm, cl, fx, fz, 0.026, HOOF)

    deer_root = _finalize_fauna_mesh("fauna_deer", bm, cl, mat_std, ground_ao=True, ao_height=0.55)

    # --- Child: `fauna_deer_head` pivoted at neck base (0.0, 0.94, -0.34) ---
    bm_h = bmesh.new()
    cl_h = bm_h.loops.layers.float_color.new("Col")

    # Graceful tapered neck rising forward-up from chest socket
    neck_pts = [
        (0.0, -0.08, 0.05),   # tucked deep into chest so grazing down never exposes a gap!
        (0.0, 0.08, 0.00),
        (0.0, 0.24, -0.06),
        (0.0, 0.37, -0.10),
    ]

    def _neck_col(ri: int, sk: int) -> int:
        return CREAM if sk == 1 else FAWN

    _add_faceted_tube(bm_h, cl_h, neck_pts, [(0.088, 0.095), (0.074, 0.080), (0.064, 0.070), (0.060, 0.065)], FAWN, segs=6, face_color_fn=_neck_col)

    # Angular sculpted storybook deer head & tapered snout
    head_rings = [
        _ring_xy_at_z(0.0, 0.40, -0.02, 0.068, 0.068, 0.060, segs=8),
        _ring_xy_at_z(0.0, 0.41, -0.11, 0.096, 0.092, 0.078, segs=8),
        _ring_xy_at_z(0.0, 0.39, -0.22, 0.074, 0.064, 0.056, segs=8),
        _ring_xy_at_z(0.0, 0.36, -0.33, 0.044, 0.036, 0.032, segs=8),
        _ring_xy_at_z(0.0, 0.35, -0.38, 0.026, 0.022, 0.020, segs=8),
    ]

    def _deer_head_col(ri: int, sk: int) -> int:
        if ri == 3 and sk in (3, 4):
            return CREAM
        if sk in (0, 7) and ri <= 1:
            return FAWN_BACK
        return FAWN

    _add_sculpt_loft(bm_h, cl_h, head_rings, FAWN, face_color_fn=_deer_head_col, cap_end_hex=HOOF)
    # Dark sculpted deer nose tip
    _add_beveled_box(bm_h, cl_h, (0.0, 0.362, -0.385), (0.042, 0.030, 0.028), HOOF, bevel=0.008)

    # Expressive eyes + leaf-shaped perky sculpted ears
    for sx in (-1.0, 1.0):
        _add_eye_bead(bm_h, cl_h, (sx * 0.078, 0.422, -0.195), 0.018, CREAM)
        # Outer ear leaf
        _add_beveled_box(
            bm_h, cl_h,
            (sx * 0.125, 0.485, -0.055),
            (0.115, 0.058, 0.028),
            FAWN,
            rot_xyz=(0.15, sx * 0.35, sx * 0.45),
            bevel=0.010,
        )
        # Cream inner ear accent
        _add_beveled_box(
            bm_h, cl_h,
            (sx * 0.124, 0.482, -0.068),
            (0.076, 0.034, 0.012),
            EAR_IN,
            rot_xyz=(0.15, sx * 0.35, sx * 0.45),
            bevel=0.004,
        )

        # Iconic branching 3-point faceted antlers!
        main_beam = [
            (sx * 0.042, 0.475, -0.095),
            (sx * 0.095, 0.565, -0.075),
            (sx * 0.155, 0.655, -0.095),
            (sx * 0.195, 0.725, -0.115),
        ]
        _add_faceted_tube(bm_h, cl_h, main_beam, [0.016, 0.013, 0.010, 0.004], ANTLER, segs=5)
        # Front brow tine
        _add_faceted_tube(
            bm_h, cl_h,
            [(sx * 0.090, 0.555, -0.078), (sx * 0.105, 0.605, -0.155), (sx * 0.110, 0.640, -0.185)],
            [0.011, 0.008, 0.003], ANTLER, segs=5,
        )
        # Upper fork tine
        _add_faceted_tube(
            bm_h, cl_h,
            [(sx * 0.145, 0.640, -0.090), (sx * 0.135, 0.710, -0.045), (sx * 0.125, 0.755, -0.025)],
            [0.010, 0.007, 0.003], ANTLER, segs=5,
        )

    _finalize_fauna_mesh("fauna_deer_head", bm_h, cl_h, mat_std, parent=deer_root, local_pos_three=(0.0, 0.94, -0.34), ground_ao=False)
    return deer_root


# ---------------------------------------------------------------------------
# 2. `fauna_flamingo` + child `fauna_flamingo_head` (Coral Lagoon Flamingo)
# ---------------------------------------------------------------------------
def _build_flamingo(mat_std: bpy.types.Material) -> bpy.types.Object:
    CORAL = 0xF27D84
    CORAL_SUN = 0xFA9EA2
    ROSE_WING = 0xDF5C6A
    BLUSH = 0xFBC2C4
    LEG_PINK = 0xE6747D
    BEAK_BASE = 0xF8DCD4
    BEAK_TIP = 0x28272C

    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")

    # Faceted teardrop body (y = 0.72..1.00, z = -0.26..+0.36)
    body_rings = [
        _ring_xy_at_z(0.0, 0.85, -0.28, 0.068, 0.072, 0.066, segs=8),
        _ring_xy_at_z(0.0, 0.86, -0.16, 0.148, 0.132, 0.138, segs=8),
        _ring_xy_at_z(0.0, 0.86, 0.02, 0.162, 0.142, 0.144, segs=8),
        _ring_xy_at_z(0.0, 0.85, 0.20, 0.128, 0.110, 0.105, segs=8),
        _ring_xy_at_z(0.0, 0.83, 0.34, 0.068, 0.056, 0.048, segs=8),
        _ring_xy_at_z(0.0, 0.80, 0.42, 0.022, 0.018, 0.016, segs=8),
    ]

    def _flam_body_col(ri: int, sk: int) -> int:
        if sk in (3, 4):
            return BLUSH
        if sk in (0, 7):
            return CORAL_SUN
        return CORAL

    _add_sculpt_loft(bm, cl, body_rings, CORAL, face_color_fn=_flam_body_col, cap_end_hex=ROSE_WING)

    # Folded layered rose wing coverts hugging both flanks cleanly downward along tail slope
    for sx in (-1.0, 1.0):
        _add_feather_blade(
            bm, cl,
            origin=(sx * 0.135, 0.88, -0.06),
            length=0.40, width=0.078, thick=0.052,
            hex_col=ROSE_WING,
            rot_xyz=(0.08, sx * -0.08, sx * -0.12),
        )

    # Standing right stilt leg (x = +0.052, grounded cleanly at y = 0.0 with delicate knee joint + webbed foot!)
    stand_pts = [
        (0.052, 0.76, 0.02),
        (0.052, 0.42, 0.05),   # classic subtle avian backward ankle joint
        (0.052, 0.02, 0.01),
    ]
    _add_faceted_tube(bm, cl, stand_pts, [0.024, 0.018, 0.016], LEG_PINK, segs=6)
    # Webbed coral standing foot resting cleanly at y = 0.0
    foot_rings = [
        _ring_xy_at_z(0.052, 0.012, 0.04, 0.022, 0.012, 0.012, segs=6),
        _ring_xy_at_z(0.052, 0.010, -0.04, 0.052, 0.010, 0.010, segs=6),
        _ring_xy_at_z(0.052, 0.008, -0.11, 0.072, 0.008, 0.008, segs=6),
    ]
    _add_sculpt_loft(bm, cl, foot_rings, LEG_PINK)
    _add_anchor_pad(bm, cl, 0.052, -0.02, 0.026, LEG_PINK)

    # Charming tucked left leg bent neatly up under belly!
    tuck_pts = [
        (-0.055, 0.76, 0.02),
        (-0.062, 0.46, 0.07),
        (-0.045, 0.56, -0.05),
        (-0.025, 0.63, -0.07),
    ]
    _add_faceted_tube(bm, cl, tuck_pts, [0.024, 0.017, 0.015, 0.018], LEG_PINK, segs=6)

    flam_root = _finalize_fauna_mesh("fauna_flamingo", bm, cl, mat_std, ground_ao=True, ao_height=0.45)

    # --- Child: `fauna_flamingo_head` pivoted at neck base (0.0, 0.84, -0.22) ---
    bm_h = bmesh.new()
    cl_h = bm_h.loops.layers.float_color.new("Col")

    # Graceful iconic flamingo S-curve neck!
    s_neck = [
        (0.0, -0.04, 0.05),   # socketed inside chest
        (0.0, 0.05, -0.08),   # dips gracefully forward
        (0.0, 0.22, -0.02),   # sweeps back upward
        (0.0, 0.40, -0.06),   # high elegant S arch
        (0.0, 0.52, -0.13),   # cresting forward into head
    ]
    _add_faceted_tube(bm_h, cl_h, s_neck, [0.050, 0.036, 0.030, 0.028, 0.034], CORAL_SUN, segs=6)

    # Petite sculpted flamingo head
    head_rings = [
        _ring_xy_at_z(0.0, 0.535, -0.09, 0.042, 0.042, 0.036, segs=6),
        _ring_xy_at_z(0.0, 0.545, -0.15, 0.056, 0.054, 0.046, segs=6),
        _ring_xy_at_z(0.0, 0.535, -0.21, 0.044, 0.040, 0.036, segs=6),
    ]
    _add_sculpt_loft(bm_h, cl_h, head_rings, CORAL_SUN)

    for sx in (-1.0, 1.0):
        _add_eye_bead(bm_h, cl_h, (sx * 0.048, 0.555, -0.172), 0.012, BEAK_BASE)

    # Iconic downward-hooked black-tipped flamingo beak!
    beak_pts = [
        (0.0, 0.532, -0.20),
        (0.0, 0.524, -0.275),
        (0.0, 0.478, -0.320),
        (0.0, 0.415, -0.332),
    ]

    def _flam_beak_col(ri: int, sk: int) -> int:
        return BEAK_TIP if ri >= 1 else BEAK_BASE

    _add_faceted_tube(
        bm_h, cl_h, beak_pts,
        [(0.030, 0.032), (0.025, 0.028), (0.018, 0.020), (0.006, 0.008)],
        BEAK_BASE, segs=6, face_color_fn=_flam_beak_col,
    )

    _finalize_fauna_mesh("fauna_flamingo_head", bm_h, cl_h, mat_std, parent=flam_root, local_pos_three=(0.0, 0.84, -0.22), ground_ao=False)
    return flam_root


# ---------------------------------------------------------------------------
# 3. `fauna_heron` + child `fauna_heron_head` (Riverbank Slate-White Heron)
# ---------------------------------------------------------------------------
def _build_heron(mat_std: bpy.types.Material) -> bpy.types.Object:
    WHITE = 0xEDF1F4
    SLATE_LIGHT = 0xB7C5D2
    SLATE_DARK = 0x465260
    PLUME = 0x333D4A
    LEG_OLIVE = 0x6F7A68
    BEAK_GOLD = 0xE8AA42
    BEAK_RIDGE = 0xD28E28

    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")

    # Poised upright-slanted riverbank heron torso (chest high, tail sloped gracefully back-down)
    body_rings = [
        _ring_xy_at_z(0.0, 0.88, -0.24, 0.068, 0.072, 0.066, segs=8),
        _ring_xy_at_z(0.0, 0.85, -0.12, 0.140, 0.128, 0.135, segs=8),
        _ring_xy_at_z(0.0, 0.80, 0.06, 0.148, 0.132, 0.130, segs=8),
        _ring_xy_at_z(0.0, 0.74, 0.24, 0.106, 0.095, 0.088, segs=8),
        _ring_xy_at_z(0.0, 0.67, 0.40, 0.048, 0.036, 0.032, segs=8),
        _ring_xy_at_z(0.0, 0.62, 0.48, 0.018, 0.014, 0.012, segs=8),
    ]

    def _heron_body_col(ri: int, sk: int) -> int:
        if sk in (0, 1, 6, 7) and ri >= 1:
            return SLATE_LIGHT
        if ri >= 4:
            return SLATE_DARK
        return WHITE

    _add_sculpt_loft(bm, cl, body_rings, WHITE, face_color_fn=_heron_body_col, cap_end_hex=SLATE_DARK)

    # Swept folded heron wings hugging both flanks smoothly downward along sloped back & tail!
    for sx in (-1.0, 1.0):
        _add_feather_blade(
            bm, cl,
            origin=(sx * 0.125, 0.84, -0.06),
            length=0.46, width=0.084, thick=0.048,
            hex_col=SLATE_LIGHT,
            rot_xyz=(0.28, sx * -0.06, sx * -0.10),
        )
        _add_feather_blade(
            bm, cl,
            origin=(sx * 0.102, 0.77, 0.12),
            length=0.36, width=0.054, thick=0.032,
            hex_col=SLATE_DARK,
            rot_xyz=(0.34, sx * -0.04, sx * -0.08),
        )

    # Twin slender stilt wading legs (poised stride, grounded cleanly at y = 0 + -0.12m anchor pad!)
    for sx, z_stride in ((-0.078, -0.05), (0.078, 0.06)):
        pts = [
            (sx, 0.74, 0.02 + z_stride * 0.3),
            (sx, 0.40, 0.06 + z_stride * 0.7),
            (sx, 0.015, 0.00 + z_stride),
        ]
        _add_faceted_tube(bm, cl, pts, [0.022, 0.016, 0.014], LEG_OLIVE, segs=5)
        fz = z_stride
        # 3-toe wading foot splayed cleanly on ground plane y = 0.0
        for yaw, toe_len in ((-0.42, 0.11), (0.0, 0.13), (0.42, 0.11)):
            _add_rod(bm, cl, (sx, 0.012, fz), (sx + math.sin(yaw) * toe_len, 0.008, fz - math.cos(yaw) * toe_len), 0.012, 0.007, LEG_OLIVE, segs=4)
        _add_rod(bm, cl, (sx, 0.012, fz), (sx, 0.008, fz + 0.07), 0.011, 0.006, LEG_OLIVE, segs=4)
        _add_anchor_pad(bm, cl, sx, fz, 0.024, LEG_OLIVE)

    heron_root = _finalize_fauna_mesh("fauna_heron", bm, cl, mat_std, ground_ao=True, ao_height=0.45)

    # --- Child: `fauna_heron_head` pivoted at neck base (0.0, 0.88, -0.18) ---
    bm_h = bmesh.new()
    cl_h = bm_h.loops.layers.float_color.new("Col")

    # Slender poised S-curve heron neck
    h_neck = [
        (0.0, -0.05, 0.04),
        (0.0, 0.08, 0.02),
        (0.0, 0.22, -0.05),
        (0.0, 0.36, -0.09),
        (0.0, 0.44, -0.11),
    ]
    _add_faceted_tube(bm_h, cl_h, h_neck, [0.052, 0.042, 0.036, 0.034, 0.038], WHITE, segs=6)

    # Sleek angular heron head with dark slate brow stripe
    head_rings = [
        _ring_xy_at_z(0.0, 0.455, -0.05, 0.044, 0.046, 0.038, segs=6),
        _ring_xy_at_z(0.0, 0.462, -0.12, 0.058, 0.056, 0.046, segs=6),
        _ring_xy_at_z(0.0, 0.456, -0.20, 0.042, 0.038, 0.034, segs=6),
    ]

    def _heron_head_col(ri: int, sk: int) -> int:
        return SLATE_DARK if sk in (0, 5) else WHITE

    _add_sculpt_loft(bm_h, cl_h, head_rings, WHITE, face_color_fn=_heron_head_col)

    # Iconic swept twin-feather dark heron head plume trailing gracefully back-and-down!
    for dy, plen, pitch in ((0.008, 0.24, 0.22), (-0.008, 0.19, 0.34)):
        _add_feather_blade(
            bm_h, cl_h,
            origin=(0.0, 0.492 + dy, -0.06),
            length=plen, width=0.020, thick=0.012,
            hex_col=PLUME,
            rot_xyz=(pitch, 0.0, 0.0),
        )

    for sx in (-1.0, 1.0):
        _add_eye_bead(bm_h, cl_h, (sx * 0.050, 0.472, -0.155), 0.013, 0xF5D76E)

    # Long razor-sharp faceted golden spear beak!
    spear_rings = [
        _ring_xy_at_z(0.0, 0.455, -0.19, 0.034, 0.028, 0.024, segs=6),
        _ring_xy_at_z(0.0, 0.452, -0.32, 0.022, 0.018, 0.016, segs=6),
        _ring_xy_at_z(0.0, 0.448, -0.46, 0.006, 0.006, 0.005, segs=6),
    ]

    def _spear_col(ri: int, sk: int) -> int:
        return BEAK_RIDGE if sk in (0, 5) else BEAK_GOLD

    _add_sculpt_loft(bm_h, cl_h, spear_rings, BEAK_GOLD, face_color_fn=_spear_col, cap_end_hex=BEAK_RIDGE)

    _finalize_fauna_mesh("fauna_heron_head", bm_h, cl_h, mat_std, parent=heron_root, local_pos_three=(0.0, 0.88, -0.18), ground_ao=False)
    return heron_root


# ---------------------------------------------------------------------------
# 4. `fauna_penguin` + children `fauna_penguin_wing_l` & `fauna_penguin_wing_r`
# ---------------------------------------------------------------------------
def _build_wild_penguin(mat_std: bpy.types.Material) -> bpy.types.Object:
    NAVY = 0x222B3B
    NAVY_DARK = 0x19202D
    WHITE = 0xF7FAFC
    GOLD_EAR = 0xF7C948
    GOLD_CHEST = 0xFBE498
    BEAK_TOP = 0x262B36
    BEAK_BOT = 0xF0922E
    FOOT = 0xE88F2C

    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")

    # Upright sleek emperor penguin body + integrated head (y = 0.04..1.02m, crisp shoulders, NOT a fat egg!)
    # _ring_xz_at_y: k=0 front (-Z), k=7 front-left, k=1 front-right
    body_rings = [
        _ring_xz_at_y(0.0, 0.05, 0.01, 0.135, 0.135, 0.145, segs=8),
        _ring_xz_at_y(0.0, 0.18, 0.00, 0.195, 0.185, 0.188, segs=8),   # lower stance
        _ring_xz_at_y(0.0, 0.38, -0.01, 0.190, 0.180, 0.182, segs=8),  # trim athletic belly
        _ring_xz_at_y(0.0, 0.58, -0.01, 0.175, 0.165, 0.168, segs=8),  # neat shoulders
        _ring_xz_at_y(0.0, 0.72, -0.01, 0.128, 0.122, 0.126, segs=8),  # tapered neck
        _ring_xz_at_y(0.0, 0.83, -0.02, 0.148, 0.146, 0.148, segs=8),  # sculpted head cheeks
        _ring_xz_at_y(0.0, 0.94, -0.01, 0.130, 0.126, 0.130, segs=8),  # crown
        _ring_xz_at_y(0.0, 0.995, -0.005, 0.088, 0.084, 0.088, segs=8),
        _ring_xz_at_y(0.0, 1.03, 0.00, 0.040, 0.038, 0.040, segs=8),   # rounded-faceted crown top
    ]

    def _peng_col(ri: int, sk: int) -> int:
        # Belly white on lower/mid front facets
        if ri in (0, 1, 2) and sk in (0, 7):
            return WHITE
        if ri in (1, 2) and sk in (1, 6):
            return WHITE
        # Warm golden-apricot upper breast fade below neck
        if ri == 3 and sk in (0, 7):
            return GOLD_CHEST
        if ri == 3 and sk in (1, 6):
            return GOLD_EAR
        # Iconic warm golden-yellow emperor ear-patches on sides of neck/head!
        if ri in (4, 5) and sk in (1, 6):
            return GOLD_EAR
        if ri == 4 and sk in (0, 7):
            return GOLD_CHEST
        return NAVY

    _add_sculpt_loft(bm, cl, body_rings, NAVY, face_color_fn=_peng_col, cap_start_hex=NAVY_DARK, cap_end_hex=NAVY)

    # Crisp wedged rear tail tucked cleanly downward-back
    _add_feather_blade(bm, cl, (0.0, 0.16, 0.16), length=0.17, width=0.054, thick=0.036, hex_col=NAVY_DARK, rot_xyz=(0.30, 0.0, 0.0))

    # Expressive cute dark eyes on emperor hood
    for sx in (-1.0, 1.0):
        _add_eye_bead(bm, cl, (sx * 0.088, 0.88, -0.125), 0.018)

    # Sharp sculpted emperor penguin beak (dark top ridge + warm golden-orange lower mandible!)
    beak_rings = [
        _ring_xy_at_z(0.0, 0.845, -0.13, 0.044, 0.030, 0.024, segs=6),
        _ring_xy_at_z(0.0, 0.835, -0.22, 0.028, 0.020, 0.016, segs=6),
        _ring_xy_at_z(0.0, 0.818, -0.30, 0.008, 0.007, 0.006, segs=6),
    ]

    def _p_beak_col(ri: int, sk: int) -> int:
        return BEAK_BOT if sk in (2, 3) else BEAK_TOP

    _add_sculpt_loft(bm, cl, beak_rings, BEAK_TOP, face_color_fn=_p_beak_col, cap_end_hex=BEAK_TOP)

    # Twin webbed golden-orange feet cleanly grounded at y = 0.0 + -0.12m anchor pads!
    for sx in (-1.0, 1.0):
        fx = sx * 0.092
        foot_rings = [
            _ring_xy_at_z(fx, 0.022, 0.02, 0.032, 0.022, 0.022, segs=6),
            _ring_xy_at_z(fx + sx * 0.016, 0.018, -0.07, 0.058, 0.018, 0.018, segs=6),
            _ring_xy_at_z(fx + sx * 0.028, 0.012, -0.16, 0.074, 0.012, 0.012, segs=6),
        ]
        _add_sculpt_loft(bm, cl, foot_rings, FOOT)
        _add_anchor_pad(bm, cl, fx, -0.04, 0.032, FOOT)

    peng_root = _finalize_fauna_mesh("fauna_penguin", bm, cl, mat_std, ground_ao=True, ao_height=0.35)

    # --- Children: `fauna_penguin_wing_l` & `fauna_penguin_wing_r` pivoted at shoulders! ---
    for side, w_name in ((-1.0, "fauna_penguin_wing_l"), (1.0, "fauna_penguin_wing_r")):
        bm_w = bmesh.new()
        cl_w = bm_w.loops.layers.float_color.new("Col")
        # Flipper hangs downward (-Y) and slightly outward (side * +X) from shoulder pivot (0, 0, 0)
        # Starts slightly inside shoulder (y=+0.03, x=-side*0.02) so flapping never creates a gap!
        w_specs = [
            # (x, y, z, half_thick_x, half_chord_z)
            (-side * 0.022, 0.035, 0.00, 0.026, 0.064),
            (side * 0.025, -0.085, 0.005, 0.024, 0.074),
            (side * 0.055, -0.215, 0.012, 0.018, 0.064),
            (side * 0.075, -0.325, 0.018, 0.013, 0.040),
            (side * 0.085, -0.385, 0.020, 0.007, 0.016),
        ]
        w_rings: list[list[tuple[float, float, float]]] = []
        for wx, wy, wz, tx, cz in w_specs:
            # 4-sided diamond flipper cross-section in XZ plane
            sec = [
                (wx, wy, wz - cz),       # leading edge (-Z)
                (wx + tx, wy, wz),       # +X outer/inner face
                (wx, wy, wz + cz),       # trailing edge (+Z)
                (wx - tx, wy, wz),       # -X inner/outer face
            ]
            w_rings.append(sec)

        def _w_col(ri: int, sk: int) -> int:
            # Inner underside facing body gets crisp snow-white trim like real emperor flippers!
            inner_k = (0, 1) if side < 0.0 else (2, 3)
            return WHITE if sk in inner_k else NAVY

        _add_sculpt_loft(bm_w, cl_w, w_rings, NAVY, face_color_fn=_w_col)
        _finalize_fauna_mesh(
            w_name, bm_w, cl_w, mat_std,
            parent=peng_root,
            local_pos_three=(side * 0.175, 0.62, -0.01),
            ground_ao=False,
        )

    return peng_root


# ---------------------------------------------------------------------------
# 5. `fauna_polar_bear` + child `fauna_polar_bear_head` (Arctic Snow Zones)
# ---------------------------------------------------------------------------
def _build_polar_bear(mat_std: bpy.types.Material) -> bpy.types.Object:
    FUR = 0xF5F9FD
    FUR_WARM = 0xEBF1F6
    FUR_SHADE = 0xD2E0EC
    NOSE = 0x202630
    PAW_PAD = 0x353D4B

    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")

    # Sturdy sculpted polar bear torso (facing -Z, grounded at y = 0.0)
    torso_rings = [
        _ring_xy_at_z(0.0, 0.72, 0.78, 0.24, 0.22, 0.20, segs=8),   # rounded rump
        _ring_xy_at_z(0.0, 0.74, 0.56, 0.38, 0.34, 0.31, segs=8),   # hind quarters
        _ring_xy_at_z(0.0, 0.72, 0.16, 0.41, 0.35, 0.34, segs=8),   # broad barrel belly
        _ring_xy_at_z(0.0, 0.78, -0.26, 0.43, 0.38, 0.33, segs=8),  # muscular arctic shoulder hump
        _ring_xy_at_z(0.0, 0.80, -0.60, 0.32, 0.30, 0.27, segs=8),  # sturdy chest
        _ring_xy_at_z(0.0, 0.82, -0.78, 0.22, 0.22, 0.20, segs=8),  # neck root
    ]

    def _bear_col(ri: int, sk: int) -> int:
        if sk in (3, 4, 5):
            return FUR_SHADE
        return FUR if ri >= 2 else FUR_WARM

    _add_sculpt_loft(bm, cl, torso_rings, FUR, face_color_fn=_bear_col, cap_start_hex=FUR_WARM, cap_end_hex=FUR)

    # Cute round polar bear puff tail at rear (+Z)
    tail_rings = [
        _ring_xy_at_z(0.0, 0.76, 0.74, 0.10, 0.10, 0.10, segs=6),
        _ring_xy_at_z(0.0, 0.72, 0.88, 0.11, 0.11, 0.11, segs=6),
        _ring_xy_at_z(0.0, 0.68, 0.96, 0.05, 0.05, 0.05, segs=6),
    ]
    _add_sculpt_loft(bm, cl, tail_rings, FUR, cap_end_hex=FUR_SHADE)

    # Four sturdy pillar-like legs + broad snow paws + -0.12m anchor pads
    for sx in (-1.0, 1.0):
        for lx_off, lz_top, lz_bot in ((0.24, -0.44, -0.48), (0.25, 0.48, 0.44)):
            lx = sx * lx_off
            _add_faceted_tube(
                bm, cl,
                [
                    (lx, 0.66, lz_top),
                    (lx * 1.02, 0.40, (lz_top + lz_bot) * 0.5),
                    (lx, 0.14, lz_bot),
                    (lx, 0.02, lz_bot - 0.04),
                ],
                [0.165, 0.140, 0.125, 0.142],
                segs=7,
                hex_col=FUR_WARM,
                face_color_fn=lambda ri, _k: (FUR, FUR_WARM, FUR_SHADE)[min(ri, 2)],
            )
            # Broad front-extended paw pad
            paw_rings = [
                _ring_xy_at_z(lx, 0.06, lz_bot + 0.04, 0.12, 0.06, 0.06, segs=6),
                _ring_xy_at_z(lx, 0.05, lz_bot - 0.12, 0.13, 0.05, 0.05, segs=6),
                _ring_xy_at_z(lx, 0.035, lz_bot - 0.21, 0.08, 0.035, 0.035, segs=6),
            ]
            _add_sculpt_loft(bm, cl, paw_rings, FUR_SHADE, cap_end_hex=PAW_PAD)
            _add_anchor_pad(bm, cl, lx, lz_bot - 0.04, 0.085, FUR_SHADE)

    bear_root = _finalize_fauna_mesh("fauna_polar_bear", bm, cl, mat_std, ground_ao=True, ao_height=0.45)

    # Child: `fauna_polar_bear_head` pivoted at neck (0, 0.84, -0.74)
    bm_h = bmesh.new()
    cl_h = bm_h.loops.layers.float_color.new("Col")
    head_rings = [
        _ring_xy_at_z(0.0, 0.00, 0.08, 0.21, 0.21, 0.20, segs=8),    # neck join
        _ring_xy_at_z(0.0, 0.05, -0.10, 0.225, 0.22, 0.20, segs=8),  # full cheeks & skull
        _ring_xy_at_z(0.0, 0.03, -0.28, 0.155, 0.145, 0.135, segs=8),# tapered bridge of snout
        _ring_xy_at_z(0.0, 0.00, -0.44, 0.105, 0.095, 0.090, segs=8),# muzzle tip
        _ring_xy_at_z(0.0, 0.00, -0.50, 0.055, 0.048, 0.045, segs=8),# nose button
    ]
    _add_sculpt_loft(
        bm_h, cl_h, head_rings, FUR,
        face_color_fn=lambda ri, sk: NOSE if ri == 3 else (FUR_SHADE if sk in (3, 4, 5) else FUR),
        cap_start_hex=FUR_WARM, cap_end_hex=NOSE,
    )
    # Round polar bear ears
    for sx in (-1.0, 1.0):
        ear_rings = [
            _ring_xy_at_z(sx * 0.16, 0.20, -0.04, 0.068, 0.068, 0.055, segs=6),
            _ring_xy_at_z(sx * 0.18, 0.24, -0.06, 0.058, 0.058, 0.048, segs=6),
            _ring_xy_at_z(sx * 0.18, 0.24, -0.09, 0.028, 0.028, 0.024, segs=6),
        ]
        _add_sculpt_loft(bm_h, cl_h, ear_rings, FUR, cap_end_hex=FUR_SHADE)
        _add_eye_bead(bm_h, cl_h, (sx * 0.135, 0.10, -0.23), 0.024)

    _finalize_fauna_mesh(
        "fauna_polar_bear_head", bm_h, cl_h, mat_std,
        parent=bear_root, local_pos_three=(0.0, 0.84, -0.74), ground_ao=False,
    )
    return bear_root


# ---------------------------------------------------------------------------
# 6. `fauna_camel` + child `fauna_camel_head` (Desert Plains & Red-Rock Canyon)
# ---------------------------------------------------------------------------
def _build_camel(mat_std: bpy.types.Material) -> bpy.types.Object:
    SAND = 0xD9A462
    SAND_LIGHT = 0xEBC993
    SAND_DARK = 0xB37E44
    BLANKET_RED = 0xD84C38
    BLANKET_TEAL = 0x35A4AE
    HOOF = 0x4A3A2E

    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")

    # Sculpted desert camel torso with twin-peaked hump silhouette + colorful woven saddle blanket!
    torso_rings = [
        _ring_xy_at_z(0.0, 1.18, 0.78, 0.18, 0.18, 0.16, segs=8),    # rump
        _ring_xy_at_z(0.0, 1.24, 0.44, 0.34, 0.44, 0.28, segs=8),    # rear hump rise
        _ring_xy_at_z(0.0, 1.28, 0.12, 0.38, 0.62, 0.30, segs=8),    # central prominent hump crest
        _ring_xy_at_z(0.0, 1.24, -0.22, 0.36, 0.46, 0.29, segs=8),   # front shoulder slope
        _ring_xy_at_z(0.0, 1.18, -0.58, 0.29, 0.30, 0.26, segs=8),   # deep chest
        _ring_xy_at_z(0.0, 1.12, -0.78, 0.19, 0.20, 0.18, segs=8),   # lower neck root
    ]

    def _camel_col(ri: int, sk: int) -> int:
        # Colorful woven desert blanket draped cleanly across mid-hump!
        if ri == 2 and sk in (0, 1, 2, 6, 7):
            return BLANKET_RED if sk in (0, 1, 7) else BLANKET_TEAL
        if sk in (3, 4, 5):
            return SAND_LIGHT
        return SAND_DARK if ri in (1, 2) and sk == 0 else SAND

    _add_sculpt_loft(bm, cl, torso_rings, SAND, face_color_fn=_camel_col, cap_start_hex=SAND_DARK, cap_end_hex=SAND)

    # Swishy tufted desert tail
    _add_faceted_tube(
        bm, cl,
        [(0.0, 1.18, 0.76), (0.0, 0.96, 0.90), (0.0, 0.70, 0.94), (0.0, 0.56, 0.96)],
        [0.045, 0.032, 0.024, 0.055],
        segs=5, hex_col=SAND_DARK,
    )

    # Four tall graceful desert camel legs with padded hooves & -0.12m anchor pads
    for sx in (-1.0, 1.0):
        for lx_off, lz_top, lz_mid, lz_bot in (
            (0.21, -0.46, -0.44, -0.48),
            (0.22, 0.52, 0.60, 0.50),
        ):
            lx = sx * lx_off
            _add_faceted_tube(
                bm, cl,
                [(lx, 1.08, lz_top), (lx, 0.62, lz_mid), (lx, 0.16, lz_bot), (lx, 0.0, lz_bot - 0.02)],
                [0.105, 0.070, 0.055, 0.082],
                segs=6,
                hex_col=SAND,
                face_color_fn=lambda ri, _k: (SAND, SAND_LIGHT, HOOF)[min(ri, 2)],
            )
            _add_anchor_pad(bm, cl, lx, lz_bot - 0.02, 0.060, HOOF)

    camel_root = _finalize_fauna_mesh("fauna_camel", bm, cl, mat_std, ground_ao=True, ao_height=0.55)

    # Child: `fauna_camel_head` (graceful U/S-curved neck + desert head pivoted at chest (0, 1.12, -0.74))
    bm_h = bmesh.new()
    cl_h = bm_h.loops.layers.float_color.new("Col")
    _add_faceted_tube(
        bm_h, cl_h,
        [
            (0.0, 0.00, 0.04),
            (0.0, -0.06, -0.22),
            (0.0, 0.18, -0.42),
            (0.0, 0.52, -0.48),
            (0.0, 0.78, -0.52),
        ],
        [0.16, 0.135, 0.12, 0.11, 0.105],
        segs=7,
        hex_col=SAND,
        face_color_fn=lambda ri, _k: (SAND, SAND_LIGHT, SAND, SAND)[min(ri, 3)],
    )
    head_rings = [
        _ring_xy_at_z(0.0, 0.82, -0.44, 0.115, 0.125, 0.11, segs=7),
        _ring_xy_at_z(0.0, 0.84, -0.60, 0.125, 0.13, 0.11, segs=7),
        _ring_xy_at_z(0.0, 0.80, -0.80, 0.088, 0.092, 0.082, segs=7),
        _ring_xy_at_z(0.0, 0.77, -0.96, 0.068, 0.070, 0.062, segs=7),
    ]
    _add_sculpt_loft(bm_h, cl_h, head_rings, SAND_LIGHT, cap_start_hex=SAND, cap_end_hex=SAND_DARK)
    for sx in (-1.0, 1.0):
        _add_beveled_box(bm_h, cl_h, (sx * 0.11, 0.94, -0.50), (0.06, 0.09, 0.06), SAND_DARK)
        _add_eye_bead(bm_h, cl_h, (sx * 0.105, 0.86, -0.65), 0.020)

    _finalize_fauna_mesh(
        "fauna_camel_head", bm_h, cl_h, mat_std,
        parent=camel_root, local_pos_three=(0.0, 1.12, -0.74), ground_ao=False,
    )
    return camel_root


# ---------------------------------------------------------------------------
# 7. `fauna_sheep` + child `fauna_sheep_head` (Lush Meadows & Flower Hills)
# ---------------------------------------------------------------------------
def _build_sheep(mat_std: bpy.types.Material) -> bpy.types.Object:
    WOOL = 0xFBF6EB
    WOOL_SHADE = 0xE6DEC9
    FACE = 0x3A3432
    FACE_EAR = 0x4E4644

    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")

    # Plump fluffy faceted cloud-wool sheep body
    wool_rings = [
        _ring_xy_at_z(0.0, 0.56, 0.54, 0.16, 0.15, 0.14, segs=8),
        _ring_xy_at_z(0.0, 0.58, 0.34, 0.34, 0.31, 0.29, segs=8),
        _ring_xy_at_z(0.0, 0.60, 0.02, 0.38, 0.34, 0.32, segs=8),
        _ring_xy_at_z(0.0, 0.59, -0.30, 0.35, 0.32, 0.30, segs=8),
        _ring_xy_at_z(0.0, 0.56, -0.50, 0.21, 0.20, 0.18, segs=8),
    ]
    _add_sculpt_loft(
        bm, cl, wool_rings, WOOL,
        face_color_fn=lambda ri, sk: WOOL_SHADE if sk in (3, 4, 5) else WOOL,
        cap_start_hex=WOOL_SHADE, cap_end_hex=WOOL,
    )
    # Fluffy wool bobtail
    _add_beveled_box(bm, cl, (0.0, 0.55, 0.58), (0.14, 0.15, 0.16), WOOL_SHADE)

    # Four slender charcoal legs + -0.12m anchor pads
    for sx in (-1.0, 1.0):
        for lx_off, lz in ((0.16, -0.28), (0.17, 0.30)):
            lx = sx * lx_off
            _add_faceted_tube(
                bm, cl,
                [(lx, 0.42, lz), (lx, 0.18, lz), (lx, 0.0, lz)],
                [0.062, 0.048, 0.044],
                segs=6, hex_col=FACE,
            )
            _add_anchor_pad(bm, cl, lx, lz, 0.042, FACE)

    sheep_root = _finalize_fauna_mesh("fauna_sheep", bm, cl, mat_std, ground_ao=True, ao_height=0.35)

    # Child: `fauna_sheep_head` pivoted at front fleece (0, 0.62, -0.46)
    bm_h = bmesh.new()
    cl_h = bm_h.loops.layers.float_color.new("Col")
    head_rings = [
        _ring_xy_at_z(0.0, 0.02, 0.04, 0.13, 0.13, 0.12, segs=7),
        _ring_xy_at_z(0.0, 0.02, -0.10, 0.135, 0.13, 0.12, segs=7),
        _ring_xy_at_z(0.0, -0.02, -0.24, 0.095, 0.09, 0.085, segs=7),
        _ring_xy_at_z(0.0, -0.04, -0.32, 0.055, 0.05, 0.048, segs=7),
    ]
    _add_sculpt_loft(bm_h, cl_h, head_rings, FACE, cap_start_hex=FACE, cap_end_hex=FACE)
    # Fluffy wool forelock puff on top of crown
    _add_beveled_box(bm_h, cl_h, (0.0, 0.14, -0.06), (0.19, 0.11, 0.18), WOOL)
    # Cute drooping sheep ears & bright expressive eyes
    for sx in (-1.0, 1.0):
        _add_beveled_box(bm_h, cl_h, (sx * 0.16, 0.02, -0.08), (0.12, 0.055, 0.075), FACE_EAR)
        _add_eye_bead(bm_h, cl_h, (sx * 0.095, 0.05, -0.17), 0.022, ring_hex=WOOL)

    _finalize_fauna_mesh(
        "fauna_sheep_head", bm_h, cl_h, mat_std,
        parent=sheep_root, local_pos_three=(0.0, 0.62, -0.46), ground_ao=False,
    )
    return sheep_root


def build_all_fauna() -> dict[str, bpy.types.Object]:
    mat_std = _make_vertex_color_material("Mat_Fauna_Matte", roughness=0.86, metallic=0.0)
    return {
        "fauna_deer": _build_deer(mat_std),
        "fauna_flamingo": _build_flamingo(mat_std),
        "fauna_heron": _build_heron(mat_std),
        "fauna_penguin": _build_wild_penguin(mat_std),
        "fauna_polar_bear": _build_polar_bear(mat_std),
        "fauna_camel": _build_camel(mat_std),
        "fauna_sheep": _build_sheep(mat_std),
    }


def _stack_pngs_vertical(top_path: Path, bot_path: Path, out_path: Path) -> None:
    img_t = bpy.data.images.load(str(top_path))
    img_b = bpy.data.images.load(str(bot_path))
    w, ht = img_t.size[0], img_t.size[1]
    hb = img_b.size[1]
    px_t = np.empty(w * ht * 4, dtype=np.float32)
    px_b = np.empty(w * hb * 4, dtype=np.float32)
    img_t.pixels.foreach_get(px_t)
    img_b.pixels.foreach_get(px_b)
    combined = np.concatenate([px_b.reshape(hb, w, 4), px_t.reshape(ht, w, 4)], axis=0)
    out_img = bpy.data.images.new("FaunaShowcaseComposite", width=w, height=ht + hb, alpha=True)
    out_img.pixels.foreach_set(combined.ravel())
    out_img.filepath_raw = str(out_path)
    out_img.file_format = "PNG"
    out_img.save()
    for im in (img_t, img_b, out_img):
        bpy.data.images.remove(im)


def _render_fauna_showcase(fauna: dict[str, bpy.types.Object]) -> Path:
    """Render 2-row close-up wildlife studio showcase (`11_fauna_showcase.png`): Front-3/4 + Side Profile."""
    PREVIEW_DIR.mkdir(parents=True, exist_ok=True)
    order = (
        "fauna_deer",
        "fauna_flamingo",
        "fauna_heron",
        "fauna_penguin",
        "fauna_polar_bear",
        "fauna_camel",
        "fauna_sheep",
    )
    xs = (-4.5, -3.0, -1.6, -0.25, 1.15, 2.85, 4.35)

    for name, x in zip(order, xs):
        fauna[name].location = to_bl(x, 0.0, 0.0)

    # Studio ground plane exactly at y = 0.0 (anchor pads at y = -0.12 sit cleanly below!)
    bm_fl = bmesh.new()
    cl_fl = bm_fl.loops.layers.float_color.new("Col")
    _add_beveled_box(bm_fl, cl_fl, (0.0, -0.16, 0.0), (16.0, 0.32, 10.0), 0xE6EDE4)
    me_fl = bpy.data.meshes.new("FaunaStudioFloor")
    bm_fl.to_mesh(me_fl)
    bm_fl.free()
    me_fl.materials.append(_make_vertex_color_material("Mat_FaunaStudioFloor", roughness=0.92))
    fl_obj = bpy.data.objects.new("FaunaStudioFloor", me_fl)
    bpy.context.collection.objects.link(fl_obj)

    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 36
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
    scene.render.resolution_x = 1440
    scene.render.resolution_y = 520
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = 0.18

    world = bpy.data.worlds.new("FaunaStudioWorld")
    scene.world = world
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.78, 0.89, 0.96, 1.0)
    bg.inputs["Strength"].default_value = 0.72

    sun_d = bpy.data.lights.new("FaunaKeySun", type="SUN")
    sun_d.energy = 3.8
    sun_d.color = (1.0, 0.96, 0.88)
    sun_d.angle = math.radians(2.8)
    sun_o = bpy.data.objects.new("FaunaKeySun", sun_d)
    sun_o.location = to_bl(-4.0, 7.0, 5.0)
    sun_o.rotation_euler = (to_bl(0, 0.7, 0) - sun_o.location).normalized().to_track_quat("-Z", "Y").to_euler("XYZ")
    bpy.context.collection.objects.link(sun_o)

    cam_d = bpy.data.cameras.new("FaunaCam")
    cam_d.lens = 38.0
    cam_o = bpy.data.objects.new("FaunaCam", cam_d)
    cam_o.location = to_bl(0.0, 1.85, 13.4)
    cam_o.rotation_euler = (to_bl(0.0, 0.85, 0.0) - cam_o.location).normalized().to_track_quat("-Z", "Y").to_euler("XYZ")
    bpy.context.collection.objects.link(cam_o)
    scene.camera = cam_o

    # Pass 1: Front-3/4 Hero Lineup (slight playful head/wing pose for preview, restored right after!)
    saved_child_rots: list[tuple[bpy.types.Object, Euler]] = []
    for child_name, rot_bl in (
        ("fauna_deer_head", Euler((0.0, 0.0, 0.18), "XYZ")),
        ("fauna_penguin_wing_l", Euler((0.0, 0.35, 0.0), "XYZ")),
        ("fauna_penguin_wing_r", Euler((0.0, -0.35, 0.0), "XYZ")),
    ):
        co = bpy.data.objects.get(child_name)
        if co:
            saved_child_rots.append((co, co.rotation_euler.copy()))
            co.rotation_euler = rot_bl

    for name in order:
        fauna[name].rotation_euler = Euler((0.0, 0.0, math.radians(-145.0)), "XYZ")
    tmp_front = PREVIEW_DIR / "_tmp_fauna_front.png"
    scene.render.filepath = str(tmp_front)
    bpy.ops.render.render(write_still=True)

    # Pass 2: Clean Side Profile Lineup (shows grazing neck pivot, S-curve necks, tucked flamingo leg, heron plume!)
    for co, orig in saved_child_rots:
        co.rotation_euler = orig
    for name in order:
        fauna[name].rotation_euler = Euler((0.0, 0.0, math.radians(-85.0)), "XYZ")
    tmp_side = PREVIEW_DIR / "_tmp_fauna_side.png"
    scene.render.filepath = str(tmp_side)
    bpy.ops.render.render(write_still=True)

    out_png = PREVIEW_DIR / "11_fauna_showcase.png"
    _stack_pngs_vertical(tmp_front, tmp_side, out_png)
    tmp_front.unlink(missing_ok=True)
    tmp_side.unlink(missing_ok=True)
    print(f"[Preview] Rendered fauna showcase -> {out_png}")

    # Restore exact (0,0,0) rest transforms & remove temporary studio objects before GLB export!
    for r in fauna.values():
        r.location = Vector((0.0, 0.0, 0.0))
        r.rotation_euler = Euler((0.0, 0.0, 0.0), "XYZ")
    for tmp in (fl_obj, sun_o, cam_o):
        bpy.data.objects.remove(tmp, do_unlink=True)
    return out_png


def main() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    fauna = build_all_fauna()

    # Verify exact exported node contract & zero NaN vertices
    expected = (
        "fauna_deer", "fauna_deer_head",
        "fauna_flamingo", "fauna_flamingo_head",
        "fauna_heron", "fauna_heron_head",
        "fauna_penguin", "fauna_penguin_wing_l", "fauna_penguin_wing_r",
        "fauna_polar_bear", "fauna_polar_bear_head",
        "fauna_camel", "fauna_camel_head",
        "fauna_sheep", "fauna_sheep_head",
    )
    all_names = {o.name for o in bpy.data.objects}
    for req in expected:
        assert req in all_names, f"Missing required fauna node {req}"

    total_tris = 0
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        me = obj.data
        coords = np.empty(len(me.vertices) * 3, dtype=np.float32)
        me.vertices.foreach_get("co", coords)
        if not np.all(np.isfinite(coords)):
            raise AssertionError(f"Fauna mesh {obj.name} has NaN/Inf vertices")
        me.calc_loop_triangles()
        total_tris += len(me.loop_triangles)

    # Render close-up showcase (restores all roots cleanly to origin rest pose before export!)
    _render_fauna_showcase(fauna)

    # Save master .blend
    blend_path = OUT_DIR / "pelican_fauna.blend"
    bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))
    print(f"[Export] Saved fauna blend -> {blend_path}")

    # Export Draco L6 pelican_fauna.glb
    glb_path = OUT_DIR / "pelican_fauna.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(glb_path),
        export_format="GLB",
        export_yup=True,
        export_texcoords=False,
        export_normals=True,
        export_attributes=True,
        export_materials="EXPORT",
        export_apply=False,  # Preserve exact child local pivots for head/wing articulation!
        export_lights=False,
        export_cameras=False,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )
    size_bytes = glb_path.stat().st_size
    print(f"[Export] {glb_path} -> 7 articulated fauna, {total_tris} total tris, {size_bytes / 1024:.1f} KB")
    if size_bytes > 420 * 1024:
        raise AssertionError(f"pelican_fauna.glb ({size_bytes / 1024:.1f} KB) exceeds 420 KB budget!")
    print("[DONE] Step 3 Articulated Roadside Wildlife GLB build complete!")


if __name__ == "__main__":
    main()

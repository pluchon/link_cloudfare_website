"""Blender 5.3 headless sculpted collectibles & power-ups builder (`pelican_items.glb`).

Art Direction (Step 2 Unified Storybook Faceted Low-Poly Sculptures):
- Matches `pelican_pkg/props_lib.py` crisp planar-faceted storybook craft (`smooth=False`,
  beveled planar facets, warm-top / cool-underside painterly vertex shading, matte-satin
  `roughness=0.58` for readable shine without any inflated plastic balloon look).
- 100% self-contained (zero dependency on `build_riders.py`).

CRITICAL GLTF CONTRACT:
- Every item uses ONE single vertex-colored material (`Mat_Item_Unified`) so glTF 2.0 exports
  each item as ONE unified single `Mesh` (`Primitives created: 1`) named EXACTLY:
  `item_fish`, `item_gold_fish`, `item_bolt`, `item_chili`, `item_rocket`, `item_magnet`, `item_ring`.
  (Zero multi-primitive Group splitting, 100% compatible with Three.js InstancedMesh!)

Run:
    "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" --background --python-exit-code 1 --python scripts/pelican-blender/build_items.py
"""

from __future__ import annotations

import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from pelican_pkg.layout import OUT_DIR
from pelican_pkg.terrain import (
    _hex_to_srgb,
    _link_obj,
    _make_vertex_color_material,
    _set_smooth,
    _srgb_rgb_to_linear_rgba,
    to_bl,
)

PREVIEW_DIR = OUT_DIR / "preview"


# ---------------------------------------------------------------------------
# Self-contained faceted low-poly BMesh sculpting helpers (Three.js Y-up coords)
# ---------------------------------------------------------------------------


def _hex_to_lin_rgba(h: int) -> tuple[float, float, float, float]:
    return _srgb_rgb_to_linear_rgba(*_hex_to_srgb(h))


def _color_faces(
    faces: list[bmesh.types.BMFace],
    col_lay: object,
    hex_col: int,
    mat_idx: int = 0,
) -> None:
    lin = _hex_to_lin_rgba(hex_col)
    for f in faces:
        if not f.is_valid:
            continue
        f.material_index = mat_idx
        for lp in f.loops:
            lp[col_lay] = lin


def _add_face_safe(
    bm: bmesh.types.BMesh,
    verts: list[bmesh.types.BMVert] | tuple[bmesh.types.BMVert, ...],
) -> bmesh.types.BMFace | None:
    try:
        return bm.faces.new(verts)
    except ValueError:
        return None


def _add_faceted_loft(
    bm: bmesh.types.BMesh,
    col_lay: object,
    rings: list[list[tuple[float, float, float]]],
    face_color_fn,
    cap_start: bool = True,
    cap_end: bool = True,
    closed_loop: bool = False,
    start_tip: tuple[float, float, float] | None = None,
    end_tip: tuple[float, float, float] | None = None,
) -> None:
    """Loft a list of N-vertex Three.js cross-section rings into crisp planar quad facets.

    `face_color_fn(ring_idx, seg_idx)` returns hex color for the quad between `ring_idx` and `ring_idx + 1`.
    Optional `start_tip` / `end_tip` caps the ends with a pointed faceted pyramid tip instead of a flat cap.
    """
    bm_rings: list[list[bmesh.types.BMVert]] = [
        [bm.verts.new(to_bl(*p)) for p in ring] for ring in rings
    ]
    n_rings = len(bm_rings)
    n_segs = len(bm_rings[0])
    pair_count = n_rings if closed_loop else n_rings - 1

    for i in range(pair_count):
        r0 = bm_rings[i]
        r1 = bm_rings[(i + 1) % n_rings]
        for k in range(n_segs):
            k2 = (k + 1) % n_segs
            f = _add_face_safe(bm, (r0[k], r0[k2], r1[k2], r1[k]))
            if f is not None:
                _color_faces([f], col_lay, face_color_fn(i, k))

    if not closed_loop:
        if start_tip is not None:
            tip_v = bm.verts.new(to_bl(*start_tip))
            r0 = bm_rings[0]
            for k in range(n_segs):
                k2 = (k + 1) % n_segs
                f = _add_face_safe(bm, (tip_v, r0[k2], r0[k]))
                if f is not None:
                    _color_faces([f], col_lay, face_color_fn(0, k))
        elif cap_start:
            f = _add_face_safe(bm, list(reversed(bm_rings[0])))
            if f is not None:
                _color_faces([f], col_lay, face_color_fn(0, 0))

        if end_tip is not None:
            tip_v = bm.verts.new(to_bl(*end_tip))
            rl = bm_rings[-1]
            for k in range(n_segs):
                k2 = (k + 1) % n_segs
                f = _add_face_safe(bm, (rl[k], rl[k2], tip_v))
                if f is not None:
                    _color_faces([f], col_lay, face_color_fn(n_rings - 2, k))
        elif cap_end:
            f = _add_face_safe(bm, bm_rings[-1])
            if f is not None:
                _color_faces([f], col_lay, face_color_fn(max(0, n_rings - 2), 0))


def _add_faceted_fin(
    bm: bmesh.types.BMesh,
    col_lay: object,
    root_a: tuple[float, float, float],
    root_b: tuple[float, float, float],
    tip_a: tuple[float, float, float],
    tip_b: tuple[float, float, float],
    thickness: float,
    normal_hint: tuple[float, float, float],
    hex_col: int,
    edge_hex: int | None = None,
) -> None:
    """Create a crisp diamond-thickened volumetric faceted fin blade (never zero-thickness paper!)."""
    ra, rb, ta, tb = Vector(root_a), Vector(root_b), Vector(tip_a), Vector(tip_b)
    nh = Vector(normal_hint).normalized()
    # Center ridge point slightly proud of mid-blade for crisp airfoil facets
    mid_root = (ra + rb) * 0.5
    mid_tip = (ta + tb) * 0.5
    mid_c = mid_root.lerp(mid_tip, 0.42)

    half_t = thickness * 0.5
    tip_t = thickness * 0.16

    v_ra = bm.verts.new(to_bl(*ra))
    v_rb = bm.verts.new(to_bl(*rb))
    v_ta = bm.verts.new(to_bl(*ta))
    v_tb = bm.verts.new(to_bl(*tb))
    v_pos = bm.verts.new(to_bl(*(mid_c + nh * half_t)))
    v_neg = bm.verts.new(to_bl(*(mid_c - nh * half_t)))
    v_mr_p = bm.verts.new(to_bl(*(mid_root + nh * (half_t * 0.85))))
    v_mr_n = bm.verts.new(to_bl(*(mid_root - nh * (half_t * 0.85))))
    v_mt_p = bm.verts.new(to_bl(*(mid_tip + nh * tip_t)))
    v_mt_n = bm.verts.new(to_bl(*(mid_tip - nh * tip_t)))

    main_faces: list[bmesh.types.BMFace] = []
    tip_faces: list[bmesh.types.BMFace] = []
    for tri in (
        (v_ra, v_mr_p, v_pos),
        (v_mr_p, v_rb, v_pos),
        (v_ra, v_pos, v_ta),
        (v_rb, v_tb, v_pos),
        (v_ra, v_neg, v_mr_n),
        (v_mr_n, v_neg, v_rb),
        (v_ra, v_ta, v_neg),
        (v_rb, v_neg, v_tb),
        (v_ra, v_mr_n, v_mr_p),
        (v_rb, v_mr_p, v_mr_n),
    ):
        f = _add_face_safe(bm, tri)
        if f is not None:
            main_faces.append(f)

    for tri in (
        (v_pos, v_mt_p, v_ta),
        (v_pos, v_tb, v_mt_p),
        (v_neg, v_ta, v_mt_n),
        (v_neg, v_mt_n, v_tb),
        (v_ta, v_mt_p, v_mt_n),
        (v_tb, v_mt_n, v_mt_p),
    ):
        f = _add_face_safe(bm, tri)
        if f is not None:
            tip_faces.append(f)

    _color_faces(main_faces, col_lay, hex_col)
    _color_faces(tip_faces, col_lay, edge_hex if edge_hex is not None else hex_col)


def _add_faceted_bead(
    bm: bmesh.types.BMesh,
    col_lay: object,
    center: tuple[float, float, float],
    scale: tuple[float, float, float],
    hex_col: int,
    subdiv: int = 1,
) -> None:
    """Crisp faceted icosphere gem/eye bead."""
    ret = bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0)
    verts = ret["verts"]
    mat = Matrix.Translation(to_bl(*center)) @ Matrix.Diagonal((scale[0], scale[2], scale[1], 1.0))
    bmesh.ops.transform(bm, matrix=mat, verts=verts)
    vset = set(verts)
    faces = [f for f in bm.faces if f.is_valid and all(v in vset for v in f.verts)]
    _color_faces(faces, col_lay, hex_col)


def _add_beveled_box(
    bm: bmesh.types.BMesh,
    col_lay: object,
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
    live_verts = [v for v in vset if v.is_valid]
    rx, ry, rz = rot_xyz
    r_mat = Matrix.Rotation(ry, 4, "Z") @ Matrix.Rotation(-rx, 4, "X") @ Matrix.Rotation(-rz, 4, "Y")
    bmesh.ops.transform(bm, matrix=Matrix.Translation(to_bl(*center)) @ r_mat, verts=live_verts)
    vset_live = set(live_verts)
    faces = [f for f in bm.faces if f.is_valid and all(v in vset_live for v in f.verts)]
    _color_faces(faces, col_lay, hex_col)


def _add_faceted_ring_disc(
    bm: bmesh.types.BMesh,
    col_lay: object,
    center: tuple[float, float, float],
    axis: str,
    r_inner: float,
    r_outer: float,
    depth: float,
    segs: int,
    hex_col: int,
) -> None:
    """Beveled polygonal ring/bezel centered at `center`, oriented along Three.js axis 'X'/'Y'/'Z'."""
    cx, cy, cz = center
    hd = depth * 0.5
    chamfer = min((r_outer - r_inner) * 0.26, hd * 0.45)

    # 4-point beveled rectangular ring profile in (r, axial)
    prof = [
        (r_inner, -hd),
        (r_outer - chamfer, -hd),
        (r_outer, -hd + chamfer),
        (r_outer, hd - chamfer),
        (r_outer - chamfer, hd),
        (r_inner, hd),
    ]

    rings: list[list[tuple[float, float, float]]] = []
    for k in range(segs):
        ang = (math.tau * k) / segs
        ca, sa = math.cos(ang), math.sin(ang)
        ring: list[tuple[float, float, float]] = []
        for rad, ax in prof:
            if axis == "Z":
                ring.append((cx + ca * rad, cy + sa * rad, cz + ax))
            elif axis == "Y":
                ring.append((cx + ca * rad, cy + ax, cz + sa * rad))
            else:
                ring.append((cx + ax, cy + ca * rad, cz + sa * rad))
        rings.append(ring)

    _add_faceted_loft(bm, col_lay, rings, lambda _i, _k: hex_col, closed_loop=True)


def _sweep_profile_along_path(
    bm: bmesh.types.BMesh,
    col_lay: object,
    points: list[tuple[float, float, float]],
    profile_2d: list[tuple[float, float]],
    scales: list[float],
    face_color_fn,
    cap_start: bool = True,
    cap_end: bool = True,
    end_tip: tuple[float, float, float] | None = None,
    init_up: tuple[float, float, float] = (0.0, 0.0, 1.0),
) -> None:
    """Sweep a 2D (u, v) profile polygon along a 3D Three.js curve using parallel-transport frames."""
    pts = [Vector(p) for p in points]
    prev_n = Vector(init_up).normalized()
    rings: list[list[tuple[float, float, float]]] = []

    for i, p in enumerate(pts):
        if i == 0:
            tan = (pts[1] - pts[0]).normalized()
        elif i == len(pts) - 1:
            tan = (pts[-1] - pts[-2]).normalized()
        else:
            tan = (pts[i + 1] - pts[i - 1]).normalized()

        n = prev_n - tan * prev_n.dot(tan)
        if n.length < 1e-4:
            fallback = Vector((1.0, 0.0, 0.0)) if abs(tan.x) < 0.85 else Vector((0.0, 1.0, 0.0))
            n = (fallback - tan * fallback.dot(tan)).normalized()
        else:
            n.normalize()
        b = tan.cross(n).normalized()
        prev_n = n

        sc = scales[i]
        ring: list[tuple[float, float, float]] = []
        for u, v in profile_2d:
            wp = p + (b * u + n * v) * sc
            ring.append((float(wp.x), float(wp.y), float(wp.z)))
        rings.append(ring)

    _add_faceted_loft(
        bm,
        col_lay,
        rings,
        face_color_fn,
        cap_start=cap_start,
        cap_end=cap_end,
        end_tip=end_tip,
    )


def _offset_polygon_2d(poly: list[tuple[float, float]], inset: float) -> list[tuple[float, float]]:
    """Compute clean miter-clamped inward offset of a CCW 2D polygon."""
    n = len(poly)
    out: list[tuple[float, float]] = []
    for i in range(n):
        p_prev = Vector(poly[(i - 1) % n])
        p_curr = Vector(poly[i])
        p_next = Vector(poly[(i + 1) % n])

        e1 = (p_curr - p_prev).normalized()
        e2 = (p_next - p_curr).normalized()
        # Inward unit normals for CCW polygon: (-ey, ex)
        n1 = Vector((-e1.y, e1.x))
        n2 = Vector((-e2.y, e2.x))

        bis = n1 + n2
        if bis.length < 1e-5:
            offset_vec = n1 * inset
        else:
            bis.normalize()
            denom = max(0.36, bis.dot(n1))  # Clamp sharp spear miter cleanly
            offset_vec = bis * (inset / denom)
        np_pt = p_curr + offset_vec
        out.append((float(np_pt.x), float(np_pt.y)))
    return out


def _finalize_item(
    name: str,
    bm: bmesh.types.BMesh,
    col_lay: object,
    mat_unified: bpy.types.Material,
    unlit_richness: float = 1.0,
) -> bpy.types.Object:
    """Finalize single-material faceted collectible mesh with warm-top / cool-underside painterly shading.

    Note: `item_gold_fish` and `item_ring` use Three.js unlit `glowMat` at runtime, so passing
    `unlit_richness=1.35` bakes slightly stronger painterly facet contrast into vertex colors!
    """
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.normal_update()

    # Key direction in Blender Z-up space corresponding to Three.js (+0.38, +0.78, +0.49)
    key_dir = Vector((0.38, -0.49, 0.78)).normalized()

    for f in bm.faces:
        f.material_index = 0
        # Blender Z is Three.js Y-up
        nz = float(f.normal.z)
        key_dot = float(f.normal.dot(key_dir))

        # Warm sunlit upward facet bias + cool-sky underside shading (matching props_lib.py craft)
        if nz >= 0.0:
            warm_r = 1.0 + 0.095 * nz * unlit_richness
            warm_g = 1.0 + 0.068 * nz * unlit_richness
            warm_b = 1.0 + 0.018 * nz * unlit_richness
        else:
            cool = -nz
            warm_r = 1.0 - 0.165 * cool * unlit_richness
            warm_g = 1.0 - 0.130 * cool * unlit_richness
            warm_b = 1.0 - 0.055 * cool * unlit_richness

        # Subtle facet-to-facet key modulation so neighboring planar facets separate cleanly
        facet_lift = 1.0 + 0.055 * key_dot * unlit_richness

        for lp in f.loops:
            c = lp[col_lay]
            lp[col_lay] = (
                max(0.0, min(1.0, c[0] * warm_r * facet_lift)),
                max(0.0, min(1.0, c[1] * warm_g * facet_lift)),
                max(0.0, min(1.0, c[2] * warm_b * facet_lift)),
                c[3],
            )

    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    _set_smooth(me, False)
    me.materials.append(mat_unified)
    obj = bpy.data.objects.new(name, me)
    obj.location = Vector((0.0, 0.0, 0.0))
    return _link_obj(obj)


# ---------------------------------------------------------------------------
# 1 & 2. `item_fish` & `item_gold_fish` — Storybook Faceted Diamond Fish
# ---------------------------------------------------------------------------


def _build_fish(
    name: str,
    *,
    is_gold: bool,
    mat_unified: bpy.types.Material,
) -> bpy.types.Object:
    """Crisp faceted diamond/storybook swimming fish (nose +X, tail -X, dorsal +Y)."""
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")

    # Scale: item_fish ~0.95m long, item_gold_fish ~1.10m long
    sc = 1.155 if is_gold else 1.0

    if is_gold:
        c_dorsal = 0xFFCC28
        c_flank_up = 0xFFBC1C
        c_flank_lo = 0xFFDE5E
        c_belly = 0xFFF4BC
        c_gill = 0xD97E14
        c_fin = 0xFFD844
        c_fin_tip = 0xFFF6C2
        c_crown_base = 0xDF8C18
        c_crown_gem = 0xE63638
        c_eye_rim = 0xFFF5C4
        c_eye_iris = 0x1A2034
    else:
        c_dorsal = 0xE85224
        c_flank_up = 0xF57432
        c_flank_lo = 0xFAA45A
        c_belly = 0xFFF0D0
        c_gill = 0xC63C1A
        c_fin = 0xFFB62E
        c_fin_tip = 0xFFDC6E
        c_crown_base = 0xFFB62E
        c_crown_gem = 0xFFB62E
        c_eye_rim = 0xFFEED2
        c_eye_iris = 0x1B202C

    # 8-vertex diamond-faceted body cross-section (CCW looking from +X toward -X):
    # idx 0: dorsal ridge (top)
    # idx 1: upper-right (+Z)
    # idx 2: mid-right (+Z)
    # idx 3: lower-right (+Z)
    # idx 4: ventral keel (bottom)
    # idx 5: lower-left (-Z)
    # idx 6: mid-left (-Z)
    # idx 7: upper-left (-Z)
    # Station tuple: (x, y_top, y_bot, z_mid, z_shoulder)
    stations = [
        (0.36, 0.085, -0.065, 0.075, 0.052),  # Snout bridge
        (0.24, 0.165, -0.125, 0.130, 0.095),  # Cheek / eye zone
        (0.10, 0.215, -0.175, 0.155, 0.112),  # Plump diamond shoulder
        (-0.04, 0.205, -0.168, 0.145, 0.104),  # Mid body
        (-0.18, 0.140, -0.112, 0.098, 0.070),  # Tapered flank
        (-0.30, 0.058, -0.048, 0.046, 0.032),  # Caudal wrist
    ]

    rings: list[list[tuple[float, float, float]]] = []
    for x, yt, yb, zm, zs in stations:
        ym_up = yt * 0.56
        ym_lo = yb * 0.56
        ym = (yt + yb) * 0.15
        ring = [
            (x * sc, yt * sc, 0.0),
            (x * sc, ym_up * sc, zs * sc),
            (x * sc, ym * sc, zm * sc),
            (x * sc, ym_lo * sc, zs * sc),
            (x * sc, yb * sc, 0.0),
            (x * sc, ym_lo * sc, -zs * sc),
            (x * sc, ym * sc, -zm * sc),
            (x * sc, ym_up * sc, -zs * sc),
        ]
        rings.append(ring)

    def body_color(_ri: int, seg: int) -> int:
        # seg 0, 7 = top dorsal slope; seg 1, 6 = upper flank; seg 2, 5 = lower flank; seg 3, 4 = cream belly
        if seg in (0, 7):
            return c_dorsal
        if seg in (1, 6):
            return c_flank_up
        if seg in (2, 5):
            return c_flank_lo
        return c_belly

    _add_faceted_loft(
        bm,
        cl,
        rings,
        body_color,
        cap_start=False,
        cap_end=True,
        start_tip=(0.455 * sc, 0.010 * sc, 0.0),
    )

    # Subtle sculpted gill-curve accent strips on both flanks (+Z and -Z)
    for sz in (-1.0, 1.0):
        gill_pts = [
            (0.155 * sc, 0.095 * sc, sz * 0.125 * sc),
            (0.125 * sc, 0.010 * sc, sz * 0.150 * sc),
            (0.155 * sc, -0.072 * sc, sz * 0.118 * sc),
        ]
        gill_prof = [
            (0.015 * sc, 0.0),
            (0.0, 0.014 * sc),
            (-0.015 * sc, 0.0),
            (0.0, -0.010 * sc),
        ]
        _sweep_profile_along_path(
            bm,
            cl,
            gill_pts,
            gill_prof,
            [0.7, 1.0, 0.7],
            lambda _i, _k: c_gill,
            init_up=(0.0, 0.0, sz),
        )

    # Forked V-tail fin (two crisp faceted diamond blades sweeping from caudal wrist)
    tail_reach = -0.495 if not is_gold else -0.525
    tail_spread = 0.215 if not is_gold else 0.245
    _add_faceted_fin(
        bm,
        cl,
        root_a=(-0.28 * sc, 0.045 * sc, 0.0),
        root_b=(-0.31 * sc, -0.010 * sc, 0.0),
        tip_a=(tail_reach * sc, tail_spread * sc, 0.0),
        tip_b=((-0.39 if not is_gold else -0.41) * sc, 0.020 * sc, 0.0),
        thickness=0.046 * sc,
        normal_hint=(0.0, 0.0, 1.0),
        hex_col=c_fin,
        edge_hex=c_fin_tip,
    )
    _add_faceted_fin(
        bm,
        cl,
        root_a=(-0.31 * sc, 0.010 * sc, 0.0),
        root_b=(-0.28 * sc, -0.045 * sc, 0.0),
        tip_a=((-0.39 if not is_gold else -0.41) * sc, -0.020 * sc, 0.0),
        tip_b=(tail_reach * sc, -tail_spread * sc, 0.0),
        thickness=0.046 * sc,
        normal_hint=(0.0, 0.0, 1.0),
        hex_col=c_fin,
        edge_hex=c_fin_tip,
    )

    # Dorsal fin (regular fish: sleek swept storybook fin; gold fish: regal 3-spike crown crest!)
    if is_gold:
        # Crown collar base seated cleanly into the dorsal ridge
        _add_beveled_box(
            bm,
            cl,
            center=(0.01 * sc, 0.195 * sc, 0.0),
            size=(0.27 * sc, 0.048 * sc, 0.062 * sc),
            hex_col=c_crown_base,
            bevel=0.012 * sc,
        )
        # 3 sculpted royal crown peaks (front, tall center, swept rear)
        crown_spikes = [
            ((0.13 * sc, 0.195 * sc, 0.0), (0.055 * sc, 0.195 * sc, 0.0), (0.140 * sc, 0.330 * sc, 0.0), (0.068 * sc, 0.295 * sc, 0.0)),
            ((0.060 * sc, 0.200 * sc, 0.0), (-0.035 * sc, 0.200 * sc, 0.0), (0.020 * sc, 0.380 * sc, 0.0), (-0.030 * sc, 0.345 * sc, 0.0)),
            ((-0.030 * sc, 0.190 * sc, 0.0), (-0.155 * sc, 0.145 * sc, 0.0), (-0.095 * sc, 0.320 * sc, 0.0), (-0.190 * sc, 0.260 * sc, 0.0)),
        ]
        for ra, rb, ta, tb in crown_spikes:
            _add_faceted_fin(
                bm,
                cl,
                root_a=ra,
                root_b=rb,
                tip_a=ta,
                tip_b=tb,
                thickness=0.050 * sc,
                normal_hint=(0.0, 0.0, 1.0),
                hex_col=c_fin,
                edge_hex=c_fin_tip,
            )
        # Tiny ruby crown accent gem on both sides of the royal collar
        for sz in (-1.0, 1.0):
            _add_faceted_bead(
                bm,
                cl,
                center=(0.015 * sc, 0.204 * sc, sz * 0.032 * sc),
                scale=(0.024 * sc, 0.024 * sc, 0.014 * sc),
                hex_col=c_crown_gem,
                subdiv=0,
            )
    else:
        _add_faceted_fin(
            bm,
            cl,
            root_a=(0.13 * sc, 0.195 * sc, 0.0),
            root_b=(-0.15 * sc, 0.145 * sc, 0.0),
            tip_a=(-0.02 * sc, 0.340 * sc, 0.0),
            tip_b=(-0.20 * sc, 0.265 * sc, 0.0),
            thickness=0.044 * sc,
            normal_hint=(0.0, 0.0, 1.0),
            hex_col=c_fin,
            edge_hex=c_fin_tip,
        )

    # Small ventral/anal accent fin underneath
    _add_faceted_fin(
        bm,
        cl,
        root_a=(-0.05 * sc, -0.155 * sc, 0.0),
        root_b=(-0.19 * sc, -0.105 * sc, 0.0),
        tip_a=(-0.15 * sc, -0.235 * sc, 0.0),
        tip_b=(-0.24 * sc, -0.190 * sc, 0.0),
        thickness=0.034 * sc,
        normal_hint=(0.0, 0.0, 1.0),
        hex_col=c_fin,
        edge_hex=c_fin_tip,
    )

    # Side pectoral fins (crisp swept diamond blades on ±Z)
    for sz in (-1.0, 1.0):
        _add_faceted_fin(
            bm,
            cl,
            root_a=(0.11 * sc, -0.045 * sc, sz * 0.115 * sc),
            root_b=(0.01 * sc, -0.075 * sc, sz * 0.110 * sc),
            tip_a=(-0.01 * sc, -0.095 * sc, sz * 0.255 * sc),
            tip_b=(-0.10 * sc, -0.130 * sc, sz * 0.220 * sc),
            thickness=0.036 * sc,
            normal_hint=(0.0, 1.0, 0.25 * sz),
            hex_col=c_fin,
            edge_hex=c_fin_tip,
        )

    # Cute expressive faceted eye beads (cream bezel + dark iris + bright white catchlight)
    for sz in (-1.0, 1.0):
        ex = 0.255 * sc
        ey = 0.052 * sc
        ez = sz * 0.100 * sc
        _add_faceted_bead(
            bm,
            cl,
            center=(ex, ey, ez),
            scale=(0.054 * sc, 0.054 * sc, 0.024 * sc),
            hex_col=c_eye_rim,
            subdiv=1,
        )
        _add_faceted_bead(
            bm,
            cl,
            center=(ex + 0.008 * sc, ey + 0.004 * sc, ez + sz * 0.016 * sc),
            scale=(0.042 * sc, 0.042 * sc, 0.028 * sc),
            hex_col=c_eye_iris,
            subdiv=1,
        )
        _add_faceted_bead(
            bm,
            cl,
            center=(ex + 0.024 * sc, ey + 0.020 * sc, ez + sz * 0.034 * sc),
            scale=(0.016 * sc, 0.016 * sc, 0.014 * sc),
            hex_col=0xFFFFFF,
            subdiv=0,
        )

    return _finalize_item(
        name,
        bm,
        cl,
        mat_unified,
        unlit_richness=1.35 if is_gold else 1.0,
    )


# ---------------------------------------------------------------------------
# 3. `item_bolt` — Iconic Thick Beveled 3D Lightning Bolt Emblem (ZERO cylinder!)
# ---------------------------------------------------------------------------


def _build_bolt(mat_unified: bpy.types.Material) -> bpy.types.Object:
    """Thick, gem-beveled 3D Z-zig-zag thunderbolt (~1.15m tall, gold-amber core + cyan-white bevel trim)."""
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")

    # Classic bold 7-vertex CCW thunderbolt silhouette in XY (total height = 1.15m: y in [-0.575, +0.575])
    outer_2d: list[tuple[float, float]] = [
        (-0.02, 0.575),   # 0: top-left corner
        (-0.34, -0.055),  # 1: outer-left zig knee
        (-0.01, -0.055),  # 2: inner-left step notch
        (-0.14, -0.575),  # 3: sharp bottom spear tip
        (0.34, 0.145),    # 4: outer-right zag knee
        (0.03, 0.145),    # 5: inner-right step notch
        (0.24, 0.575),    # 6: top-right corner
    ]
    inner_2d = _offset_polygon_2d(outer_2d, inset=0.046)

    # Thick sculptural 3D depths so bolt reads boldly from every spin angle
    z_side = 0.072     # Outer cyan-white edge band half-depth
    z_bevel = 0.122    # Beveled chamfer rim half-depth
    z_peak = 0.162     # Raised gem-cut gold-amber core spine half-depth

    c_side_cyan = 0x62E6FF
    c_bevel_trim = 0xDCFBFF
    c_gold_hi = 0xFFD82E
    c_gold_mid = 0xFFB814
    c_gold_amber = 0xEE8B0E

    # Create vertices for front (+Z) and back (-Z) outer/inner contours
    n = len(outer_2d)
    vo_f = [bm.verts.new(to_bl(x, y, z_side)) for x, y in outer_2d]
    vo_b = [bm.verts.new(to_bl(x, y, -z_side)) for x, y in outer_2d]
    vi_f = [bm.verts.new(to_bl(x, y, z_bevel)) for x, y in inner_2d]
    vi_b = [bm.verts.new(to_bl(x, y, -z_bevel)) for x, y in inner_2d]

    # 1. Thick outer perimeter side walls (electric cyan)
    for i in range(n):
        j = (i + 1) % n
        f = _add_face_safe(bm, (vo_b[i], vo_b[j], vo_f[j], vo_f[i]))
        if f is not None:
            _color_faces([f], cl, c_side_cyan)

    # 2. Crisp beveled front & back edge trim frames (bright cyan-white)
    for i in range(n):
        j = (i + 1) % n
        ff = _add_face_safe(bm, (vo_f[i], vo_f[j], vi_f[j], vi_f[i]))
        if ff is not None:
            _color_faces([ff], cl, c_bevel_trim)
        fb = _add_face_safe(bm, (vo_b[j], vo_b[i], vi_b[i], vi_b[j]))
        if fb is not None:
            _color_faces([fb], cl, c_bevel_trim)

    # 3. Peaked gem-cut gold-amber core (exact convex 2-zone decomposition along chord I2-I5!)
    # Upper convex pentagon: (I0, I1, I2, I5, I6) -> raised center spine S0
    s0_x = (inner_2d[0][0] + inner_2d[1][0] + inner_2d[2][0] + inner_2d[5][0] + inner_2d[6][0]) / 5.0
    s0_y = (inner_2d[0][1] + inner_2d[1][1] + inner_2d[2][1] + inner_2d[5][1] + inner_2d[6][1]) / 5.0
    # Lower convex quad: (I2, I3, I4, I5) -> raised center spine S1
    s1_x = (inner_2d[2][0] + inner_2d[3][0] + inner_2d[4][0] + inner_2d[5][0]) / 4.0
    s1_y = (inner_2d[2][1] + inner_2d[3][1] + inner_2d[4][1] + inner_2d[5][1]) / 4.0

    vs0_f = bm.verts.new(to_bl(s0_x, s0_y, z_peak))
    vs0_b = bm.verts.new(to_bl(s0_x, s0_y, -z_peak))
    vs1_f = bm.verts.new(to_bl(s1_x, s1_y, z_peak))
    vs1_b = bm.verts.new(to_bl(s1_x, s1_y, -z_peak))

    upper_edges = [(0, 1, c_gold_hi), (1, 2, c_gold_mid), (2, 5, c_gold_mid), (5, 6, c_gold_hi), (6, 0, c_gold_hi)]
    lower_edges = [(2, 3, c_gold_amber), (3, 4, c_gold_amber), (4, 5, c_gold_mid), (5, 2, c_gold_mid)]

    for a, b, col in upper_edges:
        ff = _add_face_safe(bm, (vi_f[a], vi_f[b], vs0_f))
        if ff is not None:
            _color_faces([ff], cl, col)
        fb = _add_face_safe(bm, (vi_b[b], vi_b[a], vs0_b))
        if fb is not None:
            _color_faces([fb], cl, col)

    for a, b, col in lower_edges:
        ff = _add_face_safe(bm, (vi_f[a], vi_f[b], vs1_f))
        if ff is not None:
            _color_faces([ff], cl, col)
        fb = _add_face_safe(bm, (vi_b[b], vi_b[a], vs1_b))
        if fb is not None:
            _color_faces([fb], cl, col)

    return _finalize_item("item_bolt", bm, cl, mat_unified, unlit_richness=1.15)


# ---------------------------------------------------------------------------
# 4. `item_chili` — Sleek Curved Tapered Faceted Red Chili + Star Calyx & Stem
# ---------------------------------------------------------------------------


def _build_chili(mat_unified: bpy.types.Material) -> bpy.types.Object:
    """Curved tapered 7-sided red chili pepper with sculpted 5-star calyx & curved stem (~1.05m tall)."""
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")

    # 7-sided crisp faceted cross-section
    segs = 7
    poly_7 = [(math.cos(math.tau * k / segs), math.sin(math.tau * k / segs)) for k in range(segs)]

    # Graceful curved chili spine (centered around y=0, total height y in [-0.51, +0.54] = 1.05m)
    body_pts = [
        (-0.07, 0.29, 0.0),   # Shoulder top under calyx
        (-0.05, 0.20, 0.01),  # Plump upper shoulder
        (-0.01, 0.07, 0.02),  # Mid-upper curve
        (0.05, -0.09, 0.02),  # Mid curve
        (0.14, -0.25, 0.01),  # Lower taper
        (0.24, -0.39, 0.0),   # Narrow curved tail
    ]
    body_rads = [0.128, 0.192, 0.198, 0.162, 0.108, 0.052]
    tip_pt = (0.34, -0.51, 0.0)

    def chili_color(ring_idx: int, _seg: int) -> int:
        if ring_idx <= 1:
            return 0xE83222
        if ring_idx <= 3:
            return 0xD6221C
        return 0xB41916

    _sweep_profile_along_path(
        bm,
        cl,
        body_pts,
        poly_7,
        body_rads,
        chili_color,
        cap_start=True,
        cap_end=False,
        end_tip=tip_pt,
        init_up=(0.0, 0.0, 1.0),
    )

    # Crisp 5-point star calyx cleanly hugging proud above the top shoulder of the chili
    calyx_center = Vector((-0.072, 0.305, 0.0))
    _add_faceted_bead(
        bm,
        cl,
        center=(calyx_center.x, calyx_center.y + 0.015, calyx_center.z),
        scale=(0.142, 0.058, 0.142),
        hex_col=0x40A24A,
        subdiv=1,
    )
    for k in range(5):
        ang = (math.tau * k) / 5.0 + 0.25
        ca, sa = math.cos(ang), math.sin(ang)
        # Outward & gracefully draping star sepal seated proud over the red shoulder (zero clipping!)
        ra = (calyx_center.x + ca * 0.07, calyx_center.y + 0.038, calyx_center.z + sa * 0.07)
        rb = (calyx_center.x + ca * 0.11, calyx_center.y - 0.008, calyx_center.z + sa * 0.11)
        ta = (calyx_center.x + ca * 0.225, calyx_center.y - 0.018, calyx_center.z + sa * 0.225)
        tb = (calyx_center.x + ca * 0.205, calyx_center.y - 0.068, calyx_center.z + sa * 0.205)
        _add_faceted_fin(
            bm,
            cl,
            root_a=ra,
            root_b=rb,
            tip_a=ta,
            tip_b=tb,
            thickness=0.050,
            normal_hint=(-sa, 0.25, ca),
            hex_col=0x48AE52,
            edge_hex=0x35883D,
        )

    # Crisp curved 6-sided green stem arching left
    poly_6 = [(math.cos(math.tau * k / 6), math.sin(math.tau * k / 6)) for k in range(6)]
    stem_pts = [
        (-0.072, 0.315, 0.0),
        (-0.095, 0.415, -0.005),
        (-0.145, 0.495, -0.01),
        (-0.215, 0.540, -0.01),
    ]
    stem_rads = [0.052, 0.038, 0.030, 0.024]
    _sweep_profile_along_path(
        bm,
        cl,
        stem_pts,
        poly_6,
        stem_rads,
        lambda i, _k: 0x358A3E if i < 2 else 0x45A04E,
        cap_start=True,
        cap_end=True,
        init_up=(0.0, 0.0, 1.0),
    )

    return _finalize_item("item_chili", bm, cl, mat_unified)


# ---------------------------------------------------------------------------
# 5. `item_rocket` — Faceted Retro Toy Rocket (~1.25m tall)
# ---------------------------------------------------------------------------


def _build_rocket(mat_unified: bpy.types.Material) -> bpy.types.Object:
    """Crisp faceted retro toy rocket: vermilion nose, cream fuselage, porthole, 4 sky-blue fins, charcoal nozzle."""
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")

    segs = 10
    # Vertical rocket profile: (y, radius, hex_color_of_band_above)
    # Total height: y from -0.59 (nozzle rim) to +0.66 (nose apex) = 1.25m
    c_nozzle = 0x3A4150
    c_nozzle_dk = 0x292F3B
    c_cream = 0xF6F0E2
    c_cream_warm = 0xECE3CF
    c_verm = 0xE24432
    c_verm_collar = 0xC63426
    c_blue_fin = 0x44A2E6
    c_blue_tip = 0x6BC2F8
    c_bezel = 0x3679B5
    c_glass = 0x80E8FF

    profile_rings: list[tuple[float, float, int]] = [
        (-0.59, 0.165, c_nozzle_dk),   # 0: Flared nozzle lip
        (-0.50, 0.135, c_nozzle),      # 1: Nozzle bell
        (-0.39, 0.118, c_nozzle_dk),   # 2: Nozzle throat
        (-0.35, 0.172, c_cream_warm),  # 3: Fuselage lower bevel
        (-0.27, 0.212, c_verm),        # 4: Red lower accent stripe bottom
        (-0.20, 0.226, c_cream),       # 5: Fuselage belly start
        (0.02, 0.238, c_cream),        # 6: Fuselage widest waist
        (0.22, 0.212, c_verm_collar),  # 7: Nose collar bottom
        (0.27, 0.205, c_verm),         # 8: Nose cone base
        (0.45, 0.132, c_verm),         # 9: Nose cone mid
        (0.58, 0.056, c_verm),         # 10: Nose cone upper
    ]

    rings: list[list[tuple[float, float, float]]] = []
    for y, r, _col in profile_rings:
        ring = [(math.cos(math.tau * k / segs) * r, y, math.sin(math.tau * k / segs) * r) for k in range(segs)]
        rings.append(ring)

    _add_faceted_loft(
        bm,
        cl,
        rings,
        lambda i, _k: profile_rings[i][2],
        cap_start=True,
        cap_end=False,
        end_tip=(0.0, 0.66, 0.0),
    )

    # Warm glowing amber inner core tucked inside the thruster nozzle exit
    _add_faceted_bead(
        bm,
        cl,
        center=(0.0, -0.56, 0.0),
        scale=(0.115, 0.055, 0.115),
        hex_col=0xFFA630,
        subdiv=1,
    )

    # Protruding faceted porthole ring on BOTH +Z and -Z faces (readable on every spin half-turn!)
    for sz in (-1.0, 1.0):
        pz = sz * 0.230
        _add_faceted_ring_disc(
            bm,
            cl,
            center=(0.0, 0.04, pz),
            axis="Z",
            r_inner=0.072,
            r_outer=0.112,
            depth=0.042,
            segs=8,
            hex_col=c_bezel,
        )
        # Faceted cyan window pane
        _add_faceted_bead(
            bm,
            cl,
            center=(0.0, 0.04, pz + sz * 0.004),
            scale=(0.076, 0.076, 0.022),
            hex_col=c_glass,
            subdiv=1,
        )
        # Crisp bright specular glint facet inside porthole
        _add_faceted_bead(
            bm,
            cl,
            center=(sz * 0.024, 0.064, pz + sz * 0.020),
            scale=(0.020, 0.020, 0.010),
            hex_col=0xFFFFFF,
            subdiv=0,
        )

    # 4 crisp swept sky-blue fins placed symmetrically at 45°, 135°, 225°, 315°
    for k in range(4):
        ang = (math.pi * 0.25) + k * (math.pi * 0.5)
        ca, sa = math.cos(ang), math.sin(ang)
        # Tangential normal for fin thickness
        nx, nz = -sa, ca
        _add_faceted_fin(
            bm,
            cl,
            root_a=(ca * 0.215, -0.02, sa * 0.215),
            root_b=(ca * 0.165, -0.35, sa * 0.165),
            tip_a=(ca * 0.425, -0.31, sa * 0.425),
            tip_b=(ca * 0.410, -0.52, sa * 0.410),
            thickness=0.056,
            normal_hint=(nx, 0.0, nz),
            hex_col=c_blue_fin,
            edge_hex=c_blue_tip,
        )

    return _finalize_item("item_rocket", bm, cl, mat_unified)


# ---------------------------------------------------------------------------
# 6. `item_magnet` — Clean Beveled Thick U-Shaped Horseshoe Magnet (~1.00m tall)
# ---------------------------------------------------------------------------


def _build_magnet(mat_unified: bpy.types.Material) -> bpy.types.Object:
    """Clean beveled thick U-shaped horseshoe magnet in ruby red with brushed silver-white pole tips (~1.0m tall)."""
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")

    # 8-sided chamfered square cross-section (beveled bar width 0.21m x depth 0.21m)
    hw = 0.105
    ch = 0.028
    bevel_sq = [
        (hw, hw - ch),
        (hw - ch, hw),
        (-hw + ch, hw),
        (-hw, hw - ch),
        (-hw, -hw + ch),
        (-hw + ch, -hw),
        (hw - ch, -hw),
        (hw, -hw + ch),
    ]

    # Build upright horseshoe arch in XY plane (Z=0):
    # Red curved arch at TOP (bend_cy = +0.10 -> top outer apex y = +0.10 + 0.295 + 0.105 = +0.50m)
    # Brushed silver-white pole tips pointing DOWN to y = -0.50m (matches classic horseshoe icon & props.ts!)
    bend_r = 0.295
    bend_cy = 0.10
    n_arc = 10

    # Segments:
    # 0 -> 2: left silver pole tip (-0.50 -> -0.21)
    # 2 -> 3: left dark-ruby seam collar (-0.21 -> -0.175)
    # 3 -> 3+n_arc: ruby upper horseshoe arch (+0.10 left -> +0.395 top -> +0.10 right)
    # 3+n_arc -> 4+n_arc: right dark-ruby seam collar (-0.175 -> -0.21)
    # 4+n_arc -> end: right silver pole tip (-0.21 -> -0.50)
    path_pts: list[tuple[float, float, float]] = [
        (-bend_r, -0.50, 0.0),
        (-bend_r, -0.47, 0.0),   # slight bottom-end bevel ring
        (-bend_r, -0.21, 0.0),
        (-bend_r, -0.175, 0.0),
    ]
    path_scales: list[float] = [0.84, 1.0, 1.0, 1.0]

    for i in range(n_arc + 1):
        ang = math.pi - (math.pi * i) / n_arc  # pi -> 0 (left -> top apex -> right)
        path_pts.append((math.cos(ang) * bend_r, bend_cy + math.sin(ang) * bend_r, 0.0))
        path_scales.append(1.0)

    path_pts.extend(
        [
            (bend_r, -0.175, 0.0),
            (bend_r, -0.21, 0.0),
            (bend_r, -0.47, 0.0),
            (bend_r, -0.50, 0.0),
        ]
    )
    path_scales.extend([1.0, 1.0, 1.0, 0.84])

    c_ruby = 0xD2242E
    c_seam = 0x921820
    c_silver = 0xE6EEF6
    c_silver_edge = 0xC8D4E2
    c_spark = 0xFFE27A

    total_segs = len(path_pts) - 1

    def magnet_color(ring_idx: int, seg: int) -> int:
        # Left silver tip (rings 0..1) and right silver tip (last 2 rings)
        if ring_idx in (0, 1, total_segs - 2, total_segs - 1):
            return c_silver_edge if seg % 2 == 1 else c_silver
        # Seam rings (ring 2 and total_segs - 3)
        if ring_idx in (2, total_segs - 3):
            return c_seam
        return c_ruby

    _sweep_profile_along_path(
        bm,
        cl,
        path_pts,
        bevel_sq,
        path_scales,
        magnet_color,
        cap_start=True,
        cap_end=True,
        init_up=(0.0, 0.0, 1.0),
    )

    # Twin crisp warm-gold magnetic spark bolts nestled cleanly below the silver pole tips
    for sx in (-1.0, 1.0):
        _add_faceted_fin(
            bm,
            cl,
            root_a=(sx * 0.14, -0.44, 0.0),
            root_b=(sx * 0.10, -0.50, 0.0),
            tip_a=(sx * 0.05, -0.58, 0.0),
            tip_b=(sx * 0.02, -0.62, 0.0),
            thickness=0.052,
            normal_hint=(0.0, 0.0, 1.0),
            hex_col=c_spark,
            edge_hex=0xFFF6C2,
        )

    return _finalize_item("item_magnet", bm, cl, mat_unified)


# ---------------------------------------------------------------------------
# 7. `item_ring` — 12-Sided Faceted Golden Wind-Ring Hoop (~2.60m diameter)
# ---------------------------------------------------------------------------


def _build_ring(mat_unified: bpy.types.Material) -> bpy.types.Object:
    """12-sided faceted golden wind-ring hoop (~2.60m outer dia) with sculpted aerodynamic side wing accents."""
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")

    major_segs = 12
    major_r = 1.18  # + 0.125 radial half -> ~2.61m outer diameter!

    # 6-sided chamfered hexagonal/diamond hoop tube cross-section in (radial, z)
    tube_prof = [
        (0.125, 0.0),
        (0.055, 0.120),
        (-0.055, 0.120),
        (-0.125, 0.0),
        (-0.055, -0.120),
        (0.055, -0.120),
    ]

    c_gold = 0xFFCC38
    c_gold_bright = 0xFFE374
    c_gold_warm = 0xF0A822
    c_ivory = 0xFFF7CE
    c_wing_tip = 0xFFFBE2

    # Main 12-sided faceted golden hoop (in XY plane, hole along Z)
    main_rings: list[list[tuple[float, float, float]]] = []
    for i in range(major_segs):
        ang = (math.tau * i) / major_segs
        ca, sa = math.cos(ang), math.sin(ang)
        ring: list[tuple[float, float, float]] = []
        for dr, dz in tube_prof:
            rr = major_r + dr
            ring.append((ca * rr, sa * rr, dz))
        main_rings.append(ring)

    def hoop_color(_i: int, seg: int) -> int:
        if seg in (0, 5):
            return c_gold_bright
        if seg in (2, 3):
            return c_gold_warm
        return c_gold

    _add_faceted_loft(bm, cl, main_rings, hoop_color, closed_loop=True)

    # Inner delicate 12-sided champagne-ivory diamond accent ring
    inner_r = 0.995
    inner_prof = [(0.044, 0.0), (0.0, 0.044), (-0.044, 0.0), (0.0, -0.044)]
    inner_rings: list[list[tuple[float, float, float]]] = []
    for i in range(major_segs):
        ang = (math.tau * i) / major_segs
        ca, sa = math.cos(ang), math.sin(ang)
        inner_rings.append([(ca * (inner_r + dr), sa * (inner_r + dr), dz) for dr, dz in inner_prof])
    _add_faceted_loft(bm, cl, inner_rings, lambda _i, _k: c_ivory, closed_loop=True)

    # Subtle sculpted aerodynamic wing accents flanking left (-X) and right (+X) sides of the hoop
    for sx in (-1.0, 1.0):
        # Swept upper & lower paired aerodynamic feather winglets fanning gracefully along the hoop rim
        for sy in (-1.0, 1.0):
            # Primary outer wing feather
            _add_faceted_fin(
                bm,
                cl,
                root_a=(sx * 1.24, sy * 0.06, 0.0),
                root_b=(sx * 1.18, sy * 0.36, 0.0),
                tip_a=(sx * 1.46, sy * 0.24, 0.0),
                tip_b=(sx * 1.36, sy * 0.56, 0.0),
                thickness=0.072,
                normal_hint=(0.0, 0.0, 1.0),
                hex_col=c_gold_bright,
                edge_hex=c_wing_tip,
            )
            # Secondary sleek inner trailing feather
            _add_faceted_fin(
                bm,
                cl,
                root_a=(sx * 1.17, sy * 0.32, 0.0),
                root_b=(sx * 1.07, sy * 0.58, 0.0),
                tip_a=(sx * 1.32, sy * 0.52, 0.0),
                tip_b=(sx * 1.20, sy * 0.76, 0.0),
                thickness=0.054,
                normal_hint=(0.0, 0.0, 1.0),
                hex_col=c_ivory,
                edge_hex=c_wing_tip,
            )

        # Central sculpted diamond wing clasp at (±1.22, 0, 0)
        _add_faceted_bead(
            bm,
            cl,
            center=(sx * 1.21, 0.0, 0.0),
            scale=(0.14, 0.17, 0.16),
            hex_col=c_wing_tip,
            subdiv=0,
        )

    # Top & bottom faceted golden diamond wind clasps for balanced spinning silhouette
    for sy in (-1.0, 1.0):
        _add_faceted_bead(
            bm,
            cl,
            center=(0.0, sy * 1.19, 0.0),
            scale=(0.16, 0.15, 0.16),
            hex_col=c_wing_tip,
            subdiv=0,
        )

    return _finalize_item("item_ring", bm, cl, mat_unified, unlit_richness=1.30)


# ---------------------------------------------------------------------------
# Clean Cycles Studio Close-Up Lineup Render (True 1:1 Relative Scale!)
# ---------------------------------------------------------------------------


def _make_studio_mat(name: str, srgb: tuple[float, float, float], roughness: float = 0.88) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    if mat.node_tree is None and hasattr(mat, "use_nodes"):
        mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = _srgb_rgb_to_linear_rgba(*srgb)
        bsdf.inputs["Roughness"].default_value = roughness
    return mat


def _render_items_showcase(items: list[bpy.types.Object]) -> Path:
    """Render all 7 sculpted items side-by-side at TRUE 1:1 relative scale in a crisp Cycles studio."""
    PREVIEW_DIR.mkdir(parents=True, exist_ok=True)
    saved = [(obj, obj.location.copy(), obj.scale.copy(), obj.rotation_euler.copy()) for obj in items]

    # Exact 1:1 true relative scale placement (ZERO scaling down of item_ring!)
    # Total span X in [-4.72, +5.11] = 9.83m; framed cleanly with generous side & top margins.
    staging: dict[str, tuple[tuple[float, float, float], tuple[float, float, float]]] = {
        "item_fish": ((-4.25, 0.88, 0.0), (0.0, 0.0, math.radians(-18.0))),
        "item_gold_fish": ((-2.98, 0.92, 0.0), (0.0, 0.0, math.radians(-18.0))),
        "item_bolt": ((-1.82, 0.96, 0.0), (0.0, 0.0, math.radians(-22.0))),
        "item_chili": ((-0.80, 0.93, 0.0), (0.0, 0.0, math.radians(-15.0))),
        "item_rocket": ((0.24, 0.98, 0.0), (0.0, 0.0, math.radians(-20.0))),
        "item_magnet": ((1.40, 0.93, 0.0), (0.0, 0.0, math.radians(-24.0))),
        "item_ring": ((3.65, 1.50, 0.0), (0.0, 0.0, math.radians(-16.0))),
    }
    for obj in items:
        loc_ty, rot_bl = staging[obj.name]
        obj.location = to_bl(*loc_ty)
        obj.scale = Vector((1.0, 1.0, 1.0))
        obj.rotation_euler = Euler(rot_bl, "XYZ")

    temp_objs: list[bpy.types.Object] = []

    # Clean matte studio ground plane catching soft contact shadows
    floor_mesh = bpy.data.meshes.new("StudioFloor")
    bm_f = bmesh.new()
    bmesh.ops.create_grid(bm_f, x_segments=1, y_segments=1, size=24.0)
    bm_f.to_mesh(floor_mesh)
    bm_f.free()
    floor_mat = _make_studio_mat("StudioFloorMat", _hex_to_srgb(0xE8EEF4), roughness=0.92)
    floor_mesh.materials.append(floor_mat)
    floor_obj = bpy.data.objects.new("StudioFloor", floor_mesh)
    floor_obj.location = to_bl(0.0, 0.0, 0.0)
    _link_obj(floor_obj)
    temp_objs.append(floor_obj)

    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 32
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
    scene.render.resolution_x = 1600
    scene.render.resolution_y = 640
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX"

    world = bpy.data.worlds.new("ItemsShowcaseWorld")
    scene.world = world
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.72, 0.81, 0.90, 1.0)
        bg.inputs["Strength"].default_value = 0.85

    # Warm sunlight key light
    ld_key = bpy.data.lights.new("KeySun", type="SUN")
    ld_key.energy = 3.4
    ld_key.color = (1.0, 0.96, 0.88)
    ld_key.angle = math.radians(4.0)
    sun = bpy.data.objects.new("KeySun", ld_key)
    sun.rotation_euler = Euler((math.radians(48.0), 0.0, math.radians(-28.0)), "XYZ")
    _link_obj(sun)
    temp_objs.append(sun)

    # Subtle cool-white rim area light to crisp up beveled edges
    ld_rim = bpy.data.lights.new("RimArea", type="AREA")
    ld_rim.energy = 140.0
    ld_rim.color = (0.86, 0.94, 1.0)
    ld_rim.size = 6.0
    rim = bpy.data.objects.new("RimArea", ld_rim)
    rim.location = to_bl(-2.0, 4.5, -5.5)
    rim.rotation_euler = (to_bl(0.0, 1.1, 0.0) - rim.location).to_track_quat("-Z", "Y").to_euler()
    _link_obj(rim)
    temp_objs.append(rim)

    # Tight studio camera framing ALL 7 items cleanly at 1:1 true relative scale
    cd = bpy.data.cameras.new("ShowcaseCam")
    cd.lens = 45.0
    cam = bpy.data.objects.new("ShowcaseCam", cd)
    cam.location = to_bl(0.20, 2.25, 14.4)
    cam.rotation_euler = (to_bl(0.20, 1.32, 0.0) - cam.location).to_track_quat("-Z", "Y").to_euler()
    _link_obj(cam)
    temp_objs.append(cam)
    scene.camera = cam

    out_png = PREVIEW_DIR / "09_items_showcase.png"
    scene.render.filepath = str(out_png)
    bpy.ops.render.render(write_still=True)

    # Clean up temporary studio objects & restore exact item transforms for GLB export
    for obj in temp_objs:
        bpy.data.objects.remove(obj, do_unlink=True)
    for obj, loc, sc, rot in saved:
        obj.location = loc
        obj.scale = sc
        obj.rotation_euler = rot

    return out_png


def _print_mesh_stats(items: list[bpy.types.Object]) -> None:
    print("\n[Items Stats]")
    for obj in items:
        me = obj.data
        xs = [v.co.x for v in me.vertices]
        ys = [-v.co.y for v in me.vertices]  # Three.js Z
        zs = [v.co.z for v in me.vertices]   # Three.js Y (up)
        sx = max(xs) - min(xs)
        sy = max(zs) - min(zs)
        sz = max(ys) - min(ys)
        tris = sum(max(0, len(p.vertices) - 2) for p in me.polygons)
        print(
            f"  - {obj.name:15s}: verts={len(me.vertices):4d}, polys={len(me.polygons):4d}, "
            f"tris={tris:4d}, mats={len(me.materials)}, size(X,Y,Z)=({sx:.2f}m, {sy:.2f}m, {sz:.2f}m)"
        )


def main() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    # ONE unified matte-satin vertex-color material -> guarantees every item exports as ONE single Mesh!
    mat_unified = _make_vertex_color_material("Mat_Item_Unified", roughness=0.58, metallic=0.06)

    items = [
        _build_fish("item_fish", is_gold=False, mat_unified=mat_unified),
        _build_fish("item_gold_fish", is_gold=True, mat_unified=mat_unified),
        _build_bolt(mat_unified),
        _build_chili(mat_unified),
        _build_rocket(mat_unified),
        _build_magnet(mat_unified),
        _build_ring(mat_unified),
    ]

    _print_mesh_stats(items)
    showcase_png = _render_items_showcase(items)
    print(f"[Preview] 09_items_showcase.png -> {showcase_png}")

    glb_path = OUT_DIR / "pelican_items.glb"
    bpy.ops.object.select_all(action="DESELECT")
    for obj in items:
        obj.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=str(glb_path),
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )
    print(f"[Export] pelican_items.glb -> {glb_path} ({glb_path.stat().st_size / 1024:.1f} KB)")


if __name__ == "__main__":
    main()

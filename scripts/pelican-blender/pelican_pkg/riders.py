"""Optional riders geometry for a clean Blender scene. No file or scene reset on import."""

from __future__ import annotations

import math
from typing import Any, Callable

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector

from .mesh import _hex_to_srgb, _make_vertex_color_material, _set_smooth, _srgb_rgb_to_linear_rgba, to_bl


# Distinct storybook palettes for all 5 characters
PALETTES: dict[str, dict[str, int]] = {
    "white": {
        "body": 0xFAF7F0,
        "belly": 0xF2EDE2,
        "shade": 0xE2DCD0,
        "tip": 0x3B414D,
        "neck": 0xFAF7F0,
        "head": 0xFAF7F0,
        "crest": 0xECE6D8,
        "bill": 0xF2A036,
        "billLow": 0xDF8828,
        "hook": 0xC96424,
        "ridge": 0xFAC864,
        "pouch": 0xF8C96A,
        "eyeRing": 0xF6C25E,
        "leg": 0xEC9834,
        "scarf": 0xC8553D,
        "scarfDark": 0xA63F2A,
        "frame": 0xC6462F,
    },
    "brown": {
        "body": 0x8A6750,
        "belly": 0x9C785E,
        "shade": 0x6E4E3B,
        "tip": 0x3A2E28,
        "neck": 0x684230,
        "head": 0xF4E4B4,
        "crest": 0xE6CF8A,
        "bill": 0x9E7A58,
        "billLow": 0x836348,
        "hook": 0xB85836,
        "ridge": 0xCFA470,
        "pouch": 0x4C4440,
        "eyeRing": 0xEBB9A4,
        "leg": 0x524A46,
        "scarf": 0xE86A58,
        "scarfDark": 0xC64D3E,
        "frame": 0xB84A32,
    },
    "pink": {
        "body": 0xF0C2C8,
        "belly": 0xFAF1EC,
        "shade": 0xDF9EA8,
        "tip": 0x6B5A66,
        "neck": 0xF7E4E4,
        "head": 0xF9E9E8,
        "crest": 0xE8B4BE,
        "bill": 0xF4B864,
        "billLow": 0xEC9B7A,
        "hook": 0xD87258,
        "ridge": 0xFAD488,
        "pouch": 0xF5B49A,
        "eyeRing": 0xF6B0A4,
        "leg": 0xEE9E82,
        "scarf": 0xC86B84,
        "scarfDark": 0xA44F68,
        "frame": 0xD2524C,
    },
    "penguin": {
        "body": 0x242D3E,
        "shade": 0x1B2230,
        "belly": 0xF8FAFC,
        "earPatch": 0xF5CE62,
        "beak": 0xF29B2E,
        "beakRidge": 0xD87C1E,
        "leg": 0xF0962C,
        "scarf": 0xE04432,
        "scarfDark": 0xBA3222,
        "frame": 0x366BA6,
    },
    "bear": {
        "fur": 0xF6F2E8,
        "belly": 0xFFFDF7,
        "shade": 0xE4DDD0,
        "earIn": 0xD8B0A0,
        "nose": 0x2B2F38,
        "leg": 0xF6F2E8,
        "scarf": 0x2D8E8A,
        "scarfDark": 0x1F6D6A,
        "frame": 0x3E8A64,
    },
}

DARK = 0x2A2D35
TIRE_DARK = 0x2F323B
STEEL = 0xC6CBD4
BRASS = 0xDFB452
LEATHER = 0x7A4B2E
LEATHER_DARK = 0x5C3620
WICKER = 0xC9985A
WICKER_DARK = 0xA4763E
PARCHMENT = 0xF5EBD0
RIBBON_RED = 0xD44C3B
BLUSH = 0xF49A9A
EYE_WHITE = 0xFFFFFF

# Exact Three.js -> Blender basis matrix P = [[1,0,0],[0,0,-1],[0,1,0]] (det = +1)
_P_MAT = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
_P_INV = _P_MAT.inverted()


def _color_faces(
    bm: bmesh.types.BMesh,
    faces: list[bmesh.types.BMFace],
    col_lay: Any,
    hex_col: int,
    mat_idx: int = 0,
) -> None:
    lin = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(hex_col))
    for f in faces:
        if not f.is_valid:
            continue
        f.material_index = mat_idx
        for lp in f.loops:
            lp[col_lay] = lin


def _paint_verts_faces(
    bm: bmesh.types.BMesh,
    verts: list[bmesh.types.BMVert],
    col_lay: Any,
    hex_col: int,
    mat_idx: int = 0,
) -> None:
    vset = {v for v in verts if v.is_valid}
    faces = [f for f in bm.faces if f.is_valid and all(v in vset for v in f.verts)]
    _color_faces(bm, faces, col_lay, hex_col, mat_idx)


def _add_beveled_box(
    bm: bmesh.types.BMesh,
    col_lay: Any,
    center: tuple[float, float, float],
    size: tuple[float, float, float],
    hex_col: int,
    rot_xyz: tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel: float = 0.0,
    mat_idx: int = 0,
) -> None:
    """Faceted box with optional 1-segment chamfer bevel in Three.js coordinates."""
    ret = bmesh.ops.create_cube(bm, size=1.0)
    verts = ret["verts"]
    s_bl = Matrix.Diagonal((size[0], size[2], size[1], 1.0))
    bmesh.ops.transform(bm, matrix=s_bl, verts=verts)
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
    r_three = Euler((rx, ry, rz), "XYZ").to_matrix().to_4x4()
    m_bl = Matrix.Translation(to_bl(*center)) @ _P_MAT @ r_three @ _P_INV
    bmesh.ops.transform(bm, matrix=m_bl, verts=live_verts)
    _paint_verts_faces(bm, live_verts, col_lay, hex_col, mat_idx)


def _add_rod(
    bm: bmesh.types.BMesh,
    col_lay: Any,
    a: tuple[float, float, float],
    b: tuple[float, float, float],
    r1: float,
    r2: float,
    hex_col: int,
    segs: int = 6,
    mat_idx: int = 0,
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
    m = Matrix.Translation(mid) @ quat.to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=m, verts=verts)
    _paint_verts_faces(bm, verts, col_lay, hex_col, mat_idx)


def _add_faceted_tube(
    bm: bmesh.types.BMesh,
    col_lay: Any,
    pts: list[tuple[float, float, float]],
    radii: list[float] | list[tuple[float, float]],
    hex_col: int,
    segs: int = 6,
    mat_idx: int = 0,
    cap_start: bool = True,
    cap_end: bool = True,
    closed_loop: bool = False,
    face_color_fn: Callable[[int, int], int] | None = None,
) -> None:
    """Continuous parallel-transport faceted polygonal tube along Three.js polyline (zero twist kinks)."""
    bl_pts = [to_bl(*p) for p in pts]
    n_pts = len(bl_pts)
    if n_pts < 2:
        return

    rings: list[list[bmesh.types.BMVert]] = []
    # Pick initial reference normal orthogonal to first tangent
    t0 = (bl_pts[1] - bl_pts[0]).normalized()
    ref = Vector((1.0, 0.0, 0.0)) if abs(t0.x) < 0.85 else Vector((0.0, 0.0, 1.0))
    prev_n = (ref - t0 * ref.dot(t0)).normalized()

    for i, bp in enumerate(bl_pts):
        if closed_loop:
            tan = (bl_pts[(i + 1) % n_pts] - bl_pts[(i - 1) % n_pts]).normalized()
        elif i == 0:
            tan = (bl_pts[1] - bl_pts[0]).normalized()
        elif i == n_pts - 1:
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
        ring: list[bmesh.types.BMVert] = []
        for k in range(segs):
            ang = (math.tau * k) / segs
            offset = n * (math.cos(ang) * rx) + b * (math.sin(ang) * ry)
            ring.append(bm.verts.new(bp + offset))
        rings.append(ring)

    ring_pairs = n_pts if closed_loop else (n_pts - 1)
    for i in range(ring_pairs):
        r0 = rings[i]
        r1 = rings[(i + 1) % n_pts]
        for k in range(segs):
            kn = (k + 1) % segs
            try:
                f = bm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
                col = face_color_fn(i, k) if face_color_fn else hex_col
                lin = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(col))
                f.material_index = mat_idx
                for lp in f.loops:
                    lp[col_lay] = lin
            except ValueError:
                pass

    if not closed_loop:
        lin = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(hex_col))
        if cap_start:
            try:
                f = bm.faces.new(tuple(reversed(rings[0])))
                f.material_index = mat_idx
                for lp in f.loops:
                    lp[col_lay] = lin
            except ValueError:
                pass
        if cap_end:
            try:
                f = bm.faces.new(tuple(rings[-1]))
                f.material_index = mat_idx
                for lp in f.loops:
                    lp[col_lay] = lin
            except ValueError:
                pass


def _add_faceted_torus(
    bm: bmesh.types.BMesh,
    col_lay: Any,
    center: tuple[float, float, float],
    major_r: float,
    minor_r: float | tuple[float, float],
    hex_col: int,
    major_segs: int = 14,
    minor_segs: int = 6,
    axis: str = "X",
    mat_idx: int = 0,
) -> None:
    """Closed faceted polygonal torus around Three.js axis 'X' (wheel), 'Y' (collar), or 'Z'."""
    pts: list[tuple[float, float, float]] = []
    for i in range(major_segs):
        a = (math.tau * i) / major_segs
        ca, sa = math.cos(a), math.sin(a)
        if axis == "X":
            pts.append((center[0], center[1] + major_r * ca, center[2] + major_r * sa))
        elif axis == "Y":
            pts.append((center[0] + major_r * ca, center[1], center[2] + major_r * sa))
        else:
            pts.append((center[0] + major_r * ca, center[1] + major_r * sa, center[2]))
    _add_faceted_tube(
        bm, col_lay, pts, [minor_r] * len(pts), hex_col,
        segs=minor_segs, mat_idx=mat_idx, closed_loop=True,
    )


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
    mat_idx: int = 0,
) -> None:
    """Build a crisp faceted polygonal sculpture from explicit Three.js 3D cross-section rings."""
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
                f.material_index = mat_idx
                for lp in f.loops:
                    lp[col_lay] = lin
            except ValueError:
                pass

    if cap_start:
        try:
            f = bm.faces.new(tuple(reversed(bm_rings[0])))
            lin = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(cap_start_hex if cap_start_hex is not None else default_hex))
            f.material_index = mat_idx
            for lp in f.loops:
                lp[col_lay] = lin
        except ValueError:
            pass
    if cap_end:
        try:
            f = bm.faces.new(tuple(bm_rings[-1]))
            lin = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(cap_end_hex if cap_end_hex is not None else default_hex))
            f.material_index = mat_idx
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
    phase: float = 0.0,
) -> list[tuple[float, float, float]]:
    """Asymmetric faceted cross-section ring in the XY plane at given Z (k=0 starts at +Y top)."""
    pts: list[tuple[float, float, float]] = []
    for k in range(segs):
        a = (math.tau * k) / segs + phase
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
    phase: float = 0.0,
) -> list[tuple[float, float, float]]:
    """Asymmetric faceted horizontal ring in the XZ plane at given Y (k=0 starts at -Z front!)."""
    pts: list[tuple[float, float, float]] = []
    for k in range(segs):
        a = (math.tau * k) / segs + phase
        sx = math.sin(a) * rx
        cf = math.cos(a)
        # cf > 0 -> front (-Z), cf < 0 -> back (+Z)
        sz = -cf * rz_front if cf >= 0.0 else -cf * rz_back
        pts.append((cx + sx, cy, cz + sz))
    return pts


def _add_faceted_gem(
    bm: bmesh.types.BMesh,
    col_lay: Any,
    center: tuple[float, float, float],
    scale: tuple[float, float, float],
    hex_col: int,
    rot_xyz: tuple[float, float, float] = (0.0, 0.0, 0.0),
    mat_idx: int = 0,
) -> None:
    """Tiny crisp 12-face low-poly crystal/eye bead (subdiv=1 icosahedron, flat-shaded — never a balloon!)."""
    ret = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
    verts = ret["verts"]
    rx, ry, rz = rot_xyz
    r_three = Euler((rx, ry, rz), "XYZ").to_matrix().to_4x4()
    s_three = Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0))
    m_bl = Matrix.Translation(to_bl(*center)) @ _P_MAT @ r_three @ s_three @ _P_INV
    bmesh.ops.transform(bm, matrix=m_bl, verts=verts)
    _paint_verts_faces(bm, verts, col_lay, hex_col, mat_idx)


def _add_feather_blade(
    bm: bmesh.types.BMesh,
    col_lay: Any,
    origin: tuple[float, float, float],
    length: float,
    width: float,
    thick: float,
    hex_col: int,
    rot_xyz: tuple[float, float, float] = (0.0, 0.0, 0.0),
    axis: str = "+Z",
    mat_idx: int = 0,
) -> None:
    """Crisp diamond-section tapered low-poly feather blade along +Z (tail) or +X/-X (wingtip)."""
    # Define in canonical +Z direction, then orient
    def _p(x: float, y: float, z: float) -> tuple[float, float, float]:
        if axis == "+X":
            return (z, y, x)
        if axis == "-X":
            return (-z, y, x)
        return (x, y, z)

    raw_rings = [
        [_p(0.0, thick * 0.45, 0.0), _p(width * 0.45, 0.0, 0.0), _p(0.0, -thick * 0.35, 0.0), _p(-width * 0.45, 0.0, 0.0)],
        [_p(0.0, thick * 0.55, length * 0.35), _p(width * 0.95, 0.0, length * 0.35), _p(0.0, -thick * 0.40, length * 0.35), _p(-width * 0.95, 0.0, length * 0.35)],
        [_p(0.0, thick * 0.42, length * 0.76), _p(width * 0.72, 0.0, length * 0.76), _p(0.0, -thick * 0.30, length * 0.76), _p(-width * 0.72, 0.0, length * 0.76)],
        [_p(0.0, thick * 0.12, length), _p(width * 0.14, 0.0, length), _p(0.0, -thick * 0.10, length), _p(-width * 0.14, 0.0, length)],
    ]
    rx, ry, rz = rot_xyz
    r_three = Euler((rx, ry, rz), "XYZ").to_matrix()
    ox, oy, oz = origin
    rings_3d: list[list[tuple[float, float, float]]] = []
    for ring in raw_rings:
        r_out = []
        for px, py, pz in ring:
            v = r_three @ Vector((px, py, pz))
            r_out.append((ox + float(v.x), oy + float(v.y), oz + float(v.z)))
        rings_3d.append(r_out)
    _add_sculpt_loft(bm, col_lay, rings_3d, hex_col, mat_idx=mat_idx)


def _add_ribbon_strip(
    bm: bmesh.types.BMesh,
    col_lay: Any,
    pts: list[tuple[float, float, float]],
    widths: list[float],
    thick: float,
    hex_col: int,
    mat_idx: int = 0,
) -> None:
    """Flat beveled ribbon (scarf tails) following a 3D Three.js path with V-notched/tapered end."""
    rings_3d: list[list[tuple[float, float, float]]] = []
    for (px, py, pz), w in zip(pts, widths):
        hw = w * 0.5
        ht = thick * 0.5
        rings_3d.append([
            (px - hw, py + ht, pz),
            (px + hw, py + ht, pz),
            (px + hw, py - ht, pz),
            (px - hw, py - ht, pz),
        ])
    _add_sculpt_loft(bm, col_lay, rings_3d, hex_col, mat_idx=mat_idx)


def _make_glass_material(name: str) -> bpy.types.Material:
    """Translucent glossy bubble-visor material for the shared Space_Helmet."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    attr = nt.nodes.new("ShaderNodeAttribute")
    attr.attribute_name = "Col"
    bsdf.inputs["Roughness"].default_value = 0.06
    bsdf.inputs["Metallic"].default_value = 0.04
    bsdf.inputs["Alpha"].default_value = 0.28
    if "IOR" in bsdf.inputs:
        bsdf.inputs["IOR"].default_value = 1.32
    nt.links.new(attr.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    mat.blend_method = "BLEND" if hasattr(mat, "blend_method") else "HASHED"
    return mat


def _finalize_rider_part(
    name: str,
    bm: bmesh.types.BMesh,
    col_lay: Any,
    parent: bpy.types.Object,
    local_pos_three: tuple[float, float, float],
    mats: list[bpy.types.Material],
    directional_tint: bool = True,
    smooth: bool = True,
    subdiv: int = 0,
) -> bpy.types.Object:
    """Finalize stylized rider mesh with smooth shading, optional subdivision, and warm/cool painterly tint."""
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.normal_update()

    if directional_tint:
        for f in bm.faces:
            if f.material_index not in (0, 3):
                continue
            # Blender +Z is Three.js +Y up
            nz = float(f.normal.z)
            if nz >= 0.0:
                wr = 1.0 + 0.055 * nz
                wg = 1.0 + 0.042 * nz
                wb = 1.0 + 0.015 * nz
            else:
                cool = -nz
                wr = 1.0 - 0.11 * cool
                wg = 1.0 - 0.085 * cool
                wb = 1.0 - 0.025 * cool
            for lp in f.loops:
                c = lp[col_lay]
                lp[col_lay] = (
                    max(0.0, min(1.0, c[0] * wr)),
                    max(0.0, min(1.0, c[1] * wg)),
                    max(0.0, min(1.0, c[2] * wb)),
                    c[3],
                )

    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    _set_smooth(me, smooth)
    for m in mats:
        me.materials.append(m)
    obj = bpy.data.objects.new(name, me)
    obj.parent = parent
    obj.location = to_bl(*local_pos_three)
    bpy.context.collection.objects.link(obj)

    if subdiv > 0:
        mod = obj.modifiers.new(name="SmoothSubdiv", type="SUBSURF")
        mod.levels = subdiv
        mod.render_levels = subdiv
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)
        _set_smooth(obj.data, True)

    return obj


# ---------------------------------------------------------------------------
# Crisp Faceted Storybook Bicycle Builder (shared across all 5 characters)
# ---------------------------------------------------------------------------
def _build_wheel_mesh(
    name: str,
    parent: bpy.types.Object,
    pos: tuple[float, float, float],
    mats: list[bpy.types.Material],
) -> bpy.types.Object:
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    # Faceted 14-sided rubber tire (outer radius = 0.318 + 0.042 = 0.360m -> kisses y = 0!)
    _add_faceted_torus(bm, cl, (0, 0, 0), 0.318, (0.042, 0.036), TIRE_DARK, major_segs=14, minor_segs=6, axis="X", mat_idx=0)
    # Brushed steel alloy rim
    _add_faceted_torus(bm, cl, (0, 0, 0), 0.274, (0.016, 0.018), STEEL, major_segs=14, minor_segs=5, axis="X", mat_idx=1)
    # Faceted hub + locknuts
    _add_rod(bm, cl, (-0.056, 0, 0), (0.056, 0, 0), 0.042, 0.042, STEEL, segs=6, mat_idx=1)
    _add_rod(bm, cl, (-0.068, 0, 0), (0.068, 0, 0), 0.020, 0.020, DARK, segs=6, mat_idx=0)
    # 8 crisp faceted spokes
    for k in range(8):
        ang = (math.tau * k) / 8.0
        y = math.cos(ang) * 0.270
        z = math.sin(ang) * 0.270
        side = 0.016 if k % 2 == 0 else -0.016
        _add_rod(bm, cl, (side, 0, 0), (0, y, z), 0.008, 0.007, STEEL, segs=4, mat_idx=1)
    return _finalize_rider_part(name, bm, cl, parent, pos, mats)


def _build_crank_mesh(
    name: str,
    parent: bpy.types.Object,
    mats: list[bpy.types.Material],
) -> bpy.types.Object:
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    # Faceted 10-sided sprocket + spindle
    _add_rod(bm, cl, (0.036, 0, 0), (0.056, 0, 0), 0.112, 0.112, STEEL, segs=10, mat_idx=1)
    _add_rod(bm, cl, (-0.092, 0, 0), (0.092, 0, 0), 0.024, 0.024, STEEL, segs=6, mat_idx=1)
    # Left crank arm & beveled pedal
    _add_rod(bm, cl, (-0.090, 0, 0), (-0.090, 0.14, 0), 0.018, 0.013, STEEL, segs=6, mat_idx=1)
    _add_beveled_box(bm, cl, (-0.148, 0.14, 0), (0.108, 0.028, 0.088), DARK, bevel=0.006, mat_idx=0)
    # Right crank arm & beveled pedal
    _add_rod(bm, cl, (0.090, 0, 0), (0.090, -0.14, 0), 0.018, 0.013, STEEL, segs=6, mat_idx=1)
    _add_beveled_box(bm, cl, (0.148, -0.14, 0), (0.108, 0.028, 0.088), DARK, bevel=0.006, mat_idx=0)
    return _finalize_rider_part(name, bm, cl, parent, (0.0, 0.36, 0.02), mats)


def _build_bike_frame_mesh(
    name: str,
    parent: bpy.types.Object,
    frame_hex: int,
    mats: list[bpy.types.Material],
) -> bpy.types.Object:
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    bb = (0.0, 0.36, 0.02)
    seat_top = (0.0, 0.80, 0.15)
    head_top = (0.0, 0.86, -0.42)
    head_bot = (0.0, 0.72, -0.46)
    rear_l = (-0.06, 0.36, 0.58)
    rear_r = (0.06, 0.36, 0.58)
    front_l = (-0.06, 0.36, -0.60)
    front_r = (0.06, 0.36, -0.60)

    # Semi-gloss painted diamond bicycle frame (mat_idx=3: glossy painted tubes!)
    _add_rod(bm, cl, bb, seat_top, 0.024, 0.022, frame_hex, segs=8, mat_idx=3)
    _add_rod(bm, cl, bb, head_bot, 0.026, 0.023, frame_hex, segs=8, mat_idx=3)
    _add_rod(bm, cl, seat_top, head_top, 0.021, 0.021, frame_hex, segs=8, mat_idx=3)
    _add_rod(bm, cl, head_bot, head_top, 0.029, 0.029, frame_hex, segs=8, mat_idx=3)
    _add_rod(bm, cl, (-0.042, 0.36, 0.02), (0.042, 0.36, 0.02), 0.038, 0.038, frame_hex, segs=8, mat_idx=3)
    for rl in (rear_l, rear_r):
        _add_rod(bm, cl, bb, rl, 0.015, 0.012, frame_hex, segs=6, mat_idx=3)
        _add_rod(bm, cl, seat_top, rl, 0.014, 0.011, frame_hex, segs=6, mat_idx=3)
    for fl in (front_l, front_r):
        _add_rod(bm, cl, head_bot, fl, 0.017, 0.012, frame_hex, segs=6, mat_idx=3)

    # Crisp faceted mudguard fender arches (flat ribbon cross-section over wheels)
    for cz, a0, a1 in ((0.58, -1.05, 0.88), (-0.60, -0.68, 0.85)):
        f_rings: list[list[tuple[float, float, float]]] = []
        for a in np.linspace(a0, a1, 7):
            r_in = 0.382
            r_out = 0.402
            cy, cz_p = 0.36 + r_in * math.cos(a), cz + r_in * math.sin(a)
            oy, oz_p = 0.36 + r_out * math.cos(a), cz + r_out * math.sin(a)
            f_rings.append([
                (-0.044, cy, cz_p),
                (0.0, oy, oz_p),
                (0.044, cy, cz_p),
                (0.0, cy - 0.008 * math.cos(a), cz_p - 0.008 * math.sin(a)),
            ])
        _add_sculpt_loft(bm, cl, f_rings, PARCHMENT)

    # Seat post + sculpted faceted leather saddle (tapered teardrop prism — NO balloon sphere!)
    _add_rod(bm, cl, seat_top, (0.0, 0.87, 0.16), 0.016, 0.016, STEEL, segs=6, mat_idx=1)
    saddle_rings = [
        _ring_xy_at_z(0.0, 0.885, -0.02, 0.036, 0.022, 0.018, segs=6),
        _ring_xy_at_z(0.0, 0.892, 0.08, 0.072, 0.028, 0.022, segs=6),
        _ring_xy_at_z(0.0, 0.898, 0.22, 0.128, 0.032, 0.026, segs=6),
        _ring_xy_at_z(0.0, 0.895, 0.31, 0.105, 0.024, 0.020, segs=6),
    ]
    _add_sculpt_loft(bm, cl, saddle_rings, LEATHER)
    # Saddle rail clamp
    _add_beveled_box(bm, cl, (0.0, 0.865, 0.17), (0.08, 0.024, 0.12), LEATHER_DARK, bevel=0.005)

    # Faceted vintage brass headlight + glowing crystal lens
    _add_rod(bm, cl, (0.0, 0.72, -0.49), (0.0, 0.73, -0.57), 0.038, 0.050, BRASS, segs=8, mat_idx=1)
    _add_rod(bm, cl, (0.0, 0.73, -0.57), (0.0, 0.73, -0.588), 0.044, 0.034, 0xFFF2B8, segs=8, mat_idx=2)

    return _finalize_rider_part(name, bm, cl, parent, (0.0, 0.0, 0.0), mats)


def _build_handlebar_mesh(
    name: str,
    parent: bpy.types.Object,
    mats: list[bpy.types.Material],
) -> bpy.types.Object:
    """Crisp faceted swept handlebars, beveled grips, bell, tapered wicker basket w/ beveled rim, map & compass."""
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    # Stem post
    _add_rod(bm, cl, (0.0, -0.10, 0.02), (0.0, 0.02, 0.0), 0.018, 0.018, STEEL, segs=6, mat_idx=1)
    # Swept 6-sided handlebar arc
    bar_pts = [
        (-0.37, 0.02, 0.12),
        (-0.32, 0.04, 0.03),
        (-0.18, 0.03, -0.02),
        (0.0, 0.02, 0.0),
        (0.18, 0.03, -0.02),
        (0.32, 0.04, 0.03),
        (0.37, 0.02, 0.12),
    ]
    _add_faceted_tube(bm, cl, bar_pts, [0.014] * len(bar_pts), STEEL, segs=6, mat_idx=1)
    # Faceted leather grips
    _add_rod(bm, cl, (-0.33, 0.035, 0.045), (-0.38, 0.018, 0.135), 0.022, 0.022, LEATHER, segs=6)
    _add_rod(bm, cl, (0.33, 0.035, 0.045), (0.38, 0.018, 0.135), 0.022, 0.022, LEATHER, segs=6)

    # Faceted chrome bicycle bell on right bar
    _add_rod(bm, cl, (0.21, 0.028, -0.005), (0.21, 0.052, -0.005), 0.012, 0.012, DARK, segs=6)
    _add_rod(bm, cl, (0.21, 0.052, -0.005), (0.21, 0.076, -0.005), 0.036, 0.022, STEEL, segs=8, mat_idx=1)

    # Leather basket straps
    _add_rod(bm, cl, (-0.11, -0.03, -0.02), (-0.11, -0.09, -0.12), 0.010, 0.010, LEATHER, segs=4)
    _add_rod(bm, cl, (0.11, -0.03, -0.02), (0.11, -0.09, -0.12), 0.010, 0.010, LEATHER, segs=4)

    # Tapered front wicker basket (angled octagonal-chamfered trapezoid + beveled braided rim!)
    bc = (0.0, -0.15, -0.22)
    # Bottom floor
    _add_beveled_box(bm, cl, (bc[0], bc[1] - 0.095, bc[2]), (0.30, 0.024, 0.20), WICKER_DARK, bevel=0.006)
    # Slightly flared tapered basket walls (4 panels tilted outward)
    _add_beveled_box(bm, cl, (bc[0], bc[1], bc[2] - 0.108), (0.34, 0.20, 0.022), WICKER, rot_xyz=(-0.10, 0, 0), bevel=0.005)
    _add_beveled_box(bm, cl, (bc[0], bc[1], bc[2] + 0.108), (0.34, 0.20, 0.022), WICKER, rot_xyz=(0.10, 0, 0), bevel=0.005)
    _add_beveled_box(bm, cl, (bc[0] - 0.166, bc[1], bc[2]), (0.022, 0.20, 0.22), WICKER_DARK, rot_xyz=(0, 0, -0.10), bevel=0.005)
    _add_beveled_box(bm, cl, (bc[0] + 0.166, bc[1], bc[2]), (0.022, 0.20, 0.22), WICKER_DARK, rot_xyz=(0, 0, 0.10), bevel=0.005)
    # Crisp beveled braided rim lip
    _add_beveled_box(bm, cl, (bc[0], bc[1] + 0.102, bc[2] - 0.118), (0.39, 0.034, 0.036), WICKER_DARK, bevel=0.008)
    _add_beveled_box(bm, cl, (bc[0], bc[1] + 0.102, bc[2] + 0.118), (0.39, 0.034, 0.036), WICKER_DARK, bevel=0.008)
    _add_beveled_box(bm, cl, (bc[0] - 0.180, bc[1] + 0.102, bc[2]), (0.036, 0.034, 0.26), WICKER_DARK, bevel=0.008)
    _add_beveled_box(bm, cl, (bc[0] + 0.180, bc[1] + 0.102, bc[2]), (0.036, 0.034, 0.26), WICKER_DARK, bevel=0.008)

    # Rolled parchment map tied with vermilion ribbon
    _add_rod(bm, cl, (-0.095, -0.17, -0.21), (0.075, 0.04, -0.245), 0.034, 0.038, PARCHMENT, segs=7)
    _add_rod(bm, cl, (-0.02, -0.075, -0.225), (0.01, -0.042, -0.232), 0.040, 0.040, RIBBON_RED, segs=7)

    # Faceted brass explorer compass
    _add_rod(bm, cl, (0.09, -0.088, -0.20), (0.09, -0.040, -0.20), 0.052, 0.052, BRASS, segs=8, mat_idx=1)
    _add_rod(bm, cl, (0.09, -0.040, -0.20), (0.09, -0.032, -0.20), 0.040, 0.040, 0x82DCEB, segs=8, mat_idx=2)

    return _finalize_rider_part(name, bm, cl, parent, (0.0, 0.96, -0.44), mats)


# ---------------------------------------------------------------------------
# Shared Animated Accessories: 3-Segment Scarf, 3-State Eyes & Space Gear
# ---------------------------------------------------------------------------
def _add_scarf_collar(
    bm: bmesh.types.BMesh,
    col_lay: Any,
    y: float,
    z: float,
    r: float,
    color: int,
    dark_color: int,
) -> None:
    """Cozy knit collar ring + rear knot baked onto Rider_Body (trailing tails are Scarf_1/2/3)."""
    _add_faceted_torus(bm, col_lay, (0.0, y, z), r, (0.028, 0.040), color, major_segs=12, minor_segs=8, axis="Y")
    _add_beveled_box(
        bm, col_lay,
        (0.04, y - 0.01, z + r * 0.90),
        (0.068, 0.056, 0.062),
        dark_color,
        rot_xyz=(0.08, 0.22, 0.0),
        bevel=0.014,
    )


def _build_scarf_chain(
    kind: str,
    body_obj: bpy.types.Object,
    y: float,
    z: float,
    r: float,
    color: int,
    dark_color: int,
    mats: list[bpy.types.Material],
) -> None:
    """Build 3 nested animated scarf tail nodes (`Scarf_1` -> `Scarf_2` -> `Scarf_3`) under Rider_Body."""
    seg_specs = (
        ("Scarf_1", body_obj, (0.04, y - 0.012, z + r * 0.92), 0.16, 0.064, 0.072, color),
        ("Scarf_2", None, (0.0, -0.008, 0.152), 0.16, 0.072, 0.066, dark_color),
        ("Scarf_3", None, (0.0, -0.006, 0.152), 0.15, 0.066, 0.022, color),
    )
    prev_obj: bpy.types.Object = body_obj
    for suffix, fixed_parent, local_pos, length, w0, w1, col_hex in seg_specs:
        bm = bmesh.new()
        cl = bm.loops.layers.float_color.new("Col")
        _add_ribbon_strip(
            bm, cl,
            [
                (0.0, 0.0, 0.0),
                (0.0, -0.005, length * 0.5),
                (0.0, -0.008, length),
            ],
            [w0, 0.5 * (w0 + w1), w1],
            0.018,
            col_hex,
            mat_idx=0,
        )
        parent_use = fixed_parent if fixed_parent is not None else prev_obj
        prev_obj = _finalize_rider_part(
            f"{kind}_{suffix}", bm, cl, parent_use, local_pos, mats, smooth=True, subdiv=0
        )


def _add_star_4pt(
    bm: bmesh.types.BMesh,
    col_lay: Any,
    center: tuple[float, float, float],
    outer_r: float,
    inner_r: float,
    thick: float,
    hex_col: int,
    face_dir: tuple[float, float, float],
    mat_idx: int = 2,
) -> None:
    """Create a crisp glowing 4-point anime star prism aligned to `face_dir`."""
    fdir = Vector(face_dir).normalized()
    up = Vector((0.0, 1.0, 0.0))
    if abs(fdir.dot(up)) > 0.95:
        up = Vector((0.0, 0.0, 1.0))
    right = up.cross(fdir).normalized()
    up = fdir.cross(right).normalized()
    c_vec = Vector(center)

    front_ring: list[bmesh.types.BMVert] = []
    back_ring: list[bmesh.types.BMVert] = []
    for k in range(8):
        ang = (math.tau * k) / 8.0
        rad = outer_r if (k % 2 == 0) else inner_r
        off = right * (math.cos(ang) * rad) + up * (math.sin(ang) * rad)
        p_f = c_vec + off + fdir * (thick * 0.5)
        p_b = c_vec + off - fdir * (thick * 0.5)
        front_ring.append(bm.verts.new(to_bl(p_f.x, p_f.y, p_f.z)))
        back_ring.append(bm.verts.new(to_bl(p_b.x, p_b.y, p_b.z)))

    rgba = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(hex_col))
    created: list[bmesh.types.BMFace] = []
    created.append(bm.faces.new(front_ring))
    created.append(bm.faces.new(list(reversed(back_ring))))
    for k in range(8):
        kn = (k + 1) % 8
        created.append(bm.faces.new((front_ring[k], back_ring[k], back_ring[kn], front_ring[kn])))
    for f in created:
        f.material_index = mat_idx
        for lp in f.loops:
            lp[col_lay] = rgba


def _build_expression_nodes(
    kind: str,
    head_obj: bpy.types.Object,
    eye_offset: tuple[float, float, float],
    radius: float,
    ring_hex: int | None,
    side_facing: bool,
    mats: list[bpy.types.Material],
) -> None:
    """Build 3 ultra-light zero-bone expression sub-meshes under Rider_Head:
    - `<kind>_Eye_Normal`: lively glossy dark eye + dual bright catchlights
    - `<kind>_Eye_Happy`: cheerful smiling upturned arc `^ ^` + extra rosy blush
    - `<kind>_Eye_Star`: starry excited eyes with glowing golden 4-point star pupils
    """
    ex, ey, ez = eye_offset

    # 1. Eye_Normal
    bm_n = bmesh.new()
    cl_n = bm_n.loops.layers.float_color.new("Col")
    for sx in (-1.0, 1.0):
        pos = (sx * ex, ey, ez)
        if ring_hex is not None:
            _add_faceted_gem(
                bm_n, cl_n,
                (pos[0] - sx * 0.008, pos[1], pos[2] + 0.006),
                (radius * 0.78, radius * 1.32, radius * 1.34),
                ring_hex,
                mat_idx=0,
            )
        _add_faceted_gem(bm_n, cl_n, pos, (radius * 0.92, radius * 1.12, radius * 0.90), DARK, mat_idx=3)
        # Main & secondary bright catchlights
        out_x = sx * radius * (0.48 if side_facing else 0.28)
        out_z = -radius * (0.52 if side_facing else 0.72)
        _add_faceted_gem(
            bm_n, cl_n,
            (pos[0] + out_x, pos[1] + radius * 0.36, pos[2] + out_z),
            (radius * 0.34, radius * 0.36, radius * 0.28),
            EYE_WHITE,
            mat_idx=2,
        )
        _add_faceted_gem(
            bm_n, cl_n,
            (pos[0] + out_x * 0.72, pos[1] - radius * 0.26, pos[2] + out_z * 0.96),
            (radius * 0.16, radius * 0.16, radius * 0.14),
            EYE_WHITE,
            mat_idx=2,
        )
    _finalize_rider_part(
        f"{kind}_Eye_Normal", bm_n, cl_n, head_obj, (0.0, 0.0, 0.0), mats,
        directional_tint=False, smooth=True, subdiv=1,
    )

    # 2. Eye_Happy (smiling upturned `^ ^` curved eyelids + warm blush dots)
    bm_h = bmesh.new()
    cl_h = bm_h.loops.layers.float_color.new("Col")
    for sx in (-1.0, 1.0):
        pos = (sx * ex, ey, ez)
        if side_facing:
            arc_pts = [
                (pos[0] + sx * 0.012, pos[1] - radius * 0.22, pos[2] + radius * 0.85),
                (pos[0] + sx * 0.018, pos[1] + radius * 0.42, pos[2]),
                (pos[0] + sx * 0.010, pos[1] - radius * 0.18, pos[2] - radius * 0.82),
            ]
        else:
            arc_pts = [
                (pos[0] - radius * 0.85, pos[1] - radius * 0.20, pos[2] - radius * 0.18),
                (pos[0], pos[1] + radius * 0.42, pos[2] - radius * 0.38),
                (pos[0] + radius * 0.85, pos[1] - radius * 0.20, pos[2] - radius * 0.18),
            ]
        _add_faceted_tube(
            bm_h, cl_h, arc_pts,
            [radius * 0.28, radius * 0.34, radius * 0.28],
            DARK, segs=6, mat_idx=3,
        )
        # Extra rosy happy blush dot under eye
        _add_faceted_gem(
            bm_h, cl_h,
            (pos[0] + sx * radius * 0.25, pos[1] - radius * 1.15, pos[2] - radius * 0.15),
            (radius * 0.52, radius * 0.34, radius * 0.46),
            0xFF8FA8,
            mat_idx=0,
        )
    _finalize_rider_part(
        f"{kind}_Eye_Happy", bm_h, cl_h, head_obj, (0.0, 0.0, 0.0), mats,
        directional_tint=False, smooth=True, subdiv=0,
    )

    # 3. Eye_Star (sparkling excited eyes with glowing golden-white 4-point star pupils!)
    bm_s = bmesh.new()
    cl_s = bm_s.loops.layers.float_color.new("Col")
    for sx in (-1.0, 1.0):
        pos = (sx * ex, ey, ez)
        _add_faceted_gem(bm_s, cl_s, pos, (radius * 1.02, radius * 1.24, radius * 0.96), 0x251C3A, mat_idx=3)
        face_dir = (sx * 0.82, 0.06, -0.56) if side_facing else (sx * 0.22, 0.06, -0.97)
        fvec = Vector(face_dir).normalized()
        star_c = (
            pos[0] + fvec.x * radius * 0.78,
            pos[1] + fvec.y * radius * 0.78,
            pos[2] + fvec.z * radius * 0.78,
        )
        _add_star_4pt(bm_s, cl_s, star_c, radius * 1.02, radius * 0.36, radius * 0.26, 0xFFE970, face_dir, mat_idx=2)
    _finalize_rider_part(
        f"{kind}_Eye_Star", bm_s, cl_s, head_obj, (0.0, 0.0, 0.0), mats,
        directional_tint=False, smooth=True, subdiv=0,
    )


def _build_space_helmet_node(
    kind: str,
    head_obj: bpy.types.Object,
    center: tuple[float, float, float],
    radii: tuple[float, float, float],
    collar_y: float,
    collar_z: float,
    collar_r: float,
    mats: list[bpy.types.Material],
) -> None:
    """Build universal transparent bubble Space_Helmet under Rider_Head (hidden until launch/boost)."""
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    cx, cy, cz = center
    rx, ry, rz = radii

    # Translucent glossy bubble dome (mat_idx=4 glass) enveloping head & beak cleanly
    before = len(bm.faces)
    res = bmesh.ops.create_uvsphere(bm, u_segments=18, v_segments=12, radius=1.0)
    rgba_glass = _srgb_rgb_to_linear_rgba(*_hex_to_srgb(0xD8F2FF))
    for v in res["verts"]:
        px = cx + v.co.x * rx
        py = cy + v.co.z * ry
        pz = cz - v.co.y * rz
        v.co = to_bl(px, py, pz)
    bm.faces.ensure_lookup_table()
    for f in bm.faces[before:]:
        f.material_index = 4
        for lp in f.loops:
            lp[cl] = rgba_glass

    # Cream-white semi-gloss helmet collar ring & metallic side ear-pods
    _add_faceted_torus(
        bm, cl, (cx, collar_y, collar_z), collar_r, (0.032, 0.034), 0xFAF6EE,
        major_segs=16, minor_segs=8, axis="Y", mat_idx=3,
    )
    _add_faceted_torus(
        bm, cl, (cx, collar_y - 0.012, collar_z), collar_r + 0.010, (0.014, 0.014), 0xE65840,
        major_segs=16, minor_segs=6, axis="Y", mat_idx=3,
    )
    for sx in (-1.0, 1.0):
        _add_rod(
            bm, cl,
            (cx + sx * (rx - 0.02), cy + 0.02, cz + 0.04),
            (cx + sx * (rx + 0.038), cy + 0.02, cz + 0.04),
            0.052, 0.044, 0xFAF6EE, segs=10, mat_idx=3,
        )
        _add_rod(
            bm, cl,
            (cx + sx * (rx + 0.036), cy + 0.02, cz + 0.04),
            (cx + sx * (rx + 0.052), cy + 0.02, cz + 0.04),
            0.032, 0.026, STEEL, segs=10, mat_idx=1,
        )
    # Cute little signal antenna on right pod with glowing cyan tip
    ant_base = (cx + rx + 0.022, cy + 0.05, cz + 0.04)
    ant_tip = (cx + rx + 0.068, cy + 0.25, cz + 0.06)
    _add_rod(bm, cl, ant_base, ant_tip, 0.010, 0.007, STEEL, segs=6, mat_idx=1)
    _add_faceted_gem(bm, cl, ant_tip, (0.028, 0.028, 0.028), 0x7DF4FF, mat_idx=2)

    _finalize_rider_part(
        f"{kind}_Space_Helmet", bm, cl, head_obj, (0.0, 0.0, 0.0), mats,
        directional_tint=False, smooth=True, subdiv=0,
    )


def _build_rocket_wings_node(
    kind: str,
    frame_obj: bpy.types.Object,
    accent_hex: int,
    mats: list[bpy.types.Material],
) -> None:
    """Build universal sleek dual-side cartoon Rocket_Wings mounted on Bike_Frame rear rack."""
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")

    # Central streamlined mounting yoke behind bicycle saddle
    _add_beveled_box(bm, cl, (0.0, 0.02, 0.04), (0.28, 0.09, 0.22), 0xFAF6EE, bevel=0.018, mat_idx=3)
    _add_beveled_box(bm, cl, (0.0, 0.06, 0.02), (0.16, 0.04, 0.16), accent_hex, bevel=0.008, mat_idx=3)

    for sx in (-1.0, 1.0):
        # Swept-back streamlined retro-anime rocket wing airfoil
        wing_specs = [
            (0.11, 0.03, 0.02, 0.14, 0.16, 0.034),
            (0.32, 0.08, 0.10, 0.11, 0.14, 0.026),
            (0.54, 0.14, 0.22, 0.075, 0.10, 0.018),
            (0.66, 0.17, 0.29, 0.035, 0.048, 0.011),
        ]
        rings: list[list[tuple[float, float, float]]] = []
        for xd, ym, zm, cf, cb, th in wing_specs:
            px = sx * xd
            rings.append([
                (px, ym + th, zm - cf * 0.2),
                (px, ym + th * 0.5, zm + cb),
                (px, ym - th * 0.5, zm + cb),
                (px, ym - th, zm - cf * 0.2),
                (px, ym, zm - cf),
            ])

        def _rw_col(ri: int, _sk: int) -> int:
            return accent_hex if ri >= 2 else 0xFAF6EE

        _add_sculpt_loft(bm, cl, rings, 0xFAF6EE, face_color_fn=_rw_col, cap_end_hex=accent_hex, mat_idx=3)

        # Cylindrical twin thruster pod slung under each wing
        pod_x = sx * 0.24
        pod_y = -0.02
        pod_rings = [
            _ring_xy_at_z(pod_x, pod_y, -0.18, 0.022, 0.022, 0.022, segs=10),  # nose cone tip
            _ring_xy_at_z(pod_x, pod_y, -0.09, 0.074, 0.074, 0.074, segs=10),
            _ring_xy_at_z(pod_x, pod_y, 0.14, 0.078, 0.078, 0.078, segs=10),
            _ring_xy_at_z(pod_x, pod_y, 0.22, 0.064, 0.064, 0.064, segs=10),
        ]

        def _pod_col(ri: int, _sk: int) -> int:
            return accent_hex if ri == 0 else 0xFAF6EE

        _add_sculpt_loft(bm, cl, pod_rings, 0xFAF6EE, face_color_fn=_pod_col, mat_idx=3)
        # Chrome nozzle bell + glowing cyan-gold plasma core at rear (+Z)
        _add_rod(bm, cl, (pod_x, pod_y, 0.21), (pod_x, pod_y, 0.30), 0.060, 0.082, STEEL, segs=10, mat_idx=1)
        _add_rod(bm, cl, (pod_x, pod_y, 0.28), (pod_x, pod_y, 0.33), 0.064, 0.048, 0x7DF4FF, segs=10, mat_idx=2)

    _finalize_rider_part(
        f"{kind}_Rocket_Wings", bm, cl, frame_obj, (0.0, 0.62, 0.34), mats,
        directional_tint=True, smooth=True, subdiv=0,
    )


# ---------------------------------------------------------------------------
# 1. Pelicans (`white`, `brown`, `pink`) — Slim, Streamlined Avian Sculptures
# ---------------------------------------------------------------------------
def _build_pelican_character(
    kind: str,
    root: bpy.types.Object,
    pal: dict[str, int],
    mats: list[bpy.types.Material],
) -> None:
    # --- 1. Rider_Body: Sleek sculpted boat-hulled avian torso (distinct chest, slim waist, fanned tail) ---
    bm_body = bmesh.new()
    cl_b = bm_body.loops.layers.float_color.new("Col")

    # 8-sided sculpted hull along Z — seated SNUGLY onto the bicycle saddle (bottom belly at y ~ 0.01..0.03!)
    # k=0 top (+Y), k=1 top-right, k=2 right (+X), k=3 bot-right, k=4 bottom (-Y), k=5 bot-left, k=6 left (-X), k=7 top-left
    body_rings = [
        _ring_xy_at_z(0.0, 0.24, -0.27, 0.100, 0.095, 0.098, segs=8),
        _ring_xy_at_z(0.0, 0.19, -0.17, 0.172, 0.148, 0.162, segs=8),  # proud chest keel
        _ring_xy_at_z(0.0, 0.15, -0.01, 0.180, 0.142, 0.150, segs=8),  # trim athletic mid-body sitting on saddle!
        _ring_xy_at_z(0.0, 0.15, 0.16, 0.146, 0.120, 0.128, segs=8),   # tapered hip/waist
        _ring_xy_at_z(0.0, 0.18, 0.31, 0.088, 0.070, 0.068, segs=8),   # sleek tail root
        _ring_xy_at_z(0.0, 0.20, 0.37, 0.044, 0.032, 0.028, segs=8),
    ]

    def _pelican_body_col(ring_i: int, seg_k: int) -> int:
        # Lower keel belly facets (k in 3,4) get soft belly/shade tint; pink pelican has cream belly + blush mantle!
        if seg_k in (3, 4):
            return pal["belly"]
        if seg_k in (2, 5) and ring_i >= 2:
            return pal["shade"]
        return pal["body"]

    _add_sculpt_loft(bm_body, cl_b, body_rings, pal["body"], face_color_fn=_pelican_body_col, cap_end_hex=pal["shade"])

    # Sculpted folded upper mantle feathers along back flanks (sweeps cleanly along back silhouette)
    for side in (-1.0, 1.0):
        _add_feather_blade(
            bm_body, cl_b,
            origin=(side * 0.128, 0.21, -0.08),
            length=0.36, width=0.078, thick=0.048,
            hex_col=pal["shade"],
            rot_xyz=(-0.05, side * 0.10, side * -0.14),
            axis="+Z",
        )

    # Crisp jaunty fan of 5 diamond-profiled faceted tail feathers
    for idx, side in enumerate((-1.0, -0.5, 0.0, 0.5, 1.0)):
        col = pal["tip"] if abs(side) > 0.7 else (pal["shade"] if idx % 2 else pal["body"])
        _add_feather_blade(
            bm_body, cl_b,
            origin=(side * 0.042, 0.188 + (1.0 - abs(side)) * 0.016, 0.31),
            length=0.23 + (1.0 - abs(side)) * 0.055,
            width=0.038,
            thick=0.018,
            hex_col=col,
            rot_xyz=(-0.18, side * 0.28, side * -0.08),
            axis="+Z",
        )

    # Signature character scarf collar + 3-segment animated tail chain
    _add_scarf_collar(bm_body, cl_b, 0.335, -0.185, 0.110, pal["scarf"], pal["scarfDark"])
    body_obj = _finalize_rider_part(
        f"{kind}_Rider_Body", bm_body, cl_b, root, (0.0, 0.90, 0.12), mats, smooth=True, subdiv=1
    )
    _build_scarf_chain(kind, body_obj, 0.335, -0.185, 0.110, pal["scarf"], pal["scarfDark"], mats)

    # --- 2. Rider_Head: Graceful proportioned S-curve neck + charming sculpted avian head + iconic long bill ---
    bm_head = bmesh.new()
    cl_h = bm_head.loops.layers.float_color.new("Col")

    neck_pts = [
        (0.0, -0.05, 0.03),   # tucked inside collar
        (0.0, 0.06, 0.055),
        (0.0, 0.17, 0.032),
        (0.0, 0.27, -0.018),
        (0.0, 0.34, -0.050),
    ]
    _add_faceted_tube(
        bm_head, cl_h, neck_pts,
        [(0.084, 0.088), (0.070, 0.074), (0.064, 0.068), (0.068, 0.072), (0.080, 0.084)],
        pal["neck"], segs=7,
    )

    # Sculpted 8-sided avian cranium (charming fuller storybook head proportion!)
    head_rings = [
        _ring_xy_at_z(0.0, 0.395, 0.072, 0.072, 0.066, 0.060, segs=8),
        _ring_xy_at_z(0.0, 0.415, -0.012, 0.136, 0.132, 0.110, segs=8),
        _ring_xy_at_z(0.0, 0.418, -0.120, 0.144, 0.138, 0.116, segs=8),
        _ring_xy_at_z(0.0, 0.402, -0.208, 0.110, 0.100, 0.092, segs=8),
        _ring_xy_at_z(0.0, 0.388, -0.262, 0.066, 0.055, 0.056, segs=8),
    ]
    _add_sculpt_loft(bm_head, cl_h, head_rings, pal["head"])

    # Sculpted crown crest plume (layered 3-feather tuft sweeping jauntily back!)
    crest_len = 0.185 if kind == "brown" else 0.140
    for dx, dy, yaw, pitch in ((0.0, 0.020, 0.0, -0.20), (-0.032, 0.002, -0.20, -0.12), (0.032, 0.002, 0.20, -0.12)):
        _add_feather_blade(
            bm_head, cl_h,
            origin=(dx, 0.505 + dy, -0.01),
            length=crest_len, width=0.036, thick=0.022,
            hex_col=pal["crest"],
            rot_xyz=(pitch, yaw, 0.0),
            axis="+Z",
        )

    # Rosy cheek accents (eyes are independent 3-state expression nodes under Rider_Head)
    for sx in (-1.0, 1.0):
        _add_beveled_box(
            bm_head, cl_h,
            (sx * 0.120, 0.382, -0.178),
            (0.026, 0.028, 0.040),
            BLUSH, rot_xyz=(0.0, sx * -0.25, 0.0), bevel=0.006,
        )

    # Sculpted semi-gloss pelican UPPER bill (mat_idx=3 for sleek keratin sheen!)
    upper_bill_rings = [
        _ring_xy_at_z(0.0, 0.398, -0.22, 0.068, 0.048, 0.015, segs=6),
        _ring_xy_at_z(0.0, 0.392, -0.37, 0.062, 0.040, 0.011, segs=6),
        _ring_xy_at_z(0.0, 0.382, -0.55, 0.050, 0.030, 0.009, segs=6),
        _ring_xy_at_z(0.0, 0.368, -0.69, 0.032, 0.022, 0.007, segs=6),
        _ring_xy_at_z(0.0, 0.338, -0.748, 0.013, 0.013, 0.011, segs=6),  # crisp hooked bill tip!
    ]

    def _bill_col(ring_i: int, seg_k: int) -> int:
        if ring_i == 3:
            return pal["hook"]
        if seg_k in (0, 5):
            return pal["ridge"]
        return pal["bill"]

    _add_sculpt_loft(
        bm_head, cl_h, upper_bill_rings, pal["bill"],
        face_color_fn=_bill_col, cap_end_hex=pal["hook"], mat_idx=3,
    )

    # Lower mandible rim (semi-gloss U-beam under upper bill)
    lower_bill_rings = [
        _ring_xy_at_z(0.0, 0.364, -0.22, 0.060, 0.009, 0.020, segs=6),
        _ring_xy_at_z(0.0, 0.360, -0.40, 0.052, 0.008, 0.016, segs=6),
        _ring_xy_at_z(0.0, 0.356, -0.58, 0.038, 0.007, 0.013, segs=6),
        _ring_xy_at_z(0.0, 0.354, -0.68, 0.020, 0.005, 0.009, segs=6),
    ]
    _add_sculpt_loft(bm_head, cl_h, lower_bill_rings, pal["billLow"], mat_idx=3)

    head_obj = _finalize_rider_part(
        f"{kind}_Rider_Head", bm_head, cl_h, body_obj, (0.0, 0.31, -0.185), mats, smooth=True, subdiv=1
    )
    _build_expression_nodes(kind, head_obj, (0.116, 0.448, -0.188), 0.038, pal["eyeRing"], True, mats)
    # Elongated transparent bubble visor comfortably clearing pelican's long bill & crest
    _build_space_helmet_node(
        kind, head_obj,
        center=(0.0, 0.40, -0.34),
        radii=(0.24, 0.25, 0.48),
        collar_y=0.22,
        collar_z=-0.04,
        collar_r=0.145,
        mats=mats,
    )

    # --- 3. Rider_Pouch: Smooth sculpted throat pouch (ALL verts y <= 0 so scale.y expands cleanly downward!) ---
    bm_pouch = bmesh.new()
    cl_p = bm_pouch.loops.layers.float_color.new("Col")
    pouch_rings = [
        _ring_xy_at_z(0.0, -0.004, 0.15, 0.042, 0.004, 0.058, segs=6),
        _ring_xy_at_z(0.0, -0.004, 0.02, 0.058, 0.004, 0.118, segs=6),
        _ring_xy_at_z(0.0, -0.004, -0.11, 0.048, 0.004, 0.095, segs=6),
        _ring_xy_at_z(0.0, -0.004, -0.22, 0.022, 0.003, 0.034, segs=6),
    ]
    _add_sculpt_loft(bm_pouch, cl_p, pouch_rings, pal["pouch"])
    _finalize_rider_part(
        f"{kind}_Rider_Pouch", bm_pouch, cl_p, head_obj, (0.0, 0.352, -0.40), mats, smooth=True, subdiv=1
    )

    # --- 4. Wing_R & Wing_L: Lush cambered airfoil wing loft + 4 broad primary wingtip feathers ---
    for side, suffix in ((1.0, "Wing_R"), (-1.0, "Wing_L")):
        bm_w = bmesh.new()
        cl_w = bm_w.loops.layers.float_color.new("Col")
        wing_specs = [
            (-0.05, 0.000, 0.000, 0.102, 0.130, 0.056, 0.046),
            (0.11, 0.012, 0.006, 0.100, 0.140, 0.052, 0.040),
            (0.28, 0.014, 0.020, 0.088, 0.132, 0.042, 0.030),
            (0.44, 0.004, 0.038, 0.068, 0.104, 0.030, 0.020),
            (0.56, -0.004, 0.052, 0.040, 0.062, 0.018, 0.012),
        ]
        w_rings: list[list[tuple[float, float, float]]] = []
        for x_d, ym, zm, cf, cb, tt, tb in wing_specs:
            px = side * x_d
            sec = [
                (px, ym + tt, zm - cf * 0.25),
                (px, ym + tt * 0.65, zm + cb * 0.45),
                (px, ym, zm + cb),
                (px, ym - tb * 0.55, zm + cb * 0.40),
                (px, ym - tb, zm - cf * 0.20),
                (px, ym + tt * 0.10, zm - cf),
            ]
            w_rings.append(sec)

        def _wing_col(ring_i: int, seg_k: int) -> int:
            if ring_i >= 3:
                return pal["tip"]
            if seg_k in (1, 2):
                return pal["shade"]
            return pal["body"]

        _add_sculpt_loft(bm_w, cl_w, w_rings, pal["body"], face_color_fn=_wing_col, cap_end_hex=pal["tip"])

        # 4 crisp broad dark-tipped primary feather blades fanning cleanly from outer wing!
        f_axis = "+X" if side > 0.0 else "-X"
        for f_dz, f_len, f_yaw in ((-0.026, 0.21, 0.15), (0.012, 0.23, 0.04), (0.050, 0.21, -0.08), (0.084, 0.17, -0.20)):
            _add_feather_blade(
                bm_w, cl_w,
                origin=(side * 0.51, -0.002, f_dz),
                length=f_len, width=0.034, thick=0.016,
                hex_col=pal["tip"],
                rot_xyz=(0.0, side * f_yaw, 0.0),
                axis=f_axis,
            )

        _finalize_rider_part(
            f"{kind}_{suffix}", bm_w, cl_w, body_obj, (side * 0.16, 0.25, -0.09), mats, smooth=True, subdiv=1
        )

    # --- 5. Leg_L & Leg_R: Continuous tapered faceted avian legs + webbed 3-toe feet on pedals ---
    for side, suffix in ((-1.0, "Leg_L"), (1.0, "Leg_R")):
        bm_l = bmesh.new()
        cl_l = bm_l.loops.layers.float_color.new("Col")
        # Upper feathered thigh cuff socketed inside hip
        _add_faceted_tube(
            bm_l, cl_l,
            [(0.0, 0.06, 0.0), (0.0, -0.08, -0.03)],
            [0.056, 0.038], pal["shade"], segs=6,
        )
        # Slender faceted tarsus reaching pedal
        _add_faceted_tube(
            bm_l, cl_l,
            [(0.0, -0.06, -0.025), (0.0, -0.26, -0.095), (0.0, -0.52, -0.06)],
            [0.030, 0.024, 0.022], pal["leg"], segs=6,
        )
        # Sculpted faceted webbed foot (trapezoidal paddle resting cleanly on pedal)
        foot_rings = [
            _ring_xy_at_z(0.0, -0.535, -0.02, 0.028, 0.018, 0.014, segs=6),
            _ring_xy_at_z(0.0, -0.542, -0.10, 0.058, 0.016, 0.012, segs=6),
            _ring_xy_at_z(0.0, -0.545, -0.19, 0.078, 0.012, 0.010, segs=6),
        ]
        _add_sculpt_loft(bm_l, cl_l, foot_rings, pal["leg"])
        _finalize_rider_part(
            f"{kind}_{suffix}", bm_l, cl_l, body_obj, (side * 0.125, 0.06, 0.0), mats, smooth=True, subdiv=1
        )


# ---------------------------------------------------------------------------
# 2. Penguin (`penguin`) — Sleek Agile Tuxedo Sculpture (NOT a fat egg!)
# ---------------------------------------------------------------------------
def _build_penguin_character(
    kind: str,
    root: bpy.types.Object,
    pal: dict[str, int],
    mats: list[bpy.types.Material],
) -> None:
    # --- 1. Rider_Body: Single continuous 8-sided tuxedo torso loft (navy back, snow-white belly) ---
    bm_body = bmesh.new()
    cl_b = bm_body.loops.layers.float_color.new("Col")

    # Upright slightly forward-leaning agile torso (y = 0.02..0.56)
    # _ring_xz_at_y: k=0 is -Z front; k=1 front-right, k=7 front-left -> belly facets are k in (0, 7) and (1, 6)
    torso_rings = [
        _ring_xz_at_y(0.0, 0.01, 0.04, 0.145, 0.145, 0.155, segs=8),
        _ring_xz_at_y(0.0, 0.14, 0.02, 0.195, 0.185, 0.190, segs=8),  # neat seated hips
        _ring_xz_at_y(0.0, 0.30, -0.02, 0.185, 0.175, 0.178, segs=8), # trim athletic waist
        _ring_xz_at_y(0.0, 0.44, -0.06, 0.175, 0.160, 0.162, segs=8), # crisp shoulders
        _ring_xz_at_y(0.0, 0.55, -0.08, 0.122, 0.118, 0.118, segs=8), # sculpted neck collar
    ]

    def _penguin_torso_col(ring_i: int, seg_k: int) -> int:
        # Front 2 central facets (k=7, k=0) + upper belly shimmer
        if seg_k in (0, 7):
            return pal["earPatch"] if ring_i == 3 else pal["belly"]
        if seg_k in (1, 6) and ring_i in (1, 2):
            return pal["belly"]
        return pal["body"]

    _add_sculpt_loft(bm_body, cl_b, torso_rings, pal["body"], face_color_fn=_penguin_torso_col, cap_start_hex=pal["shade"])

    # Crisp wedged tail plume
    _add_feather_blade(
        bm_body, cl_b,
        origin=(0.0, 0.12, 0.17),
        length=0.18, width=0.058, thick=0.038,
        hex_col=pal["body"],
        rot_xyz=(0.22, 0.0, 0.0),
        axis="+Z",
    )

    # Cheerful vermilion knit scarf collar + 3-segment tail chain
    _add_scarf_collar(bm_body, cl_b, 0.55, -0.085, 0.132, pal["scarf"], pal["scarfDark"])
    body_obj = _finalize_rider_part(
        f"{kind}_Rider_Body", bm_body, cl_b, root, (0.0, 0.90, 0.12), mats, smooth=True, subdiv=1
    )
    _build_scarf_chain(kind, body_obj, 0.55, -0.085, 0.132, pal["scarf"], pal["scarfDark"], mats)

    # --- 2. Rider_Head: Sleek sculpted emperor penguin head + white cheek mask + golden ear glow + sharp beak ---
    bm_head = bmesh.new()
    cl_h = bm_head.loops.layers.float_color.new("Col")

    head_rings = [
        _ring_xz_at_y(0.0, -0.03, 0.00, 0.122, 0.118, 0.120, segs=8),
        _ring_xz_at_y(0.0, 0.07, -0.02, 0.162, 0.158, 0.160, segs=8),
        _ring_xz_at_y(0.0, 0.18, -0.03, 0.164, 0.160, 0.162, segs=8),
        _ring_xz_at_y(0.0, 0.26, -0.02, 0.132, 0.128, 0.132, segs=8),
        _ring_xz_at_y(0.0, 0.315, -0.01, 0.088, 0.084, 0.088, segs=8),
        _ring_xz_at_y(0.0, 0.345, 0.00, 0.040, 0.038, 0.040, segs=8),
    ]

    def _penguin_head_col(ring_i: int, seg_k: int) -> int:
        # Clean emperor face: bright snow-white face mask up around eyes, warm golden ear-patches, sleek navy hood!
        if ring_i in (0, 1, 2) and seg_k in (0, 7):
            return pal["belly"]
        if ring_i in (0, 1) and seg_k in (1, 6):
            return pal["earPatch"]
        return pal["body"]

    _add_sculpt_loft(bm_head, cl_h, head_rings, pal["body"], face_color_fn=_penguin_head_col, cap_end_hex=pal["body"])

    # Rosy cheek accents (eyes are independent 3-state expression nodes)
    for sx in (-1.0, 1.0):
        _add_beveled_box(
            bm_head, cl_h,
            (sx * 0.116, 0.125, -0.136),
            (0.026, 0.022, 0.024),
            BLUSH, rot_xyz=(0.0, sx * -0.45, 0.0), bevel=0.005,
        )

    # Crisp semi-gloss golden-orange beak (mat_idx=3)
    beak_rings = [
        _ring_xy_at_z(0.0, 0.135, -0.145, 0.052, 0.034, 0.028, segs=6),
        _ring_xy_at_z(0.0, 0.128, -0.225, 0.036, 0.024, 0.018, segs=6),
        _ring_xy_at_z(0.0, 0.116, -0.305, 0.012, 0.010, 0.008, segs=6),
    ]

    def _peng_beak_col(ring_i: int, seg_k: int) -> int:
        return pal["beakRidge"] if seg_k in (0, 5) else pal["beak"]

    _add_sculpt_loft(
        bm_head, cl_h, beak_rings, pal["beak"],
        face_color_fn=_peng_beak_col, cap_end_hex=pal["beakRidge"], mat_idx=3,
    )

    head_obj = _finalize_rider_part(
        f"{kind}_Rider_Head", bm_head, cl_h, body_obj, (0.0, 0.56, -0.085), mats, smooth=True, subdiv=1
    )
    _build_expression_nodes(kind, head_obj, (0.086, 0.185, -0.158), 0.035, None, False, mats)
    _build_space_helmet_node(
        kind, head_obj,
        center=(0.0, 0.17, -0.06),
        radii=(0.25, 0.25, 0.29),
        collar_y=0.0,
        collar_z=-0.01,
        collar_r=0.165,
        mats=mats,
    )

    # --- 3. Wing_R & Wing_L: Sleek tapered diamond-section penguin flippers ---
    for side, suffix in ((1.0, "Wing_R"), (-1.0, "Wing_L")):
        bm_w = bmesh.new()
        cl_w = bm_w.loops.layers.float_color.new("Col")
        flip_specs = [
            (-0.05, 0.00, 0.00, 0.068, 0.072, 0.032, 0.028),
            (0.12, 0.00, 0.005, 0.072, 0.082, 0.028, 0.022),
            (0.30, 0.00, 0.015, 0.060, 0.074, 0.022, 0.018),
            (0.46, 0.00, 0.025, 0.038, 0.048, 0.015, 0.012),
            (0.55, 0.00, 0.030, 0.014, 0.018, 0.008, 0.007),
        ]
        f_rings: list[list[tuple[float, float, float]]] = []
        for x_d, ym, zm, cf, cb, tt, tb in flip_specs:
            px = side * x_d
            sec = [
                (px, ym + tt, zm),
                (px, ym, zm + cb),
                (px, ym - tb, zm),
                (px, ym, zm - cf),
            ]
            f_rings.append(sec)

        def _flip_col(ring_i: int, seg_k: int) -> int:
            # Crisp pale leading underside trim like real emperor flippers!
            if seg_k == 2:
                return pal["belly"]
            return pal["body"]

        _add_sculpt_loft(bm_w, cl_w, f_rings, pal["body"], face_color_fn=_flip_col)
        _finalize_rider_part(
            f"{kind}_{suffix}", bm_w, cl_w, body_obj, (side * 0.165, 0.35, -0.06), mats, smooth=True, subdiv=1
        )

    # --- 4. Leg_L & Leg_R: Compact faceted golden legs & webbed feet ---
    for side, suffix in ((-1.0, "Leg_L"), (1.0, "Leg_R")):
        bm_l = bmesh.new()
        cl_l = bm_l.loops.layers.float_color.new("Col")
        _add_faceted_tube(
            bm_l, cl_l,
            [(0.0, 0.05, 0.0), (0.0, -0.24, -0.09), (0.0, -0.52, -0.06)],
            [0.040, 0.032, 0.026], pal["leg"], segs=6,
        )
        foot_rings = [
            _ring_xy_at_z(0.0, -0.535, -0.02, 0.032, 0.020, 0.015, segs=6),
            _ring_xy_at_z(0.0, -0.542, -0.10, 0.062, 0.016, 0.012, segs=6),
            _ring_xy_at_z(0.0, -0.545, -0.19, 0.082, 0.012, 0.010, segs=6),
        ]
        _add_sculpt_loft(bm_l, cl_l, foot_rings, pal["leg"])
        _finalize_rider_part(
            f"{kind}_{suffix}", bm_l, cl_l, body_obj, (side * 0.125, 0.06, 0.0), mats, smooth=True, subdiv=1
        )


# ---------------------------------------------------------------------------
# 3. Polar Bear (`bear`) — Charming Sculpted Faceted Bear (ZERO Snowman Balls!)
# ---------------------------------------------------------------------------
def _build_bear_character(
    kind: str,
    root: bpy.types.Object,
    pal: dict[str, int],
    mats: list[bpy.types.Material],
) -> None:
    # --- 1. Rider_Body: Athletic sculpted bear torso with distinct shoulders, trim waist & seated hips ---
    bm_body = bmesh.new()
    cl_b = bm_body.loops.layers.float_color.new("Col")

    torso_rings = [
        _ring_xz_at_y(0.0, 0.00, 0.04, 0.165, 0.165, 0.175, segs=8),
        _ring_xz_at_y(0.0, 0.14, 0.02, 0.208, 0.192, 0.202, segs=8),  # seated hips
        _ring_xz_at_y(0.0, 0.30, -0.02, 0.190, 0.178, 0.184, segs=8), # sculpted trim waist!
        _ring_xz_at_y(0.0, 0.44, -0.06, 0.212, 0.176, 0.180, segs=8), # athletic bear shoulders
        _ring_xz_at_y(0.0, 0.54, -0.09, 0.138, 0.132, 0.134, segs=8), # neck base
    ]

    def _bear_torso_col(ring_i: int, seg_k: int) -> int:
        if seg_k in (0, 7) and ring_i in (1, 2, 3):
            return pal["belly"]
        if seg_k in (3, 4) and ring_i == 0:
            return pal["shade"]
        return pal["fur"]

    _add_sculpt_loft(bm_body, cl_b, torso_rings, pal["fur"], face_color_fn=_bear_torso_col, cap_start_hex=pal["shade"])

    # Cute faceted stubby polar bear tail (beveled prism, not a ball!)
    _add_beveled_box(bm_body, cl_b, (0.0, 0.17, 0.225), (0.095, 0.090, 0.088), pal["fur"], rot_xyz=(0.25, 0, 0), bevel=0.024)

    # Crisp knit teal scarf collar + 3-segment tail chain
    _add_scarf_collar(bm_body, cl_b, 0.54, -0.095, 0.146, pal["scarf"], pal["scarfDark"])
    body_obj = _finalize_rider_part(
        f"{kind}_Rider_Body", bm_body, cl_b, root, (0.0, 0.90, 0.12), mats, smooth=True, subdiv=1
    )
    _build_scarf_chain(kind, body_obj, 0.54, -0.095, 0.146, pal["scarf"], pal["scarfDark"], mats)

    # --- 2. Rider_Head: Sculpted polar bear head + faceted trapezoidal muzzle + small faceted ears + rosy cheeks ---
    bm_head = bmesh.new()
    cl_h = bm_head.loops.layers.float_color.new("Col")

    head_rings = [
        _ring_xz_at_y(0.0, -0.03, 0.01, 0.132, 0.130, 0.132, segs=8),
        _ring_xz_at_y(0.0, 0.08, -0.02, 0.178, 0.174, 0.174, segs=8),
        _ring_xz_at_y(0.0, 0.19, -0.03, 0.178, 0.172, 0.172, segs=8),
        _ring_xz_at_y(0.0, 0.27, -0.02, 0.144, 0.138, 0.140, segs=8),
        _ring_xz_at_y(0.0, 0.325, -0.01, 0.092, 0.086, 0.090, segs=8),
        _ring_xz_at_y(0.0, 0.355, 0.00, 0.044, 0.040, 0.044, segs=8),
    ]
    _add_sculpt_loft(bm_head, cl_h, head_rings, pal["fur"])

    # Faceted trapezoidal-hexagonal polar bear muzzle (chiseled planes — NOT a ball!)
    muzzle_rings = [
        _ring_xy_at_z(0.0, 0.128, -0.145, 0.092, 0.074, 0.068, segs=6),
        _ring_xy_at_z(0.0, 0.122, -0.235, 0.074, 0.060, 0.052, segs=6),
        _ring_xy_at_z(0.0, 0.118, -0.285, 0.048, 0.042, 0.036, segs=6),
    ]
    _add_sculpt_loft(bm_head, cl_h, muzzle_rings, pal["belly"])

    # Semi-gloss dark nose button
    _add_beveled_box(bm_head, cl_h, (0.0, 0.144, -0.296), (0.058, 0.040, 0.038), pal["nose"], bevel=0.012, mat_idx=3)

    # Small rounded ears with recessed warm inner ear
    for sx in (-1.0, 1.0):
        _add_beveled_box(
            bm_head, cl_h,
            (sx * 0.138, 0.295, -0.005),
            (0.088, 0.092, 0.048),
            pal["fur"],
            rot_xyz=(0.08, sx * -0.18, sx * -0.24),
            bevel=0.022,
        )
        _add_beveled_box(
            bm_head, cl_h,
            (sx * 0.138, 0.292, -0.026),
            (0.050, 0.054, 0.018),
            pal["earIn"],
            rot_xyz=(0.08, sx * -0.18, sx * -0.24),
            bevel=0.008,
        )
        _add_beveled_box(
            bm_head, cl_h,
            (sx * 0.128, 0.132, -0.166),
            (0.032, 0.024, 0.024),
            BLUSH,
            rot_xyz=(0.0, sx * -0.40, 0.0),
            bevel=0.006,
        )

    head_obj = _finalize_rider_part(
        f"{kind}_Rider_Head", bm_head, cl_h, body_obj, (0.0, 0.55, -0.095), mats, smooth=True, subdiv=1
    )
    _build_expression_nodes(kind, head_obj, (0.088, 0.202, -0.174), 0.032, None, False, mats)
    _build_space_helmet_node(
        kind, head_obj,
        center=(0.0, 0.18, -0.06),
        radii=(0.27, 0.26, 0.29),
        collar_y=0.0,
        collar_z=-0.01,
        collar_r=0.178,
        mats=mats,
    )

    # --- 3. Wing_R & Wing_L: Continuous 6-sided tapered polar bear arms + beveled paw mittens (ZERO balls!) ---
    for side, suffix in ((1.0, "Wing_R"), (-1.0, "Wing_L")):
        bm_w = bmesh.new()
        cl_w = bm_w.loops.layers.float_color.new("Col")
        arm_pts = [
            (side * -0.06, 0.00, 0.00),   # socketed deep inside torso shoulder
            (side * 0.10, 0.00, 0.006),   # upper arm
            (side * 0.26, -0.006, 0.018), # elbow taper
            (side * 0.42, -0.004, 0.026), # forearm wrist
            (side * 0.50, -0.004, 0.030), # paw knuckle
            (side * 0.55, -0.006, 0.032), # paw tip
        ]
        arm_rads = [
            (0.080, 0.082),
            (0.070, 0.072),
            (0.058, 0.060),
            (0.052, 0.054),
            (0.062, 0.056),
            (0.034, 0.030),
        ]

        def _arm_col(ring_i: int, seg_k: int) -> int:
            return pal["shade"] if ring_i >= 3 else pal["fur"]

        _add_faceted_tube(bm_w, cl_w, arm_pts, arm_rads, pal["fur"], segs=6, face_color_fn=_arm_col)
        _finalize_rider_part(
            f"{kind}_{suffix}", bm_w, cl_w, body_obj, (side * 0.19, 0.35, -0.065), mats, smooth=True, subdiv=1
        )

    # --- 4. Leg_L & Leg_R: Continuous 6-sided tapered bent legs + beveled bear paw feet ---
    for side, suffix in ((-1.0, "Leg_L"), (1.0, "Leg_R")):
        bm_l = bmesh.new()
        cl_l = bm_l.loops.layers.float_color.new("Col")
        leg_pts = [
            (0.0, 0.06, 0.00),     # socketed inside hip
            (0.0, -0.10, -0.045),  # thigh
            (0.0, -0.26, -0.100),  # bent knee
            (0.0, -0.48, -0.065),  # ankle
        ]
        _add_faceted_tube(
            bm_l, cl_l, leg_pts,
            [(0.074, 0.078), (0.064, 0.066), (0.056, 0.058), (0.048, 0.050)],
            pal["fur"], segs=6,
        )
        # Beveled faceted bear paw resting cleanly on pedal
        paw_rings = [
            _ring_xy_at_z(0.0, -0.518, -0.01, 0.052, 0.034, 0.022, segs=6),
            _ring_xy_at_z(0.0, -0.525, -0.10, 0.066, 0.036, 0.020, segs=6),
            _ring_xy_at_z(0.0, -0.530, -0.18, 0.056, 0.024, 0.016, segs=6),
        ]
        _add_sculpt_loft(bm_l, cl_l, paw_rings, pal["shade"])
        _finalize_rider_part(
            f"{kind}_{suffix}", bm_l, cl_l, body_obj, (side * 0.13, 0.06, 0.0), mats, smooth=True, subdiv=1
        )


def build_all_riders() -> dict[str, bpy.types.Object]:
    # Tiered PBR material differentiation: feather matte -> glossy beak/paint -> mirror chrome -> glass visor
    mat_feather = _make_vertex_color_material("Mat_Rider_Feather", roughness=0.72, metallic=0.0)
    mat_metal = _make_vertex_color_material("Mat_Rider_Metal", roughness=0.22, metallic=0.78)
    mat_emit = _make_vertex_color_material("Mat_Rider_Glow", roughness=0.18, metallic=0.0, emission_strength=1.55)
    mat_gloss = _make_vertex_color_material("Mat_Rider_Gloss", roughness=0.32, metallic=0.08)
    mat_glass = _make_glass_material("Mat_Rider_Glass")
    mats = [mat_feather, mat_metal, mat_emit, mat_gloss, mat_glass]

    roots: dict[str, bpy.types.Object] = {}
    for kind in ("white", "brown", "pink", "penguin", "bear"):
        pal = PALETTES[kind]
        root = bpy.data.objects.new(f"rider_{kind}", None)
        root.empty_display_type = "PLAIN_AXES"
        root.location = Vector((0.0, 0.0, 0.0))
        bpy.context.collection.objects.link(root)

        frame_obj = _build_bike_frame_mesh(f"{kind}_Bike_Frame", root, pal["frame"], mats)
        _build_wheel_mesh(f"{kind}_Wheel_F", root, (0.0, 0.36, -0.60), mats)
        _build_wheel_mesh(f"{kind}_Wheel_B", root, (0.0, 0.36, 0.58), mats)
        _build_crank_mesh(f"{kind}_Crank", root, mats)
        _build_handlebar_mesh(f"{kind}_Handlebar", root, mats)
        _build_rocket_wings_node(kind, frame_obj, pal["frame"], mats)

        if kind in ("white", "brown", "pink"):
            _build_pelican_character(kind, root, pal, mats)
        elif kind == "penguin":
            _build_penguin_character(kind, root, pal, mats)
        else:
            _build_bear_character(kind, root, pal, mats)

        roots[kind] = root

    return roots

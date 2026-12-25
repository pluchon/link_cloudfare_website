"""Unified stylized sculptural low-poly 3D prop library for Pelican Ride (`pelican_props.glb`).

Art Direction (Step 1 Unified Visual Language):
- Crisp, handcrafted storybook faceted low-poly sculpture (A Short Hike / Firewatch / Nintendo diorama feel):
  * Zero inflated smooth balloons, zero flat rectangular planks for organic foliage, zero raw unstyled cubes.
  * Architectural pieces use real beveled timber/stone profiles, triangular gable walls, upturned torii eaves,
    curved lamp goosenecks, and crisp gallery railings.
  * Natural foliage uses scalloped drooping conifer boughs, V-folded arched ribbed palm fronds, chiseled planar
    boulders, and organically elbowed cactus arms.
- Unified painterly vertex shading (`_finalize_prop`):
  * Warm sunlit upward facet bias + cool-sky underside shading + deep ground-contact AO near y = 0.
  * Uniform matte clay PBR material (`roughness = 0.86`, `metallic = 0.0`) harmonized with `Island_Terrain`
    and Three.js runtime `MeshStandardMaterial`.
- Deep underground foundation plinth / root skirts (y = -1.6m..-2.6m) on every grounded prop so ZERO corners
  or trunks ever float on hillsides.
"""

from __future__ import annotations

import math
import random

import bmesh
import bpy
from mathutils import Matrix, Vector

from .cc0_flora import CC0_FLORA_RADII, load_cc0_flora_library
from .mesh import _hex_to_srgb, _link_obj, _make_vertex_color_material, _set_smooth, _srgb_rgb_to_linear_rgba, to_bl

PROP_RADII: dict[str, float] = {
    **CC0_FLORA_RADII,
    "road_signpost": 0.9,
    "pine": 2.6,
    "pine_snow": 2.6,
    "sakura_tree": 3.0,
    "autumn_tree": 3.0,
    "green_tree": 2.8,
    "palm": 2.3,
    "cactus": 1.4,
    "bush": 1.3,
    "windmill": 5.6,
    "windmill_rotor": 0.0,
    "cabin": 5.0,
    "cabin_snow": 5.0,
    "lighthouse": 6.6,
    "torii": 5.2,       # Off-road scenic hillside shrine gate (never straddles road)
    "balloon": 4.6,     # Airborne landmark
    "neon_arch": 5.6,   # Off-road harbor promenade arch (never straddles road)
    "neon_tower": 7.6,
    "neon_spire": 6.4,
    "neon_arcade": 8.4,
    "neon_pyramid": 8.2,
    "neon_cantilever": 7.8,
    "crystal_cluster": 2.1,
    "rock_red": 2.6,
    "rock_grey": 2.4,
    "rock_snow": 2.4,
    "lamp_post": 0.9,
    "neon_lamp": 0.9,
    "neon_bollard": 0.55,
    "grass_tuft": 0.55,
    "wildflower_patch": 0.65,
    "tumbleweed": 0.85,
    "snow_deadwood": 1.45,
    "starfish": 0.55,
    "seashell": 0.48,
    "beach_umbrella": 1.65,
    "mushroom_cluster": 0.65,
    "snow_pole": 0.45,
    "mossy_log": 1.65,
    "pebble_cluster": 0.85,
    "leaf_pile": 0.95,
    "lotus_pad": 0.85,
    "lotus_flower": 0.90,
    "reed_clump": 0.65,
    "river_rock": 1.35,
    "river_dock": 2.60,
    "wooden_rowboat": 1.85,
}


def _color_faces(
    bm: bmesh.types.BMesh,
    faces: list[bmesh.types.BMFace],
    col_lay: object,
    srgb: tuple[float, float, float],
    mat_idx: int = 0,
) -> None:
    lin = _srgb_rgb_to_linear_rgba(*srgb)
    for f in faces:
        f.material_index = mat_idx
        for lp in f.loops:
            lp[col_lay] = lin


def _add_cone(
    bm: bmesh.types.BMesh,
    col_lay: object,
    base_center: tuple[float, float, float],
    r_bot: float,
    r_top: float,
    height: float,
    segs: int,
    srgb: tuple[float, float, float],
    mat_idx: int = 0,
    tilt_x: float = 0.0,
    tilt_z: float = 0.0,
    rot_y: float = 0.0,
) -> None:
    ret = bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segs,
        radius1=r_bot,
        radius2=r_top,
        depth=height,
    )
    verts = ret["verts"]
    mat = Matrix.Translation(Vector((0.0, 0.0, height * 0.5)))
    if abs(rot_y) > 1e-5:
        mat = Matrix.Rotation(rot_y, 4, "Z") @ mat
    if abs(tilt_x) > 1e-5 or abs(tilt_z) > 1e-5:
        rot = Matrix.Rotation(tilt_x, 4, "X") @ Matrix.Rotation(tilt_z, 4, "Y")
        mat = rot @ mat
    mat = Matrix.Translation(to_bl(*base_center)) @ mat
    bmesh.ops.transform(bm, matrix=mat, verts=verts)
    vset = set(verts)
    faces = [f for f in bm.faces if all(v in vset for v in f.verts)]
    _color_faces(bm, faces, col_lay, srgb, mat_idx)


def _add_box(
    bm: bmesh.types.BMesh,
    col_lay: object,
    center: tuple[float, float, float],
    size: tuple[float, float, float],
    srgb: tuple[float, float, float],
    mat_idx: int = 0,
    rot_y: float = 0.0,
    rot_x: float = 0.0,
    rot_z: float = 0.0,
    bevel: float = 0.0,
) -> None:
    ret = bmesh.ops.create_cube(bm, size=1.0)
    verts = ret["verts"]
    s_mat = Matrix.Diagonal((size[0], size[2], size[1], 1.0))
    bmesh.ops.transform(bm, matrix=s_mat, verts=verts)
    vset = set(verts)

    if bevel > 1e-4:
        edges = [e for e in bm.edges if e.verts[0] in vset and e.verts[1] in vset]
        max_b = min(size[0], size[1], size[2]) * 0.24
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
    r_mat = Matrix.Rotation(rot_y, 4, "Z") @ Matrix.Rotation(-rot_x, 4, "X") @ Matrix.Rotation(-rot_z, 4, "Y")
    t_mat = Matrix.Translation(to_bl(*center))
    bmesh.ops.transform(bm, matrix=t_mat @ r_mat, verts=live_verts)
    vset_live = set(live_verts)
    faces = [f for f in bm.faces if f.is_valid and all(v in vset_live for v in f.verts)]
    _color_faces(bm, faces, col_lay, srgb, mat_idx)


def _add_prism_extrude_x(
    bm: bmesh.types.BMesh,
    col_lay: object,
    profile_zy: list[tuple[float, float]],
    x_left: float,
    x_right: float,
    srgb: tuple[float, float, float],
    mat_idx: int = 0,
) -> None:
    """Extrude a 2D (z, y) gable polygon along Three.js X from x_left to x_right (matches X-ridge pitched roofs!)."""
    left_vs = [bm.verts.new(to_bl(x_left, y, z)) for z, y in profile_zy]
    right_vs = [bm.verts.new(to_bl(x_right, y, z)) for z, y in profile_zy]
    faces: list[bmesh.types.BMFace] = []
    n = len(profile_zy)
    try:
        faces.append(bm.faces.new(left_vs))
    except ValueError:
        pass
    try:
        faces.append(bm.faces.new(list(reversed(right_vs))))
    except ValueError:
        pass
    for i in range(n):
        j = (i + 1) % n
        try:
            faces.append(bm.faces.new((left_vs[i], right_vs[i], right_vs[j], left_vs[j])))
        except ValueError:
            pass
    _color_faces(bm, faces, col_lay, srgb, mat_idx)


def _add_sculpted_foliage(
    bm: bmesh.types.BMesh,
    col_lay: object,
    center: tuple[float, float, float],
    scale: tuple[float, float, float],
    srgb: tuple[float, float, float],
    seed: int = 1,
    flatten_bottom: float = 0.42,
    jitter: float = 0.16,
    mat_idx: int = 0,
) -> None:
    """Hand-sculpted faceted storybook foliage crown (flattened shade shelf + organic planar facets, never a balloon)."""
    rng = random.Random(seed)
    ret = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
    verts = ret["verts"]
    for v in verts:
        p = v.co.copy()
        # Deterministic low-frequency sculpted bumps + flattened base shelf
        ang = math.atan2(p.y, p.x)
        lobe = 1.0 + jitter * math.sin(ang * 3.0 + seed) * math.cos(p.z * 2.2) + rng.uniform(-jitter * 0.55, jitter * 0.55)
        p.x *= lobe
        p.y *= lobe
        if p.z < 0.0:
            p.z *= 1.0 - flatten_bottom
        else:
            p.z *= 1.0 + rng.uniform(-jitter * 0.35, jitter * 0.45)
        v.co = Vector((p.x * scale[0], p.y * scale[2], p.z * scale[1]))

    r_mat = Matrix.Rotation(rng.uniform(0.0, math.tau), 4, "Z")
    t_mat = Matrix.Translation(to_bl(*center))
    bmesh.ops.transform(bm, matrix=t_mat @ r_mat, verts=verts)
    vset = set(verts)
    faces = [f for f in bm.faces if all(v in vset for v in f.verts)]
    _color_faces(bm, faces, col_lay, srgb, mat_idx)


def _add_sculpted_rock(
    bm: bmesh.types.BMesh,
    col_lay: object,
    center: tuple[float, float, float],
    scale: tuple[float, float, float],
    srgb: tuple[float, float, float],
    seed: int = 1,
    flat_top: float = 0.72,
    mat_idx: int = 0,
) -> None:
    """Angular stratified low-poly boulder with chiseled cleavage planes (zero round ball look)."""
    rng = random.Random(seed)
    ret = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
    verts = ret["verts"]

    # Define 4 deterministic rock-cleavage fracture planes
    planes: list[tuple[Vector, float]] = []
    for k in range(4):
        az = rng.uniform(0.0, math.tau)
        el = rng.uniform(-0.15, 0.65)
        n = Vector((math.cos(az) * math.cos(el), math.sin(az) * math.cos(el), math.sin(el))).normalized()
        d = rng.uniform(0.68, 0.88)
        planes.append((n, d))

    for v in verts:
        p = v.co.copy()
        p *= rng.uniform(0.86, 1.14)
        for pn, pd in planes:
            proj = p.dot(pn)
            if proj > pd:
                p -= pn * (proj - pd) * 0.82
        if p.z > flat_top:
            p.z = flat_top + (p.z - flat_top) * 0.25
        if p.z < -0.65:
            p.z = -0.65
        v.co = Vector((p.x * scale[0], p.y * scale[2], p.z * scale[1]))

    r_mat = Matrix.Rotation(rng.uniform(0.0, math.tau), 4, "Z")
    t_mat = Matrix.Translation(to_bl(*center))
    bmesh.ops.transform(bm, matrix=t_mat @ r_mat, verts=verts)
    vset = set(verts)
    faces = [f for f in bm.faces if all(v in vset for v in f.verts)]
    _color_faces(bm, faces, col_lay, srgb, mat_idx)


def _add_pine_bough_tier(
    bm: bmesh.types.BMesh,
    col_lay: object,
    base_center: tuple[float, float, float],
    radius: float,
    height: float,
    lobes: int,
    srgb: tuple[float, float, float],
    rot_y: float = 0.0,
    droop: float = 0.34,
    seed: int = 1,
    mat_idx: int = 0,
) -> None:
    """Scalloped, star-notched, gently drooping conifer bough tier (replaces plain tutorial stacked cones!)."""
    rng = random.Random(seed)
    n_ring = lobes * 2
    bx, by, bz = base_center
    apex = bm.verts.new(to_bl(bx, by + height, bz))
    center_bot = bm.verts.new(to_bl(bx, by + droop * 0.35, bz))

    mid_ring: list[bmesh.types.BMVert] = []
    rim_ring: list[bmesh.types.BMVert] = []
    for i in range(n_ring):
        ang = rot_y + (math.tau * i) / n_ring
        is_tip = i % 2 == 0
        jitter_r = rng.uniform(0.93, 1.07)
        r_outer = radius * (1.06 if is_tip else 0.72) * jitter_r
        r_mid = r_outer * 0.56
        y_outer = by + (0.0 if is_tip else droop * 0.65) + rng.uniform(-0.08, 0.08)
        y_mid = by + height * 0.52 + (0.06 if is_tip else -0.05)

        ca, sa = math.cos(ang), math.sin(ang)
        rim_ring.append(bm.verts.new(to_bl(bx + ca * r_outer, y_outer, bz + sa * r_outer)))
        mid_ring.append(bm.verts.new(to_bl(bx + ca * r_mid, y_mid, bz + sa * r_mid)))

    faces: list[bmesh.types.BMFace] = []
    for i in range(n_ring):
        j = (i + 1) % n_ring
        faces.append(bm.faces.new((apex, mid_ring[i], mid_ring[j])))
        faces.append(bm.faces.new((mid_ring[i], rim_ring[i], rim_ring[j], mid_ring[j])))
        faces.append(bm.faces.new((center_bot, rim_ring[j], rim_ring[i])))
    _color_faces(bm, faces, col_lay, srgb, mat_idx)


def _add_tube_path(
    bm: bmesh.types.BMesh,
    col_lay: object,
    points: list[tuple[float, float, float]],
    radii: list[float],
    segs: int,
    srgb: tuple[float, float, float],
    cap_start: bool = True,
    cap_end: bool = True,
    mat_idx: int = 0,
) -> None:
    """Continuous faceted swept polygonal tube along 3D Three.js points (organic curved trunks, cactus arms, goosenecks)."""
    bl_pts = [to_bl(*p) for p in points]
    rings: list[list[bmesh.types.BMVert]] = []
    prev_n = Vector((1.0, 0.0, 0.0))

    for i, p in enumerate(bl_pts):
        if i == 0:
            tan = (bl_pts[1] - bl_pts[0]).normalized()
        elif i == len(bl_pts) - 1:
            tan = (bl_pts[-1] - bl_pts[-2]).normalized()
        else:
            tan = (bl_pts[i + 1] - bl_pts[i - 1]).normalized()

        # Parallel-transport reference frame to avoid twist kinks
        n = prev_n - tan * prev_n.dot(tan)
        if n.length < 1e-4:
            fallback = Vector((0.0, 1.0, 0.0)) if abs(tan.y) < 0.85 else Vector((1.0, 0.0, 0.0))
            n = (fallback - tan * fallback.dot(tan)).normalized()
        else:
            n.normalize()
        b = tan.cross(n).normalized()
        prev_n = n

        rad = radii[i]
        ring: list[bmesh.types.BMVert] = []
        for k in range(segs):
            ang = (math.tau * k) / segs
            offset = (n * math.cos(ang) + b * math.sin(ang)) * rad
            ring.append(bm.verts.new(p + offset))
        rings.append(ring)

    faces: list[bmesh.types.BMFace] = []
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for k in range(segs):
            k2 = (k + 1) % segs
            faces.append(bm.faces.new((r0[k], r0[k2], r1[k2], r1[k])))
    if cap_start and len(rings) > 0:
        faces.append(bm.faces.new(list(reversed(rings[0]))))
    if cap_end and len(rings) > 0:
        faces.append(bm.faces.new(rings[-1]))
    _color_faces(bm, faces, col_lay, srgb, mat_idx)


def _add_palm_frond(
    bm: bmesh.types.BMesh,
    col_lay: object,
    origin: tuple[float, float, float],
    yaw: float,
    length: float,
    max_width: float,
    arch_height: float,
    tip_drop: float,
    srgb: tuple[float, float, float],
    mat_idx: int = 0,
) -> None:
    """True arched, V-folded, tip-tapered volumetric palm frond (replaces flat rectangular boxes!)."""
    ox, oy, oz = origin
    ca, sa = math.cos(yaw), math.sin(yaw)
    # Local forward = (ca, 0, sa), local right = (-sa, 0, ca)
    steps = 5
    # Each cross-section has 4 vertices: top-rib, left-edge, bottom-rib, right-edge (closed diamond profile)
    sections: list[tuple[bmesh.types.BMVert, bmesh.types.BMVert, bmesh.types.BMVert, bmesh.types.BMVert]] = []
    widths = [0.22, 0.82, 1.0, 0.78, 0.42]
    thick = [0.16, 0.14, 0.12, 0.09, 0.06]
    v_fold = [0.06, 0.16, 0.22, 0.18, 0.10]

    for i in range(steps):
        u = i / steps
        dist = u * length
        # Smooth upward arch then graceful tropical droop
        y_off = math.sin(u * math.pi * 0.85) * arch_height - (u * u) * tip_drop
        w = max_width * widths[i]
        th = thick[i]
        vf = v_fold[i]

        cx = ox + ca * dist
        cy = oy + y_off
        cz = oz + sa * dist

        v_top = bm.verts.new(to_bl(cx, cy + th * 0.55, cz))
        v_bot = bm.verts.new(to_bl(cx, cy - th * 0.45, cz))
        v_left = bm.verts.new(to_bl(cx - sa * w, cy - vf, cz + ca * w))
        v_right = bm.verts.new(to_bl(cx + sa * w, cy - vf, cz - ca * w))
        sections.append((v_top, v_left, v_bot, v_right))

    # Pointed frond tip
    tip_y = oy + math.sin(math.pi * 0.85) * arch_height - tip_drop * 1.18
    tip_v = bm.verts.new(to_bl(ox + ca * length, tip_y, oz + sa * length))

    faces: list[bmesh.types.BMFace] = []
    # Cap base
    s0 = sections[0]
    faces.append(bm.faces.new((s0[0], s0[3], s0[2], s0[1])))
    for i in range(steps - 1):
        a = sections[i]
        b = sections[i + 1]
        for k in range(4):
            k2 = (k + 1) % 4
            faces.append(bm.faces.new((a[k], a[k2], b[k2], b[k])))
    last = sections[-1]
    for k in range(4):
        k2 = (k + 1) % 4
        faces.append(bm.faces.new((last[k], last[k2], tip_v)))
    _color_faces(bm, faces, col_lay, srgb, mat_idx)


def _finalize_prop(
    name: str,
    bm: bmesh.types.BMesh,
    col_lay: object,
    mat_std: bpy.types.Material,
    mat_emit: bpy.types.Material,
    smooth: bool = False,
    ground_ao: bool = True,
    ao_height: float = 1.35,
    directional_tint: bool = True,
) -> bpy.types.Object:
    """Recompute clean outward normals + unified painterly directional & ground-AO vertex grading."""
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.normal_update()

    for f in bm.faces:
        if f.material_index != 0:
            continue
        # Unified painterly normal shading: upward sunlit facets slightly warmer, downward overhangs cooler/deeper
        nz = float(f.normal.z)
        if directional_tint:
            if nz >= 0.0:
                warm_r = 1.0 + 0.085 * nz
                warm_g = 1.0 + 0.060 * nz
                warm_b = 1.0 + 0.015 * nz
            else:
                cool = -nz
                warm_r = 1.0 - 0.13 * cool
                warm_g = 1.0 - 0.09 * cool
                warm_b = 1.0 - 0.02 * cool
        else:
            warm_r = warm_g = warm_b = 1.0

        for lp in f.loops:
            z_up = float(lp.vert.co.z)
            c = lp[col_lay]
            ao = 1.0
            if ground_ao and ao_height > 1e-4:
                if z_up < ao_height:
                    u = max(0.0, min(1.0, z_up / ao_height))
                    ao = 0.74 + 0.26 * (u * u * (3.0 - 2.0 * u))
                else:
                    ao = min(1.08, 1.0 + 0.010 * (z_up - ao_height))
            lp[col_lay] = (
                max(0.0, min(1.0, c[0] * ao * warm_r)),
                max(0.0, min(1.0, c[1] * ao * warm_g)),
                max(0.0, min(1.0, c[2] * ao * warm_b)),
                c[3],
            )

    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    _set_smooth(me, smooth)
    me.materials.append(mat_std)
    me.materials.append(mat_emit)
    obj = bpy.data.objects.new(name, me)
    return _link_obj(obj)


def build_prop_library() -> dict[str, bpy.types.Object]:
    """Construct all 21 cohesive storybook faceted low-poly props with deep underground footings."""
    mat_std = _make_vertex_color_material("Mat_Prop_Std", roughness=0.86, metallic=0.0)
    mat_emit = _make_vertex_color_material("Mat_Prop_Emit", roughness=0.35, metallic=0.04, emission_strength=2.1)

    props: dict[str, bpy.types.Object] = {}

    # 1. pine — scalloped multi-bough storybook alpine spruce with rooted trunk (y = -1.8..11.6m)
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    _add_cone(bm, cl, (0, -1.8, 0), 0.78, 0.24, 5.6, 7, _hex_to_srgb(0x6D4D37))
    # Subtle root flares hugging base
    for k in range(3):
        a = k * (math.tau / 3.0) + 0.4
        _add_cone(bm, cl, (math.cos(a) * 0.45, -1.2, math.sin(a) * 0.45), 0.34, 0.14, 1.8, 5, _hex_to_srgb(0x634430), tilt_x=math.sin(a) * 0.24, tilt_z=-math.cos(a) * 0.24)
    for idx, (y0, rad, h, lobes, col, ry, ox, oz) in enumerate(
        (
            (2.1, 2.75, 3.0, 6, _hex_to_srgb(0x366645), 0.10, 0.0, 0.0),
            (3.9, 2.32, 2.8, 6, _hex_to_srgb(0x437A50), 0.58, 0.09, -0.06),
            (5.6, 1.88, 2.6, 5, _hex_to_srgb(0x528D5C), 1.12, -0.07, 0.07),
            (7.2, 1.42, 2.3, 5, _hex_to_srgb(0x629F68), 0.38, 0.05, 0.04),
            (8.7, 0.94, 2.0, 5, _hex_to_srgb(0x74B075), 0.85, -0.03, -0.03),
            (10.0, 0.48, 1.5, 4, _hex_to_srgb(0x88BF82), 0.22, 0.0, 0.0),
        )
    ):
        _add_pine_bough_tier(bm, cl, (ox, y0, oz), rad, h, lobes, col, rot_y=ry, droop=0.34, seed=101 + idx)
    props["pine"] = _finalize_prop("pine", bm, cl, mat_std, mat_emit)

    # 2. pine_snow — snow-laden scalloped alpine spruce with distinct spruce underside & thick snow caps
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    _add_cone(bm, cl, (0, -1.8, 0), 0.78, 0.24, 5.6, 7, _hex_to_srgb(0x5E4A3E))
    for idx, (y0, rad, h, lobes, spruce_c, snow_c, ry, ox, oz) in enumerate(
        (
            (2.1, 2.75, 3.0, 6, _hex_to_srgb(0x365E54), _hex_to_srgb(0xDCEAF6), 0.12, 0.0, 0.0),
            (3.9, 2.32, 2.8, 6, _hex_to_srgb(0x426F63), _hex_to_srgb(0xE6F1FA), 0.62, 0.08, -0.05),
            (5.6, 1.88, 2.6, 5, _hex_to_srgb(0x4D7D70), _hex_to_srgb(0xEEF5FC), 1.08, -0.06, 0.06),
            (7.2, 1.42, 2.3, 5, _hex_to_srgb(0x56887B), _hex_to_srgb(0xF4F9FE), 0.35, 0.04, 0.03),
            (8.7, 0.94, 2.0, 5, _hex_to_srgb(0x629688), _hex_to_srgb(0xF8FBFF), 0.80, -0.02, -0.03),
        )
    ):
        _add_pine_bough_tier(bm, cl, (ox, y0, oz), rad, h, lobes, spruce_c, rot_y=ry, droop=0.36, seed=201 + idx)
        # Sculpted snow blanket resting atop each spruce tier
        _add_pine_bough_tier(bm, cl, (ox, y0 + 0.56, oz), rad * 0.84, h * 0.80, lobes, snow_c, rot_y=ry + 0.14, droop=0.22, seed=241 + idx)
    _add_pine_bough_tier(bm, cl, (0.0, 10.0, 0.0), 0.52, 1.5, 4, _hex_to_srgb(0xF9FCFF), rot_y=0.2, droop=0.18, seed=299)
    props["pine_snow"] = _finalize_prop("pine_snow", bm, cl, mat_std, mat_emit)

    # 3. sakura_tree — gracefully curved forked cherry trunk + layered sculpted blossom clouds
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    trunk_c = _hex_to_srgb(0x6C4A46)
    _add_tube_path(
        bm, cl,
        [(0.0, -1.8, 0.0), (0.0, 0.4, 0.0), (0.14, 2.4, 0.08), (0.06, 4.4, -0.04)],
        [0.72, 0.50, 0.36, 0.22], 7, trunk_c,
    )
    _add_tube_path(bm, cl, [(0.12, 2.8, 0.06), (0.95, 3.85, 0.32), (1.58, 4.65, 0.52)], [0.22, 0.16, 0.10], 5, trunk_c)
    _add_tube_path(bm, cl, [(0.08, 3.1, -0.04), (-0.88, 4.10, -0.30), (-1.48, 4.88, -0.45)], [0.21, 0.15, 0.09], 5, trunk_c)
    _add_tube_path(bm, cl, [(0.06, 3.3, -0.02), (0.28, 4.25, -0.78), (0.55, 5.05, -1.18)], [0.18, 0.13, 0.08], 5, trunk_c)
    for idx, (c, s, col) in enumerate(
        (
            ((0.0, 5.85, 0.0), (2.55, 1.48, 2.45), _hex_to_srgb(0xF8B2C8)),
            ((1.68, 4.95, 0.58), (1.82, 1.18, 1.75), _hex_to_srgb(0xEE92B2)),
            ((-1.58, 5.18, -0.46), (1.92, 1.24, 1.82), _hex_to_srgb(0xFAC6D8)),
            ((0.24, 6.85, -0.22), (1.65, 1.05, 1.58), _hex_to_srgb(0xFFE6F0)),
            ((-0.58, 4.90, 1.28), (1.50, 1.05, 1.44), _hex_to_srgb(0xF29DBB)),
            ((0.66, 5.38, -1.26), (1.56, 1.08, 1.50), _hex_to_srgb(0xFAC2D4)),
        )
    ):
        _add_sculpted_foliage(bm, cl, c, s, col, seed=301 + idx, flatten_bottom=0.45)
    props["sakura_tree"] = _finalize_prop("sakura_tree", bm, cl, mat_std, mat_emit)

    # 4. autumn_tree — organic forked maple/ginkgo with sculpted fiery canopies
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    trunk_a = _hex_to_srgb(0x6B4A36)
    _add_tube_path(
        bm, cl,
        [(0.0, -1.8, 0.0), (0.0, 0.4, 0.0), (-0.10, 2.5, 0.05), (0.04, 4.5, 0.0)],
        [0.70, 0.48, 0.34, 0.22], 7, trunk_a,
    )
    _add_tube_path(bm, cl, [(-0.04, 2.9, 0.04), (0.82, 3.9, 0.36), (1.42, 4.75, 0.56)], [0.20, 0.14, 0.09], 5, trunk_a)
    _add_tube_path(bm, cl, [(-0.06, 3.2, -0.02), (-0.82, 4.15, -0.34), (-1.34, 4.92, -0.50)], [0.19, 0.13, 0.08], 5, trunk_a)
    for idx, (c, s, col) in enumerate(
        (
            ((0.0, 5.82, 0.0), (2.45, 1.55, 2.36), _hex_to_srgb(0xE47430)),
            ((1.50, 4.98, 0.60), (1.74, 1.20, 1.68), _hex_to_srgb(0xF2A83B)),
            ((-1.40, 5.15, -0.52), (1.82, 1.24, 1.74), _hex_to_srgb(0xC94726)),
            ((0.18, 6.92, 0.08), (1.52, 1.04, 1.46), _hex_to_srgb(0xF9C854)),
            ((-0.46, 4.88, 1.18), (1.44, 1.00, 1.38), _hex_to_srgb(0xE48232)),
        )
    ):
        _add_sculpted_foliage(bm, cl, c, s, col, seed=401 + idx, flatten_bottom=0.42)
    props["autumn_tree"] = _finalize_prop("autumn_tree", bm, cl, mat_std, mat_emit)

    # 5. green_tree — lush storybook meadow tree with curved trunk & faceted sun-dappled crown
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    trunk_g = _hex_to_srgb(0x6E5038)
    _add_tube_path(
        bm, cl,
        [(0.0, -1.8, 0.0), (0.0, 0.3, 0.0), (0.08, 2.2, -0.06), (0.02, 4.1, 0.0)],
        [0.68, 0.46, 0.34, 0.22], 7, trunk_g,
    )
    _add_tube_path(bm, cl, [(0.06, 2.6, 0.0), (0.76, 3.55, 0.32), (1.22, 4.30, 0.50)], [0.18, 0.13, 0.08], 5, trunk_g)
    _add_tube_path(bm, cl, [(0.02, 2.8, -0.04), (-0.72, 3.72, -0.28), (-1.16, 4.45, -0.44)], [0.18, 0.12, 0.08], 5, trunk_g)
    for idx, (c, s, col) in enumerate(
        (
            ((0.0, 5.30, 0.0), (2.34, 1.56, 2.28), _hex_to_srgb(0x66A850)),
            ((1.32, 4.62, 0.56), (1.60, 1.18, 1.54), _hex_to_srgb(0x7AB85E)),
            ((-1.22, 4.78, -0.48), (1.64, 1.22, 1.60), _hex_to_srgb(0x529242)),
            ((0.14, 6.42, -0.10), (1.44, 1.02, 1.38), _hex_to_srgb(0x8FCA6E)),
            ((-0.42, 4.55, 1.08), (1.34, 0.98, 1.30), _hex_to_srgb(0x6CA854)),
        )
    ):
        _add_sculpted_foliage(bm, cl, c, s, col, seed=501 + idx, flatten_bottom=0.40)
    props["green_tree"] = _finalize_prop("green_tree", bm, cl, mat_std, mat_emit)

    # 6. palm — continuous curved tropical trunk + 8 true V-folded arched ribbed fronds (ZERO detached segments!)
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    trunk_pts = [
        (0.0, -1.8, 0.0),
        (0.0, 0.0, 0.0),
        (0.24, 1.9, 0.0),
        (0.62, 3.8, 0.0),
        (1.04, 5.8, 0.0),
        (1.36, 7.8, 0.0),
        (1.48, 9.55, 0.0),
    ]
    trunk_rads = [0.54, 0.44, 0.39, 0.34, 0.30, 0.25, 0.21]
    _add_tube_path(bm, cl, trunk_pts, trunk_rads, 7, _hex_to_srgb(0x96704E))
    # Subtle coconut-bark collar rings along the continuous curved spine
    for i in range(1, len(trunk_pts) - 1):
        px, py, pz = trunk_pts[i]
        rr = trunk_rads[i] * 1.16
        _add_cone(bm, cl, (px, py - 0.14, pz), rr, rr * 0.88, 0.28, 7, _hex_to_srgb(0x7E5B3E))
    top_x, top_y, top_z = 1.48, 9.52, 0.0
    # Crown heart + 3 faceted coconuts tucked beneath fronds
    _add_sculpted_rock(bm, cl, (top_x, top_y - 0.10, top_z), (0.38, 0.34, 0.38), _hex_to_srgb(0x735035), seed=600)
    for k in range(3):
        a = k * (math.tau / 3.0) + 0.35
        _add_sculpted_rock(
            bm, cl,
            (top_x + 0.36 * math.cos(a), top_y - 0.36, top_z + 0.36 * math.sin(a)),
            (0.26, 0.28, 0.26), _hex_to_srgb(0x644126), seed=601 + k,
        )
    # 8 arched, V-folded, tapered tropical fronds (lower ring + upper sun crown)
    for k in range(8):
        ang = (math.tau * k) / 8.0 + 0.22
        is_upper = k % 2 == 1
        col = _hex_to_srgb(0x62AE52) if is_upper else _hex_to_srgb(0x4E9646)
        _add_palm_frond(
            bm, cl,
            origin=(top_x, top_y + (0.18 if is_upper else 0.02), top_z),
            yaw=ang,
            length=4.15 if is_upper else 4.55,
            max_width=0.62 if is_upper else 0.68,
            arch_height=1.28 if is_upper else 0.92,
            tip_drop=1.55 if is_upper else 2.15,
            srgb=col,
        )
    props["palm"] = _finalize_prop("palm", bm, cl, mat_std, mat_emit)

    # 7. cactus — ribbed desert saguaro with smooth organically elbowed arms (ZERO box bridges!)
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    c_main = _hex_to_srgb(0x5C9656)
    c_arm = _hex_to_srgb(0x51894D)
    _add_tube_path(
        bm, cl,
        [(0.0, -1.6, 0.0), (0.0, 0.2, 0.0), (0.0, 2.2, 0.0), (0.0, 4.25, 0.0), (0.0, 4.60, 0.0)],
        [0.54, 0.46, 0.42, 0.38, 0.14], 8, c_main,
    )
    # Right curved elbow arm
    _add_tube_path(
        bm, cl,
        [(0.22, 1.95, 0.0), (0.78, 2.02, 0.0), (1.06, 2.38, 0.0), (1.08, 3.62, 0.0), (1.06, 3.88, 0.0)],
        [0.29, 0.27, 0.26, 0.24, 0.10], 7, c_arm,
    )
    # Left curved elbow arm
    _add_tube_path(
        bm, cl,
        [(-0.22, 2.48, 0.05), (-0.72, 2.55, 0.05), (-0.98, 2.88, 0.05), (-0.98, 3.82, 0.05), (-0.96, 4.05, 0.05)],
        [0.27, 0.25, 0.24, 0.22, 0.09], 7, c_arm,
    )
    # Subtle warm cactus blossom bud on crown
    _add_sculpted_foliage(bm, cl, (0.05, 4.66, 0.0), (0.20, 0.16, 0.20), _hex_to_srgb(0xF6BE54), seed=707, flatten_bottom=0.2)
    props["cactus"] = _finalize_prop("cactus", bm, cl, mat_std, mat_emit)

    # 8. bush — sculpted faceted meadow shrub with blossom accents & deep root base
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    _add_cone(bm, cl, (0.0, -1.4, 0.0), 1.02, 0.88, 1.75, 7, _hex_to_srgb(0x467B3E))
    _add_sculpted_foliage(bm, cl, (0.0, 0.72, 0.0), (1.16, 0.78, 1.10), _hex_to_srgb(0x5EA04C), seed=801)
    _add_sculpted_foliage(bm, cl, (0.78, 0.52, 0.34), (0.80, 0.58, 0.76), _hex_to_srgb(0x72B25A), seed=802)
    _add_sculpted_foliage(bm, cl, (-0.72, 0.54, -0.26), (0.82, 0.60, 0.78), _hex_to_srgb(0x508E44), seed=803)
    _add_sculpted_foliage(bm, cl, (0.16, 1.24, 0.26), (0.24, 0.18, 0.24), _hex_to_srgb(0xF8DA6E), seed=804, flatten_bottom=0.2)
    _add_sculpted_foliage(bm, cl, (-0.36, 1.06, -0.18), (0.20, 0.16, 0.20), _hex_to_srgb(0xF5A8B8), seed=805, flatten_bottom=0.2)
    props["bush"] = _finalize_prop("bush", bm, cl, mat_std, mat_emit, ao_height=0.65)

    # 9. windmill — cream stone storybook windmill with collar trim, beveled sails & finial
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    _add_cone(bm, cl, (0, -2.2, 0), 4.3, 3.65, 3.6, 8, _hex_to_srgb(0x9C9282))
    _add_cone(bm, cl, (0, 1.3, 0), 3.38, 2.12, 10.0, 8, _hex_to_srgb(0xF3EBDA))
    # Timber balcony collar + stone molding band
    _add_cone(bm, cl, (0, 1.22, 0), 3.72, 3.65, 0.36, 8, _hex_to_srgb(0x887E70))
    _add_cone(bm, cl, (0, 11.0, 0), 2.52, 2.66, 0.42, 8, _hex_to_srgb(0x785238))
    _add_cone(bm, cl, (0, 11.35, 0), 2.70, 0.22, 3.55, 8, _hex_to_srgb(0xCA5B40))
    _add_cone(bm, cl, (0, 14.8, 0), 0.14, 0.04, 0.9, 6, _hex_to_srgb(0x5E4434))
    # Beveled timber doorway + stone step + proud recessed warm window (clear of tapered wall)
    _add_box(bm, cl, (0, 1.5, 2.95), (1.42, 2.48, 0.62), _hex_to_srgb(0x6C462E), bevel=0.06)
    _add_box(bm, cl, (0, 1.45, 3.16), (1.06, 2.15, 0.36), _hex_to_srgb(0x8A5C3C), bevel=0.04)
    _add_box(bm, cl, (0, 6.2, 2.74), (1.22, 1.42, 0.34), _hex_to_srgb(0x6E4830), bevel=0.04)
    _add_box(bm, cl, (0, 6.2, 2.90), (0.94, 1.14, 0.12), _hex_to_srgb(0xFFE08C), mat_idx=1)
    # Rotor cap pin on tower front (+Z = 2.2..2.65); rotating 4-sail rotor is exported separately as `windmill_rotor`!
    _add_cone(bm, cl, (0, 10.6, 2.15), 0.46, 0.38, 0.55, 8, _hex_to_srgb(0x6A442C), tilt_x=math.pi * 0.5)
    props["windmill"] = _finalize_prop("windmill", bm, cl, mat_std, mat_emit, ao_height=1.8)

    # 9b. windmill_rotor — centered at (0, 0, 0) so runtime local Z rotation spins cleanly around hub (0, 10.6, 2.65)!
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    _add_cone(bm, cl, (0, 0.0, -0.25), 0.52, 0.40, 0.68, 8, _hex_to_srgb(0x6A442C), tilt_x=math.pi * 0.5)
    for k in range(4):
        ang = k * (math.pi * 0.5) + 0.35
        ca, sa = math.cos(ang), math.sin(ang)
        cx, cy = ca * 3.85, sa * 3.85
        _add_box(bm, cl, (cx, cy, 0.16), (7.5, 0.26, 0.24), _hex_to_srgb(0x764D32), rot_z=ang, bevel=0.04)
        _add_box(
            bm, cl,
            (ca * 4.35 - sa * 0.48, sa * 4.35 + ca * 0.48, 0.22),
            (5.5, 1.12, 0.12), _hex_to_srgb(0xF8F0DC), rot_z=ang, bevel=0.03,
        )
    props["windmill_rotor"] = _finalize_prop("windmill_rotor", bm, cl, mat_std, mat_emit, ao_height=0.0)

    # 10. cabin — cozy storybook cottage with true A-frame gable walls, beveled beams, ridge cap & warm windows
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    _add_box(bm, cl, (0, -0.75, 0), (5.9, 2.9, 5.1), _hex_to_srgb(0x827D75), bevel=0.08)
    _add_box(bm, cl, (0, 1.85, 0), (5.2, 2.8, 4.4), _hex_to_srgb(0xB88252), bevel=0.06)
    # Fill both triangular side gables cleanly under the X-ridge pitched roof (zero gaps!)
    _add_prism_extrude_x(bm, cl, [(-2.20, 3.22), (2.20, 3.22), (0.0, 4.92)], -2.58, 2.58, _hex_to_srgb(0xC69262))
    # Corner timber trim posts
    for sx in (-2.55, 2.55):
        for sz in (-2.15, 2.15):
            _add_box(bm, cl, (sx, 1.88, sz), (0.26, 2.86, 0.26), _hex_to_srgb(0x6E482E), bevel=0.03)
    # Downward-sloping overhanging pitched A-frame roof slopes + ridge beam
    _add_box(bm, cl, (0, 4.02, 1.42), (6.45, 0.32, 3.55), _hex_to_srgb(0x944B36), rot_x=-0.56, bevel=0.05)
    _add_box(bm, cl, (0, 4.02, -1.42), (6.45, 0.32, 3.55), _hex_to_srgb(0x944B36), rot_x=0.56, bevel=0.05)
    _add_box(bm, cl, (0, 4.98, 0), (6.52, 0.28, 0.34), _hex_to_srgb(0x743A2A), bevel=0.04)
    # Stone chimney + cap
    _add_box(bm, cl, (1.62, 4.55, -0.82), (0.78, 2.35, 0.78), _hex_to_srgb(0x88807A), bevel=0.06)
    _add_box(bm, cl, (1.62, 5.78, -0.82), (0.98, 0.22, 0.98), _hex_to_srgb(0x6E6762), bevel=0.04)
    # Framed doorway + stone step + warm glowing windows
    _add_box(bm, cl, (-0.82, 0.72, 2.48), (1.35, 0.24, 0.56), _hex_to_srgb(0x88827A), bevel=0.04)
    _add_box(bm, cl, (-0.82, 1.48, 2.22), (1.16, 2.12, 0.16), _hex_to_srgb(0x5E3C24), bevel=0.03)
    _add_box(bm, cl, (-0.82, 1.42, 2.26), (0.92, 1.92, 0.14), _hex_to_srgb(0x784C2E), bevel=0.03)
    _add_box(bm, cl, (1.12, 2.05, 2.22), (1.42, 1.22, 0.12), _hex_to_srgb(0x664026), bevel=0.03)
    _add_box(bm, cl, (1.12, 2.05, 2.26), (1.14, 0.94, 0.12), _hex_to_srgb(0xFFE088), mat_idx=1)
    _add_box(bm, cl, (2.62, 2.05, 0.0), (0.12, 1.20, 1.40), _hex_to_srgb(0x664026), bevel=0.03)
    _add_box(bm, cl, (2.66, 2.05, 0.0), (0.12, 0.94, 1.14), _hex_to_srgb(0xFFE088), mat_idx=1)
    props["cabin"] = _finalize_prop("cabin", bm, cl, mat_std, mat_emit, ao_height=1.3)

    # 11. cabin_snow — alpine snow cottage with closed A-frame gables & sculpted snow blanket eaves
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    _add_box(bm, cl, (0, -0.75, 0), (5.9, 2.9, 5.1), _hex_to_srgb(0x768292), bevel=0.08)
    _add_box(bm, cl, (0, 1.85, 0), (5.2, 2.8, 4.4), _hex_to_srgb(0x9A785C), bevel=0.06)
    _add_prism_extrude_x(bm, cl, [(-2.20, 3.22), (2.20, 3.22), (0.0, 4.92)], -2.58, 2.58, _hex_to_srgb(0xA8866A))
    for sx in (-2.55, 2.55):
        for sz in (-2.15, 2.15):
            _add_box(bm, cl, (sx, 1.88, sz), (0.26, 2.86, 0.26), _hex_to_srgb(0x5E4432), bevel=0.03)
    # Dark timber eave underside + thick beveled downward-sloping snow roof blanket
    _add_box(bm, cl, (0, 3.92, 1.42), (6.35, 0.22, 3.50), _hex_to_srgb(0x664A38), rot_x=-0.56, bevel=0.04)
    _add_box(bm, cl, (0, 3.92, -1.42), (6.35, 0.22, 3.50), _hex_to_srgb(0x664A38), rot_x=0.56, bevel=0.04)
    _add_box(bm, cl, (0, 4.18, 1.40), (6.60, 0.44, 3.68), _hex_to_srgb(0xF1F6FC), rot_x=-0.56, bevel=0.10)
    _add_box(bm, cl, (0, 4.18, -1.40), (6.60, 0.44, 3.68), _hex_to_srgb(0xF1F6FC), rot_x=0.56, bevel=0.10)
    _add_box(bm, cl, (0, 5.16, 0), (6.62, 0.34, 0.46), _hex_to_srgb(0xF8FBFF), bevel=0.09)
    _add_box(bm, cl, (1.62, 4.65, -0.82), (0.78, 2.35, 0.78), _hex_to_srgb(0x8892A2), bevel=0.06)
    _add_box(bm, cl, (1.62, 5.86, -0.82), (0.98, 0.26, 0.98), _hex_to_srgb(0xF0F5FB), bevel=0.06)
    _add_box(bm, cl, (-0.82, 1.48, 2.22), (1.16, 2.12, 0.16), _hex_to_srgb(0x523A2A), bevel=0.03)
    _add_box(bm, cl, (-0.82, 1.42, 2.26), (0.92, 1.92, 0.14), _hex_to_srgb(0x6A4C38), bevel=0.03)
    _add_box(bm, cl, (1.12, 2.05, 2.22), (1.42, 1.22, 0.12), _hex_to_srgb(0x5A3F2E), bevel=0.03)
    _add_box(bm, cl, (1.12, 2.05, 2.26), (1.14, 0.94, 0.12), _hex_to_srgb(0xFFE28C), mat_idx=1)
    props["cabin_snow"] = _finalize_prop("cabin_snow", bm, cl, mat_std, mat_emit, ao_height=1.3)

    # 12. lighthouse — painted coastal tower with gallery railing, lantern mullions & finial spire
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    cream = _hex_to_srgb(0xF6F0E4)
    coral = _hex_to_srgb(0xDA5240)
    iron = _hex_to_srgb(0x3B4458)
    _add_cone(bm, cl, (0, -2.6, 0), 5.0, 4.05, 2.8, 10, _hex_to_srgb(0x6E7482))
    for y0, r1, r2, h, col in (
        (0.0, 4.0, 3.42, 4.2, cream),
        (4.2, 3.42, 3.00, 4.0, coral),
        (8.2, 3.00, 2.60, 4.0, cream),
        (12.2, 2.60, 2.22, 4.0, coral),
        (16.2, 2.22, 1.94, 3.2, cream),
    ):
        _add_cone(bm, cl, (0, y0, 0), r1, r2, h, 10, col)
    # Projecting gallery balcony + railing ring & 8 stanchions
    _add_cone(bm, cl, (0, 19.25, 0), 2.72, 2.78, 0.56, 10, iron)
    for k in range(8):
        a = (math.tau * k) / 8.0
        _add_cone(bm, cl, (math.cos(a) * 2.52, 19.75, math.sin(a) * 2.52), 0.08, 0.08, 1.05, 5, iron)
    _add_cone(bm, cl, (0, 19.82, 0), 1.66, 1.66, 2.45, 10, _hex_to_srgb(0xFFF0B4), mat_idx=1)
    # Lantern cage mullions
    for k in range(5):
        a = (math.tau * k) / 5.0
        _add_cone(bm, cl, (math.cos(a) * 1.72, 19.80, math.sin(a) * 1.72), 0.09, 0.09, 2.52, 5, iron)
    _add_cone(bm, cl, (0, 22.25, 0), 2.18, 0.22, 2.35, 10, coral)
    _add_cone(bm, cl, (0, 24.55, 0), 0.16, 0.04, 1.25, 6, iron)
    props["lighthouse"] = _finalize_prop("lighthouse", bm, cl, mat_std, mat_emit, ao_height=2.2)

    # 13. torii — graceful vermilion road-spanning shrine gate with curved upturned kasagi eaves!
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    verm = _hex_to_srgb(0xDA4733)
    dark = _hex_to_srgb(0x2D2F3A)
    gold = _hex_to_srgb(0xE8BD5C)
    for sx in (-7.4, 7.4):
        _add_cone(bm, cl, (sx, -2.0, 0), 0.94, 0.72, 3.1, 8, dark)
        _add_cone(bm, cl, (sx, 1.0, 0), 0.60, 0.49, 10.6, 8, verm)
        # Capital collar ring
        _add_cone(bm, cl, (sx, 10.95, 0), 0.62, 0.62, 0.42, 8, dark)
    # Lower nuki tie-beam + wedges
    _add_box(bm, cl, (0, 9.52, 0), (17.2, 0.62, 0.58), verm, bevel=0.06)
    # Center kasagi main beam + upturned left/right eaves wings!
    _add_box(bm, cl, (0, 11.42, 0), (13.6, 0.80, 1.00), verm, bevel=0.06)
    _add_box(bm, cl, (0, 11.92, 0), (13.8, 0.32, 1.18), dark, bevel=0.05)
    for side in (-1.0, 1.0):
        _add_box(bm, cl, (side * 8.35, 11.68, 0), (3.8, 0.72, 0.96), verm, rot_z=side * 0.16, bevel=0.06)
        _add_box(bm, cl, (side * 8.55, 12.18, 0), (4.1, 0.30, 1.14), dark, rot_z=side * 0.16, bevel=0.05)
    # Central framed name plaque
    _add_box(bm, cl, (0, 10.48, 0), (1.18, 1.42, 0.42), dark, bevel=0.05)
    _add_box(bm, cl, (0, 10.48, 0), (0.82, 1.04, 0.46), gold, bevel=0.02)
    props["torii"] = _finalize_prop("torii", bm, cl, mat_std, mat_emit, ao_height=1.2)

    # 14. balloon — faceted 12-gore teardrop hot-air balloon with alternating vertical panels (zero chunky stripes!)
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    # Wicker basket with upper rim
    _add_box(bm, cl, (0, 0.80, 0), (1.85, 1.55, 1.85), _hex_to_srgb(0xB47F4C), bevel=0.10)
    _add_box(bm, cl, (0, 1.58, 0), (2.02, 0.22, 2.02), _hex_to_srgb(0x8C5E36), bevel=0.04)
    for sx in (-0.76, 0.76):
        for sz in (-0.76, 0.76):
            _add_cone(bm, cl, (sx, 1.62, sz), 0.05, 0.05, 2.15, 4, _hex_to_srgb(0xD8CAAE))
    # Teardrop faceted 12-gore envelope
    gore_colors = (
        _hex_to_srgb(0xEE665A),
        _hex_to_srgb(0xFAF1DC),
        _hex_to_srgb(0x52B8D4),
        _hex_to_srgb(0xF8CC58),
    )
    profile = [
        (3.55, 1.15),
        (4.85, 2.55),
        (6.55, 3.95),
        (8.55, 4.45),
        (10.55, 4.05),
        (12.25, 2.85),
        (13.45, 1.20),
    ]
    n_gores = 12
    env_rings: list[list[bmesh.types.BMVert]] = []
    for y_lvl, rad in profile:
        ring = []
        for k in range(n_gores):
            a = (math.tau * k) / n_gores
            ring.append(bm.verts.new(to_bl(math.cos(a) * rad, y_lvl, math.sin(a) * rad)))
        env_rings.append(ring)
    top_v = bm.verts.new(to_bl(0.0, 13.85, 0.0))
    bot_v = bm.verts.new(to_bl(0.0, 3.55, 0.0))
    for i in range(len(env_rings) - 1):
        r0, r1 = env_rings[i], env_rings[i + 1]
        for k in range(n_gores):
            k2 = (k + 1) % n_gores
            f = bm.faces.new((r0[k], r0[k2], r1[k2], r1[k]))
            _color_faces(bm, [f], cl, gore_colors[k % len(gore_colors)], 0)
    for k in range(n_gores):
        k2 = (k + 1) % n_gores
        ft = bm.faces.new((env_rings[-1][k], env_rings[-1][k2], top_v))
        _color_faces(bm, [ft], cl, gore_colors[k % len(gore_colors)], 0)
        fb = bm.faces.new((bot_v, env_rings[0][k2], env_rings[0][k]))
        _color_faces(bm, [fb], cl, _hex_to_srgb(0x6E4E3B), 0)
    props["balloon"] = _finalize_prop("balloon", bm, cl, mat_std, mat_emit, ground_ao=False)

    # 15. neon_arch — vibrant multi-color cyberpunk harbor gantry (cyan/magenta/violet/mint/amber/coral tubes & holo-signs)
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    frame_c = _hex_to_srgb(0x16192B)
    trim_c = _hex_to_srgb(0x282E4A)
    cyan_c = _hex_to_srgb(0x00F0FF)
    mag_c = _hex_to_srgb(0xFF2E97)
    violet_c = _hex_to_srgb(0xA45CFF)
    mint_c = _hex_to_srgb(0x2EFFA8)
    amber_c = _hex_to_srgb(0xFFB830)
    coral_c = _hex_to_srgb(0xFF4D5E)
    for sx in (-7.8, 7.8):
        sgn = 1.0 if sx > 0 else -1.0
        _add_box(bm, cl, (sx, 4.4, 0), (1.18, 12.8, 1.48), frame_c, bevel=0.14)
        _add_box(bm, cl, (sx, 0.65, 0), (1.68, 1.9, 1.88), trim_c, bevel=0.12)
        # Multi-color inner neon laser tubes (cyan/violet left, magenta/mint right)
        _add_box(bm, cl, (sx - sgn * 0.64, 5.4, 0.36), (0.14, 9.6, 0.16), cyan_c if sx < 0 else mag_c, mat_idx=1)
        _add_box(bm, cl, (sx - sgn * 0.64, 5.4, -0.36), (0.14, 9.6, 0.16), violet_c if sx < 0 else mint_c, mat_idx=1)
        # Side cantilevered holographic vertical signs in contrasting cyber colors
        _add_box(bm, cl, (sx - sgn * 1.18, 7.5, 0), (0.12, 3.2, 1.04), trim_c, bevel=0.04)
        _add_box(bm, cl, (sx - sgn * 1.28, 8.2, 0), (0.08, 1.25, 0.78), coral_c if sx > 0 else amber_c, mat_idx=1)
        _add_box(bm, cl, (sx - sgn * 1.28, 6.6, 0), (0.08, 1.25, 0.78), mint_c if sx > 0 else violet_c, mat_idx=1)
    # Main sleek double-beam gantry crossbar + multi-color cyberpunk neon strips
    _add_box(bm, cl, (0, 10.65, 0), (17.6, 1.05, 1.42), frame_c, bevel=0.12)
    _add_box(bm, cl, (0, 11.45, 0), (14.2, 0.52, 0.86), trim_c, bevel=0.08)
    _add_box(bm, cl, (-3.6, 10.05, 0.56), (7.2, 0.18, 0.16), cyan_c, mat_idx=1)
    _add_box(bm, cl, (3.6, 10.05, 0.56), (7.2, 0.18, 0.16), mint_c, mat_idx=1)
    _add_box(bm, cl, (-3.6, 10.05, -0.56), (7.2, 0.18, 0.16), violet_c, mat_idx=1)
    _add_box(bm, cl, (3.6, 10.05, -0.56), (7.2, 0.18, 0.16), mag_c, mat_idx=1)
    _add_box(bm, cl, (0, 11.18, 0.62), (13.0, 0.18, 0.16), mag_c, mat_idx=1)
    _add_box(bm, cl, (0, 11.18, -0.62), (13.0, 0.18, 0.16), cyan_c, mat_idx=1)
    # Multi-color glowing holographic cyber-sign crest trio
    _add_box(bm, cl, (-3.8, 11.88, 0), (2.2, 0.68, 0.22), violet_c, mat_idx=1)
    _add_box(bm, cl, (0.0, 11.96, 0), (3.8, 0.82, 0.24), amber_c, mat_idx=1)
    _add_box(bm, cl, (3.8, 11.88, 0), (2.2, 0.68, 0.22), mint_c, mat_idx=1)
    props["neon_arch"] = _finalize_prop("neon_arch", bm, cl, mat_std, mat_emit, ao_height=1.2)

    # 16. neon_tower — sleek dark obsidian cyberpunk megastructure with vibrant 6-color neon accents & holo-billboards
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    obs_dark = _hex_to_srgb(0x131626)
    obs_mid = _hex_to_srgb(0x1E233A)
    obs_top = _hex_to_srgb(0x2B314E)
    _add_box(bm, cl, (0, 9.2, 0), (10.2, 23.6, 9.2), obs_dark, bevel=0.22)
    _add_box(bm, cl, (0, 24.4, 0), (7.2, 11.2, 6.8), obs_mid, bevel=0.18)
    _add_box(bm, cl, (0, 30.8, 0), (4.0, 2.4, 3.8), obs_top, bevel=0.12)
    _add_cone(bm, cl, (0, 32.0, 0), 0.28, 0.06, 6.8, 6, _hex_to_srgb(0x4C5878))
    # Rooftop coral-red aviation beacon
    _add_box(bm, cl, (0, 38.6, 0), (0.52, 0.52, 0.52), coral_c, mat_idx=1)
    # Sleek vertical glowing neon corner edge-rails in 4 distinct cyber hues (cyan, magenta, violet, mint)
    corner_colors = (
        (-5.08, -4.58, cyan_c),
        (5.08, -4.58, mag_c),
        (5.08, 4.58, mint_c),
        (-5.08, 4.58, violet_c),
    )
    for cx_s, cz_s, rail_c in corner_colors:
        _add_box(bm, cl, (cx_s, 10.8, cz_s), (0.20, 19.6, 0.20), rail_c, mat_idx=1)
    upper_colors = (
        (-3.58, -3.38, violet_c),
        (3.58, -3.38, amber_c),
        (3.58, 3.38, cyan_c),
        (-3.58, 3.38, mag_c),
    )
    for cx_s, cz_s, rail_c in upper_colors:
        _add_box(bm, cl, (cx_s, 24.6, cz_s), (0.16, 10.2, 0.16), rail_c, mat_idx=1)
    # Thin horizontal rooftop crown accent trims + rich luminous window grids & street-level shopfronts
    _add_box(bm, cl, (0, 20.8, 0), (10.42, 0.24, 9.42), mag_c, mat_idx=1)
    _add_box(bm, cl, (0, 29.8, 0), (7.42, 0.22, 7.02), mint_c, mat_idx=1)
    warm_win = _hex_to_srgb(0xFFD678)
    ice_win = _hex_to_srgb(0x88F0FF)
    pink_win = _hex_to_srgb(0xFF72C6)
    # Street-level luminous shopfront window bands (makes ground-level city feel alive!)
    _add_box(bm, cl, (0.0, 2.3, 4.66), (8.2, 1.55, 0.10), warm_win, mat_idx=1)
    _add_box(bm, cl, (0.0, 2.3, -4.66), (8.2, 1.55, 0.10), ice_win, mat_idx=1)
    _add_box(bm, cl, (5.16, 2.3, 0.0), (0.10, 1.55, 7.2), pink_win, mat_idx=1)
    _add_box(bm, cl, (-5.16, 2.3, 0.0), (0.10, 1.55, 7.2), warm_win, mat_idx=1)
    # Multi-floor apartment/office lit window bands + dotted window rows on all 4 facades
    for row_i, (wy, wc) in enumerate(((5.6, cyan_c), (8.4, warm_win), (11.2, amber_c), (14.0, violet_c), (16.8, mint_c), (19.0, warm_win))):
        _add_box(bm, cl, (0.0, wy, 4.66), (6.4, 0.44, 0.09), wc, mat_idx=1)
        _add_box(bm, cl, (0.0, wy, -4.66), (6.4, 0.44, 0.09), wc, mat_idx=1)
        _add_box(bm, cl, (5.16, wy, 0.0), (0.09, 0.44, 5.6), wc, mat_idx=1)
        _add_box(bm, cl, (-5.16, wy, 0.0), (0.09, 0.44, 5.6), wc, mat_idx=1)
        for wx_s in (-3.2, -1.6, 1.6, 3.2):
            if (row_i + int(wx_s > 0)) % 2 == 0:
                _add_box(bm, cl, (wx_s, wy + 1.15, 4.66), (0.95, 0.62, 0.09), warm_win if row_i % 2 == 0 else ice_win, mat_idx=1)
                _add_box(bm, cl, (wx_s, wy + 1.15, -4.66), (0.95, 0.62, 0.09), ice_win if row_i % 2 == 0 else pink_win, mat_idx=1)
    for wy_u, wc_u in ((22.8, warm_win), (25.6, ice_win), (28.0, amber_c)):
        _add_box(bm, cl, (0.0, wy_u, 3.46), (4.8, 0.42, 0.09), wc_u, mat_idx=1)
        _add_box(bm, cl, (0.0, wy_u, -3.46), (4.8, 0.42, 0.09), wc_u, mat_idx=1)
        _add_box(bm, cl, (3.66, wy_u, 0.0), (0.09, 0.42, 4.4), wc_u, mat_idx=1)
        _add_box(bm, cl, (-3.66, wy_u, 0.0), (0.09, 0.42, 4.4), wc_u, mat_idx=1)
    # Multi-color cantilevered vertical holographic cyber-billboards on all 4 faces
    _add_box(bm, cl, (5.55, 13.8, 1.5), (0.22, 8.8, 2.2), obs_top, bevel=0.06)
    _add_box(bm, cl, (5.72, 16.0, 1.5), (0.10, 3.8, 1.7), mag_c, mat_idx=1)
    _add_box(bm, cl, (5.72, 11.6, 1.5), (0.10, 3.8, 1.7), amber_c, mat_idx=1)
    _add_box(bm, cl, (-5.55, 11.2, -1.6), (0.22, 7.8, 2.0), obs_top, bevel=0.06)
    _add_box(bm, cl, (-5.72, 13.2, -1.6), (0.10, 3.4, 1.5), cyan_c, mat_idx=1)
    _add_box(bm, cl, (-5.72, 9.2, -1.6), (0.10, 3.4, 1.5), mint_c, mat_idx=1)
    _add_box(bm, cl, (0.0, 24.4, 3.62), (3.6, 4.2, 0.14), violet_c, mat_idx=1)
    _add_box(bm, cl, (0.0, 24.4, -3.62), (3.6, 4.2, 0.14), coral_c, mat_idx=1)
    props["neon_tower"] = _finalize_prop("neon_tower", bm, cl, mat_std, mat_emit, ao_height=2.5)

    # 16b. neon_spire — fantastical hexagonal sci-fi needle tower with 3 glowing floating halo rings & cyber spire
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    _add_cone(bm, cl, (0, -2.2, 0), 5.8, 4.6, 5.2, 6, obs_dark)
    _add_cone(bm, cl, (0, 3.0, 0), 4.4, 2.9, 17.5, 6, obs_mid)
    _add_cone(bm, cl, (0, 20.5, 0), 2.7, 1.1, 13.5, 6, obs_top)
    _add_cone(bm, cl, (0, 34.0, 0), 0.42, 0.05, 8.5, 6, cyan_c, mat_idx=1)
    # 6 luminous vertical energy ribs climbing the hexagonal needle
    for k in range(6):
        ang = (math.tau * k) / 6.0
        rib_col = (cyan_c, mag_c, violet_c, mint_c, amber_c, coral_c)[k]
        rx, rz = math.cos(ang) * 3.65, math.sin(ang) * 3.65
        _add_box(bm, cl, (rx, 11.5, rz), (0.22, 16.5, 0.22), rib_col, rot_y=ang, mat_idx=1)
    # 3 sculpted glowing floating halo rings around upper spire
    for hy, hr, hcol in ((15.5, 5.1, cyan_c), (22.5, 4.2, mag_c), (28.5, 3.1, mint_c)):
        for k in range(12):
            a0 = (math.tau * k) / 12.0
            a1 = (math.tau * (k + 1)) / 12.0
            mx = (math.cos(a0) + math.cos(a1)) * 0.5 * hr
            mz = (math.sin(a0) + math.sin(a1)) * 0.5 * hr
            seg_len = 2.0 * hr * math.sin(math.pi / 12.0) * 1.04
            _add_box(bm, cl, (mx, hy, mz), (seg_len, 0.34, 0.34), hcol, rot_y=-(a0 + a1) * 0.5 + math.pi * 0.5, mat_idx=1)
    props["neon_spire"] = _finalize_prop("neon_spire", bm, cl, mat_std, mat_emit, ao_height=2.2)

    # 16c. neon_arcade — wide cyber-plaza block with overhanging sky-deck & huge multi-color holo billboards
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    _add_box(bm, cl, (0, 6.2, 0), (12.4, 16.4, 9.6), obs_dark, bevel=0.22)
    # Overhanging upper cantilevered cyber-arcade deck
    _add_box(bm, cl, (1.4, 17.6, 0), (14.2, 6.8, 10.6), obs_mid, bevel=0.20)
    _add_box(bm, cl, (-2.8, 22.8, 0), (6.4, 4.2, 6.2), obs_top, bevel=0.14)
    # Glowing storefront neon bands, warm arcade window rows & upper deck rim strips
    _add_box(bm, cl, (0, 2.4, 4.88), (10.6, 1.5, 0.14), warm_win, mat_idx=1)
    _add_box(bm, cl, (0, 2.4, -4.88), (10.6, 1.5, 0.14), ice_win, mat_idx=1)
    _add_box(bm, cl, (0, 4.6, 4.88), (11.2, 0.56, 0.14), mint_c, mat_idx=1)
    _add_box(bm, cl, (0, 4.6, -4.88), (11.2, 0.56, 0.14), cyan_c, mat_idx=1)
    for aw_y, aw_c in ((7.6, warm_win), (10.6, pink_win), (17.2, warm_win)):
        _add_box(bm, cl, (0, aw_y, 4.88), (9.2, 0.58, 0.12), aw_c, mat_idx=1)
        _add_box(bm, cl, (0, aw_y, -4.88), (9.2, 0.58, 0.12), aw_c, mat_idx=1)
    _add_box(bm, cl, (1.4, 14.3, 0), (14.48, 0.32, 10.88), mag_c, mat_idx=1)
    _add_box(bm, cl, (1.4, 20.9, 0), (14.48, 0.32, 10.88), cyan_c, mat_idx=1)
    # Giant rooftop vibrant holographic billboard frames (amber + hot pink + electric violet + cyan)
    _add_box(bm, cl, (4.4, 24.4, 4.2), (6.6, 5.4, 0.34), obs_top, bevel=0.08)
    _add_box(bm, cl, (4.4, 24.4, 4.44), (5.8, 4.6, 0.12), amber_c, mat_idx=1)
    _add_box(bm, cl, (4.4, 24.4, 3.96), (5.8, 4.6, 0.12), mag_c, mat_idx=1)
    _add_box(bm, cl, (-2.8, 27.6, 0), (5.2, 4.6, 0.34), obs_top, bevel=0.08)
    _add_box(bm, cl, (-2.8, 27.6, 0.24), (4.5, 3.8, 0.12), cyan_c, mat_idx=1)
    _add_box(bm, cl, (-2.8, 27.6, -0.24), (4.5, 3.8, 0.12), violet_c, mat_idx=1)
    # Vertical side neon signboards
    for sy, sc in ((7.8, coral_c), (10.6, cyan_c), (17.6, mint_c)):
        _add_box(bm, cl, (6.32, sy, 2.2), (0.14, 2.0, 4.2), sc, mat_idx=1)
        _add_box(bm, cl, (-6.32, sy, -2.2), (0.14, 2.0, 4.2), sc, mat_idx=1)
    props["neon_arcade"] = _finalize_prop("neon_arcade", bm, cl, mat_std, mat_emit, ao_height=2.2)

    # 16d. neon_pyramid — fantastical 4-tier neo-cyber stepped ziggurat topped by glowing crystal prism
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    tiers = (
        (3.2, 12.2, 9.6, 11.6, obs_dark, violet_c),
        (11.0, 9.4, 6.4, 9.0, obs_mid, cyan_c),
        (17.2, 6.8, 6.0, 6.6, obs_dark, mag_c),
        (22.6, 4.2, 4.8, 4.2, obs_top, amber_c),
    )
    for cy, sx, sy, sz, body_c, rim_c in tiers:
        _add_box(bm, cl, (0, cy, 0), (sx, sy, sz), body_c, bevel=0.18)
        _add_box(bm, cl, (0, cy + sy * 0.5 - 0.12, 0), (sx + 0.24, 0.32, sz + 0.24), rim_c, mat_idx=1)
        _add_box(bm, cl, (0, cy, sz * 0.5 + 0.06), (sx * 0.68, 0.55, 0.10), warm_win, mat_idx=1)
        _add_box(bm, cl, (0, cy, -sz * 0.5 - 0.06), (sx * 0.68, 0.55, 0.10), ice_win, mat_idx=1)
        _add_box(bm, cl, (sx * 0.5 + 0.06, cy, 0), (0.10, 0.55, sz * 0.68), warm_win, mat_idx=1)
        _add_box(bm, cl, (-sx * 0.5 - 0.06, cy, 0), (0.10, 0.55, sz * 0.68), ice_win, mat_idx=1)
    # Glowing vertical light conduits up all 4 stepped faces
    for side in (-1.0, 1.0):
        _add_box(bm, cl, (side * 5.0, 8.2, 0), (0.28, 12.0, 1.1), mint_c, mat_idx=1)
        _add_box(bm, cl, (0, 8.2, side * 4.8), (1.1, 12.0, 0.28), cyan_c, mat_idx=1)
    # Floating luminous diamond crystal prism crowning the ziggurat
    _add_cone(bm, cl, (0, 26.8, 0), 0.12, 1.75, 2.4, 4, mint_c, mat_idx=1)
    _add_cone(bm, cl, (0, 29.2, 0), 1.75, 0.08, 2.8, 4, cyan_c, mat_idx=1)
    props["neon_pyramid"] = _finalize_prop("neon_pyramid", bm, cl, mat_std, mat_emit, ao_height=2.2)

    # 16e. neon_cantilever — asymmetric cyberpunk skyscraper with twin overhanging sky-pods & roof beacon
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    # Slim tall core spine
    _add_box(bm, cl, (0, 15.0, 0), (6.6, 34.0, 6.6), obs_dark, bevel=0.20)
    # Twin offset cantilevered sky-pods jutting dramatically outward
    _add_box(bm, cl, (4.6, 12.4, 0.8), (6.8, 7.2, 7.4), obs_mid, bevel=0.18)
    _add_box(bm, cl, (-4.4, 22.8, -0.6), (6.8, 7.6, 7.2), obs_top, bevel=0.18)
    # Glowing under-pod neon light strips, lit office window bands & wrap trims
    _add_box(bm, cl, (0, 2.6, 3.38), (4.8, 1.35, 0.12), warm_win, mat_idx=1)
    _add_box(bm, cl, (0, 2.6, -3.38), (4.8, 1.35, 0.12), ice_win, mat_idx=1)
    for wy_c in (6.4, 12.4, 18.2, 22.8, 28.4):
        _add_box(bm, cl, (0, wy_c, 3.38), (4.6, 0.44, 0.10), warm_win if int(wy_c) % 2 == 0 else ice_win, mat_idx=1)
        _add_box(bm, cl, (0, wy_c, -3.38), (4.6, 0.44, 0.10), ice_win if int(wy_c) % 2 == 0 else pink_win, mat_idx=1)
    _add_box(bm, cl, (4.6, 8.8, 0.8), (7.0, 0.30, 7.6), coral_c, mat_idx=1)
    _add_box(bm, cl, (4.6, 16.0, 0.8), (7.0, 0.28, 7.6), cyan_c, mat_idx=1)
    _add_box(bm, cl, (-4.4, 19.0, -0.6), (7.0, 0.30, 7.4), mint_c, mat_idx=1)
    _add_box(bm, cl, (-4.4, 26.6, -0.6), (7.0, 0.28, 7.4), mag_c, mat_idx=1)
    # Glowing vertical spine ribbons + rooftop glowing ring antenna
    _add_box(bm, cl, (0, 17.5, 3.38), (0.36, 28.0, 0.14), violet_c, mat_idx=1)
    _add_box(bm, cl, (0, 17.5, -3.38), (0.36, 28.0, 0.14), amber_c, mat_idx=1)
    _add_box(bm, cl, (8.1, 12.4, 0.8), (0.14, 5.2, 4.4), mag_c, mat_idx=1)
    _add_box(bm, cl, (-7.9, 22.8, -0.6), (0.14, 5.4, 4.2), cyan_c, mat_idx=1)
    _add_cone(bm, cl, (1.4, 32.0, 0), 0.20, 0.05, 7.2, 6, _hex_to_srgb(0x4E5B7C))
    _add_box(bm, cl, (1.4, 39.0, 0), (0.58, 0.58, 0.58), mint_c, mat_idx=1)
    props["neon_cantilever"] = _finalize_prop("neon_cantilever", bm, cl, mat_std, mat_emit, ao_height=2.4)

    # 17. crystal_cluster — vibrant multi-color hexagonal jewel quartz prisms on dark obsidian base
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    _add_sculpted_rock(bm, cl, (0.0, -0.35, 0.0), (1.55, 1.35, 1.48), _hex_to_srgb(0x2C2846), seed=1700, flat_top=0.4)
    for base, rad, h, tx, tz, col in (
        ((0.0, -0.3, 0.0), 0.72, 4.8, 0.05, 0.04, _hex_to_srgb(0xA86BFF)),    # Amethyst
        ((0.88, -0.3, 0.34), 0.54, 3.7, 0.28, -0.34, _hex_to_srgb(0x3CE8FF)), # Electric Cyan
        ((-0.78, -0.3, 0.44), 0.50, 3.3, 0.34, 0.36, _hex_to_srgb(0xFF5EB8)), # Rose Quartz
        ((0.18, -0.3, -0.82), 0.48, 3.0, -0.34, -0.10, _hex_to_srgb(0x34F0A8)), # Emerald Mint
        ((-0.56, -0.3, -0.62), 0.38, 2.4, -0.26, 0.30, _hex_to_srgb(0xFFD15C)), # Citrine Gold
    ):
        # Hexagonal prism shaft + crisp pyramidal apex
        shaft_h = h * 0.76
        _add_cone(bm, cl, base, rad, rad * 0.88, shaft_h, 6, col, mat_idx=1, tilt_x=tx, tilt_z=tz)
        # Approximate tilted tip origin
        tip_dir = Matrix.Rotation(tx, 4, "X") @ Matrix.Rotation(tz, 4, "Y") @ Vector((0.0, 0.0, shaft_h))
        tip_three = (base[0] + tip_dir.x, base[1] + tip_dir.z, base[2] - tip_dir.y)
        _add_cone(bm, cl, tip_three, rad * 0.88, 0.02, h * 0.32, 6, col, mat_idx=1, tilt_x=tx, tilt_z=tz)
    props["crystal_cluster"] = _finalize_prop("crystal_cluster", bm, cl, mat_std, mat_emit, ground_ao=False)

    # 18. rock_red — chiseled angular terracotta sandstone formation with deep rock skirt
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    _add_cone(bm, cl, (0.0, -1.7, 0.0), 2.38, 1.98, 2.4, 7, _hex_to_srgb(0xA65630))
    _add_sculpted_rock(bm, cl, (0.0, 1.20, 0.0), (2.45, 1.55, 2.05), _hex_to_srgb(0xCE7546), seed=1801, flat_top=0.68)
    _add_sculpted_rock(bm, cl, (1.15, 0.76, 0.68), (1.42, 1.02, 1.24), _hex_to_srgb(0xB8623A), seed=1802, flat_top=0.62)
    _add_sculpted_rock(bm, cl, (-0.98, 0.62, -0.56), (1.18, 0.88, 1.08), _hex_to_srgb(0xD88654), seed=1803, flat_top=0.72)
    props["rock_red"] = _finalize_prop("rock_red", bm, cl, mat_std, mat_emit, ao_height=1.1)

    # 19. rock_grey — chiseled angular mossy granite boulder cluster with deep underground skirt
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    _add_cone(bm, cl, (0.0, -1.7, 0.0), 2.18, 1.88, 2.4, 7, _hex_to_srgb(0x6C6C62))
    _add_sculpted_rock(bm, cl, (0.0, 1.18, 0.0), (2.25, 1.48, 1.92), _hex_to_srgb(0x8E8B80), seed=1901, flat_top=0.66)
    _add_sculpted_rock(bm, cl, (-1.02, 0.70, 0.60), (1.35, 0.94, 1.20), _hex_to_srgb(0x7A796F), seed=1902, flat_top=0.70)
    _add_sculpted_rock(bm, cl, (0.86, 0.56, -0.54), (1.08, 0.78, 0.98), _hex_to_srgb(0x7B916A), seed=1903, flat_top=0.64)
    props["rock_grey"] = _finalize_prop("rock_grey", bm, cl, mat_std, mat_emit, ao_height=1.0)

    # 20. rock_snow — chiseled alpine granite boulder with sculpted snow cap
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    _add_cone(bm, cl, (0.0, -1.7, 0.0), 2.18, 1.88, 2.3, 7, _hex_to_srgb(0x707C8C))
    _add_sculpted_rock(bm, cl, (0.0, 1.05, 0.0), (2.25, 1.34, 1.94), _hex_to_srgb(0x8692A2), seed=2001, flat_top=0.68)
    _add_sculpted_rock(bm, cl, (0.0, 1.76, 0.0), (1.84, 0.64, 1.62), _hex_to_srgb(0xEFF4FB), seed=2002, flat_top=0.55)
    props["rock_snow"] = _finalize_prop("rock_snow", bm, cl, mat_std, mat_emit, ao_height=0.9)

    # 21. lamp_post — vintage harbor lamp post with curved gooseneck arm & hex lantern hood
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    iron_l = _hex_to_srgb(0x363A46)
    _add_cone(bm, cl, (0, -1.7, 0), 0.38, 0.28, 2.3, 6, iron_l)
    _add_cone(bm, cl, (0, 0.55, 0), 0.24, 0.11, 4.4, 6, iron_l)
    # Graceful curved gooseneck bracket
    _add_tube_path(
        bm, cl,
        [(0.0, 4.82, 0.0), (0.18, 5.28, 0.0), (0.62, 5.42, 0.0), (0.94, 5.14, 0.0)],
        [0.10, 0.08, 0.07, 0.07], 6, iron_l,
    )
    # Hex lantern cap + warm amber-gold glowing glass lantern core (NEVER stark white!)
    _add_cone(bm, cl, (0.94, 4.98, 0.0), 0.44, 0.08, 0.34, 6, iron_l)
    _add_cone(bm, cl, (0.94, 4.54, 0.0), 0.22, 0.32, 0.46, 6, _hex_to_srgb(0xFFA834), mat_idx=1)
    _add_cone(bm, cl, (0.94, 4.42, 0.0), 0.08, 0.22, 0.14, 6, iron_l)
    props["lamp_post"] = _finalize_prop("lamp_post", bm, cl, mat_std, mat_emit, ao_height=0.8)

    # 21b. neon_lamp — sleek modern urban harbor streetlamp with glowing dual LED arms & mast light strip
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    steel_d = _hex_to_srgb(0x1D2238)
    steel_m = _hex_to_srgb(0x323A58)
    led_warm = _hex_to_srgb(0xFFE08C)
    led_cyan = _hex_to_srgb(0x4EF4FF)
    led_pink = _hex_to_srgb(0xFF5EC4)
    # Plinth + tall tapered urban pole
    _add_box(bm, cl, (0.0, -0.35, 0.0), (0.52, 1.30, 0.52), steel_d, bevel=0.05)
    _add_cone(bm, cl, (0.0, 0.25, 0.0), 0.18, 0.11, 5.45, 6, steel_m)
    # Vertical glowing neon accent strip up the roadside face of the mast + collar ring
    _add_box(bm, cl, (0.14, 2.85, 0.0), (0.08, 3.80, 0.10), led_cyan, mat_idx=1)
    _add_box(bm, cl, (0.0, 1.15, 0.0), (0.34, 0.14, 0.34), led_pink, mat_idx=1)
    # Sleek cantilevered road-facing dual LED luminaire bar
    _add_box(bm, cl, (0.72, 5.72, 0.0), (1.56, 0.14, 0.28), steel_d, bevel=0.03)
    _add_box(bm, cl, (0.94, 5.62, 0.0), (1.16, 0.10, 0.26), led_warm, mat_idx=1)
    # Secondary hanging vertical cyber street banner lantern
    _add_box(bm, cl, (0.52, 4.45, 0.0), (0.68, 0.08, 0.08), steel_m)
    _add_box(bm, cl, (0.66, 3.82, 0.0), (0.36, 1.05, 0.10), led_pink, mat_idx=1)
    props["neon_lamp"] = _finalize_prop("neon_lamp", bm, cl, mat_std, mat_emit, ao_height=0.6)

    # 21c. neon_bollard — glowing urban harbor light bollard / curb beacon post
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    _add_box(bm, cl, (0.0, -0.25, 0.0), (0.42, 0.90, 0.42), steel_d, bevel=0.04)
    _add_cone(bm, cl, (0.0, 0.18, 0.0), 0.20, 0.16, 0.96, 6, steel_m)
    _add_cone(bm, cl, (0.0, 1.14, 0.0), 0.18, 0.15, 0.56, 6, led_cyan, mat_idx=1)
    _add_cone(bm, cl, (0.0, 1.70, 0.0), 0.20, 0.05, 0.14, 6, steel_d)
    _add_box(bm, cl, (0.0, 0.72, 0.0), (0.36, 0.10, 0.36), led_warm, mat_idx=1)
    props["neon_bollard"] = _finalize_prop("neon_bollard", bm, cl, mat_std, mat_emit, ao_height=0.45)

    # 22. grass_tuft — sunlit painterly multi-blade roadside meadow grass cluster
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    grass_cols = (_hex_to_srgb(0x6FA84F), _hex_to_srgb(0x88BE5E), _hex_to_srgb(0x5A9244))
    for k_b, (bx, bz, bh, tx, tz) in enumerate((
        (0.0, 0.0, 0.95, 0.08, 0.06),
        (0.26, 0.14, 0.78, 0.26, -0.34),
        (-0.24, 0.18, 0.82, 0.30, 0.28),
        (0.14, -0.26, 0.74, -0.34, -0.18),
        (-0.28, -0.18, 0.70, -0.24, 0.36),
        (0.42, -0.06, 0.58, -0.12, -0.45),
        (-0.38, 0.02, 0.62, 0.10, 0.44),
    )):
        _add_cone(bm, cl, (bx, -0.18, bz), 0.14, 0.02, bh + 0.18, 4, grass_cols[k_b % len(grass_cols)], tilt_x=tx, tilt_z=tz)
    props["grass_tuft"] = _finalize_prop("grass_tuft", bm, cl, mat_std, mat_emit, ao_height=0.45)

    # 23. wildflower_patch — meadow grass base dotted with bright sunlit blossoms
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    stem_c = _hex_to_srgb(0x669E4B)
    petal_cols = (
        _hex_to_srgb(0xFFF3B0),
        _hex_to_srgb(0xFF8FB8),
        _hex_to_srgb(0x98C6FF),
        _hex_to_srgb(0xFFD06A),
        _hex_to_srgb(0xF8F4FF),
    )
    for k_f, (fx, fz, fh, tx, tz) in enumerate((
        (0.0, 0.0, 0.88, 0.06, 0.08),
        (0.38, 0.22, 0.74, 0.18, -0.22),
        (-0.34, 0.26, 0.78, 0.22, 0.18),
        (0.24, -0.34, 0.68, -0.20, -0.16),
        (-0.36, -0.24, 0.72, -0.18, 0.24),
    )):
        _add_cone(bm, cl, (fx, -0.18, fz), 0.11, 0.025, fh + 0.18, 4, stem_c, tilt_x=tx, tilt_z=tz)
        _add_sculpted_rock(bm, cl, (fx + tz * 0.22, fh * 0.92, fz + tx * 0.22), (0.20, 0.11, 0.20), petal_cols[k_f % len(petal_cols)], seed=2300 + k_f)
    props["wildflower_patch"] = _finalize_prop("wildflower_patch", bm, cl, mat_std, mat_emit, ao_height=0.4)

    # 24. tumbleweed — airy tangled sun-dried desert bramble ball (风滚草)
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    tw_cols = (_hex_to_srgb(0xBA935D), _hex_to_srgb(0x9E7848), _hex_to_srgb(0xCEAA74))
    _add_sculpted_rock(bm, cl, (0.0, 0.62, 0.0), (0.58, 0.52, 0.56), tw_cols[1], seed=2400)
    for k_t in range(10):
        ang = k_t * (math.tau / 10.0)
        elev = -0.35 + 0.70 * ((k_t % 3) / 2.0)
        ca, sa = math.cos(ang), math.sin(ang)
        p0 = (ca * 0.18, 0.62 + elev * 0.18, sa * 0.18)
        p1 = (ca * 0.68, 0.62 + elev * 0.56 + 0.16, sa * 0.68)
        p2 = (ca * 0.88 - sa * 0.32, 0.62 + elev * 0.42 - 0.14, sa * 0.88 + ca * 0.32)
        _add_tube_path(bm, cl, [p0, p1, p2], [0.065, 0.048, 0.022], 4, tw_cols[k_t % len(tw_cols)])
    props["tumbleweed"] = _finalize_prop("tumbleweed", bm, cl, mat_std, mat_emit, ao_height=0.55)

    # 25. snow_deadwood — weathered alpine fallen log & gnarled bare branches dusted with snow (雪的枯木)
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    bark_c = _hex_to_srgb(0x6B5A4E)
    bark_dark = _hex_to_srgb(0x4E423A)
    snow_cap = _hex_to_srgb(0xEFF5FC)
    # Main fallen gnarled trunk rooted slightly underground so it never floats on snowy slopes
    _add_tube_path(
        bm, cl,
        [(-1.55, -0.05, -0.18), (-0.55, 0.24, 0.06), (0.62, 0.34, -0.08), (1.68, 0.16, 0.14)],
        [0.34, 0.29, 0.23, 0.14], 6, bark_c,
    )
    # Gnarled upward frost-bitten deadwood branches
    _add_tube_path(
        bm, cl,
        [(-0.32, 0.28, 0.04), (-0.52, 0.96, 0.28), (-0.82, 1.54, 0.44)],
        [0.14, 0.09, 0.035], 5, bark_dark,
    )
    _add_tube_path(
        bm, cl,
        [(0.48, 0.34, -0.06), (0.78, 0.88, -0.34), (1.16, 1.24, -0.52)],
        [0.12, 0.08, 0.032], 5, bark_dark,
    )
    # Soft white snow pillows resting atop the fallen trunk & fork
    _add_sculpted_rock(bm, cl, (-0.50, 0.48, 0.05), (0.72, 0.18, 0.26), snow_cap, seed=2501, flat_top=0.45)
    _add_sculpted_rock(bm, cl, (0.58, 0.54, -0.06), (0.66, 0.16, 0.22), snow_cap, seed=2502, flat_top=0.45)
    props["snow_deadwood"] = _finalize_prop("snow_deadwood", bm, cl, mat_std, mat_emit, ao_height=0.55)

    # 26. starfish — plump 5-armed coral-orange coastal starfish resting on sandy beaches (海星)
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    sf_body = _hex_to_srgb(0xF06A46)
    sf_tip = _hex_to_srgb(0xF6945E)
    sf_dot = _hex_to_srgb(0xFCE4C4)
    _add_sculpted_rock(bm, cl, (0.0, 0.09, 0.0), (0.28, 0.14, 0.28), sf_body, seed=2600, flat_top=0.5)
    for k_arm in range(5):
        ang = k_arm * (math.tau / 5.0)
        ca, sa = math.cos(ang), math.sin(ang)
        _add_tube_path(
            bm, cl,
            [(ca * 0.10, 0.08, sa * 0.10), (ca * 0.42, 0.07, sa * 0.42), (ca * 0.72, 0.03, sa * 0.72)],
            [0.15, 0.10, 0.035], 5, sf_tip if k_arm % 2 else sf_body,
        )
        _add_sculpted_rock(bm, cl, (ca * 0.28, 0.15, sa * 0.28), (0.048, 0.032, 0.048), sf_dot, seed=2610 + k_arm)
    props["starfish"] = _finalize_prop("starfish", bm, cl, mat_std, mat_emit, ao_height=0.22)

    # 27. seashell — pearlescent scalloped coastal shell & spiral conch (贝壳)
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    sh_cream = _hex_to_srgb(0xF7EAD6)
    sh_blush = _hex_to_srgb(0xF2B298)
    sh_ridge = _hex_to_srgb(0xE89D82)
    # Fan of 5 fluted scallop shell ribs + rounded spiral umbo
    for k_r, deg in enumerate((-38.0, -19.0, 0.0, 19.0, 38.0)):
        rad = math.radians(deg)
        ca, sa = math.cos(rad), math.sin(rad)
        _add_tube_path(
            bm, cl,
            [(0.0, 0.08, -0.22), (sa * 0.24, 0.17 - abs(deg) * 0.001, -0.02 + ca * 0.20), (sa * 0.42, 0.06, -0.02 + ca * 0.42)],
            [0.085, 0.105, 0.055], 5, sh_blush if k_r % 2 else sh_cream,
        )
    _add_sculpted_rock(bm, cl, (0.0, 0.12, -0.22), (0.14, 0.12, 0.14), sh_ridge, seed=2701)
    props["seashell"] = _finalize_prop("seashell", bm, cl, mat_std, mat_emit, ao_height=0.24)

    # 28. beach_umbrella — jaunty tilted coral-and-cream coastal parasol (沙滩遮阳伞)
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    umb_pole = _hex_to_srgb(0xA67B52)
    umb_red = _hex_to_srgb(0xE45848)
    umb_cream = _hex_to_srgb(0xFAF2E2)
    umb_gold = _hex_to_srgb(0xF0C258)
    _add_cone(bm, cl, (0.0, -1.2, 0.0), 0.11, 0.09, 3.85, 6, umb_pole, tilt_x=0.14, tilt_z=0.06)
    # 8 alternating wedge slices forming a crisp low-poly parasol dome centered at top of tilted pole
    top_c = (0.14, 2.58, 0.34)
    n_sl = 8
    r_dom = 1.85
    for ks in range(n_sl):
        a0 = ks * (math.tau / n_sl)
        a1 = (ks + 1) * (math.tau / n_sl)
        p_apex = Vector(to_bl(top_c[0], top_c[1] + 0.46, top_c[2]))
        p_m0 = Vector(to_bl(top_c[0] + math.cos(a0) * r_dom * 0.56, top_c[1] + 0.22, top_c[2] + math.sin(a0) * r_dom * 0.56))
        p_m1 = Vector(to_bl(top_c[0] + math.cos(a1) * r_dom * 0.56, top_c[1] + 0.22, top_c[2] + math.sin(a1) * r_dom * 0.56))
        p_e0 = Vector(to_bl(top_c[0] + math.cos(a0) * r_dom, top_c[1] - 0.26, top_c[2] + math.sin(a0) * r_dom))
        p_e1 = Vector(to_bl(top_c[0] + math.cos(a1) * r_dom, top_c[1] - 0.26, top_c[2] + math.sin(a1) * r_dom))
        va = bm.verts.new(p_apex)
        vm0 = bm.verts.new(p_m0)
        vm1 = bm.verts.new(p_m1)
        ve0 = bm.verts.new(p_e0)
        ve1 = bm.verts.new(p_e1)
        col_s = umb_red if ks % 2 == 0 else umb_cream
        for verts_f in ((va, vm1, vm0), (vm0, vm1, ve1, ve0), (va, vm0, vm1), (vm0, ve0, ve1, vm1)):
            try:
                f = bm.faces.new(verts_f)
                _color_faces(bm, [f], cl, col_s)
            except ValueError:
                pass
    _add_cone(bm, cl, (top_c[0], top_c[1] + 0.44, top_c[2]), 0.09, 0.02, 0.22, 6, umb_gold)
    props["beach_umbrella"] = _finalize_prop("beach_umbrella", bm, cl, mat_std, mat_emit, ao_height=0.8)

    # 29. mushroom_cluster — storybook trio of woodland mushrooms (森林蘑菇丛)
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    m_stem = _hex_to_srgb(0xF2E5CE)
    m_red = _hex_to_srgb(0xD9483B)
    m_honey = _hex_to_srgb(0xE6A245)
    m_spot = _hex_to_srgb(0xFAF4E6)
    for idx_m, (mx, mz, mh, cap_r, cap_col, tx, tz) in enumerate((
        (0.0, 0.0, 0.72, 0.42, m_red, 0.06, -0.04),
        (0.42, 0.22, 0.48, 0.28, m_honey, -0.14, -0.18),
        (-0.36, 0.26, 0.42, 0.24, m_red, 0.16, 0.14),
    )):
        _add_cone(bm, cl, (mx, -0.18, mz), cap_r * 0.34, cap_r * 0.22, mh + 0.18, 6, m_stem, tilt_x=tx, tilt_z=tz)
        _add_cone(bm, cl, (mx, mh * 0.88, mz), cap_r, cap_r * 0.24, cap_r * 0.62, 7, cap_col, tilt_x=tx, tilt_z=tz)
        if idx_m != 1:
            for ks in range(3):
                ang = ks * (math.tau / 3.0) + idx_m * 0.8
                _add_sculpted_rock(
                    bm, cl,
                    (mx + math.cos(ang) * cap_r * 0.48, mh * 0.88 + cap_r * 0.34, mz + math.sin(ang) * cap_r * 0.48),
                    (cap_r * 0.14, cap_r * 0.08, cap_r * 0.14), m_spot, seed=2900 + idx_m * 10 + ks,
                )
    props["mushroom_cluster"] = _finalize_prop("mushroom_cluster", bm, cl, mat_std, mat_emit, ao_height=0.45)

    # 30. snow_pole — alpine red-and-white striped roadside snow depth marker pole (雪地示宽标杆)
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    sp_red = _hex_to_srgb(0xDF3A32)
    sp_white = _hex_to_srgb(0xF4F7FC)
    sp_base = _hex_to_srgb(0x464E5E)
    _add_cone(bm, cl, (0.0, -1.2, 0.0), 0.12, 0.085, 1.35, 6, sp_base)
    for seg_i in range(6):
        y0 = 0.12 + seg_i * 0.36
        _add_cone(bm, cl, (0.0, y0, 0.0), 0.078, 0.074, 0.37, 6, sp_red if seg_i % 2 == 0 else sp_white)
    _add_cone(bm, cl, (0.0, 2.28, 0.0), 0.084, 0.02, 0.14, 6, sp_red, mat_idx=1)
    props["snow_pole"] = _finalize_prop("snow_pole", bm, cl, mat_std, mat_emit, ao_height=0.5)

    # 31. road_signpost — handcrafted timber trail signpost with dual directional arrows (placed >= 28m before forks)
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    sign_wood = _hex_to_srgb(0x6E4C32)
    sign_post = _hex_to_srgb(0x5B3E28)
    sign_board = _hex_to_srgb(0xE8D8B8)
    sign_accent = _hex_to_srgb(0xC6462F)
    _add_box(bm, cl, (0.0, 0.85, 0.0), (0.24, 3.3, 0.24), sign_post)
    _add_box(bm, cl, (0.0, 2.55, 0.0), (0.34, 0.16, 0.34), sign_wood)
    # Main sign plaque facing oncoming rider along +Z (in Three.js local space; aligned via tangent frame!)
    _add_box(bm, cl, (0.0, 2.02, 0.14), (1.72, 0.56, 0.12), sign_wood)
    _add_box(bm, cl, (0.0, 2.02, 0.21), (1.52, 0.40, 0.04), sign_board)
    # Terracotta accent stripe + directional chevron bars
    _add_box(bm, cl, (-0.42, 2.02, 0.24), (0.48, 0.12, 0.03), sign_accent)
    _add_box(bm, cl, (0.36, 2.02, 0.24), (0.48, 0.12, 0.03), sign_accent)
    # Secondary lower directional blade
    _add_box(bm, cl, (0.24, 1.38, 0.14), (1.28, 0.34, 0.10), sign_wood)
    _add_box(bm, cl, (0.24, 1.38, 0.20), (1.10, 0.22, 0.03), sign_board)
    props["road_signpost"] = _finalize_prop("road_signpost", bm, cl, mat_std, mat_emit, ao_height=0.9)

    # 32. mossy_log — weathered woodland fallen timber log with emerald moss cushions (路侧青苔倒木)
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    bark_col = _hex_to_srgb(0x6A4B34)
    heart_col = _hex_to_srgb(0xB89166)
    moss_col = _hex_to_srgb(0x5EA84C)
    moss_hi = _hex_to_srgb(0x7AC45C)
    _add_box(bm, cl, (0.0, 0.24, 0.0), (2.75, 0.54, 0.56), bark_col, rot_z=0.05, bevel=0.14)
    _add_box(bm, cl, (1.36, 0.31, 0.0), (0.08, 0.42, 0.44), heart_col, rot_z=0.05, bevel=0.06)
    _add_box(bm, cl, (-1.36, 0.18, 0.0), (0.08, 0.42, 0.44), heart_col, rot_z=0.05, bevel=0.06)
    _add_box(bm, cl, (-0.35, 0.52, 0.16), (0.68, 0.16, 0.18), bark_col, rot_y=0.45, rot_z=0.35, bevel=0.04)
    for mx, mz, mr, mc in ((-0.52, 0.02, 0.36, moss_col), (0.34, -0.04, 0.42, moss_hi), (0.86, 0.06, 0.28, moss_col)):
        _add_sculpted_foliage(bm, cl, (mx, 0.52, mz), (mr * 1.35, 0.18, mr * 0.85), mc, seed=3200 + int((mx + 2) * 10), flatten_bottom=0.45)
    props["mossy_log"] = _finalize_prop("mossy_log", bm, cl, mat_std, mat_emit, ao_height=0.38)

    # 33. pebble_cluster — scattered roadside twigs & chiseled river stones (枯枝碎石)
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    p_stone_a = _hex_to_srgb(0x8E959E)
    p_stone_b = _hex_to_srgb(0x767E88)
    p_twig = _hex_to_srgb(0x6E4E36)
    for idx_p, (px, pz, rx_s, ry_s, rz_s, col_p) in enumerate((
        (-0.28, 0.12, 0.34, 0.22, 0.28, p_stone_a),
        (0.24, -0.14, 0.26, 0.18, 0.22, p_stone_b),
        (0.06, 0.28, 0.18, 0.13, 0.16, p_stone_a),
    )):
        _add_sculpted_rock(bm, cl, (px, ry_s * 0.55, pz), (rx_s, ry_s, rz_s), col_p, seed=3300 + idx_p)
    _add_box(bm, cl, (-0.05, 0.10, -0.18), (1.18, 0.08, 0.09), p_twig, rot_y=0.38, rot_z=0.08, bevel=0.02)
    _add_box(bm, cl, (0.26, 0.15, -0.06), (0.46, 0.06, 0.06), p_twig, rot_y=-0.52, rot_z=0.22, bevel=0.015)
    props["pebble_cluster"] = _finalize_prop("pebble_cluster", bm, cl, mat_std, mat_emit, ao_height=0.22)

    # 34. leaf_pile — layered warm autumn amber/crimson/gold fallen leaf drift (落叶堆)
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    lf_amber = _hex_to_srgb(0xE89238)
    lf_red = _hex_to_srgb(0xD85636)
    lf_gold = _hex_to_srgb(0xF2BE4E)
    for idx_l, (lx, ly, lz, sx_l, sy_l, sz_l, lcol) in enumerate((
        (0.0, 0.12, 0.0, 0.86, 0.20, 0.76, lf_amber),
        (-0.26, 0.15, 0.18, 0.52, 0.16, 0.48, lf_red),
        (0.28, 0.14, -0.16, 0.48, 0.15, 0.44, lf_gold),
        (0.06, 0.22, 0.04, 0.42, 0.14, 0.38, lf_gold),
    )):
        _add_sculpted_foliage(bm, cl, (lx, ly, lz), (sx_l, sy_l, sz_l), lcol, seed=3400 + idx_l, flatten_bottom=0.6)
    props["leaf_pile"] = _finalize_prop("leaf_pile", bm, cl, mat_std, mat_emit, ao_height=0.22)

    # 35. lotus_pad — crisp low-poly floating lily pad with classic V-notch & subtle curled rim (~18 tris)
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    pad_center = _hex_to_srgb(0x4EA858)
    pad_edge = _hex_to_srgb(0x368A46)
    pad_v = [bm.verts.new(to_bl(0.0, 0.02, 0.0))]
    n_pad = 11
    for pk in range(n_pad + 1):
        # Leave a crisp 26-degree V-notch opening on one side
        ang = math.radians(13.0) + (pk / n_pad) * math.radians(334.0)
        rad = 0.72 + 0.06 * math.sin(ang * 3.0)
        rim_y = 0.055 if (pk % 2 == 0) else 0.035
        pad_v.append(bm.verts.new(to_bl(math.cos(ang) * rad, rim_y, math.sin(ang) * rad)))
    lin_pc = _srgb_rgb_to_linear_rgba(*pad_center)
    lin_pe = _srgb_rgb_to_linear_rgba(*pad_edge)
    for pk in range(1, n_pad + 1):
        try:
            f = bm.faces.new((pad_v[0], pad_v[pk + 1], pad_v[pk]))
            f.material_index = 0
            for lp, c_v in zip(f.loops, (lin_pc, lin_pe, lin_pe)):
                lp[cl] = c_v
        except ValueError:
            pass
    props["lotus_pad"] = _finalize_prop("lotus_pad", bm, cl, mat_std, mat_emit, ao_height=0.05)

    # 36. lotus_flower — stylized floating pink-cream lotus blossom perched on a jade lily pad (~48 tris)
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    lf_pad = _hex_to_srgb(0x3D944C)
    lf_pink = _hex_to_srgb(0xF696B4)
    lf_cream = _hex_to_srgb(0xFFE6EE)
    lf_gold = _hex_to_srgb(0xF5CE4E)
    # Base pad disk
    _add_cone(bm, cl, (0.0, 0.0, 0.0), 0.76, 0.74, 0.045, 9, lf_pad)
    # Outer ring of 6 cupped lotus petals + inner ring of 5 upright petals + golden stamen core
    for k_p in range(6):
        ang = (k_p / 6.0) * math.tau
        px = math.cos(ang) * 0.22
        pz = math.sin(ang) * 0.22
        _add_cone(bm, cl, (px, 0.05, pz), 0.14, 0.04, 0.34, 5, lf_pink, tilt_x=0.62 * math.sin(ang), tilt_z=-0.62 * math.cos(ang))
    for k_p in range(5):
        ang = (k_p / 5.0) * math.tau + 0.32
        px = math.cos(ang) * 0.11
        pz = math.sin(ang) * 0.11
        _add_cone(bm, cl, (px, 0.08, pz), 0.10, 0.03, 0.30, 5, lf_cream, tilt_x=0.28 * math.sin(ang), tilt_z=-0.28 * math.cos(ang))
    _add_cone(bm, cl, (0.0, 0.08, 0.0), 0.11, 0.08, 0.16, 6, lf_gold)
    props["lotus_flower"] = _finalize_prop("lotus_flower", bm, cl, mat_std, mat_emit, ao_height=0.08)

    # 37. reed_clump — graceful riverbank cattail & sedge reed cluster (~42 tris)
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    reed_stalk = _hex_to_srgb(0x528246)
    reed_blade = _hex_to_srgb(0x6BA052)
    cattail_head = _hex_to_srgb(0x6B4228)
    for k_r, (rx, rz, h_r, tx, tz, has_head) in enumerate((
        (0.0, 0.0, 1.65, 0.06, -0.05, True),
        (-0.22, 0.14, 1.42, -0.14, 0.12, True),
        (0.20, -0.16, 1.48, 0.15, -0.10, True),
        (-0.14, -0.22, 1.18, -0.24, -0.18, False),
        (0.24, 0.18, 1.12, 0.26, 0.20, False),
        (-0.30, -0.04, 0.96, -0.32, 0.05, False),
        (0.06, 0.28, 1.04, 0.10, 0.28, False),
    )):
        _add_cone(bm, cl, (rx, -0.35, rz), 0.055, 0.016, h_r + 0.35, 4, reed_stalk if has_head else reed_blade, tilt_x=tx, tilt_z=tz)
        if has_head:
            tip_x = rx - math.sin(tz) * (h_r * 0.72)
            tip_z = rz + math.sin(tx) * (h_r * 0.72)
            _add_cone(bm, cl, (tip_x, h_r * 0.66, tip_z), 0.058, 0.052, 0.30, 5, cattail_head, tilt_x=tx, tilt_z=tz)
    props["reed_clump"] = _finalize_prop("reed_clump", bm, cl, mat_std, mat_emit, ao_height=0.35)

    # 38. river_rock — sculpted wet slate river boulder cluster crowned with emerald moss (~42 tris)
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    rr_dark = _hex_to_srgb(0x4A5458)
    rr_mid = _hex_to_srgb(0x6B7474)
    rr_moss = _hex_to_srgb(0x467642)
    _add_sculpted_rock(bm, cl, (0.0, 0.35, 0.0), (1.15, 0.82, 0.96), rr_mid, seed=3801)
    _add_sculpted_rock(bm, cl, (-0.72, 0.14, 0.34), (0.64, 0.48, 0.58), rr_dark, seed=3802)
    _add_sculpted_rock(bm, cl, (0.66, 0.12, -0.28), (0.56, 0.42, 0.52), rr_dark, seed=3803)
    _add_sculpted_foliage(bm, cl, (0.04, 0.88, -0.02), (0.68, 0.16, 0.54), rr_moss, seed=3804, flatten_bottom=0.55)
    props["river_rock"] = _finalize_prop("river_rock", bm, cl, mat_std, mat_emit, ao_height=0.45)

    # 39. river_dock — rustic weathered timber riverside jetty with mooring posts (~48 tris)
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    dk_wood = _hex_to_srgb(0x7C5B3E)
    dk_plank = _hex_to_srgb(0x96704C)
    dk_post = _hex_to_srgb(0x5E442E)
    # 6 transverse deck planks jutting out over the calm river edge (+Z out into water)
    for k_pl in range(6):
        z_pl = -1.35 + k_pl * 0.56
        _add_box(bm, cl, (0.0, 0.42, z_pl), (2.25, 0.10, 0.44), dk_plank if (k_pl % 2 == 0) else dk_wood, bevel=0.015)
    # Twin longitudinal deck stringers + 4 submerged timber pilings rooted deep into riverbed
    for sx in (-0.82, 0.82):
        _add_box(bm, cl, (sx, 0.28, 0.05), (0.18, 0.18, 3.30), dk_post)
        for sz in (-1.20, 1.35):
            _add_cone(bm, cl, (sx * 1.12, -1.80, sz), 0.14, 0.11, 2.75, 6, dk_post)
    props["river_dock"] = _finalize_prop("river_dock", bm, cl, mat_std, mat_emit, ao_height=0.55)

    # 40. wooden_rowboat — cozy moored storybook wooden river rowboat (~44 tris)
    bm = bmesh.new()
    cl = bm.loops.layers.float_color.new("Col")
    bt_hull = _hex_to_srgb(0x8C5838)
    bt_rim = _hex_to_srgb(0xB47C52)
    bt_seat = _hex_to_srgb(0xA46E44)
    # Tapered hull sections (bow, midship, stern) + twin cross-thwart benches
    _add_box(bm, cl, (0.0, 0.14, 0.0), (1.16, 0.42, 2.15), bt_hull, bevel=0.14)
    _add_box(bm, cl, (0.0, 0.18, 1.28), (0.64, 0.38, 0.88), bt_hull, bevel=0.16)
    _add_box(bm, cl, (0.0, 0.18, -1.28), (0.64, 0.38, 0.88), bt_hull, bevel=0.16)
    _add_box(bm, cl, (0.0, 0.32, 0.38), (1.02, 0.07, 0.28), bt_seat)
    _add_box(bm, cl, (0.0, 0.32, -0.44), (1.02, 0.07, 0.28), bt_seat)
    _add_box(bm, cl, (-0.54, 0.38, 0.0), (0.08, 0.08, 2.35), bt_rim)
    _add_box(bm, cl, (0.54, 0.38, 0.0), (0.08, 0.08, 2.35), bt_rim)
    props["wooden_rowboat"] = _finalize_prop("wooden_rowboat", bm, cl, mat_std, mat_emit, ao_height=0.16)

    # 41..57. Supplemental CC0 natural vegetation, rocks & coastal boats (NEVER overwrites handcrafted landmarks!)
    cc0_props = load_cc0_flora_library(mat_std, mat_emit)
    for k, v in cc0_props.items():
        if k not in props:
            props[k] = v

    return props

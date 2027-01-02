"""Medieval scholar's astronomy corner (inspired by Image 4): telescope, mandala rug, stool, scroll basket, book stacks, chest, armillary sphere, lantern, star chart."""
from __future__ import annotations

import math
import bpy
import bmesh
from mathutils import Vector
from .utils import (
    add_box,
    add_cylinder,
    add_cylinder_between,
    add_lathe,
    add_sphere,
    add_torus,
    add_uv_panel,
    mark_uv_prio,
)


def _add_book_stack(
    prefix: str,
    origin: tuple[float, float, float],
    specs: list[tuple[float, float, float, float, str]],
    mats: dict[str, bpy.types.Material],
    S,
) -> None:
    """Stack leather-bound tomes cleanly on floor or furniture."""
    cur_y = origin[1]
    for idx, (w, h, d, rot_y, mkey) in enumerate(specs):
        S("Decor_Lounge", mark_uv_prio(add_box(f"{prefix}_{idx}", (origin[0], cur_y + h * 0.5, origin[2]), (w, h, d), mats[mkey], bevel=0.005, rot_y=rot_y), 2))
        # Cream page block inset slightly on 3 sides
        S("Decor_Lounge", mark_uv_prio(add_box(f"{prefix}_Pages_{idx}", (origin[0], cur_y + h * 0.5, origin[2]), (w * 0.92, h * 0.76, d * 0.94), mats["ceramic"], bevel=0.002, rot_y=rot_y), 2))
        cur_y += h


def build_scholar_corner(mats: dict[str, bpy.types.Material], S, D) -> None:
    # 1. Circular woven mandala rug under the astronomy corner
    m_cx, m_cz, m_r = 1.62, 1.92, 0.62
    m_rug = add_cylinder("Mandala_Rug", (m_cx, 0.007, m_cz), m_r, m_r + 0.02, 0.014, mats["mandala_rug"], segs=36, bevel_caps=0.005)
    bm = bmesh.new()
    bm.from_mesh(m_rug.data)
    uv_lay = bm.loops.layers.uv.verify()
    for f in bm.faces:
        for loop in f.loops:
            loop[uv_lay].uv = ((loop.vert.co.x / (m_r * 2.0 + 0.04)) + 0.5, (loop.vert.co.y / (m_r * 2.0 + 0.04)) + 0.5)
    bm.to_mesh(m_rug.data)
    bm.free()
    m_rug.data.uv_layers[0].name = "UVMap"
    m_rug["_keep_uv0"] = 1
    S("Decor_Lounge", m_rug)

    # 2. Brass Refractor Telescope on Mahogany Tripod (angled ~46 deg toward vertical dormer window at (2.84, 4.22, 1.65))
    sc_x, sc_z = 1.48, 1.92
    pivot = Vector((sc_x, 1.38, sc_z))
    dormer_target = Vector((2.84, 3.85, 1.65))
    aim_dir = (dormer_target - pivot).normalized()
    right_dir = aim_dir.cross(Vector((0.0, 1.0, 0.0))).normalized()
    up_perp = right_dir.cross(aim_dir).normalized()

    def scope_pt(s: float, up_off: float = 0.0, r_off: float = 0.0) -> tuple[float, float, float]:
        p = pivot + aim_dir * s + up_perp * up_off + right_dir * r_off
        return (p.x, p.y, p.z)

    for i in range(3):
        a = (i / 3) * math.tau + 0.42
        foot = Vector((sc_x + math.cos(a) * 0.42, 0.012, sc_z + math.sin(a) * 0.42))
        top = Vector((sc_x + math.cos(a) * 0.048, 1.12, sc_z + math.sin(a) * 0.048))
        ferrule_end = foot.lerp(top, 0.07)
        mid = foot.lerp(top, 0.50)
        S("Hotspot_Scope", mark_uv_prio(add_cylinder_between(f"Scope_Foot_{i}", (foot.x, foot.y, foot.z), (ferrule_end.x, ferrule_end.y, ferrule_end.z), 0.016, 0.014, mats["brass"], segs=14), 2))
        S("Hotspot_Scope", mark_uv_prio(add_cylinder_between(f"Scope_Leg_{i}", (ferrule_end.x, ferrule_end.y, ferrule_end.z), (top.x, top.y, top.z), 0.013, 0.018, mats["wood_dark"], segs=14), 2))
        S("Hotspot_Scope", mark_uv_prio(add_cylinder_between(f"Scope_Strut_{i}", (sc_x, 0.56, sc_z), (mid.x, mid.y, mid.z), 0.006, 0.006, mats["brass"], segs=8), 2))
    S("Hotspot_Scope", mark_uv_prio(add_cylinder("Scope_SpreaderHub", (sc_x, 0.56, sc_z), 0.025, 0.025, 0.025, mats["brass"], segs=14), 2))
    S("Hotspot_Scope", mark_uv_prio(add_cylinder("Scope_Hub", (sc_x, 1.14, sc_z), 0.052, 0.060, 0.08, mats["brass"], segs=18), 2))
    S("Hotspot_Scope", mark_uv_prio(add_cylinder("Scope_YokeBase", (sc_x, 1.19, sc_z), 0.074, 0.058, 0.030, mats["steel"], segs=18), 2))
    for side in (-1, 1):
        fork_bot = (sc_x + right_dir.x * side * 0.066, 1.19, sc_z + right_dir.z * side * 0.066)
        fork_top = (sc_x + right_dir.x * side * 0.066, 1.385, sc_z + right_dir.z * side * 0.066)
        S("Hotspot_Scope", mark_uv_prio(add_cylinder_between(f"Scope_ForkArm_{side}", fork_bot, fork_top, 0.014, 0.012, mats["steel"], segs=12), 2))
        S("Hotspot_Scope", mark_uv_prio(add_sphere(f"Scope_ForkKnob_{side}", (fork_top[0] + right_dir.x * side * 0.014, 1.380, fork_top[2] + right_dir.z * side * 0.014), 0.015, mats["brass"], segs=10, rings=6), 2))

    # A hollow dew shield leaves the objective visible, including at grazing angles.
    def barrel(name, start, end, radius, material, segs=24):
        obj = add_cylinder_between(name, scope_pt(start), scope_pt(end), radius, radius, mats[material], segs=segs)
        S("Hotspot_Scope", mark_uv_prio(obj, 2))

    barrel("Enamel", -.14, .595, .045, "graphite")
    for s, width, radius in [(-.15, .035, .049), (-.04, .08, .051), (.13, .028, .049),
                             (.385, .024, .049), (.545, .05, .052)]:
        barrel("Barrel_Strap", s, s+width, radius, "brass")
        barrel("Incised_Rim", s+.005, s+.009, radius+.001, "wood_dark")
        barrel("Polished_Edge", s+width-.005, s+width, radius+.0015, "gilt")
    axis = Vector((aim_dir.x, -aim_dir.z, aim_dir.y)).to_track_quat("Z", "Y").to_euler()
    shield = add_lathe("Dew_Shield", scope_pt(.58),
        [(.044, 0), (.053, .018), (.06, .154), (.066, .158), (.066, .174),
         (.056, .174), (.052, .038), (.044, .038)], mats["brass"], segs=32, rot_euler=axis)
    S("Hotspot_Scope", shield)
    barrel("Objective_Black", .606, .62, .051, "steel")
    D(add_cylinder_between("Scope_ObjLens", scope_pt(.621), scope_pt(.624), .051, .051, mats["glass"], segs=28))
    barrel("Rack", -.26, -.14, .021, "steel", 16)
    for s in (-.24, -.22, -.186, -.174):
        barrel("Focuser_Index", s, s+.005, .023, "gilt", 16)
    for side in (-1, 1):
        for s, start, end, radius, key in [
            (0, .043, .087, .034, "brass"), (0, .087, .092, .021, "graphite"),
            (0, .092, .098, .010, "gilt"), (-.207, .018, .055, .006, "brass"),
            (-.207, .054, .068, .023, "brass"), (-.207, .068, .070, .015, "steel")]:
            S("Hotspot_Scope", add_cylinder_between("Trunnion", scope_pt(s, 0, side*start),
                scope_pt(s, 0, side*end), radius, radius, mats[key], segs=16))
        for i in range(12):
            a = i*math.tau/12
            s, up = -.207+.023*math.cos(a), .023*math.sin(a)
            S("Hotspot_Scope", add_cylinder_between("Knurl", scope_pt(s, up, side*.055),
                scope_pt(s, up, side*.067), .002, .002, mats["gilt"], segs=5))
    for s in (.147, .395):
        S("Hotspot_Scope", add_cylinder_between("Finder_Post", scope_pt(s, .045), scope_pt(s, .085),
          .010, .006, mats["brass"], segs=10))
    for s, end, radius, key in [(.062,.47,.014,"wood_dark"),(.43,.482,.019,"brass"),(.055,.10,.016,"brass")]:
        S("Hotspot_Scope", add_cylinder_between("Finder", scope_pt(s,.085), scope_pt(end,.085),
          radius, radius, mats[key], segs=14))

    S("Hotspot_Scope", add_sphere("Scope_Diagonal", scope_pt(-0.26), 0.024, mats["steel"], segs=10, rings=6))
    S("Hotspot_Scope", add_cylinder_between("Scope_EyepieceTube", scope_pt(-0.26), scope_pt(-0.26, -0.072), 0.016, 0.016, mats["brass"], segs=10))
    S("Hotspot_Scope", add_cylinder_between("Scope_Eyecup", scope_pt(-0.26, -0.068), scope_pt(-0.26, -0.098), 0.019, 0.022, mats["wood_dark"], segs=10))

    # 3. Round wooden scholar's stool + woven wicker scroll basket
    st_x, st_z = 0.98, 2.28
    S("Decor_Lounge", mark_uv_prio(add_cylinder("Scholar_Stool_Top", (st_x, 0.36, st_z), 0.19, 0.19, 0.036, mats["wood_mid"], segs=24, bevel_caps=0.008), 2))
    for i in range(4):
        a = (i / 4) * math.tau + 0.35
        S("Decor_Lounge", mark_uv_prio(add_cylinder_between(f"Scholar_Stool_Leg_{i}", (st_x + math.cos(a) * 0.15, 0.012, st_z + math.sin(a) * 0.15), (st_x + math.cos(a) * 0.11, 0.35, st_z + math.sin(a) * 0.11), 0.016, 0.019, mats["wood_dark"], segs=10), 2))
        na = ((i + 1) / 4) * math.tau + 0.35
        S("Decor_Lounge", mark_uv_prio(add_cylinder_between(f"Scholar_Stool_Rail_{i}", (st_x + math.cos(a) * 0.135, 0.14, st_z + math.sin(a) * 0.135), (st_x + math.cos(na) * 0.135, 0.14, st_z + math.sin(na) * 0.135), 0.009, 0.009, mats["wood_dark"], segs=8), 2))

    bk_x, bk_z = 0.72, 1.72
    S("Decor_Lounge", mark_uv_prio(add_lathe("Scroll_Basket", (bk_x, 0.012, bk_z), [(0.0, 0.0), (0.125, 0.0), (0.155, 0.25), (0.165, 0.27), (0.150, 0.28), (0.138, 0.26), (0.114, 0.025), (0.0, 0.025)], mats["wood_light"], segs=22), 2))
    # Braided rim (twisted wicker rope) + woven weave bands
    S("Decor_Lounge", mark_uv_prio(add_torus("Basket_RimBraid", (bk_x, 0.288, bk_z), 0.154, 0.014, mats["wood_mid"], major_segs=40, minor_segs=8), 2))
    for i in range(36):
        a = (i / 36) * math.tau
        S("Decor_Lounge", mark_uv_prio(add_sphere(f"Basket_Braid_{i}", (bk_x + math.cos(a) * 0.154, 0.292 + (0.006 if i % 2 else -0.006), bk_z + math.sin(a) * 0.154), 0.011, mats["wood_dark"] if i % 2 else mats["wood_light"], scale=(1.0, 0.8, 1.0), segs=8, rings=6), 2))
    for by, br in ((0.07, 0.133), (0.14, 0.145), (0.21, 0.155)):
        S("Decor_Lounge", mark_uv_prio(add_torus(f"Basket_Weave_{by:.2f}", (bk_x, by, bk_z), br, 0.008, mats["wood_mid"], major_segs=32, minor_segs=6), 2))
    for idx, (ox, oz, rx, rz, h) in enumerate([(-0.04, -0.02, 0.08, -0.05, 0.44), (0.03, -0.03, -0.06, 0.07, 0.48), (-0.01, 0.04, 0.04, 0.09, 0.41), (0.05, 0.03, -0.09, -0.04, 0.45)]):
        sp = (bk_x + ox, 0.04, bk_z + oz)
        S("Decor_Lounge", mark_uv_prio(add_lathe(f"Basket_Scroll_{idx}", sp, [(0.0, 0.0), (0.024, 0.0), (0.026, h), (0.018, h), (0.016, h * 0.65), (0.0, h * 0.65)], mats["parchment"], segs=16, rot_euler=(rx, rz, 0.0)), 2))
        bmat = mats["crimson"] if idx % 2 == 0 else mats["twine"]
        by0 = h * 0.62 + idx * 0.012
        S("Decor_Lounge", mark_uv_prio(add_lathe(f"Basket_Scroll_{idx}_Band", sp, [(0.0262, by0), (0.0278, by0 + 0.002), (0.0278, by0 + 0.016), (0.0262, by0 + 0.018)], bmat, segs=16, rot_euler=(rx, rz, 0.0)), 2))
        S("Decor_Lounge", mark_uv_prio(add_lathe(f"Basket_Scroll_{idx}_Tie", sp, [(0.0258, h * 0.30), (0.0270, h * 0.30 + 0.001), (0.0270, h * 0.30 + 0.006), (0.0258, h * 0.30 + 0.007)], mats["twine"], segs=16, rot_euler=(rx, rz, 0.0)), 2))

    # 4. Floor book stacks (near scholar corner & bookshelf)
    _add_book_stack("Floor_Books_East", (2.15, 0.012, 2.52), [(0.34, 0.062, 0.25, 0.18, "wood_dark"), (0.31, 0.054, 0.23, 0.34, "wood_mid"), (0.28, 0.048, 0.21, 0.12, "pillow"), (0.26, 0.044, 0.20, -0.15, "pink")], mats, S)
    _add_book_stack("Floor_Books_Shelf", (-2.68, 0.012, 0.38), [(0.32, 0.056, 0.24, -0.22, "wood_mid"), (0.29, 0.048, 0.22, 0.08, "wood_dark"), (0.27, 0.044, 0.20, 0.28, "pillow")], mats, S)

    # 5. Low Carved Oak Chest + Brass Armillary Sphere + Open Manuscript + Lantern
    ch_x, ch_z = 2.96, 1.88
    S("Decor_Lounge", add_box("Scholar_Chest_Body", (ch_x, 0.29, ch_z), (0.56, 0.48, 1.18), mats["wood_mid"], bevel=0.010))
    S("Decor_Lounge", add_box("Scholar_Chest_Top", (ch_x - 0.01, 0.555, ch_z), (0.62, 0.048, 1.24), mats["wood_light"], bevel=0.010))
    for cx_l in (ch_x - 0.24, ch_x + 0.24):
        for cz_l in (ch_z - 0.52, ch_z + 0.52):
            S("Decor_Lounge", add_box(f"Chest_Leg_{cx_l:.2f}_{cz_l:.2f}", (cx_l, 0.028, cz_l), (0.055, 0.056, 0.055), mats["wood_dark"], bevel=0.004))
    for dz in (ch_z - 0.28, ch_z + 0.28):
        S("Decor_Lounge", add_box(f"Chest_Door_{dz:.2f}", (ch_x - 0.285, 0.29, dz), (0.020, 0.40, 0.50), mats["wood_dark"], bevel=0.004))
        S("Decor_Lounge", add_torus(f"Chest_Ring_{dz:.2f}", (ch_x - 0.30, 0.31, dz + (0.14 if dz < ch_z else -0.14)), 0.022, 0.005, mats["brass"], major_segs=14, minor_segs=6, rot_euler=(0.0, math.pi * 0.5, 0.0)))

    # Brass Armillary Sphere on chest
    ax, az = ch_x - 0.04, ch_z - 0.40
    S("Decor_Lounge", mark_uv_prio(add_cylinder("Corner_Arm_Base", (ax, 0.60, az), 0.068, 0.088, 0.042, mats["wood_dark"], segs=22), 2))
    S("Decor_Lounge", mark_uv_prio(add_cylinder_between("Corner_Arm_Stem", (ax, 0.62, az), (ax, 0.78, az), 0.012, 0.009, mats["brass"], segs=12), 2))
    arm_p = (ax, 0.85, az)
    S("Decor_Lounge", mark_uv_prio(add_torus("Corner_Arm_Outer", arm_p, 0.115, 0.007, mats["brass"], rot_euler=(math.pi * 0.5, 0.0, 0.2)), 2))
    S("Decor_Lounge", mark_uv_prio(add_torus("Corner_Arm_Eq", arm_p, 0.098, 0.006, mats["brass"], rot_euler=(0.45, 0.2, 0.8)), 2))
    S("Decor_Lounge", mark_uv_prio(add_torus("Corner_Arm_Ecl", arm_p, 0.082, 0.0055, mats["brass"], rot_euler=(math.pi * 0.5, 0.55, -0.4)), 2))
    S("Decor_Lounge", mark_uv_prio(add_sphere("Corner_Arm_Core", arm_p, 0.024, mats["brass"], segs=14, rings=10), 2))

    # Open manuscript + stacked tomes + glowing brass lantern on chest
    S("Decor_Lounge", mark_uv_prio(add_box("Chest_Book_Cover", (ch_x - 0.02, 0.585, ch_z + 0.02), (0.28, 0.014, 0.36), mats["wood_dark"], bevel=0.003, rot_y=0.14), 2))
    S("Decor_Lounge", mark_uv_prio(add_box("Chest_Book_PageL", (ch_x - 0.02, 0.596, ch_z - 0.065), (0.25, 0.014, 0.16), mats["ceramic"], bevel=0.003, rot_x=0.08, rot_y=0.14), 2))
    S("Decor_Lounge", mark_uv_prio(add_box("Chest_Book_PageR", (ch_x - 0.02, 0.596, ch_z + 0.105), (0.25, 0.014, 0.16), mats["ceramic"], bevel=0.003, rot_x=-0.08, rot_y=0.14), 2))
    _add_book_stack("Chest_Books", (ch_x + 0.04, 0.579, ch_z + 0.34), [(0.26, 0.042, 0.19, 0.25, "wood_dark"), (0.24, 0.038, 0.18, 0.08, "wood_mid")], mats, S)

    lx, lz = ch_x - 0.12, ch_z + 0.44
    S("Decor_Lounge", mark_uv_prio(add_cylinder("Lantern_Base", (lx, 0.59, lz), 0.055, 0.062, 0.022, mats["brass"], segs=18), 2))
    D(add_cylinder("Lantern_Glow", (lx, 0.67, lz), 0.036, 0.040, 0.13, mats["glow"], segs=16))
    S("Decor_Lounge", mark_uv_prio(add_lathe("Lantern_Cap", (lx, 0.735, lz), [(0.065, 0.0), (0.048, 0.04), (0.018, 0.065), (0.0, 0.070)], mats["brass"], segs=18), 2))
    S("Decor_Lounge", mark_uv_prio(add_torus("Lantern_Ring", (lx, 0.822, lz), 0.022, 0.004, mats["brass"], major_segs=14, minor_segs=6, rot_euler=(math.pi * 0.5, 0.0, 0.0)), 2))

    # 6. Framed Medieval Double-Hemisphere Star Chart on South Wall (+Z right panel, facing -Z)
    sc_wall_x, sc_wall_y, sc_wall_z = 2.28, 1.88, 3.368
    D(add_uv_panel("Star_Chart_Canvas", (sc_wall_x, sc_wall_y, sc_wall_z - 0.008), 1.04, 0.72, mats["star_chart"], facing="-Z"))
    for fx, fy, fw, fh in [
        (sc_wall_x, sc_wall_y + 0.38, 1.13, 0.045),
        (sc_wall_x, sc_wall_y - 0.38, 1.13, 0.045),
        (sc_wall_x - 0.54, sc_wall_y, 0.045, 0.72),
        (sc_wall_x + 0.54, sc_wall_y, 0.045, 0.72),
    ]:
        S("Decor_Lounge", add_box(f"Star_Chart_Frame_{fx:.2f}_{fy:.2f}", (fx, fy, sc_wall_z - 0.005), (fw, fh, 0.044), mats["wood_mid"], bevel=0.006))

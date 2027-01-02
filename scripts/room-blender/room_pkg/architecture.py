"""Medieval 360° enclosed architecture: pitched roof, vertical dormer, arched window, curtains, and door."""
from __future__ import annotations

import math
import bpy
import bmesh
from .utils import (
    add_arch_spandrel,
    add_box,
    add_curtain_drape,
    add_cylinder,
    add_cylinder_between,
    add_lathe,
    add_sphere,
    add_torus,
    add_tube,
    add_uv_panel,
    link_obj,
    set_smooth,
)


def _add_gable_wall(
    name: str,
    z_center: float,
    y_base: float,
    y_peak: float,
    half_w: float,
    thickness: float,
    mat: bpy.types.Material,
) -> bpy.types.Object:
    """Create a solid triangular gable wall closing the pitched roof at +/-Z."""
    bm = bmesh.new()
    hd = thickness * 0.5
    for y_off in (-hd, hd):
        v0 = bm.verts.new((-half_w, -z_center + y_off, y_base))
        v1 = bm.verts.new((half_w, -z_center + y_off, y_base))
        v2 = bm.verts.new((0.0, -z_center + y_off, y_peak))
        if y_off > 0:
            bm.faces.new((v0, v1, v2))
        else:
            bm.faces.new((v1, v0, v2))
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    set_smooth(me, False)
    me.materials.append(mat)
    return link_obj(bpy.data.objects.new(name, me))


def _add_arch_ring(
    name: str,
    cx: float,
    cy: float,
    z_front: float,
    z_back: float,
    r_in: float,
    r_out: float,
    mat: bpy.types.Material,
    segs: int = 36,
    chamfer: float = 0.008,
) -> bpy.types.Object:
    """Create a smooth, flush semicircular stone architrave ring with chamfered front arrises."""
    bm = bmesh.new()
    # Cross-section in (r, z_three) order around the arch: back-in -> front-in-chamfer -> front-in -> front-out -> front-out-chamfer -> back-out
    zf = z_front
    zb = z_back
    z_sign = 1.0 if zb >= zf else -1.0
    c = min(chamfer, (r_out - r_in) * 0.25, abs(zb - zf) * 0.35)
    profile = [
        (r_in, zb),
        (r_in, zf + z_sign * c),
        (r_in + c, zf),
        (r_out - c, zf),
        (r_out, zf + z_sign * c),
        (r_out, zb),
    ]
    n_p = len(profile)
    rings: list[list[bmesh.types.BMVert]] = []
    for i in range(segs + 1):
        ang = math.pi * (i / segs)
        ca, sa = math.cos(ang), math.sin(ang)
        ring = [bm.verts.new((cx + ca * r, -pz, cy + sa * r)) for r, pz in profile]
        rings.append(ring)
    for i in range(segs):
        r0, r1 = rings[i], rings[i + 1]
        for j in range(n_p):
            nj = (j + 1) % n_p
            bm.faces.new((r0[j], r1[j], r1[nj], r0[nj]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    set_smooth(me, False)
    me.materials.append(mat)
    return link_obj(bpy.data.objects.new(name, me))


def _add_roof_slope_strip(
    name: str,
    x0: float,
    x1: float,
    z0: float,
    z1: float,
    y_ridge: float,
    y_eave: float,
    half_span: float,
    thickness: float,
    side: int,
    mat: bpy.types.Material,
) -> bpy.types.Object:
    """Create a pitched roof slab on side (-1 shelf, +1 dormer) between local X bounds [x0, x1] and Z bounds [z0, z1]."""
    slope = (y_eave - y_ridge) / half_span

    def y_at(ax: float) -> float:
        return y_ridge + slope * ax

    bm = bmesh.new()
    sx0 = side * x0
    sx1 = side * x1
    y0 = y_at(x0)
    y1 = y_at(x1)
    # Build in Three.js -> Blender coords: (tx, -tz, ty)
    pts_bot = [
        (sx0, -z0, y0),
        (sx1, -z0, y1),
        (sx1, -z1, y1),
        (sx0, -z1, y0),
    ]
    pts_top = [(p[0], p[1], p[2] + thickness) for p in pts_bot]
    vb = [bm.verts.new(p) for p in pts_bot]
    vt = [bm.verts.new(p) for p in pts_top]
    bm.faces.new((vb[0], vb[3], vb[2], vb[1]))
    bm.faces.new((vt[0], vt[1], vt[2], vt[3]))
    for i in range(4):
        ni = (i + 1) % 4
        bm.faces.new((vb[i], vb[ni], vt[ni], vt[i]))
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    set_smooth(me, False)
    me.materials.append(mat)
    return link_obj(bpy.data.objects.new(name, me))


def _add_dormer_cheek(
    name: str,
    z_center: float,
    x_back: float,
    x_front: float,
    y_back: float,
    y_front: float,
    y_top: float,
    thickness: float,
    mat: bpy.types.Material,
) -> bpy.types.Object:
    """Dormer side wall whose lower edge follows the roof slope (trapezoid/triangle, never a rectangle)."""
    bm = bmesh.new()
    hd = thickness * 0.5
    poly = [(x_back, y_back), (x_front, y_front), (x_front, y_top), (x_back, y_top)]
    rings = []
    for y_off in (-hd, hd):
        rings.append([bm.verts.new((px, -z_center + y_off, py)) for px, py in poly])
    bm.faces.new(rings[1])
    bm.faces.new(list(reversed(rings[0])))
    for i in range(4):
        ni = (i + 1) % 4
        bm.faces.new((rings[0][i], rings[0][ni], rings[1][ni], rings[1][i]))
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    set_smooth(me, False)
    me.materials.append(mat)
    return link_obj(bpy.data.objects.new(name, me))


def build_architecture(mats: dict[str, bpy.types.Material], S, D) -> None:
    # 1. Hardwood plank floor (overlaps walls cleanly)
    S("Arch_Room", add_box("Floor_Top", (0.0, -0.025, 0.0), (7.16, 0.05, 7.16), mats["floor"], bevel=0.006))

    # 2. Four overlapping outer walls (X=±3.47, Z=±3.47, Y=-0.04..3.64 -> zero corner light leaks)
    S("Arch_Room", add_box("Wall_Left_In", (-3.47, 1.80, 0.0), (0.16, 3.68, 7.16), mats["wall"], bevel=0.004))
    S("Arch_Room", add_box("Wall_Right_In", (3.47, 1.80, 0.0), (0.16, 3.68, 7.16), mats["wall"], bevel=0.004))
    S("Arch_Room", add_box("Wall_Front_In", (0.0, 1.80, 3.47), (7.16, 3.68, 0.16), mats["wall"], bevel=0.004))

    # West wall (-Z) around arched stone window (X in [-2.68, -0.62], Y in [1.05..2.18] + arch radius 1.03)
    S("Arch_Room", add_box("Wall_Back_Under", (-1.65, 0.505, -3.47), (2.06, 1.09, 0.16), mats["wall"], bevel=0.004))
    S("Arch_Room", add_box("Wall_Back_PierL", (-3.11, 1.80, -3.47), (0.86, 3.68, 0.16), mats["wall"], bevel=0.004))
    S("Arch_Room", add_box("Wall_Back_Right", (1.46, 1.80, -3.47), (4.16, 3.68, 0.16), mats["wall"], bevel=0.004))
    S("Arch_Room", add_arch_spandrel("Wall_Back_ArchSpandrel", -1.65, 2.18, 3.64, -3.47, 1.03, 0.16, mats["wall"], segs=36))
    # Wall plate course above the arch (sealed up to the eaves wall plate)
    S("Arch_Room", add_box("Wall_Back_PlateFill", (-1.65, 3.58, -3.47), (2.20, 0.18, 0.16), mats["wall"], bevel=0.004))

    # 3. Medieval dark oak wainscoting (baseboard + recessed panels + cap rail)
    def add_wainscoting_run(prefix: str, axis: str, wall_in: float, p0: float, p1: float, panels: int) -> None:
        """Layered wainscot: skirting + base cap, back board, rails, raised panels with inner bevel frames, chair-rail + under-molding."""
        span = p1 - p0
        mid = (p0 + p1) * 0.5
        sign = 1.0 if wall_in < 0 else -1.0
        step = span / panels

        def put(name: str, off: float, y: float, thick: float, h: float, along: float, length: float, mat_key: str, bevel: float, segs: int = 1) -> None:
            if axis == "Z":
                c, sz = (wall_in + sign * off, y, along), (thick, h, length)
            else:
                c, sz = (along, y, wall_in + sign * off), (length, h, thick)
            S("Arch_Room", add_box(name, c, sz, mats[mat_key], bevel=bevel, bevel_segs=segs))

        put(f"{prefix}_Base", 0.022, 0.065, 0.048, 0.14, mid, span, "wood_dark", 0.004)
        put(f"{prefix}_BaseCap", 0.030, 0.150, 0.062, 0.026, mid, span, "wood_mid", 0.008, 2)
        put(f"{prefix}_Back", 0.012, 0.54, 0.028, 0.98, mid, span, "wood_dark", 0.003)
        put(f"{prefix}_RailLow", 0.022, 0.215, 0.036, 0.075, mid, span, "wood_mid", 0.006, 2)
        put(f"{prefix}_RailHigh", 0.022, 0.925, 0.036, 0.075, mid, span, "wood_mid", 0.006, 2)
        put(f"{prefix}_UnderMold", 0.034, 0.982, 0.050, 0.030, mid, span, "wood_mid", 0.010, 2)
        put(f"{prefix}_Cap", 0.034, 1.045, 0.068, 0.046, mid, span, "wood_mid", 0.010, 2)
        put(f"{prefix}_CapTop", 0.030, 1.078, 0.080, 0.020, mid, span, "wood_light", 0.006, 2)
        for i in range(panels + 1):
            sx = p0 + i * step
            put(f"{prefix}_Stile_{i}", 0.024, 0.57, 0.034, 0.74, sx, 0.075, "wood_mid", 0.005, 2)
        for i in range(panels):
            pc = p0 + (i + 0.5) * step
            put(f"{prefix}_Panel_{i}", 0.020, 0.57, 0.014, 0.60, pc, step - 0.13, "wood_dark", 0.004)
            put(f"{prefix}_PanelRaise_{i}", 0.030, 0.57, 0.012, 0.48, pc, step - 0.23, "wood_light", 0.006, 2)

    add_wainscoting_run("Wain_L", "Z", -3.40, -3.38, 3.38, 9)
    add_wainscoting_run("Wain_R", "Z", 3.40, -3.38, 3.38, 9)
    add_wainscoting_run("Wain_B", "X", -3.40, -3.38, 3.38, 9)
    add_wainscoting_run("Wain_F_L", "X", 3.40, -3.38, -0.76, 3)
    add_wainscoting_run("Wain_F_R", "X", 3.40, 0.76, 3.38, 3)

    STRUCTURAL_BAYS_Z = (-2.40, -1.20, 0.0, 1.00, 2.30)

    # Corner & mid-wall oak pilasters + eaves wall plates (overlap ceiling/corners)
    for cx in (-3.34, 3.34):
        for cz in (-3.34, 3.34):
            S("Arch_Room", add_box(f"Corner_Pilaster_{cx:.1f}_{cz:.1f}", (cx, 1.80, cz), (0.16, 3.64, 0.16), mats["wood_dark"], bevel=0.010))
            S("Arch_Room", add_box(f"Corner_Cap_{cx:.1f}_{cz:.1f}", (cx, 3.50, cz), (0.20, 0.11, 0.20), mats["wood_mid"], bevel=0.010))
    for pz in STRUCTURAL_BAYS_Z:
        S("Arch_Room", add_box(f"Pilaster_L_{pz:.2f}", (-3.36, 2.30, pz), (0.09, 2.54, 0.10), mats["wood_dark"], bevel=0.006))
        S("Arch_Room", add_box(f"Pilaster_R_{pz:.2f}", (3.36, 2.30, pz), (0.09, 2.54, 0.10), mats["wood_dark"], bevel=0.006))
    for px in (-0.42, 1.15):
        S("Arch_Room", add_box(f"Pilaster_B_{px:.2f}", (px, 2.30, -3.36), (0.10, 2.54, 0.09), mats["wood_dark"], bevel=0.006))

    S("Arch_Room", add_box("Crown_L", (-3.36, 3.54, 0.0), (0.14, 0.14, 6.96), mats["wood_dark"], bevel=0.008))
    S("Arch_Room", add_box("Crown_R", (3.36, 3.54, 0.0), (0.14, 0.14, 6.96), mats["wood_dark"], bevel=0.008))
    S("Arch_Room", add_box("Crown_B", (0.0, 3.54, -3.36), (6.96, 0.14, 0.14), mats["wood_dark"], bevel=0.008))
    S("Arch_Room", add_box("Crown_F", (0.0, 3.54, 3.36), (6.96, 0.14, 0.14), mats["wood_dark"], bevel=0.008))

    # 4. Medieval Pitched Roof (斜屋顶: ridge at X=0 Y=5.05, eaves at X=±3.52 Y=3.55) + Gable Ends
    y_ridge, y_eave, half_span = 5.05, 3.55, 3.52
    S("Arch_Room", _add_gable_wall("Wall_Gable_N", -3.47, 3.52, y_ridge + 0.04, 3.54, 0.16, mats["wall"]))
    S("Arch_Room", _add_gable_wall("Wall_Gable_S", 3.47, 3.52, y_ridge + 0.04, 3.54, 0.16, mats["wall"]))

    # Shelf-side slope (legacy mesh names use the original local axes)
    S("Arch_Room", _add_roof_slope_strip("Roof_West", 0.0, half_span, -3.52, 3.52, y_ridge, y_eave, half_span, 0.12, -1, mats["wall"]))
    # Dormer-side slope split cleanly around the Vertical Dormer opening (Z in [1.00, 2.30], X in [1.55, 3.05])
    S("Arch_Room", _add_roof_slope_strip("Roof_East_N", 0.0, half_span, -3.52, 1.02, y_ridge, y_eave, half_span, 0.12, 1, mats["wall"]))
    S("Arch_Room", _add_roof_slope_strip("Roof_East_S", 0.0, half_span, 2.28, 3.52, y_ridge, y_eave, half_span, 0.12, 1, mats["wall"]))
    S("Arch_Room", _add_roof_slope_strip("Roof_East_Upper", 0.0, 1.56, 0.98, 2.32, y_ridge, y_eave, half_span, 0.12, 1, mats["wall"]))
    S("Arch_Room", _add_roof_slope_strip("Roof_East_Lower", 2.84, half_span, 0.98, 2.32, y_ridge, y_eave, half_span, 0.12, 1, mats["wall"]))

    # Exposed oak ridge beam, rafters, collar ties & corbel braces (unified STRUCTURAL_BAYS_Z)
    S("Arch_Room", add_box("Roof_Ridge_Beam", (0.0, y_ridge - 0.08, 0.0), (0.16, 0.20, 7.00), mats["wood_dark"], bevel=0.010))
    for rz in STRUCTURAL_BAYS_Z:
        S("Arch_Room", add_cylinder_between(f"Rafter_W_{rz:.1f}", (-3.42, 3.54, rz), (0.0, y_ridge - 0.06, rz), 0.065, 0.065, mats["wood_dark"], segs=4))
        S("Arch_Room", add_cylinder_between(f"Rafter_E_{rz:.1f}", (3.42, 3.54, rz), (0.0, y_ridge - 0.06, rz), 0.065, 0.065, mats["wood_dark"], segs=4))
        S("Arch_Room", add_box(f"Collar_Tie_{rz:.1f}", (0.0, 4.02, rz), (4.60, 0.11, 0.11), mats["wood_dark"], bevel=0.008))
        for sx in (-1, 1):
            S("Arch_Room", add_cylinder_between(f"Corbel_{sx}_{rz:.1f}", (sx * 3.34, 3.22, rz), (sx * 2.95, 3.74, rz), 0.05, 0.05, mats["wood_mid"], segs=4))
            S("Arch_Room", add_box(f"CorbelBlock_{sx}_{rz:.1f}", (sx * 3.29, 3.20, rz), (0.14, 0.17, 0.15), mats["wood_mid"], bevel=0.012, bevel_segs=2))
            S("Arch_Room", add_box(f"RafterShoe_{sx}_{rz:.1f}", (sx * 3.38, 3.50, rz), (0.12, 0.09, 0.15), mats["wood_mid"], bevel=0.010, bevel_segs=2))
            S("Arch_Room", add_sphere(f"CorbelPeg_{sx}_{rz:.1f}", (sx * 3.22, 3.20, rz + 0.078), 0.012, mats["brass"], segs=8, rings=6))
            S("Arch_Room", add_box(f"CollarBracket_{sx}_{rz:.1f}", (sx * 2.28, 4.02, rz), (0.16, 0.20, 0.14), mats["wood_mid"], bevel=0.010, bevel_segs=2))
            S("Arch_Room", add_sphere(f"CollarPeg_{sx}_{rz:.1f}", (sx * 2.28, 4.02, rz + 0.075), 0.012, mats["brass"], segs=8, rings=6))

    # 5. Vertical Dormer Window in Pitched Roof Slope (斜屋顶斜面上的竖直老虎窗)
    # Dormer sits at Z=1.65 (width 1.28m: Z in [1.01, 2.29]), upright glass face at X=2.84 facing inward (-X)
    dm_z, dm_x_face = 1.65, 2.84
    dm_y_bot, dm_y_top = 3.78, 4.66
    def roof_y(ax: float) -> float:
        return y_ridge + (y_eave - y_ridge) / half_span * ax

    # Triangular/trapezoid cheek walls: bottom edge follows the roof slope exactly (zero slabs below the pitch)
    S("Arch_Room", _add_dormer_cheek("Dormer_Cheek_N", 1.00, 1.50, 2.96, roof_y(1.50), roof_y(2.96), 4.66, 0.08, mats["wall"]))
    S("Arch_Room", _add_dormer_cheek("Dormer_Cheek_S", 2.30, 1.50, 2.96, roof_y(1.50), roof_y(2.96), 4.66, 0.08, mats["wall"]))
    S("Arch_Room", add_box("Dormer_Back", (1.50, 4.52, 1.65), (0.06, 0.30, 1.36), mats["wall"], bevel=0.004))
    for tz, nm in ((1.045, "N"), (2.255, "S")):
        S("Arch_Room", add_box(f"Dormer_Reveal_Trim_{nm}", (2.93, 4.20, tz), (0.05, 0.92, 0.04), mats["wood_mid"], bevel=0.008, bevel_segs=2))
    S("Arch_Room", add_box("Dormer_Reveal_Trim_Top", (2.93, 4.67, 1.65), (0.05, 0.05, 1.28), mats["wood_mid"], bevel=0.008, bevel_segs=2))
    S("Arch_Room", add_box("Dormer_Cap", (2.22, 4.70, dm_z), (1.48, 0.12, 1.42), mats["wood_dark"], bevel=0.008, rot_z=0.12))
    S("Arch_Room", add_box("Dormer_Sill", (dm_x_face - 0.02, dm_y_bot, dm_z), (0.14, 0.06, 1.32), mats["wood_mid"], bevel=0.006))
    S("Arch_Room", add_box("Dormer_Frame_L", (dm_x_face, 4.22, 1.03), (0.08, 0.90, 0.06), mats["wood_dark"], bevel=0.004))
    S("Arch_Room", add_box("Dormer_Frame_R", (dm_x_face, 4.22, 2.27), (0.08, 0.90, 0.06), mats["wood_dark"], bevel=0.004))
    S("Arch_Room", add_box("Dormer_Frame_Top", (dm_x_face, dm_y_top, dm_z), (0.08, 0.06, 1.30), mats["wood_dark"], bevel=0.004))
    # Upright mullions slightly in front of glass (at x=2.825 vs glass at x=2.875) -> zero z-fighting
    for mz in (1.35, 1.95):
        S("Arch_Room", add_box(f"Dormer_Mul_V_{mz:.2f}", (dm_x_face - 0.015, 4.22, mz), (0.032, 0.86, 0.032), mats["wood_dark"], bevel=0.003))
    S("Arch_Room", add_box("Dormer_Mul_H", (dm_x_face - 0.015, 4.22, dm_z), (0.032, 0.032, 1.24), mats["wood_dark"], bevel=0.003))
    D(add_uv_panel("Mesh_SkylightGlass", (dm_x_face + 0.035, 4.22, dm_z), 1.22, 0.86, mats["glass"], facing="-X"))

    # 6. East Wall (+Z) Redesigned Arched Oak Door (Arch_BackDoor)
    # Clean, flush, smoothly tapered medieval stone architrave + keystone + stepped inner reveal
    for sx in (-1, 1):
        S("Arch_BackDoor", add_box(f"Door_Jamb_{sx}", (sx * 0.725, 1.10, 3.35), (0.15, 2.20, 0.09), mats["plinth"], bevel=0.008, bevel_segs=2))
        S("Arch_BackDoor", add_box(f"Door_Reveal_{sx}", (sx * 0.635, 1.10, 3.368), (0.05, 2.20, 0.055), mats["plinth"], bevel=0.005))
        S("Arch_BackDoor", add_box(f"Door_Plinth_{sx}", (sx * 0.725, 0.08, 3.342), (0.17, 0.16, 0.11), mats["plinth"], bevel=0.010, bevel_segs=2))
        S("Arch_BackDoor", add_box(f"Door_Impost_{sx}", (sx * 0.725, 2.20, 3.342), (0.175, 0.07, 0.11), mats["plinth"], bevel=0.008, bevel_segs=2))
    S("Arch_BackDoor", _add_arch_ring("Door_Stone_Arch", 0.0, 2.20, 3.305, 3.395, 0.65, 0.80, mats["plinth"], segs=36, chamfer=0.010))
    S("Arch_BackDoor", _add_arch_ring("Door_Stone_Reveal", 0.0, 2.20, 3.340, 3.395, 0.61, 0.66, mats["plinth"], segs=36, chamfer=0.005))
    # Tapered keystone at arch apex
    S("Arch_BackDoor", add_box("Door_Keystone", (0.0, 2.93, 3.338), (0.13, 0.19, 0.105), mats["plinth"], bevel=0.009, bevel_segs=2))

    # Recessed paneled oak door leaf with stiles, rails, moldings, and warm oak raised panels
    S("Arch_BackDoor", add_box("Door_Leaf_Base", (0.0, 1.10, 3.398), (1.24, 2.20, 0.032), mats["wood_dark"], bevel=0.004))
    S("Arch_BackDoor", add_cylinder_between("Door_Arch_Tympanum", (0.0, 2.20, 3.374), (0.0, 2.20, 3.402), 0.615, 0.615, mats["wood_mid"], segs=36))
    for px in (-0.42, -0.21, 0.0, 0.21, 0.42):
        h_tymp = math.sqrt(max(0.05, 0.60 * 0.60 - px * px))
        S("Arch_BackDoor", add_box(f"Door_Tymp_Plank_{px:.2f}", (px, 2.20 + h_tymp * 0.48, 3.368), (0.185, h_tymp * 0.92, 0.014), mats["wood_light"], bevel=0.004, bevel_segs=2))
    for sx in (-1, 1):
        S("Arch_BackDoor", add_box(f"Door_Stile_{sx}", (sx * 0.535, 1.10, 3.368), (0.15, 2.20, 0.026), mats["wood_mid"], bevel=0.005, bevel_segs=2))
    S("Arch_BackDoor", add_box("Door_Mullion_Stile", (0.0, 1.15, 3.368), (0.11, 1.98, 0.026), mats["wood_mid"], bevel=0.005, bevel_segs=2))
    for r_name, ry, rh in [("Bot", 0.11, 0.22), ("Mid", 1.04, 0.14), ("Top", 2.15, 0.12)]:
        S("Arch_BackDoor", add_box(f"Door_Rail_{r_name}", (0.0, ry, 3.366), (1.22, rh, 0.028), mats["wood_mid"], bevel=0.006, bevel_segs=2))
    for row_name, py, ph in [("Low", 0.595, 0.64), ("Up", 1.60, 0.84)]:
        for sx in (-1, 1):
            px = sx * 0.258
            S("Arch_BackDoor", add_box(f"Door_PanelRecess_{row_name}_{sx}", (px, py, 3.377), (0.37, ph, 0.010), mats["wood_dark"], bevel=0.003))
            S("Arch_BackDoor", add_box(f"Door_PanelMold_{row_name}_{sx}", (px, py, 3.371), (0.33, ph - 0.04, 0.012), mats["wood_mid"], bevel=0.005, bevel_segs=2))
            S("Arch_BackDoor", add_box(f"Door_PanelRaise_{row_name}_{sx}", (px, py, 3.365), (0.27, ph - 0.11, 0.014), mats["wood_light"], bevel=0.007, bevel_segs=2))

    # Compact dark wrought-iron strap hinges confined cleanly to the left outer stile (x in [-0.61, -0.46])
    for hy in (0.48, 1.72):
        S("Arch_BackDoor", add_box(f"Door_Hinge_{hy:.2f}", (-0.542, hy, 3.350), (0.110, 0.036, 0.011), mats["iron"], bevel=0.003, bevel_segs=2))
        S("Arch_BackDoor", add_box(f"Door_HingeTip_{hy:.2f}", (-0.486, hy, 3.351), (0.028, 0.028, 0.0095), mats["iron"], bevel=0.002, rot_z=math.pi * 0.25))
        S("Arch_BackDoor", add_cylinder_between(f"Door_HingePin_{hy:.2f}", (-0.602, hy - 0.034, 3.352), (-0.602, hy + 0.034, 3.352), 0.013, 0.013, mats["iron"], segs=14))
        for rx in (-0.574, -0.514):
            S("Arch_BackDoor", add_sphere(f"Door_Rivet_{hy:.2f}_{rx:.2f}", (rx, hy, 3.343), 0.007, mats["iron"], segs=10, rings=6))

    # Refined brass ring knocker on right stile lock rail
    S("Arch_BackDoor", add_lathe("Door_Escutcheon", (0.51, 1.04, 3.352), [(0.0, 0.0), (0.046, 0.0), (0.046, 0.007), (0.032, 0.012), (0.016, 0.016), (0.0, 0.016)], mats["brass"], segs=24, rot_euler=(-math.pi * 0.5, 0.0, 0.0)))
    S("Arch_BackDoor", add_sphere("Door_KnockerBoss", (0.51, 1.04, 3.336), 0.014, mats["brass"], segs=12, rings=8))
    S("Arch_BackDoor", add_torus("Door_RingHandle", (0.51, 0.99, 3.332), 0.040, 0.0072, mats["brass"], major_segs=24, minor_segs=10, rot_euler=(math.pi * 0.5, 0.0, 0.0)))

    # Wall brass sconces (Dormer-side sconces cleanly centered between pilasters: -0.60 between -1.20/0.0, 0.50 between 0.0/1.00)
    for s_name, s_pos, s_dir in [
        ("Sconce_E1", (3.32, 2.05, -0.60), (-1, 0, 0)),
        ("Sconce_E2", (3.32, 2.05, 0.50), (-1, 0, 0)),
        ("Sconce_S1", (-1.15, 2.05, 3.32), (0, 0, -1)),
        ("Sconce_S2", (1.15, 2.05, 3.32), (0, 0, -1)),
    ]:
        S("Arch_Room", add_box(f"{s_name}_Plate", s_pos, (0.025 if s_dir[0] else 0.11, 0.22, 0.11 if s_dir[0] else 0.025), mats["brass"], bevel=0.006))
        arm_end = (s_pos[0] + s_dir[0] * 0.14, s_pos[1] - 0.02, s_pos[2] + s_dir[2] * 0.14)
        arm_mid = (s_pos[0] + s_dir[0] * 0.07, s_pos[1] - 0.075, s_pos[2] + s_dir[2] * 0.07)
        S("Arch_Room", add_tube(f"{s_name}_Arm", [s_pos, arm_mid, arm_end], 0.010, mats["brass"], bevel_res=4, taper_end=0.8))
        S("Arch_Room", add_sphere(f"{s_name}_Boss", s_pos, 0.022, mats["brass"], segs=12, rings=8))
        S("Arch_Room", add_lathe(f"{s_name}_Drip", (arm_end[0], arm_end[1] - 0.012, arm_end[2]), [(0.0, 0.0), (0.040, 0.0), (0.046, 0.008), (0.018, 0.012), (0.0, 0.012)], mats["brass"], segs=18))
        S("Arch_Room", add_lathe(f"{s_name}_Cup", (arm_end[0], arm_end[1], arm_end[2]), [(0.0, 0.0), (0.016, 0.0), (0.020, 0.030), (0.040, 0.070), (0.056, 0.118), (0.052, 0.120), (0.036, 0.074), (0.016, 0.040), (0.0, 0.034)], mats["lamp_shade"], segs=20))
        D(add_sphere(f"{s_name}_Bulb", (arm_end[0], arm_end[1] + 0.048, arm_end[2]), 0.022, mats["glow"], segs=10, rings=6))

    # 7. West Arched Stone Window (-Z) + Movable Curtains (Curtain_Left / Curtain_Right)
    S("Arch_Room", add_box("Window_Sill", (-1.65, 1.03, -3.44), (2.34, 0.06, 0.34), mats["plinth"], bevel=0.012))
    # Recessed reveal liners + sill apron molding
    for rx in (-2.655, -0.645):
        S("Arch_Room", add_box(f"Win_Reveal_{rx:.2f}", (rx, 1.62, -3.455), (0.035, 1.14, 0.20), mats["trim"], bevel=0.006, bevel_segs=2))
    S("Arch_Room", add_box("Win_Sill_Apron", (-1.65, 0.98, -3.42), (2.40, 0.07, 0.20), mats["plinth"], bevel=0.012, bevel_segs=2))
    S("Arch_Room", add_box("Win_Jamb_L", (-2.70, 1.62, -3.46), (0.10, 1.16, 0.22), mats["plinth"], bevel=0.010, bevel_segs=2))
    S("Arch_Room", add_box("Win_Jamb_R", (-0.60, 1.62, -3.46), (0.10, 1.16, 0.22), mats["plinth"], bevel=0.010, bevel_segs=2))
    for sx in (-2.70, -0.60):
        S("Arch_Room", add_box(f"Win_Impost_{sx:.2f}", (sx, 2.18, -3.455), (0.13, 0.06, 0.235), mats["plinth"], bevel=0.008, bevel_segs=2))
    # Smooth flush chamfered semicircular stone architrave + inner reveal + tapered keystone (replaces blocky cubes)
    S("Arch_Room", _add_arch_ring("Win_Stone_Arch", -1.65, 2.18, -3.350, -3.570, 1.03, 1.15, mats["plinth"], segs=40, chamfer=0.010))
    S("Arch_Room", _add_arch_ring("Win_Stone_Reveal", -1.65, 2.18, -3.375, -3.570, 1.00, 1.04, mats["trim"], segs=40, chamfer=0.005))
    S("Arch_Room", add_box("Win_Keystone", (-1.65, 3.27, -3.445), (0.14, 0.17, 0.24), mats["plinth"], bevel=0.010, bevel_segs=2))
    for mx in (-2.00, -1.30):
        S("Arch_Room", add_box(f"Win_Mullion_V_{mx:.2f}", (mx, 2.08, -3.49), (0.034, 2.06, 0.045), mats["wood_dark"], bevel=0.004))
    for my in (1.58, 2.18, 2.70):
        w_bar = 2.04 if my < 2.25 else 1.72
        S("Arch_Room", add_box(f"Win_Mullion_H_{my:.2f}", (-1.65, my, -3.49), (w_bar, 0.032, 0.045), mats["wood_dark"], bevel=0.004))

    D(add_uv_panel("Mesh_WindowGlass", (-1.65, 2.13, -3.555), 2.14, 2.20, mats["glass"], facing="+Z"))

    S("Arch_Room", add_cylinder("Curtain_Rod", (-1.65, 3.30, -3.28), 0.014, 0.014, 2.74, mats["brass"], segs=16, rot_euler=(0.0, math.pi * 0.5, 0.0)))
    for ex in (-3.02, -0.28):
        S("Arch_Room", add_sphere(f"Rod_Finial_{ex:.1f}", (ex, 3.30, -3.28), 0.028, mats["brass"], segs=14, rings=10))
    for bx in (-2.98, -0.32):
        S("Arch_Room", add_box(f"Rod_Bracket_{bx:.2f}", (bx, 3.30, -3.36), (0.025, 0.025, 0.16), mats["brass"], bevel=0.006))
    for i in range(11):
        rx = -2.88 + i * (2.50 / 10.0)
        S("Arch_Room", add_torus(f"Curtain_Ring_{i}", (rx, 3.30, -3.28), 0.027, 0.0048, mats["brass"], major_segs=18, minor_segs=6, rot_euler=(0.0, math.pi * 0.5, 0.0)))
    # Dynamic curtains: anchor at outer rod edge; closed scale.x = 3.05 -> reaches -1.639 / -1.661 (2.2 cm overlap, zero gap)
    D(add_curtain_drape("Curtain_Left", -2.92, 3.28, 1.06, -3.262, 0.42, 1.0, mats["curtain"]))
    D(add_curtain_drape("Curtain_Right", -0.38, 3.28, 1.06, -3.238, 0.42, -1.0, mats["curtain"]))

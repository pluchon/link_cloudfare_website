"""Furniture, bookshelf (exact src/features/study-room/books.ts coords), desk, CRT TV, gallery, and lounge."""
from __future__ import annotations

import math
import bpy
import bmesh
from .joinery import build_bookcase, build_writing_desk
from .utils import (
    add_botanical_leaf,
    add_box,
    add_cylinder,
    add_cylinder_between,
    add_ergonomic_mouse,
    add_lathe,
    add_mechanical_keyboard,
    add_plush_cushion,
    add_sphere,
    add_throw_pillow,
    add_torus,
    add_tube,
    add_uv_panel,
    link_obj,
    local_pt,
    mark_uv_prio,
    set_smooth,
)


def build_furniture(mats: dict[str, bpy.types.Material], S, D) -> None:
    # 1. Window sill planter & sakura vase
    S("Decor_Lounge", add_lathe("Sill_Pot", (-2.46, 1.035, -3.40), [(0.0, 0.0), (0.052, 0.0), (0.068, 0.07), (0.072, 0.112), (0.068, 0.120), (0.061, 0.120), (0.056, 0.105), (0.0, 0.105)], mats["ceramic"], segs=24))
    S("Decor_Lounge", add_lathe("Sill_Soil", (-2.46, 1.132, -3.40), [(0.0, 0.014), (0.036, 0.010), (0.057, 0.002)], mats["soil"], segs=18))
    for i in range(6):
        ang = (i / 6) * math.tau + 0.25
        sc_len = 0.068 + (i % 2) * 0.016
        S("Decor_Lounge", add_tube(f"Sill_Stem_{i}", [(-2.46, 1.14, -3.40), (-2.46 + math.cos(ang) * 0.025, 1.175 + (i % 2) * 0.012, -3.40 + math.sin(ang) * 0.025)], 0.0035, mats["plant"], taper_end=0.7))
        S("Decor_Lounge", add_botanical_leaf(f"Sill_Leaf_{i}", (-2.46 + math.cos(ang) * 0.025, 1.175 + (i % 2) * 0.012, -3.40 + math.sin(ang) * 0.025), yaw=-ang + math.pi * 0.5, pitch=0.38, length=sc_len, width=sc_len * 0.62, droop=0.016, mat=mats["plant"], arch_cup=0.008, thickness=0.0025, cols=5, rows=5))

    S("Decor_Lounge", add_lathe("Sakura_Vase", (-0.82, 1.035, -3.40), [(0.0, 0.0), (0.042, 0.0), (0.062, 0.07), (0.054, 0.14), (0.026, 0.19), (0.032, 0.21), (0.024, 0.21), (0.02, 0.18)], mats["ceramic"], segs=24))
    S("Decor_Lounge", add_tube("Sakura_Branch", [(-0.82, 1.21, -3.40), (-0.79, 1.32, -3.38), (-0.72, 1.42, -3.35)], 0.006, mats["wood_dark"]))
    for idx, pos in enumerate([(-0.79, 1.34, -3.37), (-0.74, 1.41, -3.35), (-0.71, 1.45, -3.34), (-0.83, 1.30, -3.39)]):
        S("Decor_Lounge", add_sphere(f"Sakura_Blossom_{idx}", pos, 0.024, mats["pink"], scale=(1.1, 0.65, 1.1), segs=10, rings=6))

    # 2. Study Desk (Hotspot_Desk_About) + Lamp + Brass Clock + Ergonomic Chair
    build_writing_desk(mats, S)

    S("Hotspot_Desk_About", add_box("Mon_Base", (-2.04, 0.772, -3.14), (0.21, 0.014, 0.16), mats["steel"], bevel=0.005))
    S("Hotspot_Desk_About", add_box("Mon_Neck", (-2.04, 0.87, -3.17), (0.044, 0.20, 0.03), mats["steel"], bevel=0.006))
    S("Hotspot_Desk_About", add_box("Mon_Body", (-2.04, 1.07, -3.13), (0.68, 0.41, 0.028), mats["steel"], bevel=0.008))
    S("Hotspot_Desk_About", add_box("Mon_Webcam", (-2.04, 1.28, -3.122), (0.055, 0.016, 0.022), mats["plinth"], bevel=0.004))
    D(add_uv_panel("Screen_Monitor", (-2.04, 1.07, -3.114), 0.64, 0.37, mats["screen_mon"], facing="+Z"))

    S("Hotspot_Desk_About", add_box("Desk_Speaker", (-1.59, 0.845, -3.13), (0.115, 0.165, 0.125), mats["wood_mid"], bevel=0.01))
    S("Hotspot_Desk_About", add_cylinder("Speaker_Woofer", (-1.59, 0.818, -3.066), 0.036, 0.036, 0.012, mats["steel"], segs=22, rot_euler=(math.pi * 0.5, 0.0, 0.0)))
    S("Hotspot_Desk_About", add_cylinder("Speaker_Tweeter", (-1.59, 0.892, -3.066), 0.017, 0.017, 0.010, mats["brass"], segs=18, rot_euler=(math.pi * 0.5, 0.0, 0.0)))

    kb_pos = (-2.06, 0.769, -2.87)
    S("Hotspot_Desk_About", add_box("KB_Case", (kb_pos[0], kb_pos[1] + 0.011, kb_pos[2]), (0.352, 0.020, 0.126), mats["trim"], bevel=0.006, bevel_segs=2, rot_x=0.085))
    S("Hotspot_Desk_About", add_box("KB_Plate", (kb_pos[0], kb_pos[1] + 0.017, kb_pos[2]), (0.332, 0.008, 0.106), mats["steel"], bevel=0.002, rot_x=0.085))
    S("Hotspot_Desk_About", add_mechanical_keyboard(kb_pos, mats))
    S("Hotspot_Desk_About", add_box("KB_WristRest", (kb_pos[0], kb_pos[1] + 0.007, kb_pos[2] + 0.092), (0.35, 0.013, 0.056), mats["wood_mid"], bevel=0.005))
    S("Hotspot_Desk_About", add_tube("KB_CoiledCable", [(kb_pos[0] - 0.10, kb_pos[1] + 0.014, kb_pos[2] - 0.064), (kb_pos[0] - 0.09, kb_pos[1] + 0.010, kb_pos[2] - 0.098), (kb_pos[0] - 0.04, kb_pos[1] + 0.010, kb_pos[2] - 0.100), (kb_pos[0] + 0.01, kb_pos[1] + 0.010, kb_pos[2] - 0.098), (kb_pos[0] + 0.03, kb_pos[1] + 0.010, kb_pos[2] - 0.17)], 0.0045, mats["curtain"]))

    for m_obj in add_ergonomic_mouse((-1.73, 0.769, -2.86), mats):
        S("Hotspot_Desk_About", mark_uv_prio(m_obj, 2))

    S("Hotspot_Desk_About", mark_uv_prio(add_cylinder("Pink_Mug_Coaster", (-0.84, 0.767, -2.62), 0.052, 0.054, 0.007, mats["wood_mid"], segs=22, bevel_caps=0.002), 2))
    S("Hotspot_Desk_About", mark_uv_prio(add_lathe("Pink_Mug", (-0.84, 0.770, -2.62), [(0.0, 0.0), (0.038, 0.0), (0.044, 0.088), (0.039, 0.092), (0.035, 0.084), (0.033, 0.014), (0.0, 0.014)], mats["pink"], segs=24), 2))
    S("Hotspot_Desk_About", mark_uv_prio(add_cylinder("Pink_Mug_Latte", (-0.84, 0.842, -2.62), 0.034, 0.034, 0.004, mats["trim"], segs=20), 2))
    S("Hotspot_Desk_About", mark_uv_prio(add_tube("Pink_Mug_Handle", [(-0.80, 0.840, -2.62), (-0.77, 0.820, -2.62), (-0.80, 0.790, -2.62)], 0.007, mats["pink"], bevel_res=3), 2))

    S("Hotspot_Desk_About", mark_uv_prio(add_lathe("Desk_PenCup", (-2.50, 0.7625, -2.68), [(0.0, 0.0), (0.034, 0.0), (0.038, 0.092), (0.033, 0.094), (0.030, 0.086), (0.030, 0.012), (0.0, 0.012)], mats["ceramic"], segs=24), 2))
    for px, pz, rx, rz, mkey in [(-2.51, -2.69, 0.14, 0.08, "pink"), (-2.49, -2.67, -0.10, 0.15, "brass"), (-2.50, -2.66, 0.06, -0.14, "curtain")]:
        S("Hotspot_Desk_About", mark_uv_prio(add_cylinder_between(f"Desk_Pen_{mkey}", (px, 0.78, pz), (px + rx * 0.12, 0.90, pz + rz * 0.12), 0.0045, 0.004, mats[mkey], segs=8), 2))

    lamp_b = (-2.58, 0.780, -3.02)
    lamp_e1 = (-2.64, 1.03, -2.97)
    lamp_w = (-2.51, 1.22, -2.81)
    lamp_cap = (-2.50, 1.18, -2.78)
    S("Hotspot_Lamp", mark_uv_prio(add_cylinder("Lamp_Base", (-2.58, 0.776, -3.02), 0.070, 0.078, 0.024, mats["brass"], segs=22, bevel_caps=0.005), 2))
    S("Hotspot_Lamp", mark_uv_prio(add_cylinder_between("Lamp_Arm_Lower", lamp_b, lamp_e1, 0.0085, 0.0085, mats["brass"], segs=12), 2))
    S("Hotspot_Lamp", mark_uv_prio(add_sphere("Lamp_Joint_Elbow", lamp_e1, 0.015, mats["steel"], segs=12, rings=8), 2))
    S("Hotspot_Lamp", mark_uv_prio(add_cylinder_between("Lamp_Arm_Upper", lamp_e1, lamp_w, 0.008, 0.008, mats["brass"], segs=12), 2))
    S("Hotspot_Lamp", mark_uv_prio(add_sphere("Lamp_Joint_Wrist", lamp_w, 0.013, mats["steel"], segs=12, rings=8), 2))
    S("Hotspot_Lamp", mark_uv_prio(add_cylinder_between("Lamp_Arm_Neck", lamp_w, lamp_cap, 0.0075, 0.0075, mats["brass"], segs=12), 2))
    S("Hotspot_Lamp", mark_uv_prio(add_cylinder_between("Lamp_ShadeCap", lamp_cap, (-2.50, 1.155, -2.78), 0.022, 0.025, mats["brass"], segs=16), 2))
    D(add_lathe("Mesh_LampShade", (-2.50, 1.045, -2.78), [(0.094, 0.0), (0.068, 0.088), (0.024, 0.125), (0.0, 0.125), (0.0, 0.119), (0.022, 0.119), (0.064, 0.084), (0.089, 0.0)], mats["lamp_shade"], segs=26))
    D(add_sphere("Desk_Lamp_Bulb", (-2.50, 1.075, -2.78), 0.028, mats["glow"], segs=10, rings=6))

    clk_x, clk_y, clk_z = -1.32, 0.763, -3.12
    S("Hotspot_Clock", mark_uv_prio(add_box("Clock_Plinth", (clk_x, clk_y + 0.012, clk_z), (0.17, 0.024, 0.095), mats["wood_dark"], bevel=0.005), 2))
    S("Hotspot_Clock", mark_uv_prio(add_box("Clock_Body", (clk_x, clk_y + 0.085, clk_z), (0.132, 0.125, 0.070), mats["brass"], bevel=0.010, bevel_segs=2), 2))
    S("Hotspot_Clock", mark_uv_prio(add_cylinder_between("Clock_Dome", (clk_x, clk_y + 0.145, clk_z - 0.030), (clk_x, clk_y + 0.145, clk_z + 0.030), 0.064, 0.064, mats["brass"], segs=22), 2))
    S("Hotspot_Clock", mark_uv_prio(add_torus("Clock_Bezel", (clk_x, clk_y + 0.115, clk_z + 0.038), 0.048, 0.006, mats["brass"], major_segs=24, minor_segs=8, rot_euler=(math.pi * 0.5, 0.0, 0.0)), 2))
    S("Hotspot_Clock", mark_uv_prio(add_cylinder_between("Clock_Dial", (clk_x, clk_y + 0.115, clk_z + 0.034), (clk_x, clk_y + 0.115, clk_z + 0.040), 0.044, 0.044, mats["ceramic"], segs=24), 2))
    S("Hotspot_Clock", mark_uv_prio(add_cylinder_between("Clock_Hand_H", (clk_x, clk_y + 0.115, clk_z + 0.042), (clk_x - 0.018, clk_y + 0.130, clk_z + 0.042), 0.0024, 0.0014, mats["steel"], segs=6), 2))
    S("Hotspot_Clock", mark_uv_prio(add_cylinder_between("Clock_Hand_M", (clk_x, clk_y + 0.115, clk_z + 0.043), (clk_x + 0.024, clk_y + 0.138, clk_z + 0.043), 0.0018, 0.0010, mats["steel"], segs=6), 2))
    S("Hotspot_Clock", mark_uv_prio(add_sphere("Clock_CenterPin", (clk_x, clk_y + 0.115, clk_z + 0.043), 0.004, mats["brass"], segs=8, rings=6), 2))
    S("Hotspot_Clock", mark_uv_prio(add_torus("Clock_TopRing", (clk_x, clk_y + 0.222, clk_z), 0.018, 0.004, mats["brass"], major_segs=16, minor_segs=6, rot_euler=(math.pi * 0.5, 0.0, 0.0)), 2))

    chair_cx, chair_cz, chair_ry = -1.78, -2.02, 0.34
    S("Decor_Lounge", add_cylinder("Chair_Stem", (chair_cx, 0.25, chair_cz), 0.022, 0.026, 0.36, mats["steel"], segs=16))
    S("Decor_Lounge", add_cylinder("Chair_Stem_Collar", (chair_cx, 0.22, chair_cz), 0.028, 0.028, 0.08, mats["brass"], segs=16))
    for k in range(5):
        a = (k / 5) * math.tau + chair_ry
        tip_x, tip_z = chair_cx + math.sin(a) * 0.25, chair_cz + math.cos(a) * 0.25
        S("Decor_Lounge", add_cylinder_between(f"Chair_Foot_{k}", (chair_cx, 0.09, chair_cz), (tip_x, 0.06, tip_z), 0.018, 0.013, mats["steel"], segs=12))
        wt_x, wt_z = math.cos(a) * 0.012, -math.sin(a) * 0.012
        S("Decor_Lounge", add_cylinder_between(f"Chair_Caster_{k}", (tip_x - wt_x, 0.024, tip_z - wt_z), (tip_x + wt_x, 0.024, tip_z + wt_z), 0.022, 0.022, mats["plinth"], segs=14))
    S("Decor_Lounge", add_plush_cushion("Chair_Seat", (chair_cx, 0.47, chair_cz), (0.50, 0.085, 0.48), mats["upholstery"], (0.0, 0.0, chair_ry)))
    for s in (-1, 1):
        S("Decor_Lounge", add_cylinder_between(f"Chair_ArmPost_{s}", local_pt((chair_cx, 0.46, chair_cz), chair_ry, (s * 0.24, 0.0, 0.02)), local_pt((chair_cx, 0.62, chair_cz), chair_ry, (s * 0.25, 0.0, 0.02)), 0.011, 0.011, mats["brass"], segs=10))
        S("Decor_Lounge", add_box(f"Chair_ArmPad_{s}", local_pt((chair_cx, 0.625, chair_cz), chair_ry, (s * 0.25, 0.0, -0.02)), (0.044, 0.022, 0.24), mats["wood_mid"], bevel=0.008, rot_y=chair_ry))
    S("Decor_Lounge", add_plush_cushion("Chair_Velvet", local_pt((chair_cx,.74,chair_cz),
        chair_ry, (0,0,.257)), (.36,.35,.036), mats["velvet"], (.12,0,chair_ry)))
    for center, radius in [((-2.50,1.045,-2.78),.092), ((1.90,1.70,-.38),.203)]:
        S("Decor_Lounge", add_torus("Shade_Hem", center, radius, .004, mats["brass"], major_segs=28, minor_segs=6))
    S("Decor_Lounge", add_box("Chair_Back_Shell", local_pt((chair_cx, 0.74, chair_cz), chair_ry, (0.0, 0.0, 0.23)), (0.42, 0.42, 0.044), mats["wood_light"], bevel=0.016, bevel_segs=2, rot_y=chair_ry, rot_x=0.12))
    for s in (-1, 1):
        S("Decor_Lounge", add_box(f"Chair_Back_Wing_{s}", local_pt((chair_cx, 0.74, chair_cz), chair_ry, (s * 0.22, 0.0, 0.19)), (0.085, 0.39, 0.040), mats["wood_light"], bevel=0.012, bevel_segs=2, rot_y=chair_ry - s * 0.42, rot_x=0.12))
    S("Decor_Lounge", add_plush_cushion("Chair_Back_Pad", local_pt((chair_cx, 0.74, chair_cz), chair_ry, (0.0, 0.0, 0.19)), (0.41, 0.36, 0.044), mats["upholstery"], (0.12, 0.0, chair_ry)))

    # 3. 5-Section Oak Bookshelf (EXACT src/features/study-room/books.ts coords!)
    build_bookcase(mats, S)

    for pname, ppos, pmat in [
        ("Plate_Shelf_0", (-2.908, 1.82, -1.69), mats["plate0"]),
        ("Plate_Shelf_1", (-2.908, 1.82, -0.41), mats["plate1"]),
        ("Plate_Shelf_2", (-2.908, 0.98, -1.69), mats["plate2"]),
        ("Plate_Shelf_3", (-2.908, 0.98, -0.41), mats["plate3"]),
        ("Plate_Shelf_4", (-2.908, 0.14, -1.05), mats["plate4"]),
    ]:
        D(add_uv_panel(pname, ppos, 0.34, 0.082, pmat, facing="+X"))

    for idx, (ly, lz, lw) in enumerate([(2.61, -1.69, 1.14), (2.61, -0.41, 1.14), (1.79, -1.69, 1.14), (1.79, -0.41, 1.14), (0.95, -1.05, 2.40)]):
        D(add_box(f"Shelf_LED_{idx}", (-3.02, ly, lz), (0.016, 0.012, lw), mats["glow"], bevel=0.0))

    # Shelf props (scroll cup, tool box, mini armillary, succulent, kitty)
    S("Decor_Lounge", mark_uv_prio(add_lathe("Prop_Proj_Cup", (-3.12, 1.84, -1.20), [(0.0, 0.0), (0.049, 0.0), (0.054, 0.012), (0.056, 0.140), (0.053, 0.155), (0.047, 0.155), (0.044, 0.144), (0.043, 0.018), (0.0, 0.018)], mats["wood_dark"], segs=28), 2))
    for r_name, r_pos, r_h, r_rot, band_h in [("Prop_Proj_Roll_0", (-3.106, 1.862, -1.212), 0.235, (-0.03, -0.04, 0.0), 0.165), ("Prop_Proj_Roll_1", (-3.132, 1.862, -1.186), 0.195, (0.04, 0.03, 0.0), 0.135)]:
        S("Decor_Lounge", mark_uv_prio(add_lathe(r_name, r_pos, [(0.0, 0.0), (0.0145, 0.0), (0.0155, r_h * 0.92), (0.0145, r_h), (0.0105, r_h), (0.0095, r_h * 0.72), (0.0, r_h * 0.72)], mats["ceramic"], segs=20, rot_euler=r_rot), 2))
        S("Decor_Lounge", mark_uv_prio(add_lathe(f"{r_name}_Band", r_pos, [(0.0154, band_h), (0.0166, band_h + 0.002), (0.0166, band_h + 0.012), (0.0154, band_h + 0.014)], mats["brass"], segs=18, rot_euler=r_rot), 2))

    S("Decor_Lounge", mark_uv_prio(add_box("Prop_Tool_Box", (-3.12, 1.895, 0.08), (0.20, 0.11, 0.18), mats["steel"], bevel=0.012), 2))
    S("Decor_Lounge", mark_uv_prio(add_cylinder("Prop_Tool_Handle", (-3.12, 1.965, 0.08), 0.008, 0.008, 0.09, mats["brass"], segs=12, rot_euler=(math.pi * 0.5, 0.0, 0.0)), 2))

    arm_c = (-3.12, 1.12, -1.20)
    S("Decor_Lounge", mark_uv_prio(add_cylinder("Prop_Exp_Base", (-3.12, 1.018, -1.20), 0.050, 0.062, 0.036, mats["wood_dark"], segs=24), 2))
    S("Decor_Lounge", mark_uv_prio(add_cylinder_between("Prop_Exp_Stem", (-3.12, 1.034, -1.20), (-3.12, 1.175, -1.20), 0.007, 0.005, mats["brass"], segs=12), 2))
    S("Decor_Lounge", mark_uv_prio(add_torus("Prop_Exp_RingOuter", arm_c, 0.056, 0.0045, mats["brass"], rot_euler=(math.pi * 0.5, 0.0, 0.0)), 2))
    S("Decor_Lounge", mark_uv_prio(add_torus("Prop_Exp_RingEq", arm_c, 0.048, 0.004, mats["brass"], rot_euler=(0.38, 0.2, 0.65)), 2))
    S("Decor_Lounge", mark_uv_prio(add_sphere("Prop_Exp_Core", arm_c, 0.018, mats["brass"], segs=16, rings=12), 2))

    S("Decor_Lounge", mark_uv_prio(add_lathe("Prop_Daily_Pot", (-3.12, 1.00, 0.08), [(0.0, 0.0), (0.040, 0.0), (0.052, 0.06), (0.054, 0.086), (0.049, 0.092), (0.043, 0.086), (0.041, 0.075), (0.0, 0.075)], mats["pink"], segs=36), 2))
    S("Decor_Lounge", mark_uv_prio(add_cylinder("Prop_Daily_Soil", (-3.12, 1.080, 0.08), 0.042, 0.042, 0.010, mats["soil"], segs=20), 2))
    for ring_idx, (num_p, rad_r, y_p, leaf_l, tilt_p) in enumerate([(7, 0.018, 1.088, 0.036, 0.28), (5, 0.007, 1.096, 0.026, 0.72)]):
        for p_i in range(num_p):
            ang = (p_i / num_p) * math.tau + ring_idx * 0.45
            S("Decor_Lounge", mark_uv_prio(add_botanical_leaf(f"Succ_Leaf_{ring_idx}_{p_i}", (-3.12 + math.cos(ang) * rad_r, y_p, 0.08 + math.sin(ang) * rad_r), yaw=-ang + math.pi * 0.5, pitch=tilt_p, length=leaf_l, width=leaf_l * 0.65, droop=-0.006, mat=mats["plant"], arch_cup=0.006, thickness=0.003, cols=5, rows=5), 2))

    kitty_z = -0.62
    S("Decor_Lounge", mark_uv_prio(add_lathe("Kitty_Body", (-3.12, 0.16, kitty_z), [(0.0, 0.0), (0.056, 0.0), (0.080, 0.032), (0.086, 0.078), (0.074, 0.128), (0.050, 0.162), (0.0, 0.168)], mats["ceramic"], segs=24), 2))
    S("Decor_Lounge", mark_uv_prio(add_sphere("Kitty_Head", (-3.12, 0.398, kitty_z), 0.088, mats["ceramic"], scale=(0.94, 0.90, 1.05), segs=24, rings=16), 2))
    for s in (-1, 1):
        S("Decor_Lounge", mark_uv_prio(add_lathe(f"Kitty_Ear_{s}", (-3.12, 0.438, kitty_z + s * 0.052), [(0.028, 0.0), (0.026, 0.024), (0.017, 0.052), (0.008, 0.068), (0.0, 0.072)], mats["ceramic"], segs=16, rot_euler=(s * 0.24, 0.0, 0.0)), 2))
        S("Decor_Lounge", mark_uv_prio(add_sphere(f"Kitty_EarPad_{s}", (-3.097, 0.465, kitty_z + s * 0.055), 0.016, mats["pink"], scale=(0.42, 0.95, 0.65), segs=12, rings=8, rot_euler=(s * 0.24, 0.0, 0.0)), 2))
        S("Decor_Lounge", mark_uv_prio(add_sphere(f"Kitty_Eye_{s}", (-3.040, 0.408, kitty_z + s * 0.033), 0.0088, mats["steel"], scale=(0.55, 1.15, 0.92), segs=12, rings=8), 2))
        S("Decor_Lounge", mark_uv_prio(add_sphere(f"Kitty_Bow_Loop_{s}", (-3.047, 0.319, kitty_z + s * 0.018), 0.013, mats["pink"], scale=(0.55, 0.88, 1.25), segs=12, rings=8, rot_euler=(s * 0.18, 0.0, 0.0)), 2))
    S("Decor_Lounge", mark_uv_prio(add_sphere("Kitty_Nose", (-3.035, 0.388, kitty_z), 0.0062, mats["pink"], scale=(0.65, 0.78, 1.25), segs=12, rings=8), 2))
    S("Decor_Lounge", mark_uv_prio(add_sphere("Kitty_Bell", (-3.036, 0.298, kitty_z), 0.0105, mats["brass"], segs=12, rings=8), 2))
    # Round front paws, tucked little front arms/hands, tucked hind feet, curled tail, ribbon collar & bow knot
    for s in (-1, 1):
        S("Decor_Lounge", mark_uv_prio(add_sphere(f"Kitty_FrontPaw_{s}", (-3.058, 0.184, kitty_z + s * 0.036), 0.028, mats["ceramic"], scale=(1.22, 0.58, 0.90), segs=14, rings=10), 2))
        S("Decor_Lounge", mark_uv_prio(add_sphere(f"Kitty_PawPad_{s}", (-3.032, 0.178, kitty_z + s * 0.036), 0.009, mats["pink"], scale=(0.5, 0.5, 0.9), segs=8, rings=6), 2))
        # Cute little tucked arms & paws (smooth tapered tube, zero seam/z-fight)
        sh_p = (-3.102, 0.295, kitty_z + s * 0.056)
        mid_p = (-3.070, 0.272, kitty_z + s * 0.048)
        hd_p = (-3.046, 0.248, kitty_z + s * 0.036)
        S("Decor_Lounge", mark_uv_prio(add_tube(f"Kitty_Arm_{s}", [sh_p, mid_p, hd_p], 0.017, mats["ceramic"], bevel_res=4, taper_end=0.88), 2))
        S("Decor_Lounge", mark_uv_prio(add_sphere(f"Kitty_ArmHand_{s}", (-3.042, 0.246, kitty_z + s * 0.034), 0.0175, mats["ceramic"], scale=(1.10, 0.85, 0.95), segs=14, rings=10), 2))
        S("Decor_Lounge", mark_uv_prio(add_sphere(f"Kitty_ArmPad_{s}", (-3.028, 0.245, kitty_z + s * 0.034), 0.0068, mats["pink"], scale=(0.50, 0.72, 0.82), segs=8, rings=6), 2))
        S("Decor_Lounge", mark_uv_prio(add_sphere(f"Kitty_HindFoot_{s}", (-3.118, 0.190, kitty_z + s * 0.082), 0.036, mats["ceramic"], scale=(1.45, 0.62, 0.85), segs=14, rings=10), 2))
    S("Decor_Lounge", mark_uv_prio(add_tube("Kitty_Tail", [(-3.196, 0.23, kitty_z + 0.01), (-3.18, 0.190, kitty_z + 0.085), (-3.12, 0.182, kitty_z + 0.125), (-3.060, 0.184, kitty_z + 0.100), (-3.050, 0.194, kitty_z + 0.062)], 0.017, mats["ceramic"], bevel_res=4, taper_end=0.75), 2))
    S("Decor_Lounge", mark_uv_prio(add_sphere("Kitty_TailTip", (-3.050, 0.194, kitty_z + 0.062), 0.013, mats["pink"], segs=10, rings=8), 2))
    S("Decor_Lounge", mark_uv_prio(add_torus("Kitty_Ribbon", (-3.12, 0.318, kitty_z), 0.058, 0.0085, mats["pink"], major_segs=28, minor_segs=6), 2))
    S("Decor_Lounge", mark_uv_prio(add_sphere("Kitty_BowKnot", (-3.056, 0.322, kitty_z), 0.0095, mats["pink"], segs=10, rings=8), 2))

    # 4. Calendar & Vintage Real-Time Wall Clock (centered at z=0.635 between bookcase right edge z=0.32 & Pilaster_L_1.00 z=0.95)
    wc_x, wc_y, wc_z = -3.368, 2.66, 0.635
    S("Decor_Lounge", mark_uv_prio(add_cylinder_between("Wall_Clock_WoodBack", (wc_x - 0.016, wc_y, wc_z), (wc_x + 0.016, wc_y, wc_z), 0.228, 0.220, mats["wood_dark"], segs=36), 2))
    S("Decor_Lounge", mark_uv_prio(add_torus("Wall_Clock_WoodRim", (wc_x + 0.014, wc_y, wc_z), 0.215, 0.016, mats["wood_mid"], major_segs=36, minor_segs=10, rot_euler=(0.0, math.pi * 0.5, 0.0)), 2))
    S("Decor_Lounge", mark_uv_prio(add_torus("Wall_Clock_Bezel", (wc_x + 0.025, wc_y, wc_z), 0.198, 0.012, mats["brass"], major_segs=36, minor_segs=10, rot_euler=(0.0, math.pi * 0.5, 0.0)), 2))
    S("Decor_Lounge", mark_uv_prio(add_cylinder_between("Wall_Clock_CrownStem", (wc_x + 0.008, wc_y + 0.220, wc_z), (wc_x + 0.008, wc_y + 0.252, wc_z), 0.020, 0.012, mats["brass"], segs=16), 2))
    S("Decor_Lounge", mark_uv_prio(add_torus("Wall_Clock_CrownRing", (wc_x + 0.008, wc_y + 0.270, wc_z), 0.022, 0.005, mats["brass"], major_segs=20, minor_segs=8, rot_euler=(0.0, math.pi * 0.5, 0.0)), 2))
    for h_i in range(12):
        ha = (h_i / 12.0) * math.tau
        S("Decor_Lounge", mark_uv_prio(add_sphere(f"Wall_Clock_Stud_{h_i}", (wc_x + 0.030, wc_y + math.cos(ha) * 0.168, wc_z + math.sin(ha) * 0.168), 0.0055, mats["brass"], segs=8, rings=6), 2))
    # Circular UV dial disc (never pokes outside round bezel)
    bm_dial = bmesh.new()
    dial_r, dial_segs = 0.190, 36
    c_v = bm_dial.verts.new((0.0, 0.0, 0.0))
    ring_v = []
    for di in range(dial_segs):
        da = (di / dial_segs) * math.tau
        ring_v.append(bm_dial.verts.new((0.0, math.cos(da) * dial_r, math.sin(da) * dial_r)))
    uv_dial = bm_dial.loops.layers.uv.verify()
    for di in range(dial_segs):
        ni = (di + 1) % dial_segs
        f = bm_dial.faces.new((c_v, ring_v[di], ring_v[ni]))
        a0, a1 = (di / dial_segs) * math.tau, (ni / dial_segs) * math.tau
        uvs = [(0.5, 0.5), (0.5 + 0.49 * math.cos(a0), 0.5 + 0.49 * math.sin(a0)), (0.5 + 0.49 * math.cos(a1), 0.5 + 0.49 * math.sin(a1))]
        for loop, uv in zip(f.loops, uvs):
            loop[uv_dial].uv = uv
    bmesh.ops.recalc_face_normals(bm_dial, faces=list(bm_dial.faces))
    me_dial = bpy.data.meshes.new("Wall_Clock_Face")
    bm_dial.to_mesh(me_dial)
    bm_dial.free()
    me_dial.uv_layers[0].name = "UVMap"
    set_smooth(me_dial, False)
    me_dial.materials.append(mats["wall_clock_dial"])
    dial_obj = link_obj(bpy.data.objects.new("Wall_Clock_Face", me_dial))
    dial_obj.location = (wc_x + 0.026, -wc_z, wc_y)
    dial_obj["_keep_uv0"] = 1
    D(dial_obj)

    S("Decor_Lounge", mark_uv_prio(add_sphere("Wall_Clock_CenterPin", (wc_x + 0.044, wc_y, wc_z), 0.009, mats["brass"], segs=12, rings=8), 2))
    # Standalone rotatable 3D hands pivoted at exact clock center (pointing +Z in Blender = +Y in Three.js)
    for h_name, h_px, h_len, h_w, h_mat in [
        ("Wall_Clock_HourHand", wc_x + 0.033, 0.095, 0.011, mats["iron"]),
        ("Wall_Clock_MinuteHand", wc_x + 0.037, 0.136, 0.008, mats["iron"]),
        ("Wall_Clock_SecondHand", wc_x + 0.041, 0.148, 0.0042, mats["crimson"]),
    ]:
        h_obj = add_box(h_name, (0.0, 0.0, 0.0), (0.004, h_len, h_w), h_mat, bevel=0.001)
        for v in h_obj.data.vertices:
            v.co.z += h_len * 0.36
        h_obj.data.update()
        h_obj.location = (h_px, -wc_z, wc_y)
        D(h_obj)

    S("Hotspot_Cal_Notice", add_box("Cal_TopBar", (-3.36, 2.18, 0.635), (0.04, 0.048, 0.52), mats["wood_mid"], bevel=0.008))
    S("Hotspot_Cal_Notice", add_box("Cal_Pad", (-3.365, 1.88, 0.635), (0.026, 0.58, 0.44), mats["trim"], bevel=0.004))
    D(add_uv_panel("Face_Calendar", (-3.348, 1.88, 0.635), 0.43, 0.57, mats["face_cal"], facing="+X"))
    S("Decor_Lounge", add_box("Stool_Top", (-3.12, 0.42, 0.635), (0.38, 0.038, 0.50), mats["wood_light"], bevel=0.01))
    for lx, lz in ((-3.26, 0.435), (-2.98, 0.435), (-3.26, 0.835), (-2.98, 0.835)):
        S("Decor_Lounge", add_cylinder(f"Stool_Leg_{lx:.2f}_{lz:.2f}", (lx, 0.21, lz), 0.02, 0.014, 0.42, mats["wood_mid"], segs=14))

    S("Hotspot_TV_Game", add_box("TV_Cred_Top", (-3.08, 0.545, 2.06), (0.54, 0.03, 1.48), mats["wood_light"], bevel=0.009, bevel_segs=2))
    S("Hotspot_TV_Game", add_box("TV_Cred_Bot", (-3.08, 0.215, 2.06), (0.54, 0.03, 1.48), mats["wood_light"], bevel=0.009, bevel_segs=2))
    S("Hotspot_TV_Game", add_box("TV_Cred_Back", (-3.335, 0.38, 2.06), (0.03, 0.30, 1.44), mats["wood_mid"], bevel=0.004))
    S("Hotspot_TV_Game", add_box("TV_Cred_SideL", (-3.08, 0.38, 1.335), (0.54, 0.30, 0.03), mats["wood_light"], bevel=0.008))
    S("Hotspot_TV_Game", add_box("TV_Cred_SideR", (-3.08, 0.38, 2.785), (0.54, 0.30, 0.03), mats["wood_light"], bevel=0.008))
    for d_idx, dz_c in enumerate((1.555, 2.565)):
        S("Hotspot_TV_Game", add_box(f"TV_Door_{d_idx}", (-2.818, 0.38, dz_c), (0.022, 0.292, 0.405), mats["wood_mid"], bevel=0.005))
        for sl in (-0.14, -0.07, 0.0, 0.07, 0.14):
            S("Hotspot_TV_Game", add_box(f"TV_Slat_{d_idx}_{sl:.2f}", (-2.804, 0.38, dz_c + sl), (0.008, 0.255, 0.028), mats["wood_light"], bevel=0.0))
    for lx, lz in ((-3.28, 1.40), (-2.88, 1.40), (-3.28, 2.72), (-2.88, 2.72)):
        S("Hotspot_TV_Game", add_cylinder(f"TV_Leg_{lx:.2f}_{lz:.2f}", (lx, 0.108, lz), 0.024, 0.015, 0.184, mats["wood_mid"], segs=14))
        S("Hotspot_TV_Game", add_cylinder(f"TV_LegFoot_{lx:.2f}_{lz:.2f}", (lx, 0.014, lz), 0.015, 0.013, 0.028, mats["brass"], segs=14))

    tv_o, tv_ry = (-3.07, 0.84, 2.12), -0.14
    tv_p = lambda lx, ly, lz: local_pt(tv_o, tv_ry, (lx, ly, lz))
    S("Hotspot_TV_Game", add_box("TV_Housing", tv_p(0.0, 0.0, 0.0), (0.42, 0.50, 0.76), mats["wood_mid"], bevel=0.038, bevel_segs=2, rot_y=tv_ry))
    S("Hotspot_TV_Game", add_box("TV_Bezel", tv_p(0.195, 0.0, 0.0), (0.04, 0.43, 0.68), mats["trim"], bevel=0.015, bevel_segs=1, rot_y=tv_ry))
    S("Hotspot_TV_Game", add_box("TV_Screen_Rim", tv_p(0.212, 0.0, 0.068), (0.018, 0.386, 0.496), mats["steel"], bevel=0.006, rot_y=tv_ry))
    D(add_uv_panel("Screen_CRT", tv_p(0.223, 0.0, 0.068), 0.475, 0.365, mats["screen_crt"], facing="+X", rot_y_extra=tv_ry))
    for ky in (0.115, 0.015):
        S("Hotspot_TV_Game", add_cylinder_between(f"TV_Dial_{ky:.2f}", tv_p(0.218, ky, -0.245), tv_p(0.248, ky, -0.245), 0.025, 0.023, mats["brass"], segs=18))
    for i in range(8):
        S("Hotspot_TV_Game", add_box("Speaker", tv_p(.22, -.06-i*.014, -.245),
            (.005,.006,.094), mats["steel"], rot_y=tv_ry))
    S("Hotspot_TV_Game", add_cylinder("TV_AntBase", tv_p(0.0, 0.256, 0.0), 0.032, 0.042, 0.018, mats["brass"], segs=16))
    for s in (-1, 1):
        a0, a1 = tv_p(0.0, 0.262, s * 0.018), tv_p(0.0, 0.545, s * 0.168)
        S("Hotspot_TV_Game", add_cylinder_between(f"TV_Ant_{s}", a0, a1, 0.007, 0.004, mats["steel"], segs=10))
        S("Hotspot_TV_Game", add_sphere(f"TV_AntTip_{s}", a1, 0.015, mats["pink"], segs=12, rings=8))

    # 5. Corkboard (Hotspot_Board_Tags) + Sideboard + Gallery Wall (Hotspot_Gallery_Wall) + Monstera
    D(add_uv_panel("Face_Cork", (0.28, 1.98, -3.372), 1.20, 0.84, mats["face_cork"], facing="+Z"))
    for fx, fy, fw, fh in [(0.28, 2.42, 1.28, 0.05), (0.28, 1.54, 1.28, 0.05), (-0.34, 1.98, 0.05, 0.92), (0.90, 1.98, 0.05, 0.92)]:
        S("Hotspot_Board_Tags", add_box(f"Cork_Frame_{fx:.2f}_{fy:.2f}", (fx, fy, -3.37), (fw, fh, 0.046), mats["wood_light"], bevel=0.008))

    S("Decor_Lounge", add_box("Side_Credenza", (0.28, 0.46, -3.14), (1.22, 0.66, 0.42), mats["wood_light"], bevel=0.014, bevel_segs=2))
    for d_idx, dx_c in enumerate((-0.02, 0.58)):
        S("Decor_Lounge", add_box(f"Side_Door_{d_idx}", (dx_c, 0.46, -2.928), (0.55, 0.58, 0.022), mats["wood_mid"], bevel=0.006))
        S("Decor_Lounge", add_cylinder(f"Side_Pull_{d_idx}", (dx_c + (0.21 if d_idx == 0 else -0.21), 0.50, -2.905), 0.010, 0.010, 0.018, mats["brass"], segs=12, rot_euler=(math.pi * 0.5, 0.0, 0.0)))
    S("Decor_Lounge", add_box("Turntable", (0.04, 0.82, -3.14), (0.38, 0.055, 0.30), mats["trim"], bevel=0.008))
    S("Decor_Lounge", add_cylinder("Vinyl_Disc", (-0.01, 0.857, -3.14), 0.115, 0.115, 0.008, mats["plinth"], segs=32))
    S("Decor_Lounge", add_cylinder("Vinyl_Label", (-0.01, 0.862, -3.14), 0.038, 0.038, 0.006, mats["pink"], segs=20))
    S("Decor_Lounge", add_box("LP_Stand_Base", (0.50, 0.798, -3.14), (0.24, 0.016, 0.24), mats["wood_mid"], bevel=0.004))
    for idx, mkey in enumerate(["pink", "curtain", "plant", "wood_dark"]):
        S("Decor_Lounge", add_box(f"LP_Sleeve_{idx}", (0.44 + idx * 0.038, 0.905, -3.14), (0.010, 0.22, 0.22), mats[mkey], bevel=0.002, rot_z=-0.06 + idx * 0.02))


    # Framed panels and warm accents tie the record cabinet to the writing desk.
    for x in (-.02, .58):
        S("Decor_Lounge", add_box("Raised_Panel", (x,.46,-2.911), (.36,.45,.014), mats["velvet"], bevel=.005))
        for side in (-1, 1):
            S("Decor_Lounge", add_box("Bead", (x+.185*side,.46,-2.904), (.014,.48,.018), mats["wood_light"], bevel=.004))
            S("Decor_Lounge", add_box("Bead", (x,.46+.233*side,-2.904), (.37,.014,.018), mats["wood_light"], bevel=.004))
        for a in (-1,1):
            for b in (-1,1):
                S("Decor_Lounge", add_cylinder_between("Lozenge", (x,.46+a*.17,-2.898),
                  (x+b*.115,.46,-2.898), .005, .005, mats["gilt"], segs=5))
        S("Decor_Lounge", add_cylinder_between("Escutcheon", (x,.46,-2.905), (x,.46,-2.891),
           .036,.03,mats["brass"],segs=12))
    for x in (-.22,.78):
        for z in (-3.29,-2.99):
            S("Decor_Lounge", add_lathe("Credenza_Foot", (x,0,z), [(.023,0),(.033,.087),(.046,.11),(.045,.14)], mats["wood_dark"], segs=10))
    S("Decor_Lounge", add_box("Record_Cap", (.28,.784,-3.14), (1.28,.016,.46), mats["wood_dark"], bevel=.005))
    S("Decor_Lounge", add_cylinder_between("Tonearm", (.19,.885,-3.227), (.074,.879,-3.091), .006,.005,mats["brass"],segs=8))
    S("Decor_Lounge", add_cylinder("Tonearm_Base", (.19,.866,-3.227), .013,.017,.04,mats["steel"],segs=12))
    S("Decor_Lounge", add_box("Stylus", (.074,.869,-3.091), (.018,.023,.029), mats["wood_dark"], rot_y=-.62))


    for gname, gx, gy, gw, gh, gmat in [("Art_Gallery_0", 1.72, 2.02, 0.98, 0.74, mats["art0"]), ("Art_Gallery_1", 2.70, 2.34, 0.70, 0.52, mats["art1"]), ("Art_Gallery_2", 2.70, 1.66, 0.70, 0.52, mats["art2"])]:
        t = 0.042
        D(add_uv_panel(gname, (gx, gy, -3.372), gw - t * 1.4, gh - t * 1.4, gmat, facing="+Z"))
        for bx, by, bw, bh in ((gx, gy + gh / 2 - t / 2, gw, t), (gx, gy - gh / 2 + t / 2, gw, t), (gx - gw / 2 + t / 2, gy, t, gh - t * 2), (gx + gw / 2 - t / 2, gy, t, gh - t * 2)):
            S("Hotspot_Gallery_Wall", add_box(f"{gname}_F_{bx:.2f}_{by:.2f}", (bx, by, -3.368), (bw, bh, 0.05), mats["wood_mid"], bevel=0.008))
            S("Hotspot_Gallery_Wall", add_box("Gilded_Line", (bx, by, -3.342),
                (.005 if bw == t else bw, .005 if bh == t else bh, .004), mats["gilt"]))
    for sx, sy in ((1.72, 2.52), (2.70, 2.72)):
        S("Decor_Lounge", add_box(f"PicLight_Arm_{sx:.2f}", (sx, sy, -3.28), (0.022, 0.022, 0.22), mats["brass"], bevel=0.004))
        S("Decor_Lounge", add_box(f"PicLight_Hood_{sx:.2f}", (sx, sy - 0.01, -3.18), (0.32, 0.036, 0.062), mats["brass"], bevel=0.008))
        D(add_box(f"PicLight_Led_{sx:.2f}", (sx, sy - 0.026, -3.18), (0.28, 0.012, 0.035), mats["glow"], bevel=0.0))

    p_cx, p_cz = 2.90, -2.80
    S("Decor_Lounge", mark_uv_prio(add_lathe("Corner_Saucer", (p_cx, 0.0, p_cz), [(0.0, 0.0), (0.175, 0.0), (0.205, 0.028), (0.198, 0.032), (0.168, 0.012), (0.0, 0.012)], mats["ceramic"], segs=28), 2))
    S("Decor_Lounge", mark_uv_prio(add_lathe("Corner_Planter", (p_cx, 0.0, p_cz), [(0.0, 0.014), (0.155, 0.014), (0.214, 0.165), (0.236, 0.340), (0.244, 0.372), (0.236, 0.392), (0.218, 0.394), (0.202, 0.376), (0.194, 0.335), (0.0, 0.335)], mats["ceramic"], segs=28), 2))
    S("Decor_Lounge", add_lathe("Corner_Soil", (p_cx, 0.0, p_cz), [(0.0, 0.365), (0.095, 0.360), (0.165, 0.348), (0.198, 0.336)], mats["soil"], segs=22))
    for i, (ang, h_stem, r_reach, l_len, l_w, l_pitch, l_droop) in enumerate([(0.25, 0.98, 0.25, 0.30, 0.24, 0.20, 0.042), (1.05, 0.84, 0.29, 0.27, 0.22, 0.12, 0.048), (1.85, 0.92, 0.24, 0.28, 0.23, 0.22, 0.040), (2.65, 0.74, 0.27, 0.25, 0.20, 0.10, 0.046), (3.45, 0.88, 0.22, 0.26, 0.21, 0.24, 0.038), (4.25, 0.69, 0.25, 0.24, 0.19, 0.08, 0.042), (5.05, 0.80, 0.25, 0.27, 0.21, 0.16, 0.044), (5.75, 0.66, 0.21, 0.21, 0.17, 0.06, 0.036)]):
        ca, sa = math.cos(ang), math.sin(ang)
        tip = (p_cx + ca * r_reach, h_stem, p_cz + sa * r_reach)
        S("Decor_Lounge", mark_uv_prio(add_tube(f"Monstera_Stem_{i}", [(p_cx + ca * 0.025, 0.34, p_cz + sa * 0.025), (p_cx + ca * (r_reach * 0.48), 0.34 + (h_stem - 0.34) * 0.62, p_cz + sa * (r_reach * 0.48)), tip], 0.011, mats["plant"], bevel_res=3, taper_end=0.52), 2))
        S("Decor_Lounge", mark_uv_prio(add_botanical_leaf(f"Monstera_Leaf_{i}", tip, yaw=-ang + math.pi * 0.5, pitch=l_pitch, length=l_len, width=l_w, droop=l_droop, mat=mats["plant"], arch_cup=0.024, thickness=0.0045, cols=6, rows=6), 2))

    # 6. Main Woven Rug, Lounge Sofa, Coffee Table, & Floor Lamp
    rug_obj = add_cylinder("Rug_Main", (0.45, 0.008, 0.15), 1.25, 1.27, 0.016, mats["rug"], segs=36, bevel_caps=0.006)
    bm = bmesh.new()
    bm.from_mesh(rug_obj.data)
    uv_lay = bm.loops.layers.uv.verify()
    for f in bm.faces:
        for loop in f.loops:
            loop[uv_lay].uv = ((loop.vert.co.x / 2.54) + 0.5, (loop.vert.co.y / 2.54) + 0.5)
    bm.to_mesh(rug_obj.data)
    bm.free()
    rug_obj.data.uv_layers[0].name = "UVMap"
    rug_obj["_keep_uv0"] = 1
    S("Decor_Lounge", rug_obj)

    sofa_x, sofa_z, sofa_ry = 1.66, -0.35, -0.62
    sofa_pt = lambda lx, ly, lz: local_pt((sofa_x, 0.0, sofa_z), sofa_ry, (lx, ly, lz))
    S("Decor_Lounge", add_box("Sofa_Frame", sofa_pt(0.0, 0.16, 0.0), (0.98, 0.09, 0.90), mats["wood_light"], bevel=0.016, rot_y=sofa_ry))
    for lx, lz in ((-0.40, -0.36), (0.40, -0.36), (-0.40, 0.36), (0.40, 0.36)):
        S("Decor_Lounge", add_cylinder(f"Sofa_Leg_{lx:.1f}_{lz:.1f}", sofa_pt(lx, 0.075, lz), 0.024, 0.015, 0.15, mats["wood_mid"], segs=16))
    S("Decor_Lounge", add_plush_cushion("Sofa_Seat", sofa_pt(0.0, 0.295, 0.02), (0.86, 0.17, 0.78), mats["upholstery"], (0.0, 0.0, sofa_ry)))
    S("Decor_Lounge", add_plush_cushion("Sofa_Back", sofa_pt(0.0, 0.58, -0.30), (0.86, 0.50, 0.20), mats["upholstery"], (-0.14, 0.0, sofa_ry)))
    for s in (-1, 1):
        S("Decor_Lounge", add_box(f"Sofa_Arm_{s}", sofa_pt(s * 0.45, 0.38, -0.02), (0.11, 0.34, 0.84), mats["wood_light"], bevel=0.022, bevel_segs=2, rot_y=sofa_ry))
    for side in (-1, 1):
        S("Decor_Lounge", add_box("Arm_Cap", sofa_pt(.45*side,.56,-.02),
            (.133,.041,.86), mats["wood_mid"], bevel=.013, rot_y=sofa_ry))
        for h in (.3,.48):
            S("Decor_Lounge", add_cylinder_between("Sofa_Button", sofa_pt(.45*side,h,.399),
                sofa_pt(.45*side,h,.409), .015,.012,mats["brass"],segs=10))
    # The piping follows the rolled edge; the core stays clear of the pillows.
    for y, z in [(.34,.395), (.797,-.19)]:
        S("Decor_Lounge", add_cylinder_between("Welt", sofa_pt(-.39,y,z), sofa_pt(.39,y,z),
             .005,.005,mats["rattan"],segs=8))
    for i in range(-2,3):
        S("Decor_Lounge", add_sphere("Tuft", sofa_pt(i*.142,.697,-.192), .016, mats["velvet"], segs=10, rings=5))

    # Properly seated plush throw pillows resting cleanly ON TOP of Sofa_Seat (top y=0.382) leaning against Sofa_Back
    S("Decor_Lounge", mark_uv_prio(add_throw_pillow("Sofa_Pillow", sofa_pt(-0.16, 0.535, -0.10), (0.34, 0.31, 0.13), mats["pillow"], (-0.24, 0.06, sofa_ry + 0.22)), 2))
    S("Decor_Lounge", mark_uv_prio(add_throw_pillow("Sofa_Pillow_Pink", sofa_pt(0.18, 0.505, -0.11), (0.27, 0.25, 0.115), mats["pink"], (-0.22, -0.08, sofa_ry - 0.20)), 2))

    S("Decor_Lounge", add_cylinder("FL_Base", (2.48, 0.02, -0.82), 0.20, 0.21, 0.04, mats["steel"], segs=32, bevel_caps=0.008))
    S("Decor_Lounge", add_tube("FL_Arc", [(2.48, 0.04, -0.82), (2.48, 1.50, -0.82), (2.36, 2.04, -0.68), (2.06, 2.22, -0.48), (1.90, 2.16, -0.38), (1.90, 1.97, -0.38)], 0.015, mats["brass"]))
    D(add_lathe("FL_Shade", (1.90, 1.70, -0.38), [(0.205, 0.0), (0.148, 0.25), (0.142, 0.25), (0.198, 0.0)], mats["lamp_shade"], segs=28))
    D(add_sphere("FL_Bulb", (1.90, 1.835, -0.38), 0.042, mats["glow"], segs=12, rings=8))

    S("Decor_Lounge", add_cylinder("Table_Top", (0.12, 0.38, 0.75), 0.50, 0.48, 0.042, mats["wood_light"], segs=32, bevel_caps=0.01))
    for i in range(3):
        a = (i / 3) * math.tau + 0.4
        S("Decor_Lounge", add_cylinder_between(f"Table_Leg_{i}", (0.12 + math.cos(a) * 0.34, 0.0, 0.75 + math.sin(a) * 0.34), (0.12 + math.cos(a) * 0.26, 0.365, 0.75 + math.sin(a) * 0.26), 0.014, 0.024, mats["wood_mid"], segs=16))
    # Wooden tea tray + smooth glazed ceramic teapot + 2 teacups on saucers with warm amber tea
    tray_x, tray_y, tray_z = 0.11, 0.401, 0.75
    S("Decor_Lounge", mark_uv_prio(add_lathe("TeaTray", (tray_x, tray_y, tray_z), [
        (0.0, 0.0), (0.245, 0.0), (0.256, 0.004), (0.264, 0.016), (0.264, 0.025),
        (0.256, 0.026), (0.250, 0.018), (0.242, 0.010), (0.0, 0.010),
    ], mats["wood_mid"], segs=48), 2))
    for sx in (-1, 1):
        S("Decor_Lounge", mark_uv_prio(add_tube(f"TeaTray_Handle_{sx}", [
            (tray_x + sx * 0.258, tray_y + 0.022, tray_z - 0.055),
            (tray_x + sx * 0.285, tray_y + 0.026, tray_z - 0.032),
            (tray_x + sx * 0.285, tray_y + 0.026, tray_z + 0.032),
            (tray_x + sx * 0.258, tray_y + 0.022, tray_z + 0.055),
        ], 0.0055, mats["brass"], bevel_res=4), 2))

    pot_x, pot_y, pot_z = tray_x - 0.09, tray_y + 0.010, tray_z - 0.04
    S("Decor_Lounge", mark_uv_prio(add_lathe("Teapot_Body", (pot_x, pot_y, pot_z), [
        (0.0, 0.0), (0.046, 0.0), (0.049, 0.008), (0.066, 0.022), (0.079, 0.045),
        (0.082, 0.068), (0.075, 0.090), (0.058, 0.106), (0.044, 0.114), (0.048, 0.120),
        (0.043, 0.122), (0.036, 0.114), (0.0, 0.114),
    ], mats["ceramic"], segs=44), 2))
    S("Decor_Lounge", mark_uv_prio(add_lathe("Teapot_Lid", (pot_x, pot_y, pot_z), [
        (0.044, 0.116), (0.046, 0.122), (0.038, 0.130), (0.022, 0.137), (0.008, 0.140), (0.0, 0.140),
    ], mats["ceramic"], segs=40), 2))
    S("Decor_Lounge", mark_uv_prio(add_cylinder("Teapot_KnobCollar", (pot_x, pot_y + 0.142, pot_z), 0.006, 0.010, 0.006, mats["brass"], segs=18), 2))
    S("Decor_Lounge", mark_uv_prio(add_sphere("Teapot_Knob", (pot_x, pot_y + 0.151, pot_z), 0.011, mats["brass"], segs=16, rings=10), 2))
    S("Decor_Lounge", mark_uv_prio(add_tube("Teapot_Spout", [
        (pot_x + 0.064, pot_y + 0.046, pot_z),
        (pot_x + 0.098, pot_y + 0.066, pot_z),
        (pot_x + 0.118, pot_y + 0.102, pot_z),
        (pot_x + 0.130, pot_y + 0.118, pot_z),
    ], 0.015, mats["ceramic"], bevel_res=6, taper_end=0.52), 2))
    S("Decor_Lounge", mark_uv_prio(add_tube("Teapot_Handle", [
        (pot_x - 0.056, pot_y + 0.104, pot_z),
        (pot_x - 0.104, pot_y + 0.112, pot_z),
        (pot_x - 0.114, pot_y + 0.068, pot_z),
        (pot_x - 0.095, pot_y + 0.034, pot_z),
        (pot_x - 0.062, pot_y + 0.036, pot_z),
    ], 0.0085, mats["ceramic"], bevel_res=5), 2))

    for idx, (cx, cz, h_ang) in enumerate([(tray_x + 0.10, tray_z - 0.075, 0.45), (tray_x + 0.08, tray_z + 0.095, -0.55)], start=1):
        S("Decor_Lounge", mark_uv_prio(add_lathe(f"TeaSaucer_{idx}", (cx, tray_y + 0.010, cz), [
            (0.0, 0.0), (0.032, 0.0), (0.036, 0.003), (0.052, 0.007), (0.064, 0.014),
            (0.062, 0.016), (0.048, 0.010), (0.030, 0.005), (0.0, 0.005),
        ], mats["ceramic"], segs=40), 2))
        cup_y = tray_y + 0.015
        S("Decor_Lounge", mark_uv_prio(add_lathe(f"TeaCup_{idx}", (cx, cup_y, cz), [
            (0.0, 0.0), (0.020, 0.0), (0.023, 0.004), (0.032, 0.018), (0.038, 0.036),
            (0.041, 0.048), (0.038, 0.049), (0.035, 0.036), (0.028, 0.018), (0.018, 0.006), (0.0, 0.006),
        ], mats["ceramic"], segs=36), 2))
        S("Decor_Lounge", mark_uv_prio(add_cylinder(f"TeaLiquid_{idx}", (cx, cup_y + 0.035, cz), 0.034, 0.032, 0.004, mats["tea_liquid"], segs=32), 2))
        ca, sa = math.cos(h_ang), math.sin(h_ang)
        S("Decor_Lounge", mark_uv_prio(add_tube(f"TeaCup_Handle_{idx}", [
            (cx + ca * 0.036, cup_y + 0.040, cz + sa * 0.036),
            (cx + ca * 0.056, cup_y + 0.042, cz + sa * 0.056),
            (cx + ca * 0.056, cup_y + 0.020, cz + sa * 0.056),
            (cx + ca * 0.031, cup_y + 0.015, cz + sa * 0.031),
        ], 0.0042, mats["ceramic"], bevel_res=4), 2))

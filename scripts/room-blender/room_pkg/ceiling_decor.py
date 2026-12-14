"""Medieval pitched-roof ceiling beam decorations: king posts, brass celestial ring chandelier, fairy lights & mobile."""
from __future__ import annotations

import math
import bpy
from .utils import (
    add_box,
    add_cylinder,
    add_cylinder_between,
    add_lathe,
    add_sphere,
    add_torus,
    add_tube,
    mark_uv_prio,
)


def _add_crescent_moon(
    prefix: str,
    center: tuple[float, float, float],
    radius: float,
    tube_r: float,
    mat: bpy.types.Material,
    S,
) -> None:
    """Build a sculpted golden crescent moon in the XY plane centered at `center`."""
    pts_top: list[tuple[float, float, float]] = []
    pts_bot: list[tuple[float, float, float]] = []
    steps = 9
    for i in range(steps):
        t = i / (steps - 1)
        a_top = -0.10 + t * (math.pi * 0.68)
        a_bot = -0.10 - t * (math.pi * 0.68)
        pts_top.append((center[0] + math.cos(a_top) * radius, center[1] + math.sin(a_top) * radius, center[2]))
        pts_bot.append((center[0] + math.cos(a_bot) * radius, center[1] + math.sin(a_bot) * radius, center[2]))
    S("Arch_Room", mark_uv_prio(add_tube(f"{prefix}_Top", pts_top, tube_r, mat, bevel_res=4, taper_end=0.18), 2))
    S("Arch_Room", mark_uv_prio(add_tube(f"{prefix}_Bot", pts_bot, tube_r, mat, bevel_res=4, taper_end=0.18), 2))


def build_ceiling_decor(mats: dict[str, bpy.types.Material], S, D) -> None:
    # 1. King-post vertical timbers & wrought-iron T-strap joinery on structural bays
    for rz in (-2.40, -1.20, 0.0, 1.00, 2.30):
        S("Arch_Room", add_box(f"KingPost_{rz:.2f}", (0.0, 4.49, rz), (0.10, 0.90, 0.10), mats["wood_dark"], bevel=0.008))
        # Wrought-iron T-strap plate at collar-tie / king-post joint
        S("Arch_Room", add_box(f"KingStrap_V_{rz:.2f}", (0.0, 4.10, rz), (0.07, 0.24, 0.118), mats["iron"], bevel=0.003))
        S("Arch_Room", add_box(f"KingStrap_H_{rz:.2f}", (0.0, 4.02, rz), (0.28, 0.065, 0.118), mats["iron"], bevel=0.003))
        for rx in (-0.09, 0.0, 0.09):
            for sgn in (-1, 1):
                S("Arch_Room", add_sphere(f"KingRivet_{rz:.2f}_{rx:.2f}_{sgn}", (rx, 4.02, rz + sgn * 0.062), 0.009, mats["brass"], segs=8, rings=6))

    # 2. Antique Brass Celestial Ring Chandelier suspended centrally from collar tie at (0, 3.97, 0.0)
    ch_x, ch_z = 0.0, 0.0
    ch_y_ring = 3.24
    ch_r = 0.44
    S("Arch_Room", mark_uv_prio(add_cylinder("Chandelier_Canopy", (ch_x, 3.95, ch_z), 0.055, 0.072, 0.028, mats["brass"], segs=22), 2))
    # Brass chain links from canopy (y=3.94) down to suspension hub (y=3.66)
    for k in range(7):
        ly = 3.92 - k * 0.038
        rot_y = (math.pi * 0.5) if (k % 2) else 0.0
        S("Arch_Room", mark_uv_prio(add_torus(f"Chandelier_Link_{k}", (ch_x, ly, ch_z), 0.015, 0.0045, mats["brass"], major_segs=14, minor_segs=6, rot_euler=(0.0, rot_y, 0.0)), 2))
    S("Arch_Room", mark_uv_prio(add_sphere("Chandelier_Hub", (ch_x, 3.66, ch_z), 0.028, mats["brass"], segs=14, rings=10), 2))

    # Main horizontal brass ring
    S("Arch_Room", mark_uv_prio(add_torus("Chandelier_Ring", (ch_x, ch_y_ring, ch_z), ch_r, 0.014, mats["brass"], major_segs=48, minor_segs=10, rot_euler=(math.pi * 0.5, 0.0, 0.0)), 2))
    S("Arch_Room", mark_uv_prio(add_torus("Chandelier_InnerRing", (ch_x, ch_y_ring + 0.012, ch_z), ch_r - 0.028, 0.006, mats["brass"], major_segs=42, minor_segs=8, rot_euler=(math.pi * 0.5, 0.0, 0.0)), 2))

    # 3 slim suspension rods from hub to ring
    for i in range(3):
        a = (i / 3.0) * math.tau + 0.35
        S("Arch_Room", mark_uv_prio(add_cylinder_between(
            f"Chandelier_Strut_{i}",
            (ch_x, 3.66, ch_z),
            (ch_x + math.cos(a) * ch_r, ch_y_ring + 0.01, ch_z + math.sin(a) * ch_r),
            0.006,
            0.006,
            mats["brass"],
            segs=10,
        ), 2))

    # 6 warm frosted glass globes evenly spaced around the brass ring
    for i in range(6):
        a = (i / 6.0) * math.tau
        gx = ch_x + math.cos(a) * ch_r
        gz = ch_z + math.sin(a) * ch_r
        S("Arch_Room", mark_uv_prio(add_lathe(f"Chandelier_Cup_{i}", (gx, ch_y_ring + 0.012, gz), [(0.0, 0.0), (0.024, 0.0), (0.032, 0.022), (0.026, 0.024), (0.0, 0.024)], mats["brass"], segs=18), 2))
        D(add_sphere(f"Chandelier_Globe_{i}", (gx, ch_y_ring + 0.072, gz), 0.052, mats["glow"], segs=14, rings=10))

    # Golden crescent moon & tiny hanging star inside the chandelier ring (stem attaches at top horn)
    _add_crescent_moon("Chandelier_Moon", (ch_x - 0.03, ch_y_ring + 0.04, ch_z), 0.115, 0.017, mats["brass"], S)
    S("Arch_Room", mark_uv_prio(add_cylinder_between("Chandelier_MoonStem", (ch_x, 3.64, ch_z), (ch_x + 0.025, ch_y_ring + 0.135, ch_z), 0.0035, 0.0035, mats["brass"], segs=8), 2))
    S("Arch_Room", mark_uv_prio(add_cylinder_between("Chandelier_StarStem", (ch_x + 0.025, ch_y_ring - 0.055, ch_z), (ch_x + 0.025, ch_y_ring - 0.175, ch_z), 0.0025, 0.0025, mats["brass"], segs=8), 2))
    S("Arch_Room", mark_uv_prio(add_sphere("Chandelier_Star", (ch_x + 0.025, ch_y_ring - 0.190, ch_z), 0.022, mats["brass"], scale=(1.0, 1.35, 0.45), segs=8, rings=6), 2))

    # 3. Warm Fairy String Lights draped gracefully along collar ties
    fairy_spans = [
        # Across collar tie z = -1.20
        [(-2.05, 3.96, -1.20), (-1.20, 3.74, -1.20), (0.0, 3.68, -1.20), (1.20, 3.74, -1.20), (2.05, 3.96, -1.20)],
        # Longitudinal West & East catenaries from z=-2.40 to z=1.00
        [(-1.75, 3.96, -2.40), (-1.75, 3.76, -1.80), (-1.75, 3.96, -1.20), (-1.75, 3.76, -0.60), (-1.75, 3.96, 0.0)],
        [(1.75, 3.96, -2.40), (1.75, 3.76, -1.80), (1.75, 3.96, -1.20), (1.75, 3.76, -0.60), (1.75, 3.96, 0.0)],
    ]
    bulb_idx = 0
    for s_idx, pts in enumerate(fairy_spans):
        S("Arch_Room", add_tube(f"Fairy_Wire_{s_idx}", pts, 0.0028, mats["iron"], bevel_res=2))
        # Sample bulbs along polyline segments smoothly with subtle catenary sag
        for seg_i in range(len(pts) - 1):
            p0, p1 = pts[seg_i], pts[seg_i + 1]
            for sub in (0.25, 0.55, 0.85):
                bx = p0[0] + (p1[0] - p0[0]) * sub
                by = p0[1] + (p1[1] - p0[1]) * sub - 0.014
                bz = p0[2] + (p1[2] - p0[2]) * sub
                D(add_sphere(f"Fairy_Bulb_{bulb_idx}", (bx, by, bz), 0.013, mats["glow"], segs=8, rings=6))
                bulb_idx += 1

    # 4. Hanging Celestial Moon-and-Star Mobile under West collar tie (x = -1.45, z = -1.20)
    mx, mz = -1.45, -1.20
    S("Arch_Room", mark_uv_prio(add_cylinder_between("Mobile_MainRod", (mx, 3.96, mz), (mx, 3.58, mz), 0.003, 0.003, mats["brass"], segs=8), 2))
    S("Arch_Room", mark_uv_prio(add_cylinder_between("Mobile_Bar1", (mx - 0.24, 3.58, mz + 0.08), (mx + 0.24, 3.58, mz - 0.08), 0.003, 0.003, mats["brass"], segs=8), 2))
    S("Arch_Room", mark_uv_prio(add_cylinder_between("Mobile_DropL", (mx - 0.22, 3.58, mz + 0.07), (mx - 0.22, 3.36, mz + 0.07), 0.002, 0.002, mats["brass"], segs=6), 2))
    _add_crescent_moon("Mobile_MoonL", (mx - 0.22, 3.32, mz + 0.07), 0.045, 0.007, mats["brass"], S)
    S("Arch_Room", mark_uv_prio(add_cylinder_between("Mobile_DropR", (mx + 0.22, 3.58, mz - 0.07), (mx + 0.22, 3.42, mz - 0.07), 0.002, 0.002, mats["brass"], segs=6), 2))
    S("Arch_Room", mark_uv_prio(add_sphere("Mobile_StarR", (mx + 0.22, 3.39, mz - 0.07), 0.022, mats["brass"], scale=(1.0, 1.35, 0.45), segs=8, rings=6), 2))

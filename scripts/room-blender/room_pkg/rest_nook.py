"""Cozy floor reading & gaming lounge nook (inspired by Image 3): woven fringe rug, deep-tufted cream floor mattress,
bolster + terracotta & denim throw pillows, chunky draped knit throw, braided wicker pouf, low folding bed-tray with
open book & cocoa mug, and a retro game controller."""
from __future__ import annotations

import math
import bpy
import bmesh
from mathutils import Euler
from .utils import (
    add_box,
    add_cylinder,
    add_cylinder_between,
    add_lathe,
    add_sphere,
    add_throw_pillow,
    add_torus,
    add_tube,
    link_obj,
    mark_uv_prio,
    set_smooth,
    to_bl,
)


def _add_tufted_mattress(
    name: str,
    center: tuple[float, float, float],
    w: float,
    h: float,
    length: float,
    mat: bpy.types.Material,
    rot_y: float = 0.0,
) -> bpy.types.Object:
    """Create a plush deep-tufted floor lounge mattress (2x4 quilted dimples, stitched channels, soft rounded walls)."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.subdivide_edges(bm, edges=list(bm.edges), cuts=18, use_grid_fill=True)

    # 2 columns x 4 rows of tufting button centers in normalized [-1, 1] x [-1, 1]
    tuft_xs = (-0.42, 0.42)
    tuft_ys = (-0.66, -0.22, 0.22, 0.66)
    tuft_pts = [(sx, sy) for sx in tuft_xs for sy in tuft_ys]

    for v in bm.verts:
        nx = v.co.x * 2.0  # -1..1 across w
        ny = v.co.y * 2.0  # -1..1 across length (Blender Y = -Z)
        nz = v.co.z * 2.0  # -1..1 across h (Blender Z = +Y)

        # Smooth rounded corner profile & soft vertical cushion wall bulge
        edge_r = max(abs(nx), abs(ny))
        corner_pull = 1.0 - 0.032 * (nx * nx * ny * ny)
        rim_soft = max(0.0, 1.0 - max(0.0, edge_r - 0.78) / 0.22)
        wall_bulge = 1.0 + 0.042 * (1.0 - nz * nz) * smooth_env(edge_r)

        # Deep quilted tufting dimples + subtle stitched channels connecting tufts on top face
        dimple = 0.0
        crease = 0.0
        puff = 0.0
        if nz > 0.12:
            top_w = smooth_env((nz - 0.12) / 0.65)
            for tx, ty in tuft_pts:
                d2 = ((nx - tx) * 1.15) ** 2 + ((ny - ty) * 1.52) ** 2
                dimple += math.exp(-d2 * 26.0)
            dimple = min(dimple, 1.15)
            # Subtle quilted seam channels along tuft rows & columns (inside perimeter)
            if abs(nx) < 0.78 and abs(ny) < 0.84:
                min_dx = min(abs(nx - tx) for tx in tuft_xs)
                min_dy = min(abs(ny - ty) for ty in tuft_ys)
                ch_x = math.exp(-((min_dx * 4.5) ** 2)) * 0.25
                ch_y = math.exp(-((min_dy * 5.8) ** 2)) * 0.25
                crease = max(ch_x, ch_y) * smooth_env(1.0 - edge_r)
            # Plush pillowy domes between the tuft channels
            puff = 0.26 * (1.0 - 0.35 * edge_r * edge_r) * (1.0 - min(dimple, 1.0) * 0.95) * top_w
            dimple *= top_w
            crease *= top_w

        px = (nx * 0.5) * w * wall_bulge * corner_pull
        py = (ny * 0.5) * length * wall_bulge * corner_pull
        pz = (nz * 0.5) * h * (0.84 + 0.16 * rim_soft) + (puff - dimple * 1.05 - crease * 0.26) * (h * 0.5)
        # Keep bottom flat on the rug
        if nz < -0.5:
            pz = max(pz, -h * 0.5)
        v.co.x = px
        v.co.y = py
        v.co.z = pz

    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    set_smooth(me, True)
    me.materials.append(mat)
    obj = link_obj(bpy.data.objects.new(name, me))
    obj.location = to_bl(*center)
    obj.rotation_euler = Euler((0.0, 0.0, rot_y), "XYZ")
    return obj


def smooth_env(x: float) -> float:
    t = max(0.0, min(1.0, x))
    return t * t * (3.0 - 2.0 * t)


def _add_bolster_pillow(
    name: str,
    center: tuple[float, float, float],
    radius: float,
    length: float,
    mat: bpy.types.Material,
    rot_y: float = 0.0,
) -> bpy.types.Object:
    """Create a plump cylindrical headrest bolster with gently gathered rounded ends."""
    bm = bmesh.new()
    segs_u, segs_v = 24, 14
    rings: list[list[bmesh.types.BMVert]] = []
    for iv in range(segs_v + 1):
        t = iv / segs_v
        s = t * 2.0 - 1.0
        lx = s * (length * 0.5)
        r_prof = radius * (1.0 - 0.18 * (s * s) ** 2.0) * math.sqrt(max(0.03, 1.0 - 0.94 * (s ** 6)))
        ring = []
        for iu in range(segs_u):
            a = (iu / segs_u) * math.tau
            ring.append(bm.verts.new((lx, math.cos(a) * r_prof, math.sin(a) * r_prof)))
        rings.append(ring)
    for iv in range(segs_v):
        r0, r1 = rings[iv], rings[iv + 1]
        for iu in range(segs_u):
            niu = (iu + 1) % segs_u
            bm.faces.new((r0[iu], r1[iu], r1[niu], r0[niu]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    set_smooth(me, True)
    me.materials.append(mat)
    obj = link_obj(bpy.data.objects.new(name, me))
    obj.location = to_bl(*center)
    obj.rotation_euler = Euler((0.0, 0.0, rot_y), "XYZ")
    return obj


def _add_draped_throw(
    name: str,
    origin: tuple[float, float, float],
    mat: bpy.types.Material,
    rot_y: float = 0.0,
) -> bpy.types.Object:
    """Create a casually bunched chunky knit throw draped cleanly OVER the mattress right edge (lx = +0.408) onto the rug."""
    bm = bmesh.new()
    cols, rows = 20, 30
    grid: list[list[bmesh.types.BMVert]] = []
    # Origin is mattress center (pad_lx, 0, pad_lz + 0.06) aligned with mattress rot_y.
    # The raised mattress reaches 0.271 m at the crown between tufts.
    for r in range(rows + 1):
        v = r / rows
        if v <= 0.52:
            # Resting softly on top of mattress from lx = -0.10 to the rounded shoulder at lx = +0.402
            t = v / 0.52
            lx = -0.10 + t * 0.502
            base_y = 0.270 - 0.008 * smooth_env((t - 0.80) / 0.20)
            drop_fac = 0.0
        elif v <= 0.74:
            # Rounding cleanly OUTSIDE the mattress edge (lx = 0.402 -> 0.458) as it drapes down to the rug
            t = (v - 0.52) / 0.22
            s = smooth_env(t)
            lx = 0.402 + 0.056 * math.sin(t * math.pi * 0.5)
            base_y = 0.262 * (1.0 - s) + 0.032 * s
            drop_fac = s
        else:
            # Pooling organically outward onto the cream woven rug (lx = 0.458 -> 0.655)
            t = (v - 0.74) / 0.26
            lx = 0.458 + t * 0.156
            base_y = 0.032 - 0.024 * smooth_env(t)
            drop_fac = 1.0

        half_w = 0.155 + 0.055 * math.sin(v * math.pi * 0.88) + 0.035 * drop_fac
        # Gentle organic diagonal sweep along the drape
        z_drift = (v - 0.35) * 0.085 + math.sin(v * 3.8) * 0.022
        row_v: list[bmesh.types.BMVert] = []
        for c in range(cols + 1):
            u = (c / cols) * 2.0 - 1.0
            lz = u * half_w + z_drift
            # Soft knit fabric folds (damped slightly right at the vertical shoulder to avoid pinching)
            shoulder_damp = 1.0 - 0.45 * math.exp(-((v - 0.62) / 0.10) ** 2)
            fold = (
                math.sin(u * math.pi * 3.5 + v * 3.2) * 0.011
                + math.cos(u * math.pi * 2.0 - v * 2.2) * 0.006
            ) * (0.45 + 0.55 * (1.0 - abs(u) * 0.5)) * shoulder_damp
            ly = max(0.020 if lx < .48 else .006, base_y + fold)
            # Push outward slightly in X along the vertical waterfall so folds never poke into the mattress wall
            lx_fold = lx + (0.010 + abs(fold) * 0.7) * math.sin(drop_fac * math.pi)
            row_v.append(bm.verts.new((lx_fold, -lz, ly)))
        grid.append(row_v)
    for r in range(rows):
        for c in range(cols):
            bm.faces.new((grid[r][c], grid[r][c + 1], grid[r + 1][c + 1], grid[r + 1][c]))
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    set_smooth(me, True)
    me.materials.append(mat)
    obj = link_obj(bpy.data.objects.new(name, me))
    obj.location = to_bl(*origin)
    obj.rotation_euler = Euler((0.0, 0.0, rot_y), "XYZ")

    sol = obj.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.018
    sol.offset = 0.0
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.modifier_apply(modifier=sol.name)
    obj.select_set(False)
    # Keep the top folds clear of the quilted domes, leaving the hem on the rug.
    for vertex in obj.data.vertices:
        vertex.co.z += 0.012 * smooth_env((vertex.co.z - 0.16) / 0.08)
    set_smooth(obj.data, True)
    return obj


def _add_open_book(
    name: str,
    center: tuple[float, float, float],
    mats: dict[str, bpy.types.Material],
    rot_y: float,
    S,
) -> None:
    """Create a realistic open storybook with warm cream arched pages, center spine gutter, cover overhang & bookmark."""
    cx, cy, cz = center
    # Hardcover base
    S("Decor_Lounge", mark_uv_prio(add_box(f"{name}_Cover", (cx, cy + 0.004, cz), (0.218, 0.007, 0.168), mats["terracotta"], bevel=0.002, rot_y=rot_y), 2))
    # Sculpted open pages mesh (two smoothly arched halves meeting at a crisp dark spine crease)
    bm = bmesh.new()
    nx_half, nz_seg = 10, 6
    page_w, page_d, base_h = 0.098, 0.156, 0.010
    for side in (-1, 1):
        grid: list[list[bmesh.types.BMVert]] = []
        for iz in range(nz_seg + 1):
            vz = (iz / nz_seg - 0.5) * page_d
            row: list[bmesh.types.BMVert] = []
            for ix in range(nx_half + 1):
                t = ix / nx_half  # 0 at center spine gutter, 1 at outer fore-edge
                vx = side * (0.003 + t * page_w)
                # Natural open-book page arch rising smoothly from gutter and settling toward outer edge
                arch = math.sin(t * math.pi * 0.88) * 0.014 + (1.0 - t) * 0.002
                vy = base_h + arch
                row.append(bm.verts.new((vx, -vz, vy)))
            grid.append(row)
        # Solid underside so page blocks have realistic paper thickness
        bot_grid: list[list[bmesh.types.BMVert]] = []
        for iz in range(nz_seg + 1):
            vz = (iz / nz_seg - 0.5) * page_d
            row_b: list[bmesh.types.BMVert] = []
            for ix in range(nx_half + 1):
                t = ix / nx_half
                vx = side * (0.003 + t * page_w)
                row_b.append(bm.verts.new((vx, -vz, 0.007)))
            bot_grid.append(row_b)
        for iz in range(nz_seg):
            for ix in range(nx_half):
                if side == 1:
                    bm.faces.new((grid[iz][ix], grid[iz][ix + 1], grid[iz + 1][ix + 1], grid[iz + 1][ix]))
                else:
                    bm.faces.new((grid[iz][ix], grid[iz + 1][ix], grid[iz + 1][ix + 1], grid[iz][ix + 1]))
        # Stitch outer fore-edge + top/bottom page stack rims
        for iz in range(nz_seg):
            bm.faces.new((grid[iz][nx_half], bot_grid[iz][nx_half], bot_grid[iz + 1][nx_half], grid[iz + 1][nx_half]))
        for ix in range(nx_half):
            bm.faces.new((grid[0][ix], bot_grid[0][ix], bot_grid[0][ix + 1], grid[0][ix + 1]))
            bm.faces.new((grid[nz_seg][ix], grid[nz_seg][ix + 1], bot_grid[nz_seg][ix + 1], bot_grid[nz_seg][ix]))
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    me = bpy.data.meshes.new(f"{name}_Pages")
    bm.to_mesh(me)
    bm.free()
    set_smooth(me, True)
    me.materials.append(mats["parchment"])
    obj = link_obj(bpy.data.objects.new(f"{name}_Pages", me))
    obj.location = to_bl(cx, cy, cz)
    obj.rotation_euler = Euler((0.0, 0.0, rot_y), "XYZ")
    S("Decor_Lounge", mark_uv_prio(obj, 2))
    # Subtle spine crease & ribbon bookmark peeking out bottom
    S("Decor_Lounge", add_box(f"{name}_Spine", (cx, cy + 0.009, cz), (0.006, 0.006, 0.158), mats["wood_dark"], rot_y=rot_y))
    c0, s0 = math.cos(rot_y), math.sin(rot_y)
    rb_x, rb_z = cx + 0.088 * s0, cz + 0.088 * c0
    S("Decor_Lounge", add_box(f"{name}_Ribbon", (rb_x, cy + 0.008, rb_z), (0.009, 0.002, 0.036), mats["pink"], rot_y=rot_y + 0.18))


def _add_woven_pouf(
    name: str,
    center: tuple[float, float, float],
    radius: float,
    height: float,
    mat: bpy.types.Material,
    S,
) -> None:
    """Create a round braided rattan/wicker floor pouf ottoman with textured horizontal weave rings."""
    # Core plush flattened sphere
    S("Decor_Lounge", mark_uv_prio(add_sphere(
        f"{name}_Core",
        (center[0], center[1] + height * 0.50, center[2]),
        radius,
        mat,
        scale=(1.0, height / (radius * 2.0), 1.0),
        segs=28,
        rings=16,
    ), 2))
    # Horizontal braided coil bands hugging the pouf profile + concentric top weave rings
    for k in range(5):
        t = (k + 0.5) / 5.0
        sy = (t * 2.0 - 1.0) * 0.78
        band_y = center[1] + height * (0.50 + sy * 0.48)
        band_r = radius * math.sqrt(max(0.18, 1.0 - sy * sy))
        S("Decor_Lounge", mark_uv_prio(add_torus(
            f"{name}_Braid_{k}",
            (center[0], band_y, center[2]),
            band_r,
            0.011,
            mat,
            major_segs=28,
            minor_segs=8,
            rot_euler=(0.0, 0.0, 0.0),
        ), 2))
    for idx, top_r in enumerate((0.055, 0.112, 0.168)):
        dome_y = center[1] + height * (0.985 - (top_r / radius) ** 2 * 0.10)
        S("Decor_Lounge", mark_uv_prio(add_torus(
            f"{name}_TopCoil_{idx}",
            (center[0], dome_y, center[2]),
            top_r,
            0.0085,
            mat,
            major_segs=24,
            minor_segs=6,
            rot_euler=(0.0, 0.0, 0.0),
        ), 2))


def build_rest_nook(mats: dict[str, bpy.types.Material], S, D) -> None:
    """Build Image-3 cozy floor reading & gaming lounge nook centered at (-1.50, 0.0, 1.56)."""
    nx, nz = -1.50, 1.56
    n_ry = 0.14  # gentle natural angle facing into the study room

    def pt(lx: float, ly: float, lz: float) -> tuple[float, float, float]:
        c, s = math.cos(n_ry), math.sin(n_ry)
        return (nx + lx * c + lz * s, ly, nz - lx * s + lz * c)

    # 1. Cream Woven Rectangular Rug with Stitched Dashed Border & Short-End Tassel Fringes
    rug_w, rug_l = 1.44, 1.92
    S("Decor_Lounge", mark_uv_prio(add_box("Nook_Rug_Base", pt(0.0, 0.008, 0.0), (rug_w, 0.016, rug_l), mats["knit_cream"], bevel=0.006, bevel_segs=2, rot_y=n_ry), 2))
    # Subtle stitched brown border dashes inset 0.09m from rug edges
    bx_off = rug_w * 0.5 - 0.09
    bz_off = rug_l * 0.5 - 0.09
    for side in (-1, 1):
        for i in range(11):
            t = -0.88 + (i / 10.0) * 1.76
            S("Decor_Lounge", add_box(f"Nook_Rug_DashZ_{side}_{i}", pt(side * bx_off, 0.0165, t * bz_off), (0.014, 0.003, 0.068), mats["wood_mid"], rot_y=n_ry))
        for i in range(8):
            t = -0.84 + (i / 7.0) * 1.68
            S("Decor_Lounge", add_box(f"Nook_Rug_DashX_{side}_{i}", pt(t * bx_off, 0.0165, side * bz_off), (0.068, 0.003, 0.014), mats["wood_mid"], rot_y=n_ry))
        # Cute tassel fringes along both short ends (+/-Z local)
        for fi in range(14):
            fx = -rug_w * 0.45 + (fi / 13.0) * (rug_w * 0.90)
            S("Decor_Lounge", add_box(f"Nook_Fringe_{side}_{fi}", pt(fx, 0.005, side * (rug_l * 0.5 + 0.036)), (0.014, 0.006, 0.068), mats["parchment"], rot_y=n_ry))

    # Low daybed: four feet on the rug, rebated frame and slatted headboard.
    pad_lx, pad_lz = 0.24, -0.14
    def frame(name, x, y, z, size, key, edge=.004):
        S("Decor_Lounge", add_box(name, pt(pad_lx+x,y,pad_lz+z), size, mats[key],
                                   rot_y=n_ry, bevel=edge, bevel_segs=2))

    for x in (-.348,.348):
        for z in (-.60,.60):
            frame("Bun_Foot",x,.054,z,(.057,.076,.057),"wood_dark")
            frame("Ferrule",x,.029,z,(.06,.02,.06),"brass")
    frame("Bed_Frame",0,.098,0,(.816,.054,1.36),"wood_mid",.011)
    frame("Bed_Band",0,.111,0,(.819,.006,1.363),"gilt",.001)
    for i in range(-4,5):
        frame("Slat",i*.084,.288,-.692,(.056,.377,.036),"wood_light")
    frame("Crest",0,.49,-.692,(.817,.057,.066),"wood_dark",.012)
    for x in (-.373,.373):
        frame("Bed_Post",x,.302,-.692,(.057,.455,.057),"wood_mid")
        frame("Cap",x,.532,-.692,(.064,.024,.064),"gilt")

    def bed(x, y, z):
        return pt(x, y+.11, z)

    S("Decor_Lounge", mark_uv_prio(_add_tufted_mattress("Nook_TuftedPad", bed(pad_lx, 0.078, pad_lz), 0.78, 0.132, 1.32, mats["knit_cream"], rot_y=n_ry), 2))
    # Visible warm tan fabric tuft buttons seated cleanly inside the 8 quilted dimples
    for sx in (-1.0, 1.0):
        for sz in (-0.66, -0.22, 0.22, 0.66):
            S("Decor_Lounge", add_sphere(f"Nook_TuftBtn_{sx:.0f}_{sz:.2f}", bed(pad_lx + sx * 0.164, 0.118, pad_lz + sz * 0.435), 0.015, mats["rattan"], scale=(1.0, 0.45, 1.0), segs=10, rings=6))

    # 3. Cream Cylindrical Headrest Bolster + Soft Cozy Terracotta & Denim Blue Throw Pillows
    S("Decor_Lounge", mark_uv_prio(_add_bolster_pillow("Nook_Bolster", bed(pad_lx, 0.194, pad_lz - 0.51), 0.074, 0.62, mats["parchment"], rot_y=n_ry), 2))
    S("Decor_Lounge", mark_uv_prio(add_throw_pillow("Nook_Pillow_Terra", bed(pad_lx - 0.145, 0.210, pad_lz - 0.36), (0.29, 0.26, 0.115), mats["terracotta"], (-0.58, 0.10, n_ry + 0.24)), 2))
    S("Decor_Lounge", mark_uv_prio(add_throw_pillow("Nook_Pillow_Denim", bed(pad_lx + 0.135, 0.204, pad_lz - 0.38), (0.27, 0.25, 0.110), mats["denim"], (-0.54, -0.10, n_ry - 0.22)), 2))

    # 4. Casually Draped Chunky Cream Knit Throw Blanket aligned with mattress frame (zero corner clipping)
    S("Decor_Lounge", mark_uv_prio(_add_draped_throw("Nook_Throw", pt(pad_lx, 0.0, pad_lz + 0.06), mats["velvet"], rot_y=n_ry), 2))

    # 5. Round Braided Wicker/Rattan Floor Pouf Ottoman (left-back side of rug)
    _add_woven_pouf("Nook_Pouf", pt(-0.38, 0.016, -0.44), 0.225, 0.205, mats["rattan"], S)

    # 6. Low Folding Wooden Bed-Tray Table + Open Storybook + Ceramic Cocoa Mug (left-front side of rug)
    tr_lx, tr_lz, tr_ry = -0.34, 0.28, n_ry - 0.18
    tr_y = 0.195
    def tr_pt(dx: float, dy: float, dz: float) -> tuple[float, float, float]:
        # Local point relative to tray center in world space
        c0, s0 = math.cos(tr_ry), math.sin(tr_ry)
        base = pt(tr_lx, 0.0, tr_lz)
        return (base[0] + dx * c0 + dz * s0, dy, base[2] - dx * s0 + dz * c0)

    S("Decor_Lounge", mark_uv_prio(add_box("Nook_Tray_Top", tr_pt(0.0, tr_y, 0.0), (0.42, 0.014, 0.30), mats["wood_mid"], bevel=0.004, rot_y=tr_ry), 2))
    S("Decor_Lounge", mark_uv_prio(add_box("Nook_Tray_RimN", tr_pt(0.0, tr_y + 0.014, -0.143), (0.42, 0.024, 0.014), mats["wood_dark"], bevel=0.003, rot_y=tr_ry), 2))
    S("Decor_Lounge", mark_uv_prio(add_box("Nook_Tray_RimS", tr_pt(0.0, tr_y + 0.014, 0.143), (0.42, 0.024, 0.014), mats["wood_dark"], bevel=0.003, rot_y=tr_ry), 2))
    S("Decor_Lounge", mark_uv_prio(add_box("Nook_Tray_RimL", tr_pt(-0.203, tr_y + 0.014, 0.0), (0.014, 0.024, 0.28), mats["wood_dark"], bevel=0.003, rot_y=tr_ry), 2))
    S("Decor_Lounge", mark_uv_prio(add_box("Nook_Tray_RimR", tr_pt(0.203, tr_y + 0.014, 0.0), (0.014, 0.024, 0.28), mats["wood_dark"], bevel=0.003, rot_y=tr_ry), 2))
    # 4 splayed folding wooden tray legs + side stretchers
    for sx in (-1, 1):
        for sz in (-1, 1):
            S("Decor_Lounge", mark_uv_prio(add_cylinder_between(
                f"Nook_Tray_Leg_{sx}_{sz}",
                tr_pt(sx * 0.195, 0.016, sz * 0.115),
                tr_pt(sx * 0.165, tr_y - 0.004, sz * 0.110),
                0.010,
                0.011,
                mats["wood_dark"],
                segs=10,
            ), 2))
        S("Decor_Lounge", mark_uv_prio(add_cylinder_between(
            f"Nook_Tray_Bar_{sx}",
            tr_pt(sx * 0.185, 0.075, -0.112),
            tr_pt(sx * 0.185, 0.075, 0.112),
            0.007,
            0.007,
            mats["wood_dark"],
            segs=8,
        ), 2))

    # Open reading book with arched warm parchment pages & ribbon bookmark on the right side of the tray
    _add_open_book("Nook_Book", tr_pt(0.055, tr_y + 0.007, 0.012), mats, tr_ry + 0.06, S)

    # Warm ceramic cocoa mug on coaster (left side of tray)
    mug_p = tr_pt(-0.115, tr_y + 0.007, -0.045)
    S("Decor_Lounge", mark_uv_prio(add_cylinder("Nook_Coaster", (mug_p[0], mug_p[1] + 0.003, mug_p[2]), 0.042, 0.044, 0.006, mats["wood_light"], segs=20), 2))
    S("Decor_Lounge", mark_uv_prio(add_lathe("Nook_Mug", (mug_p[0], mug_p[1] + 0.006, mug_p[2]), [(0.0, 0.0), (0.028, 0.0), (0.032, 0.064), (0.028, 0.068), (0.024, 0.062), (0.022, 0.010), (0.0, 0.010)], mats["ceramic"], segs=24), 2))
    S("Decor_Lounge", mark_uv_prio(add_cylinder("Nook_Cocoa", (mug_p[0], mug_p[1] + 0.058, mug_p[2]), 0.025, 0.025, 0.004, mats["tea_liquid"], segs=18), 2))
    S("Decor_Lounge", mark_uv_prio(add_tube("Nook_Mug_Handle", [(mug_p[0] - 0.029, mug_p[1] + 0.054, mug_p[2]), (mug_p[0] - 0.050, mug_p[1] + 0.040, mug_p[2]), (mug_p[0] - 0.029, mug_p[1] + 0.022, mug_p[2])], 0.0055, mats["ceramic"], bevel_res=3), 2))

    # 7. Retro SNES-Style Game Controller resting on the rug beside the mattress
    gp_lx, gp_lz, gp_ry = 0.08, 0.69, n_ry + 0.30
    def gp_pt(dx: float, dy: float, dz: float) -> tuple[float, float, float]:
        c0, s0 = math.cos(gp_ry), math.sin(gp_ry)
        base = pt(gp_lx, 0.016, gp_lz)
        return (base[0] + dx * c0 + dz * s0, base[1] + dy, base[2] - dx * s0 + dz * c0)

    S("Decor_Lounge", mark_uv_prio(add_box("Nook_Pad_Body", gp_pt(0.0, 0.011, 0.0), (0.096, 0.020, 0.052), mats["trim"], bevel=0.006, bevel_segs=2, rot_y=gp_ry), 2))
    for s in (-1, 1):
        S("Decor_Lounge", mark_uv_prio(add_cylinder(f"Nook_Pad_Grip_{s}", gp_pt(s * 0.046, 0.011, 0.0), 0.030, 0.030, 0.020, mats["trim"], segs=18, bevel_caps=0.004), 2))
    # D-pad (left) & 4 colorful retro buttons (right)
    S("Decor_Lounge", add_box("Nook_Pad_DpadH", gp_pt(-0.045, 0.023, 0.0), (0.024, 0.005, 0.008), mats["steel"], rot_y=gp_ry))
    S("Decor_Lounge", add_box("Nook_Pad_DpadV", gp_pt(-0.045, 0.023, 0.0), (0.008, 0.005, 0.024), mats["steel"], rot_y=gp_ry))
    for b_idx, (bx, bz, mkey) in enumerate([(0.046, -0.010, "denim"), (0.056, 0.0, "crimson"), (0.046, 0.010, "brass"), (0.036, 0.0, "plant")]):
        S("Decor_Lounge", add_cylinder(f"Nook_Pad_Btn_{b_idx}", gp_pt(bx, 0.023, bz), 0.0048, 0.0048, 0.005, mats[mkey], segs=10))
    S("Decor_Lounge", add_tube("Nook_Pad_Cord", [gp_pt(0.0, 0.008, -0.026), pt(gp_lx + 0.04, 0.020, gp_lz - 0.14), pt(pad_lx + 0.03, 0.020, 0.63)], 0.0032, mats["iron"], bevel_res=2))

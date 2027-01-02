"""Shared Blender bmesh geometry, coordinate, and UV helpers."""
from __future__ import annotations

import math
from pathlib import Path
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

OUT_DIR = Path(__file__).resolve().parent.parent / "out" / "west_window"
OUT_DIR.mkdir(parents=True, exist_ok=True)


def to_bl(tx: float, ty: float, tz: float) -> Vector:
    """Three.js (X right, Y up, Z front) -> Blender (X right, Y back, Z up)."""
    return Vector((tx, -tz, ty))


def local_pt(
    origin: tuple[float, float, float],
    rot_y: float,
    lp: tuple[float, float, float],
) -> tuple[float, float, float]:
    """Rotate local Three.js point around Y by rot_y and translate to origin."""
    c = math.cos(rot_y)
    s = math.sin(rot_y)
    return (
        origin[0] + lp[0] * c + lp[2] * s,
        origin[1] + lp[1],
        origin[2] - lp[0] * s + lp[2] * c,
    )


def require_empty_project() -> None:
    """Historical builders must not clear the artist's current MCP session."""
    if bpy.app.background or bpy.data.filepath or bpy.data.is_dirty or bpy.data.objects:
        raise RuntimeError("Use Blender MCP with a fresh empty project")
    if any((OUT_DIR / name).exists() for name in ("study-room.blend", "study-room.glb")):
        raise FileExistsError("Edit the existing study-room.blend via Blender MCP")


def set_smooth(mesh: bpy.types.Mesh, smooth: bool = True) -> None:
    if len(mesh.polygons) > 0:
        mesh.polygons.foreach_set("use_smooth", [smooth] * len(mesh.polygons))
    mesh.update()


def apply_box_uv(obj: bpy.types.Object, scale: float = 0.65) -> None:
    """Create metric-scale box-projected UVMap (uv0) unless _keep_uv0 is set."""
    if obj.get("_keep_uv0"):
        return
    me = obj.data
    if not me.uv_layers:
        me.uv_layers.new(name="UVMap")
    me.uv_layers.active = me.uv_layers["UVMap"]
    bm = bmesh.new()
    bm.from_mesh(me)
    uv_lay = bm.loops.layers.uv.verify()
    world_mat = obj.matrix_world
    for face in bm.faces:
        n = (world_mat.to_3x3() @ face.normal).normalized()
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in face.loops:
            p = world_mat @ loop.vert.co
            if az >= ax and az >= ay:
                u, v = p.x * scale, p.y * scale
            elif ax >= ay and ax >= az:
                u, v = p.y * scale, p.z * scale
            else:
                u, v = p.x * scale, p.z * scale
            loop[uv_lay].uv = (u, v)
    bm.to_mesh(me)
    bm.free()


def mark_uv_prio(obj: bpy.types.Object, prio: int) -> bpy.types.Object:
    obj["_uv_prio"] = prio
    return obj


def link_obj(obj: bpy.types.Object) -> bpy.types.Object:
    bpy.context.collection.objects.link(obj)
    return obj


def add_box(
    name: str,
    center: tuple[float, float, float],
    size: tuple[float, float, float],
    mat: bpy.types.Material,
    bevel: float = 0.0,
    bevel_segs: int = 1,
    rot_y: float = 0.0,
    rot_x: float = 0.0,
    rot_z: float = 0.0,
) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(size[0], size[2], size[1]), verts=bm.verts)
    if bevel > 0.0:
        bmesh.ops.bevel(
            bm,
            geom=list(bm.edges),
            offset=min(bevel, min(size) * 0.35),
            segments=bevel_segs,
            profile=0.5,
            affect="EDGES",
            clamp_overlap=True,
        )
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    set_smooth(me, bevel > 0.0 and bevel_segs >= 2)
    me.materials.append(mat)
    obj = bpy.data.objects.new(name, me)
    obj.location = to_bl(*center)
    obj.rotation_euler = Euler((-rot_x, -rot_z, rot_y), "XYZ")
    return link_obj(obj)


def add_cylinder(
    name: str,
    center: tuple[float, float, float],
    radius_top: float,
    radius_bot: float,
    height: float,
    mat: bpy.types.Material,
    segs: int = 24,
    rot_euler: tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel_caps: float = 0.0,
) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segs,
        radius1=radius_bot,
        radius2=radius_top,
        depth=height,
    )
    if bevel_caps > 0.0:
        cap_edges = [e for e in bm.edges if len(e.link_faces) == 2 and abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-4]
        if cap_edges:
            bmesh.ops.bevel(bm, geom=cap_edges, offset=bevel_caps, segments=2, profile=0.5, affect="EDGES", clamp_overlap=True)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    set_smooth(me, True)
    me.materials.append(mat)
    obj = bpy.data.objects.new(name, me)
    obj.location = to_bl(*center)
    obj.rotation_euler = Euler(rot_euler, "XYZ")
    return link_obj(obj)


def add_cylinder_between(
    name: str,
    p1: tuple[float, float, float],
    p2: tuple[float, float, float],
    r1: float,
    r2: float,
    mat: bpy.types.Material,
    segs: int = 16,
) -> bpy.types.Object:
    v1 = to_bl(*p1)
    v2 = to_bl(*p2)
    diff = v2 - v1
    length = diff.length
    if length < 1e-5:
        length = 1e-5
        diff = Vector((0.0, 0.0, 1.0))
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segs,
        radius1=r1,
        radius2=r2,
        depth=length,
    )
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    set_smooth(me, True)
    me.materials.append(mat)
    obj = bpy.data.objects.new(name, me)
    obj.location = (v1 + v2) * 0.5
    obj.rotation_euler = diff.normalized().to_track_quat("Z", "Y").to_euler("XYZ")
    return link_obj(obj)


def add_torus(
    name: str,
    center: tuple[float, float, float],
    major_r: float,
    minor_r: float,
    mat: bpy.types.Material,
    major_segs: int = 24,
    minor_segs: int = 8,
    rot_euler: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> bpy.types.Object:
    bm = bmesh.new()
    ring_verts: list[list[bmesh.types.BMVert]] = []
    for i in range(major_segs):
        theta = (i / major_segs) * math.tau
        ct, st = math.cos(theta), math.sin(theta)
        loop_v = []
        for j in range(minor_segs):
            phi = (j / minor_segs) * math.tau
            cp, sp = math.cos(phi), math.sin(phi)
            r = major_r + minor_r * cp
            loop_v.append(bm.verts.new((r * ct, r * st, minor_r * sp)))
        ring_verts.append(loop_v)
    for i in range(major_segs):
        ni = (i + 1) % major_segs
        for j in range(minor_segs):
            nj = (j + 1) % minor_segs
            bm.faces.new((ring_verts[i][j], ring_verts[ni][j], ring_verts[ni][nj], ring_verts[i][nj]))
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    set_smooth(me, True)
    me.materials.append(mat)
    obj = bpy.data.objects.new(name, me)
    obj.location = to_bl(*center)
    obj.rotation_euler = Euler(rot_euler, "XYZ")
    return link_obj(obj)


def add_sphere(
    name: str,
    center: tuple[float, float, float],
    radius: float,
    mat: bpy.types.Material,
    scale: tuple[float, float, float] = (1.0, 1.0, 1.0),
    segs: int = 18,
    rings: int = 12,
    rot_euler: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=radius)
    bmesh.ops.scale(bm, vec=(scale[0], scale[2], scale[1]), verts=bm.verts)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    set_smooth(me, True)
    me.materials.append(mat)
    obj = bpy.data.objects.new(name, me)
    obj.location = to_bl(*center)
    obj.rotation_euler = Euler(rot_euler, "XYZ")
    return link_obj(obj)


def add_lathe(
    name: str,
    origin: tuple[float, float, float],
    profile: list[tuple[float, float]],
    mat: bpy.types.Material,
    segs: int = 28,
    rot_euler: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> bpy.types.Object:
    bm = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    for r, y in profile:
        if r < 1e-4:
            v = bm.verts.new((0.0, 0.0, y))
            rings.append([v])
        else:
            ring = []
            for i in range(segs):
                a = (i / segs) * math.tau
                ring.append(bm.verts.new((math.cos(a) * r, math.sin(a) * r, y)))
            rings.append(ring)
    for k in range(len(rings) - 1):
        r0, r1 = rings[k], rings[k + 1]
        if len(r0) == 1 and len(r1) > 1:
            c = r0[0]
            for i in range(segs):
                bm.faces.new((c, r1[i], r1[(i + 1) % segs]))
        elif len(r0) > 1 and len(r1) == 1:
            c = r1[0]
            for i in range(segs):
                bm.faces.new((r0[i], c, r0[(i + 1) % segs]))
        elif len(r0) > 1 and len(r1) > 1:
            for i in range(segs):
                ni = (i + 1) % segs
                bm.faces.new((r0[i], r1[i], r1[ni], r0[ni]))
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    set_smooth(me, True)
    me.materials.append(mat)
    obj = bpy.data.objects.new(name, me)
    obj.location = to_bl(*origin)
    obj.rotation_euler = Euler(rot_euler, "XYZ")
    return link_obj(obj)


def add_tube(
    name: str,
    points: list[tuple[float, float, float]],
    radius: float,
    mat: bpy.types.Material,
    bevel_res: int = 2,
    taper_end: float = 1.0,
) -> bpy.types.Object:
    curve = bpy.data.curves.new(f"{name}_Curve", type="CURVE")
    curve.dimensions = "3D"
    curve.resolution_u = 7 if len(points) > 2 else 1
    curve.bevel_depth = radius
    curve.bevel_resolution = bevel_res
    curve.use_fill_caps = True
    spline = curve.splines.new("NURBS")
    spline.points.add(len(points) - 1)
    for idx, pt in enumerate(points):
        bp = to_bl(*pt)
        spline.points[idx].co = (bp.x, bp.y, bp.z, 1.0)
        if taper_end != 1.0:
            t = idx / max(1, len(points) - 1)
            spline.points[idx].radius = 1.0 * (1.0 - t) + taper_end * t
    spline.use_endpoint_u = True
    spline.order_u = min(4, len(points))
    curve.materials.append(mat)
    cobj = link_obj(bpy.data.objects.new(f"{name}_TmpCurve", curve))
    bpy.ops.object.select_all(action="DESELECT")
    cobj.select_set(True)
    bpy.context.view_layer.objects.active = cobj
    bpy.ops.object.convert(target="MESH")
    mesh_obj = bpy.context.active_object
    mesh_obj.name = name
    mesh_obj.data.name = name
    set_smooth(mesh_obj.data, True)
    return mesh_obj


def add_uv_panel(
    name: str,
    center: tuple[float, float, float],
    w: float,
    h: float,
    mat: bpy.types.Material,
    facing: str = "+Z",
    rot_y_extra: float = 0.0,
) -> bpy.types.Object:
    """Create a quad with guaranteed 0..1 UVs facing +Z, +X, -X, -Z, or -Y in Three.js."""
    bm = bmesh.new()
    hw, hh = w * 0.5, h * 0.5
    if facing == "+Z":
        pts = [(-hw, 0, -hh), (hw, 0, -hh), (hw, 0, hh), (-hw, 0, hh)]
    elif facing == "-Z":
        pts = [(hw, 0, -hh), (-hw, 0, -hh), (-hw, 0, hh), (hw, 0, hh)]
    elif facing == "+X":
        pts = [(0, -hw, -hh), (0, hw, -hh), (0, hw, hh), (0, -hw, hh)]
    elif facing == "-X":
        pts = [(0, hw, -hh), (0, -hw, -hh), (0, -hw, hh), (0, hw, hh)]
    elif facing == "-Y":
        pts = [(-hw, hh, 0), (hw, hh, 0), (hw, -hh, 0), (-hw, -hh, 0)]
    else:
        pts = [(-hw, -hh, 0), (hw, -hh, 0), (hw, hh, 0), (-hw, hh, 0)]

    verts = [bm.verts.new(p) for p in pts]
    face = bm.faces.new(verts)
    uv_lay = bm.loops.layers.uv.verify()
    uvs = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]
    for loop, uv in zip(face.loops, uvs):
        loop[uv_lay].uv = uv
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.uv_layers[0].name = "UVMap"
    me.materials.append(mat)
    obj = bpy.data.objects.new(name, me)
    obj.location = to_bl(*center)
    if rot_y_extra != 0.0:
        obj.rotation_euler = Euler((0.0, 0.0, rot_y_extra), "XYZ")
    obj["_keep_uv0"] = 1
    return link_obj(obj)


def add_arch_spandrel(
    name: str,
    cx: float,
    y_spring: float,
    y_top: float,
    z_center: float,
    radius: float,
    depth: float,
    mat: bpy.types.Material,
    segs: int = 24,
) -> bpy.types.Object:
    """Create solid wall spandrel above a semicircular arch opening."""
    bm = bmesh.new()
    half_d = depth * 0.5
    left_x = cx - radius
    right_x = cx + radius
    top_corner_l = (left_x, y_top)
    top_corner_r = (right_x, y_top)
    bot_corner_l = (left_x, y_spring)
    bot_corner_r = (right_x, y_spring)

    for i in range(segs):
        a0 = math.pi * (i / segs)
        a1 = math.pi * ((i + 1) / segs)
        p0 = (cx + math.cos(a0) * radius, y_spring + math.sin(a0) * radius)
        p1 = (cx + math.cos(a1) * radius, y_spring + math.sin(a1) * radius)
        am = 0.5 * (a0 + a1)
        corner = top_corner_r if am < math.pi * 0.5 else top_corner_l

        for y_off in (-half_d, half_d):
            v_p0 = bm.verts.new((p0[0], -z_center + y_off, p0[1]))
            v_p1 = bm.verts.new((p1[0], -z_center + y_off, p1[1]))
            v_c = bm.verts.new((corner[0], -z_center + y_off, corner[1]))
            if y_off > 0:
                bm.faces.new((v_p0, v_p1, v_c))
            else:
                bm.faces.new((v_p1, v_p0, v_c))

        f0 = bm.verts.new((p0[0], -z_center - half_d, p0[1]))
        f1 = bm.verts.new((p1[0], -z_center - half_d, p1[1]))
        b0 = bm.verts.new((p0[0], -z_center + half_d, p0[1]))
        b1 = bm.verts.new((p1[0], -z_center + half_d, p1[1]))
        bm.faces.new((f0, b0, b1, f1))

    # Bridge the top-center triangle between the arch apex and both top corners
    p_apex = (cx, y_spring + radius)
    for y_off in (-half_d, half_d):
        v_ap = bm.verts.new((p_apex[0], -z_center + y_off, p_apex[1]))
        v_tr = bm.verts.new((top_corner_r[0], -z_center + y_off, top_corner_r[1]))
        v_tl = bm.verts.new((top_corner_l[0], -z_center + y_off, top_corner_l[1]))
        if y_off > 0:
            bm.faces.new((v_ap, v_tl, v_tr))
        else:
            bm.faces.new((v_ap, v_tr, v_tl))

    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    set_smooth(me, False)
    me.materials.append(mat)
    return link_obj(bpy.data.objects.new(name, me))


def add_curtain_drape(
    name: str,
    x_anchor: float,
    y_top: float,
    y_bot: float,
    z_center: float,
    width: float,
    expand_dir: float,
    mat: bpy.types.Material,
) -> bpy.types.Object:
    """Pleated curtain mesh whose local origin is at its outer rod anchor (x_anchor, y_top, z_center),
    extending along `expand_dir` (+1 for Left curtain, -1 for Right curtain) so Three.js can slide/scale cleanly.
    """
    bm = bmesh.new()
    cols, rows = 40, 15
    grid: list[list[bmesh.types.BMVert]] = []
    height = y_top - y_bot
    for r in range(rows + 1):
        v = r / rows
        ly = -v * height
        row_v: list[bmesh.types.BMVert] = []
        for c in range(cols + 1):
            u = c / cols
            lx = expand_dir * u * width
            # Multi-wave pleated folds tapering cleanly at top rod header & bottom hem
            fold_env = 0.65 + 0.35 * math.sin(v * math.pi * 0.85)
            phase = (u * 9 + 0.13 * math.sin(10 * u + v * 2)) * math.pi
            pleat = (math.sin(phase) + .19 * math.sin(2 * phase)) * (.024 + .014 * v) * fold_env
            billow = math.sin(v * math.pi) * 0.014
            lz = -(pleat + billow)  # Three.js +Z -> Blender -Y
            row_v.append(bm.verts.new((lx, lz, ly + .012 * v**5 * math.cos(phase))))
        grid.append(row_v)
    uv_lay = bm.loops.layers.uv.verify()
    for r in range(rows):
        for c in range(cols):
            f = bm.faces.new((grid[r][c], grid[r][c + 1], grid[r + 1][c + 1], grid[r + 1][c]))
            u0, u1 = c / cols, (c + 1) / cols
            v0, v1 = 1.0 - r / rows, 1.0 - (r + 1) / rows
            for loop, uv in zip(f.loops, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]):
                loop[uv_lay].uv = uv
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.uv_layers[0].name = "UVMap"
    set_smooth(me, True)
    me.materials.append(mat)
    obj = link_obj(bpy.data.objects.new(name, me))
    obj.location = to_bl(x_anchor, y_top, z_center)
    obj["_keep_uv0"] = 1
    sol = obj.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.022
    sol.offset = 0.0
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.modifier_apply(modifier=sol.name)
    obj.select_set(False)
    set_smooth(obj.data, True)
    return obj


def add_plush_cushion(
    name: str,
    center: tuple[float, float, float],
    size: tuple[float, float, float],
    mat: bpy.types.Material,
    rot_euler: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.subdivide_edges(bm, edges=list(bm.edges), cuts=3, use_grid_fill=True)
    for v in bm.verts:
        nx, ny, nz = v.co.x * 2.0, v.co.y * 2.0, v.co.z * 2.0
        bulge = max(0.0, 1.0 - 0.35 * (nx * nx + ny * ny + nz * nz) / 3.0)
        v.co.x *= size[0] * (1.0 + 0.08 * bulge)
        v.co.y *= size[2] * (1.0 + 0.08 * bulge)
        v.co.z *= size[1] * (1.0 + 0.14 * bulge)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    set_smooth(me, True)
    me.materials.append(mat)
    obj = bpy.data.objects.new(name, me)
    obj.location = to_bl(*center)
    obj.rotation_euler = Euler(rot_euler, "XYZ")
    return link_obj(obj)


def add_throw_pillow(
    name: str,
    center: tuple[float, float, float],
    size: tuple[float, float, float],
    mat: bpy.types.Material,
    rot_euler: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> bpy.types.Object:
    """Create a realistic plush square/rectangular throw pillow with pinched stitched edges and soft puffy dome."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.subdivide_edges(bm, edges=list(bm.edges), cuts=5, use_grid_fill=True)
    w, h, d = size  # Three.js (X width, Y height, Z thickness)
    for v in bm.verts:
        nx = v.co.x * 2.0  # -1..1 width
        ny = v.co.z * 2.0  # -1..1 height (Blender Z = Three.js Y)
        nz = v.co.y * 2.0  # -1..1 thickness (Blender Y = Three.js -Z)
        ex = max(0.0, 1.0 - nx * nx)
        ey = max(0.0, 1.0 - ny * ny)
        dome = (ex * ey) ** 0.52
        corner_round = 1.0 - 0.075 * (nx * nx * ny * ny)
        edge_soft = 1.0 - 0.025 * (1.0 - ny * ny) * (nx * nx)
        v.co.x = (nx * 0.5) * w * corner_round * edge_soft
        v.co.y = (nz * 0.5) * d * (0.18 + 1.02 * dome)
        v.co.z = (ny * 0.5) * h * corner_round
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    set_smooth(me, True)
    me.materials.append(mat)
    obj = bpy.data.objects.new(name, me)
    obj.location = to_bl(*center)
    obj.rotation_euler = Euler(rot_euler, "XYZ")
    return link_obj(obj)


def add_ergonomic_mouse(origin: tuple[float, float, float], mats: dict[str, bpy.types.Material]) -> list[bpy.types.Object]:
    objs: list[bpy.types.Object] = []
    bm = bmesh.new()
    segs_u, segs_v = 16, 12
    w_half, l_half, h_max = 0.031, 0.056, 0.034
    top_grid: list[list[bmesh.types.BMVert]] = []
    bot_grid: list[list[bmesh.types.BMVert]] = []
    for iv in range(segs_v + 1):
        v = iv / segs_v
        z_norm = v * 2.0 - 1.0
        pz = z_norm * l_half
        width_prof = math.sqrt(max(0.05, 1.0 - (z_norm ** 2) * 0.84)) * (1.0 - 0.12 * max(0.0, -z_norm))
        arch_z = math.sin(v * math.pi) ** 0.72 * (1.0 - 0.14 * max(0.0, -z_norm))
        row_top, row_bot = [], []
        for iu in range(segs_u + 1):
            u = iu / segs_u
            x_norm = u * 2.0 - 1.0
            px = x_norm * w_half * width_prof
            py = arch_z * h_max * max(0.08, 1.0 - (x_norm ** 2) * 0.78)
            row_top.append(bm.verts.new((px, -pz, py + 0.002)))
            row_bot.append(bm.verts.new((px * 0.92, -pz * 0.96, 0.0)))
        top_grid.append(row_top)
        bot_grid.append(row_bot)
    for iv in range(segs_v):
        for iu in range(segs_u):
            bm.faces.new((top_grid[iv][iu], top_grid[iv][iu + 1], top_grid[iv + 1][iu + 1], top_grid[iv + 1][iu]))
            bm.faces.new((bot_grid[iv][iu], bot_grid[iv + 1][iu], bot_grid[iv + 1][iu + 1], bot_grid[iv][iu + 1]))
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    me = bpy.data.meshes.new("Mouse_Shell")
    bm.to_mesh(me)
    bm.free()
    set_smooth(me, True)
    me.materials.append(mats["trim"])
    shell_obj = bpy.data.objects.new("Mouse_Shell", me)
    shell_obj.location = to_bl(*origin)
    objs.append(link_obj(shell_obj))
    objs.append(add_cylinder("Mouse_Wheel", (origin[0], origin[1] + 0.025, origin[2] - 0.024), 0.006, 0.006, 0.0045, mats["brass"], segs=16, rot_euler=(0.0, math.pi * 0.5, 0.0)))
    return objs


def add_botanical_leaf(
    name: str,
    stem_tip: tuple[float, float, float],
    yaw: float,
    pitch: float,
    length: float,
    width: float,
    droop: float,
    mat: bpy.types.Material,
    arch_cup: float = 0.015,
    thickness: float = 0.004,
    cols: int = 8,
    rows: int = 8,
) -> bpy.types.Object:
    bm = bmesh.new()
    grid: list[list[bmesh.types.BMVert]] = []
    for r in range(rows + 1):
        v = r / rows
        w_env = math.sin(v * math.pi) ** 0.72 * (1.0 - 0.25 * v)
        if v < 0.25:
            w_env = max(w_env, v * 2.2)
        ly = -(v * v) * droop + math.sin(v * math.pi) * arch_cup
        lz = v * length
        row_v: list[bmesh.types.BMVert] = []
        for c in range(cols + 1):
            u = (c / cols) * 2.0 - 1.0
            lx = u * width * 0.5 * w_env
            cup = (1.0 - u * u) * arch_cup * 0.45 * math.sin(v * math.pi)
            row_v.append(bm.verts.new(to_bl(lx, ly - cup, lz)))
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
    obj.location = to_bl(*stem_tip)
    obj.rotation_euler = Euler((-pitch, 0.0, yaw), "XYZ")
    sol = obj.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = thickness
    sol.offset = 0.0
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.modifier_apply(modifier=sol.name)
    obj.select_set(False)
    set_smooth(obj.data, True)
    return obj


def add_mechanical_keyboard(origin: tuple[float, float, float], mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    bm = bmesh.new()
    mat_list = [mats["ceramic"], mats["curtain"], mats["pink"]]

    def add_keycap(cx: float, cz: float, u_w: float, u_d: float, h: float, mat_idx: int) -> None:
        hw, hd = u_w * 0.5, u_d * 0.5
        t_hw, t_hd = hw * 0.80, hd * 0.80
        b = [
            bm.verts.new((cx - hw, -cz - hd, 0.0)),
            bm.verts.new((cx + hw, -cz - hd, 0.0)),
            bm.verts.new((cx + hw, -cz + hd, 0.0)),
            bm.verts.new((cx - hw, -cz + hd, 0.0)),
        ]
        t = [
            bm.verts.new((cx - t_hw, -cz - t_hd, h)),
            bm.verts.new((cx + t_hw, -cz - t_hd, h)),
            bm.verts.new((cx + t_hw, -cz + t_hd, h)),
            bm.verts.new((cx - t_hw, -cz + t_hd, h)),
        ]
        faces = [
            bm.faces.new((t[0], t[1], t[2], t[3])),
            bm.faces.new((b[0], b[1], t[1], t[0])),
            bm.faces.new((b[1], b[2], t[2], t[1])),
            bm.faces.new((b[2], b[3], t[3], t[2])),
            bm.faces.new((b[3], b[0], t[0], t[3])),
        ]
        for f in faces:
            f.material_index = mat_idx

    pitch = 0.020
    row_specs = [
        [1.0] * 14,
        [1.4] + [1.0] * 12 + [1.6],
        [1.7] + [1.0] * 11 + [2.0],
        [2.2] + [1.0] * 10 + [2.4],
        [1.2, 1.2, 1.2, 6.2, 1.2, 1.2, 1.2],
    ]
    for r_idx, row in enumerate(row_specs):
        z = (r_idx - 2.0) * pitch
        total_u = sum(row)
        cur_x = -total_u * 0.5 * pitch
        for k_idx, u in enumerate(row):
            cx = cur_x + u * 0.5 * pitch
            m_idx = 2 if (r_idx == 0 and k_idx == 0) or (r_idx == 2 and k_idx == len(row) - 1) else (1 if u > 1.3 else 0)
            add_keycap(cx, z, u * pitch * 0.86, pitch * 0.86, 0.0085, m_idx)
            cur_x += u * pitch

    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    me = bpy.data.meshes.new("KB_Keycaps")
    bm.to_mesh(me)
    bm.free()
    for m in mat_list:
        me.materials.append(m)
    obj = link_obj(bpy.data.objects.new("KB_Keycaps", me))
    obj.location = to_bl(origin[0], origin[1] + 0.017, origin[2])
    obj.rotation_euler = Euler((-0.085, 0.0, 0.0), "XYZ")
    return obj

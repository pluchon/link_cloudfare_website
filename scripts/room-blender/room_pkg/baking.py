"""Cycles high-convergence AO + 4-period Lightmap baking, GLB/Blend export, and diagnostic renders."""
from __future__ import annotations

import math
import os
import bpy
import bmesh
from mathutils import Vector
from .utils import OUT_DIR, apply_box_uv, link_obj, to_bl


def bake_and_export(
    static_groups: dict[str, list[bpy.types.Object]],
    dynamic_objs: list[bpy.types.Object],
) -> None:
    bpy.context.view_layer.update()
    group_names = [k for k, v in static_groups.items() if v]
    all_static_objs: list[bpy.types.Object] = []
    bpy.ops.object.select_all(action="DESELECT")

    for gid, grp_name in enumerate(group_names):
        for obj in static_groups[grp_name]:
            uv_prio = int(obj.get("_uv_prio", 1))
            is_floor_top = obj.name == "Floor_Top"
            bpy.context.view_layer.objects.active = obj
            obj.select_set(True)
            bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
            obj.select_set(False)
            apply_box_uv(obj, scale=0.55)
            bm = bmesh.new()
            bm.from_mesh(obj.data)
            gl = bm.faces.layers.int.new("_grp_id")
            pl = bm.faces.layers.int.new("_uv_prio")
            for f in bm.faces:
                f[gl] = gid
                f[pl] = 0 if (is_floor_top and f.normal.z < -0.9) else uv_prio
            bm.to_mesh(obj.data)
            bm.free()
            all_static_objs.append(obj)

    bpy.ops.object.select_all(action="DESELECT")
    for obj in all_static_objs:
        obj.select_set(True)
    master_obj = all_static_objs[0]
    master_obj.name = "Temp_Bake_Master"
    bpy.context.view_layer.objects.active = master_obj
    bpy.ops.object.join()

    bake_uv = master_obj.data.uv_layers.new(name="UVMap_Bake")
    master_obj.data.uv_layers.active = bake_uv
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66.0), island_margin=0.003, scale_to_bounds=True)
    bpy.ops.object.mode_set(mode="OBJECT")

    bm_uv = bmesh.new()
    bm_uv.from_mesh(master_obj.data)
    uv_bake_lay = bm_uv.loops.layers.uv.get("UVMap_Bake")
    pl_uv = bm_uv.faces.layers.int.get("_uv_prio")
    if uv_bake_lay is not None and pl_uv is not None:
        bm_uv.faces.ensure_lookup_table()
        visited = [False] * len(bm_uv.faces)
        for seed in bm_uv.faces:
            if visited[seed.index]:
                continue
            island: list[bmesh.types.BMFace] = []
            stack = [seed]
            visited[seed.index] = True
            while stack:
                cf = stack.pop()
                island.append(cf)
                for edge in cf.edges:
                    if len(edge.link_faces) < 2:
                        continue
                    c_uvs = {l.vert: l[uv_bake_lay].uv for l in cf.loops if l.vert in edge.verts}
                    for nf in edge.link_faces:
                        if visited[nf.index]:
                            continue
                        n_uvs = {l.vert: l[uv_bake_lay].uv for l in nf.loops if l.vert in edge.verts}
                        if len(c_uvs) == 2 and len(n_uvs) == 2 and all((c_uvs[v] - n_uvs[v]).length_squared < 1e-8 for v in edge.verts):
                            visited[nf.index] = True
                            stack.append(nf)
            max_p = max(f[pl_uv] for f in island)
            s = 0.16 if max_p == 0 else (1.45 if max_p == 2 else 1.0)
            if s != 1.0:
                loops = [l for f in island for l in f.loops]
                if loops:
                    cx = sum(l[uv_bake_lay].uv.x for l in loops) / len(loops)
                    cy = sum(l[uv_bake_lay].uv.y for l in loops) / len(loops)
                    for l in loops:
                        l[uv_bake_lay].uv.x = cx + (l[uv_bake_lay].uv.x - cx) * s
                        l[uv_bake_lay].uv.y = cy + (l[uv_bake_lay].uv.y - cy) * s
        bm_uv.faces.layers.int.remove(pl_uv)
    bm_uv.to_mesh(master_obj.data)
    bm_uv.free()

    scene = bpy.context.scene
    scene.tool_settings.use_uv_select_sync = True
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(margin=0.0035, scale=True, rotate=True)
    bpy.ops.object.mode_set(mode="OBJECT")

    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = int(os.environ.get("ROOM_AO_SAMPLES", 128))
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.01
    scene.cycles.sample_clamp_direct = 6.0
    scene.cycles.sample_clamp_indirect = 3.0
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 4
    scene.cycles.glossy_bounces = 1
    scene.render.bake.margin = 12
    scene.render.bake.use_clear = True
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0
    scene.view_settings.gamma = 1.0
    print(f"[Cycles] Baking {len(group_names)} groups onto 2048 AO & 5 OIDN-denoised Lightmaps")

    seen_mats: list[bpy.types.Material] = []
    for mat in master_obj.data.materials:
        if mat and mat.use_nodes and mat not in seen_mats:
            seen_mats.append(mat)

    def setup_bake_image(img_name: str, size: int = 2048, float_buffer: bool = False):
        img = bpy.data.images.new(img_name, width=size, height=size, alpha=False, float_buffer=float_buffer)
        created = []
        for mat in seen_mats:
            nt = mat.node_tree
            node = nt.nodes.new("ShaderNodeTexImage")
            node.image = img
            node.select = True
            nt.nodes.active = node
            created.append((nt, node))
        return img, created

    def teardown_bake_nodes(created):
        for nt, node in created:
            nt.nodes.remove(node)

    bpy.ops.object.select_all(action="DESELECT")
    master_obj.select_set(True)
    bpy.context.view_layer.objects.active = master_obj

    # Bake 1: 0.65m Contact AO
    world = bpy.data.worlds.new("BakeWorld")
    scene.world = world
    world.use_nodes = True
    bg_node = world.node_tree.nodes.get("Background")
    bg_node.inputs["Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    bg_node.inputs["Strength"].default_value = 1.0

    saved_surface_links = []
    for mat in seen_mats:
        nt = mat.node_tree
        out_node = next((n for n in nt.nodes if n.type == "OUTPUT_MATERIAL"), None)
        if out_node is None:
            continue
        surf_in = out_node.inputs["Surface"]
        orig_from = surf_in.links[0].from_socket if surf_in.links else None
        ao_node = nt.nodes.new("ShaderNodeAmbientOcclusion")
        ao_node.samples = 16
        ao_node.inputs["Distance"].default_value = 0.65
        gamma_node = nt.nodes.new("ShaderNodeGamma")
        gamma_node.inputs["Gamma"].default_value = 1.18
        emit_node = nt.nodes.new("ShaderNodeEmission")
        emit_node.inputs["Strength"].default_value = 1.0
        nt.links.new(ao_node.outputs["AO"], gamma_node.inputs["Color"])
        nt.links.new(gamma_node.outputs["Color"], emit_node.inputs["Color"])
        nt.links.new(emit_node.outputs["Emission"], surf_in)
        saved_surface_links.append((nt, surf_in, orig_from, [ao_node, gamma_node, emit_node]))

    ao_img, ao_nodes = setup_bake_image("Room_AO", 2048)
    bpy.ops.object.bake(type="EMIT")
    ao_png = OUT_DIR / "room_ao.png"
    ao_img.filepath_raw = str(ao_png)
    ao_img.file_format = "PNG"
    ao_img.save()
    teardown_bake_nodes(ao_nodes)

    for nt, surf_in, orig_from, temp_nodes in saved_surface_links:
        for lnk in list(surf_in.links):
            nt.links.remove(lnk)
        if orig_from is not None:
            nt.links.new(orig_from, surf_in)
        for tn in temp_nodes:
            nt.nodes.remove(tn)
    print(f"[Cycles] Baked 2048 Contact AO -> {ao_png}")

    # Hide glass & movable curtains during static lightmap baking
    CURTAIN_CLOSED_SCALE_X = 3.05
    curtain_objs = [d for d in dynamic_objs if d.name in ("Curtain_Left", "Curtain_Right")]
    hidden_for_bake: list[bpy.types.Object] = []
    for dobj in dynamic_objs:
        if dobj.name in ("Mesh_WindowGlass", "Mesh_SkylightGlass", "Curtain_Left", "Curtain_Right"):
            dobj.hide_render = True
            hidden_for_bake.append(dobj)

    def make_bake_light(lname, ltype, pos, energy, color, size=0.15, look_at=None, shape="SQUARE", size_y=None, spread_deg=None, angle_deg=1.5):
        ldata = bpy.data.lights.new(name=lname, type=ltype)
        ldata.energy = energy
        ldata.color = color
        if ltype == "POINT":
            ldata.shadow_soft_size = size
        elif ltype == "SUN":
            ldata.angle = math.radians(angle_deg)
        elif ltype == "AREA":
            ldata.shape = shape
            ldata.size = size
            if shape == "RECTANGLE" and size_y is not None:
                ldata.size_y = size_y
            if spread_deg is not None:
                ldata.spread = math.radians(spread_deg)
        lobj = bpy.data.objects.new(lname, ldata)
        vp = to_bl(*pos)
        lobj.location = vp
        if look_at is not None:
            vt = to_bl(*look_at)
            direction = (vt - vp).normalized()
            up_axis = "Y" if abs(direction.z) >= 0.95 else "Z"
            lobj.rotation_euler = direction.to_track_quat("-Z", up_axis).to_euler("XYZ")
        link_obj(lobj)
        return lobj

    saved_colors = {}
    for mat in seen_mats:
        bsdf = mat.node_tree.nodes.get("Principled BSDF")
        if bsdf:
            saved_colors[mat.name] = tuple(bsdf.inputs["Base Color"].default_value)
            bsdf.inputs["Base Color"].default_value = (0.88, 0.88, 0.88, 1.0)

    import numpy as np

    def bake_time_lightmap(slot_name, world_col, world_str, sun_cfg, win_sky, dormer_sky, lamp_scale, tv_scale, size=1024, curtains_closed=False):
        for co in curtain_objs:
            co.hide_render = not curtains_closed
            co.scale.x = CURTAIN_CLOSED_SCALE_X if curtains_closed else 1.0
        bpy.context.view_layer.update()
        bg_node.inputs["Color"].default_value = (*world_col, 1.0)
        bg_node.inputs["Strength"].default_value = world_str
        lights_now = []
        if sun_cfg is not None:
            s_pos, s_look, s_eng, s_col, s_ang = sun_cfg
            lights_now.append(make_bake_light(f"L_{slot_name}_Sun", "SUN", s_pos, s_eng, s_col, look_at=s_look, angle_deg=s_ang))
        w_eng, w_col = win_sky
        if w_eng > 0.01:
            lights_now.append(make_bake_light(f"L_{slot_name}_Win", "AREA", (-1.65, 2.25, -4.05), w_eng, w_col, size=2.15, look_at=(0.2, 0.9, 0.2), shape="RECTANGLE", size_y=2.05, spread_deg=110.0))
        d_eng, d_col = dormer_sky
        if d_eng > 0.01:
            lights_now.append(make_bake_light(f"L_{slot_name}_Dormer", "AREA", (3.25, 4.22, 1.65), d_eng, d_col, size=1.18, look_at=(1.2, 1.2, 1.8), shape="RECTANGLE", size_y=0.84, spread_deg=105.0))
        if lamp_scale > 0.01:
            lights_now.extend([
                make_bake_light(f"L_{slot_name}_DeskDown", "AREA", (-2.46, 1.02, -2.76), 20.0 * lamp_scale, (1.0, 0.74, 0.40), size=0.28, look_at=(-1.92, 0.74, -2.82), shape="DISK", spread_deg=72.0),
                make_bake_light(f"L_{slot_name}_DeskBounce", "POINT", (-2.15, 1.16, -2.62), 3.0 * lamp_scale, (1.0, 0.72, 0.38), size=0.22),
                make_bake_light(f"L_{slot_name}_FloorDown", "AREA", (1.90, 1.66, -0.38), 18.0 * lamp_scale, (1.0, 0.74, 0.40), size=0.50, look_at=(1.35, 0.0, 0.05), shape="DISK", spread_deg=76.0),
                make_bake_light(f"L_{slot_name}_FloorShade", "POINT", (1.90, 1.82, -0.38), 3.0 * lamp_scale, (1.0, 0.72, 0.38), size=0.28),
                make_bake_light(f"L_{slot_name}_Lantern", "POINT", (2.84, 0.72, 2.32), 7.2 * lamp_scale, (1.0, 0.70, 0.36), size=0.14),
                make_bake_light(f"L_{slot_name}_Chandelier", "POINT", (0.0, 3.22, 0.0), 14.0 * lamp_scale, (1.0, 0.78, 0.48), size=0.65),
                make_bake_light(f"L_{slot_name}_Gal1", "AREA", (1.72, 2.46, -3.14), 7.5 * lamp_scale, (1.0, 0.80, 0.54), size=0.52, look_at=(1.72, 1.82, -3.38), shape="RECTANGLE", size_y=0.12, spread_deg=70.0),
                make_bake_light(f"L_{slot_name}_Gal2", "AREA", (2.70, 2.65, -3.14), 7.5 * lamp_scale, (1.0, 0.80, 0.54), size=0.52, look_at=(2.70, 1.92, -3.38), shape="RECTANGLE", size_y=0.12, spread_deg=70.0),
                make_bake_light(f"L_{slot_name}_ShelfTop", "AREA", (-3.00, 2.56, -1.05), 6.5 * lamp_scale, (1.0, 0.76, 0.46), size=0.12, look_at=(-3.14, 1.91, -1.05), shape="RECTANGLE", size_y=2.10, spread_deg=78.0),
                make_bake_light(f"L_{slot_name}_ShelfMid", "AREA", (-3.00, 1.74, -1.05), 6.0 * lamp_scale, (1.0, 0.76, 0.46), size=0.12, look_at=(-3.14, 1.09, -1.05), shape="RECTANGLE", size_y=2.10, spread_deg=78.0),
                make_bake_light(f"L_{slot_name}_ShelfBot", "AREA", (-3.00, 0.90, -1.05), 5.0 * lamp_scale, (1.0, 0.76, 0.46), size=0.12, look_at=(-3.14, 0.25, -1.05), shape="RECTANGLE", size_y=2.10, spread_deg=78.0),
                make_bake_light(f"L_{slot_name}_SconceE1", "POINT", (3.12, 2.08, -0.60), 6.5 * lamp_scale, (1.0, 0.70, 0.36), size=0.18),
                make_bake_light(f"L_{slot_name}_SconceE2", "POINT", (3.12, 2.08, 0.50), 6.5 * lamp_scale, (1.0, 0.70, 0.36), size=0.18),
                make_bake_light(f"L_{slot_name}_SconceS1", "POINT", (-1.15, 2.08, 3.12), 6.5 * lamp_scale, (1.0, 0.70, 0.36), size=0.18),
                make_bake_light(f"L_{slot_name}_SconceS2", "POINT", (1.15, 2.08, 3.12), 6.5 * lamp_scale, (1.0, 0.70, 0.36), size=0.18),
            ])
        if tv_scale > 0.01:
            lights_now.append(make_bake_light(f"L_{slot_name}_TV", "AREA", (-2.80, 0.84, 2.15), 5.5 * tv_scale, (0.50, 0.80, 1.0), size=0.44, look_at=(-1.6, 0.65, 2.00), shape="RECTANGLE", size_y=0.34, spread_deg=96.0))

        scene.cycles.samples = int(os.environ.get("ROOM_LIGHT_SAMPLES", 128))
        scene.cycles.adaptive_threshold = 0.01
        lm_img, lm_nodes = setup_bake_image(f"Room_{slot_name}_LM", size, float_buffer=True)
        # Runtime lights supply direct sun, the moving curtain shadow and desk lamps.
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"INDIRECT"})
        arr = np.empty(len(lm_img.pixels), dtype=np.float32)
        lm_img.pixels.foreach_get(arr)
        pixels_rgba = arr.reshape((-1, 4))
        rgb = np.maximum(pixels_rgba[:, :3], 0.0)
        pixels_rgba[:, :3] = rgb / (1.0 + rgb * 0.42)
        lm_img.pixels.foreach_set(pixels_rgba.ravel())
        scene.view_settings.view_transform = "Standard"
        scene.view_settings.look = "None"
        scene.view_settings.exposure = 0.0
        scene.view_settings.gamma = 1.0
        lm_png = OUT_DIR / f"room_{slot_name}_lm.png"
        lm_img.filepath_raw = str(lm_png)
        lm_img.file_format = "PNG"
        lm_img.save()
        teardown_bake_nodes(lm_nodes)
        for lo in lights_now:
            bpy.data.objects.remove(lo, do_unlink=True)
        print(f"[Cycles] Baked 1024 {slot_name} Lightmap -> {lm_png}")

    bake_time_lightmap("dawn", (0.40, 0.46, 0.78), 0.025, ((0.9, 2.4, -6.5), (-1.4, 0.6, 0.2), 10.5, (1.0, 0.68, 0.52), 1.6), (24.0, (0.64, 0.72, 1.0)), (20.0, (0.66, 0.74, 1.0)), 0.20, 0.30)
    bake_time_lightmap("noon", (0.74, 0.86, 1.0), 0.022, ((-0.24, 9.0, -3.6), (-1.20, 0.0, -0.36), 15.5, (1.0, 0.96, 0.88), 1.0), (30.0, (0.76, 0.88, 1.0)), (24.0, (0.76, 0.88, 1.0)), 0.0, 0.12)
    bake_time_lightmap("noon_closed", (0.74, 0.86, 1.0), 0.020, ((-0.24, 9.0, -3.6), (-1.20, 0.0, -0.36), 14.0, (1.0, 0.96, 0.88), 1.0), (26.0, (0.76, 0.88, 1.0)), (24.0, (0.76, 0.88, 1.0)), 0.0, 0.12, size=512, curtains_closed=True)
    bake_time_lightmap("dusk", (0.26, 0.26, 0.54), 0.022, ((-4.8, 2.1, -6.5), (0.6, 0.3, 1.4), 12.5, (1.0, 0.54, 0.22), 1.5), (18.0, (0.58, 0.52, 0.86)), (14.0, (0.48, 0.46, 0.82)), 0.42, 0.50)
    bake_time_lightmap("night", (0.02, 0.03, 0.09), 0.010, None, (1.8, (0.28, 0.40, 0.82)), (1.6, (0.28, 0.40, 0.82)), 1.0, 1.0)

    for dobj in hidden_for_bake:
        dobj.hide_render = False
    for co in curtain_objs:
        co.scale.x = 1.0

    for mat in seen_mats:
        if mat.name in saved_colors:
            mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = saved_colors[mat.name]

    master_obj.data.uv_layers.active = master_obj.data.uv_layers["UVMap"]

    # Split back into semantic object groups
    master_mesh = master_obj.data
    for gid, grp_name in enumerate(group_names):
        me_g = master_mesh.copy()
        me_g.name = grp_name
        bm = bmesh.new()
        bm.from_mesh(me_g)
        gl = bm.faces.layers.int.get("_grp_id")
        if gl is not None:
            del_faces = [f for f in bm.faces if f[gl] != gid]
            if del_faces:
                bmesh.ops.delete(bm, geom=del_faces, context="FACES")
            unused_verts = [v for v in bm.verts if not v.link_faces]
            if unused_verts:
                bmesh.ops.delete(bm, geom=unused_verts, context="VERTS")
            bm.faces.layers.int.remove(gl)
        bm.to_mesh(me_g)
        bm.free()
        obj_g = link_obj(bpy.data.objects.new(grp_name, me_g))
        bpy.ops.object.select_all(action="DESELECT")
        obj_g.select_set(True)
        bpy.context.view_layer.objects.active = obj_g
        bpy.ops.object.material_slot_remove_unused()
        obj_g.select_set(False)

    bpy.data.objects.remove(master_obj, do_unlink=True)
    bpy.data.meshes.remove(master_mesh)

    blend_path = OUT_DIR / "study-room.blend"
    bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))
    print(f"[Export] Saved Blend -> {blend_path}")

    glb_path = OUT_DIR / "study-room.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(glb_path),
        export_format="GLB",
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_apply=True,
        export_lights=False,
        export_cameras=False,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )
    print(f"[Export] Exported GLB -> {glb_path} ({os.path.getsize(glb_path) // 1024} KB)")

    # Diagnostic 1280x720 Cycles renders + first_frame.png
    for dobj in dynamic_objs:
        if dobj.name in ("Mesh_WindowGlass", "Mesh_SkylightGlass"):
            dobj.hide_render = True

    bg_node.inputs["Color"].default_value = (0.70, 0.84, 1.0, 1.0)
    bg_node.inputs["Strength"].default_value = 0.08
    diag_lights = [
        make_bake_light("Diag_Sun", "SUN", (-0.24, 9.0, -3.6), 9.0, (1.0, 0.95, 0.88), look_at=(-1.20, 0.0, -0.36), angle_deg=1.4),
        make_bake_light("Diag_WinSky", "AREA", (-1.65, 2.25, -4.05), 75.0, (0.76, 0.88, 1.0), size=2.15, look_at=(0.2, 0.9, 0.2), shape="RECTANGLE", size_y=2.05, spread_deg=110.0),
        make_bake_light("Diag_DormerSky", "AREA", (3.25, 4.22, 1.65), 62.0, (0.76, 0.88, 1.0), size=1.18, look_at=(1.2, 1.2, 1.8), shape="RECTANGLE", size_y=0.84, spread_deg=105.0),
        make_bake_light("Diag_DeskLamp", "AREA", (-2.46, 1.02, -2.76), 24.0, (1.0, 0.82, 0.56), size=0.32, look_at=(-1.92, 0.74, -2.82), shape="DISK", spread_deg=110.0),
    ]

    cam_data = bpy.data.cameras.new("DiagCam")
    cam_obj = bpy.data.objects.new("DiagCam", cam_data)
    link_obj(cam_obj)
    scene.camera = cam_obj
    scene.cycles.samples = int(os.environ.get("ROOM_PREVIEW_SAMPLES", 36))
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720
    scene.render.image_settings.file_format = "PNG"

    eye = (0.0, 1.52, 0.45)
    shots = [
        ("first_frame.png", eye, (-1.15, 1.48, -3.15), 24),
        ("diag_ceiling_corner.png", eye, (2.20, 4.10, -2.40), 22),
        ("diag_scholar_corner.png", (-0.15, 1.55, 0.35), (1.75, 1.35, 1.95), 22),
        ("diag_west_shelf.png", eye, (-3.15, 1.40, -0.55), 24),
        ("diag_south_door.png", eye, (0.15, 1.32, 3.25), 24),
    ]
    for fname, pos, look, lens_mm in shots:
        cam_data.lens = lens_mm
        vp = to_bl(*pos)
        vt = to_bl(*look)
        direction = (vt - vp).normalized()
        cam_obj.location = vp
        cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler("XYZ")
        scene.render.filepath = str(OUT_DIR / fname)
        bpy.ops.render.render(write_still=True)
        print(f"[Preview] Rendered -> {OUT_DIR / fname}")

    for dl in diag_lights:
        bpy.data.objects.remove(dl, do_unlink=True)

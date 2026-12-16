"""Blender 5.3 headless orchestrator for Pelican Ride's 16-zone 3D island, props, BVH QA & previews.

Run:
    "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" --background --python scripts/pelican-blender/build_island.py
"""

from __future__ import annotations

import json
import math
import os
import sys
from pathlib import Path
from typing import Any

import bpy
import numpy as np
from mathutils import Euler, Vector
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from pelican_pkg.layout import DEFAULT_JSON_PATH, OUT_DIR, build_route_splines
from pelican_pkg.props_lib import build_prop_library, export_props_glb
from pelican_pkg.scatter import generate_prop_instances
from pelican_pkg.schema import validate_route_splines
from pelican_pkg.terrain import build_all_terrain_meshes, cloudbridge_chasms, dawn_ice_chasm_spec, from_bl, to_bl

PREVIEW_DIR = OUT_DIR / "preview"


def _assert_mesh_clean(obj: bpy.types.Object) -> tuple[int, int]:
    """Assert zero NaN/Inf vertex coordinates and return (vert_count, tri_count)."""
    me = obj.data
    n_verts = len(me.vertices)
    if n_verts == 0:
        raise AssertionError(f"Mesh {obj.name} has zero vertices")
    coords = np.empty(n_verts * 3, dtype=np.float32)
    me.vertices.foreach_get("co", coords)
    if not np.all(np.isfinite(coords)):
        raise AssertionError(f"Mesh {obj.name} contains NaN or Inf vertices")
    me.calc_loop_triangles()
    return n_verts, len(me.loop_triangles)


def _run_bvh_qa_and_calibrate(
    data: dict[str, Any],
    meshes: dict[str, bpy.types.Object],
) -> dict[str, Any]:
    """Mandatory BVH Anti-Clipping QA Gate:
    1. Raycast every sample in mainLoop and all 3 branches onto Island_Road -> calibrate Y & up (|dY| < 0.01m).
    2. Sweep vertical clearance (0.35m..4.5m) at centerline & shoulders against Terrain, Cave, Bridges -> assert ZERO hits.
    """
    bpy.context.view_layer.update()
    depsgraph = bpy.context.evaluated_depsgraph_get()

    bvh_roads: dict[str, BVHTree] = {
        name: BVHTree.FromObject(obj, depsgraph)
        for name, obj in meshes.items()
        if name.startswith("Road_")
    }
    if not bvh_roads:
        raise AssertionError("[BVH QA] No Road_<slug> meshes found for calibration")

    def cast_road(origin: Vector, max_dist: float, zone_slug: str) -> tuple[Vector | None, Vector | None]:
        primary = bvh_roads.get(f"Road_{zone_slug}")
        if primary is not None:
            loc, norm, _, _ = primary.ray_cast(origin, down_dir, max_dist)
            if loc is not None:
                return loc, norm
        # Seam fallback: check all 16 zone roads (covers exact zone boundary samples)
        best_loc, best_norm, best_d = None, None, 1e9
        for bvh in bvh_roads.values():
            loc, norm, _, d = bvh.ray_cast(origin, down_dir, max_dist)
            if loc is not None and d < best_d:
                best_loc, best_norm, best_d = loc, norm, d
        return best_loc, best_norm

    bvh_obstacles = {
        "Island_Terrain": BVHTree.FromObject(meshes["Island_Terrain"], depsgraph),
        "Island_Cave": BVHTree.FromObject(meshes["Island_Cave"], depsgraph),
        "Island_Bridges": BVHTree.FromObject(meshes["Island_Bridges"], depsgraph),
    }

    down_dir = Vector((0.0, 0.0, -1.0))
    up_dir = Vector((0.0, 0.0, 1.0))

    max_dy = 0.0
    calibrated_count = 0
    obstructions: list[str] = []
    chasms = cloudbridge_chasms(data)
    dawn_chasm = dawn_ice_chasm_spec(data)

    def check_track(track_name: str, samples: list[dict[str, Any]], closed: bool) -> None:
        nonlocal max_dy, calibrated_count
        limit = len(samples) - 1 if closed else len(samples)

        for idx in range(limit):
            smp = samples[idx]
            px, py, pz = float(smp["pos"][0]), float(smp["pos"][1]), float(smp["pos"][2])
            tx, ty, tz = float(smp["tan"][0]), float(smp["tan"][1]), float(smp["tan"][2])
            tan_v = np.array([tx, ty, tz], dtype=np.float64)
            tan_v /= np.linalg.norm(tan_v)
            hw = float(smp["width"]) * 0.5

            in_chasm = (
                track_name == "main"
                and (
                    (
                        smp["zone"] == "cloudbridge"
                        and any(c0 - 2.1 <= float(smp["s"]) <= c1 + 2.1 for c0, c1 in chasms)
                    )
                    or (
                        smp["zone"] == "dawn"
                        and dawn_chasm is not None
                        and (dawn_chasm[0] - 2.1 <= float(smp["s"]) <= dawn_chasm[1] + 2.1)
                    )
                )
            )

            # 1. Calibrate Y against Road_<slug> top deck (skip intentional open broken-bridge chasm!)
            if not in_chasm:
                ray_o = to_bl(px, py + 0.20, pz)
                hit_loc, hit_norm = cast_road(ray_o, 0.45, smp["zone"])
                if hit_loc is None or hit_norm is None:
                    raise AssertionError(
                        f"[BVH QA] Road miss on {track_name}[{idx}] s={smp['s']:.1f}m pos={smp['pos']}"
                    )
                _, hit_y, _ = from_bl(hit_loc)
                dy = abs(hit_y - py)
                if dy > 0.25:
                    raise AssertionError(
                        f"[BVH QA] Large road Y deviation ({dy:.3f}m) on {track_name}[{idx}] s={smp['s']:.1f}m"
                    )
                max_dy = max(max_dy, dy)
                smp["pos"][1] = round(hit_y, 4)

                # Re-verify calibrated delta < 0.01m
                re_loc, _ = cast_road(to_bl(px, smp["pos"][1] + 0.12, pz), 0.28, smp["zone"])
                if re_loc is None or abs(from_bl(re_loc)[1] - smp["pos"][1]) >= 0.01:
                    raise AssertionError(
                        f"[BVH QA] Post-calibration residual >= 0.01m on {track_name}[{idx}]"
                    )

                # Project road surface normal orthogonal to tan_v to preserve exact schema orthogonality
                nx, ny, nz = from_bl(hit_norm)
                n_vec = np.array([nx, ny, nz], dtype=np.float64)
                if n_vec[1] < 0.0:
                    n_vec = -n_vec
                n_ortho = n_vec - float(np.dot(n_vec, tan_v)) * tan_v
                n_len = float(np.linalg.norm(n_ortho))
                if n_len > 1e-4 and (n_ortho[1] / n_len) > 0.5:
                    n_ortho /= n_len
                    smp["up"] = [round(float(v), 6) for v in n_ortho]
                calibrated_count += 1

            # 2. Clearance sweep (0.35m to 4.50m above road) across centerline & +-28% width shoulders
            up_v = np.array(smp["up"], dtype=np.float64)
            right_v = np.cross(tan_v, up_v)
            right_v /= max(float(np.linalg.norm(right_v)), 1e-6)
            base_p = np.array([px, smp["pos"][1], pz], dtype=np.float64)

            for lat_frac in (0.0, -0.28, 0.28):
                cp = base_p + (lat_frac * hw) * right_v
                sweep_o = to_bl(float(cp[0]), float(cp[1]) + 0.35, float(cp[2]))
                for obs_name, bvh_obs in bvh_obstacles.items():
                    h_loc, _, _, h_dist = bvh_obs.ray_cast(sweep_o, up_dir, 4.15)
                    if h_loc is not None:
                        obstructions.append(
                            f"{track_name}[{idx}] ({smp['zone']} s={smp['s']:.1f}m lat={lat_frac:+.2f}) "
                            f"hit {obs_name} at +{0.35 + h_dist:.2f}m"
                        )
                        if len(obstructions) >= 20:
                            return

        if closed:
            # Keep exact closure seam parity
            samples[-1]["pos"] = list(samples[0]["pos"])
            samples[-1]["up"] = list(samples[0]["up"])

    check_track("main", data["mainLoop"]["samples"], closed=True)
    for br in data["branches"]:
        check_track(br["id"], br["samples"], closed=False)

    if obstructions:
        detail = "\n  ".join(obstructions[:12])
        raise AssertionError(f"[BVH QA] Found {len(obstructions)} clearance obstructions (0.35m..4.5m):\n  {detail}")

    # Re-verify branch endpoint Y match with calibrated parent track (supports nested sub-forks)
    track_samples: dict[str, list[dict]] = {"main": data["mainLoop"]["samples"]}
    for br in data["branches"]:
        parent_id = br.get("parent", "main")
        parent_samples = track_samples[parent_id]
        p_s = [s["s"] for s in parent_samples]
        p_y = [s["pos"][1] for s in parent_samples]
        br["samples"][0]["pos"][1] = round(float(np.interp(br["forkS"], p_s, p_y)), 4)
        br["samples"][-1]["pos"][1] = round(float(np.interp(br["mergeS"], p_s, p_y)), 4)
        track_samples[br["id"]] = br["samples"]

    validate_route_splines(data)
    return {
        "calibratedSamples": calibrated_count,
        "maxPreCalibrationDeltaY": round(max_dy, 4),
        "clearanceObstructions": 0,
    }


def _export_terrain_glb(meshes: dict[str, bpy.types.Object], out_path: Path) -> int:
    bpy.ops.object.select_all(action="DESELECT")
    for obj in meshes.values():
        obj.select_set(True)
    bpy.context.view_layer.objects.active = meshes["Island_Terrain"]
    out_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_attributes=True,
        export_materials="EXPORT",
        export_apply=True,
        export_lights=False,
        export_cameras=False,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )
    bpy.ops.object.select_all(action="DESELECT")
    return out_path.stat().st_size


def _render_diagnostic_previews(
    data: dict[str, Any],
    props_lib: dict[str, bpy.types.Object],
    instances_data: dict[str, Any],
) -> list[Path]:
    """Render 5 Cycles CPU denoised 1280x720 diagnostic inspection shots."""
    PREVIEW_DIR.mkdir(parents=True, exist_ok=True)

    # Hide origin prototype props and instantiate lightweight linked-data copies for realistic previews
    for pobj in props_lib.values():
        pobj.hide_render = True
        pobj.hide_viewport = True

    inst_col = bpy.data.collections.new("Preview_Instances")
    bpy.context.scene.collection.children.link(inst_col)
    created_insts: list[bpy.types.Object] = []
    for prop_name, records in instances_data["props"].items():
        proto = props_lib.get(prop_name)
        if proto is None:
            continue
        for idx, rec in enumerate(records):
            inst = bpy.data.objects.new(f"Inst_{prop_name}_{idx}", proto.data)
            inst.location = to_bl(*rec["pos"])
            # Three.js Y-up CCW rotY -> Blender Z-up CCW rotZ
            inst.rotation_euler = Euler((0.0, 0.0, float(rec["rotY"])), "XYZ")
            s = float(rec["scale"])
            inst.scale = (s, s, s)
            inst_col.objects.link(inst)
            created_insts.append(inst)

    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 24
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.03
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
    scene.cycles.max_bounces = 4
    scene.cycles.diffuse_bounces = 2
    scene.cycles.glossy_bounces = 1
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.15

    # Clean sky world + bright sun light
    world = bpy.data.worlds.new("PreviewWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.48, 0.72, 0.96, 1.0)
    bg.inputs["Strength"].default_value = 0.65

    sun_data = bpy.data.lights.new("PreviewSun", type="SUN")
    sun_data.energy = 3.8
    sun_data.color = (1.0, 0.95, 0.86)
    sun_data.angle = math.radians(1.8)
    sun_obj = bpy.data.objects.new("PreviewSun", sun_data)
    sun_obj.location = to_bl(-300.0, 500.0, 300.0)
    sun_dir = (to_bl(0.0, 0.0, 0.0) - sun_obj.location).normalized()
    sun_obj.rotation_euler = sun_dir.to_track_quat("-Z", "Y").to_euler("XYZ")
    bpy.context.collection.objects.link(sun_obj)

    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.clip_start = 0.5
    cam_data.clip_end = 4000.0
    cam_obj = bpy.data.objects.new("PreviewCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    main_samples = data["mainLoop"]["samples"]

    def sample_at_s(s_query: float) -> dict[str, Any]:
        return min(main_samples, key=lambda smp: abs(smp["s"] - s_query))

    def pov_shot(s_query: float, height: float = 4.2, look_ahead_m: float = 36.0, look_dy: float = 2.0) -> tuple[tuple[float, float, float], tuple[float, float, float]]:
        s0 = sample_at_s(s_query)
        s1 = sample_at_s((s_query + look_ahead_m) % data["mainLoop"]["totalLength"])
        eye = (float(s0["pos"][0]), float(s0["pos"][1]) + height, float(s0["pos"][2]))
        tgt = (float(s1["pos"][0]), float(s1["pos"][1]) + look_dy, float(s1["pos"][2]))
        return eye, tgt

    ov_desert = next(o for o in data["overpasses"] if o["id"] == "desert_redrock_arch")
    ov_cloud = next(o for o in data["overpasses"] if o["id"] == "cloudbridge_over_creek")
    creek_z = next(z for z in data["zones"] if z["slug"] == "creek")
    neon_z = next(z for z in data["zones"] if z["slug"] == "neon")
    cave_z = next(z for z in data["zones"] if z["slug"] == "cave")
    dawn_z = next(z for z in data["zones"] if z["slug"] == "dawn")
    cloud_z = next(z for z in data["zones"] if z["slug"] == "cloudbridge")

    # Targeted inspection cameras (including broken-bridge chasm, cliff tunnel, cave interior & glacial lake!)
    balloon_br = next(b for b in data["branches"] if b["id"] == "balloon_ridge")
    creek_eye, creek_tgt = pov_shot(creek_z["startS"] + 60.0, height=5.8, look_ahead_m=72.0, look_dy=11.0)
    desert_eye, desert_tgt = pov_shot(ov_desert["lowerS"] - 42.0, height=4.5, look_ahead_m=48.0, look_dy=7.5)
    cave_eye, cave_tgt = pov_shot(cave_z["startS"] + 96.0, height=3.8, look_ahead_m=38.0, look_dy=3.8)
    cloud_eye, cloud_tgt = pov_shot(ov_cloud["upperS"] - 36.0, height=7.2, look_ahead_m=56.0, look_dy=-6.0)
    tunnel_eye, tunnel_tgt = pov_shot(cloud_z["startS"] + 4.0, height=4.8, look_ahead_m=48.0, look_dy=1.2)
    neon_eye, neon_tgt = pov_shot(neon_z["startS"] + 95.0, height=5.5, look_ahead_m=76.0, look_dy=5.5)
    dawn_smp = sample_at_s(dawn_z["startS"] + 125.0)
    lake_eye = (float(dawn_smp["pos"][0]), float(dawn_smp["pos"][1]) + 14.0, float(dawn_smp["pos"][2]))
    lake_ww = next(w for w in data["waterways"] if w["id"] == "dawn_glacial_lake")
    lake_tgt = (float(lake_ww["points"][1][0]), float(lake_ww["points"][1][1]), float(lake_ww["points"][1][2]))
    river_ww = next(w for w in data["waterways"] if w["id"] == "creek_valley_river")
    sp_head = river_ww["points"][0]
    sp_pool = river_ww["points"][1]
    karst_eye = (float(sp_pool[0]) - 28.0, float(sp_pool[1]) + 12.0, float(sp_pool[2]) + 34.0)
    karst_tgt = (float(sp_head[0]), float(sp_head[1]) + 4.0, float(sp_head[2]))
    yjunc_eye, yjunc_tgt = pov_shot(balloon_br["forkS"] - 14.0, height=13.5, look_ahead_m=46.0, look_dy=0.5)

    # Add soft interior amethyst point lights inside Crystal Cave so 04_cave_interior_pov shows cave relief clearly
    cave_lights: list[bpy.types.Object] = []
    for offset in (70.0, 110.0, 150.0, 190.0):
        csmp = sample_at_s(cave_z["startS"] + offset)
        ldata = bpy.data.lights.new(f"CaveGlow_{int(offset)}", type="POINT")
        ldata.energy = 12000.0
        ldata.color = (0.72, 0.56, 1.0)
        ldata.shadow_soft_size = 2.5
        lobj = bpy.data.objects.new(ldata.name, ldata)
        lobj.location = to_bl(float(csmp["pos"][0]), float(csmp["pos"][1]) + 6.5, float(csmp["pos"][2]))
        bpy.context.collection.objects.link(lobj)
        cave_lights.append(lobj)

    shots = [
        ("01_overview.png", (-860.0, 720.0, 920.0), (10.0, 48.0, -60.0), 26.0, (0.48, 0.72, 0.96), 0.70, 3.8),
        ("02_creek_valley_pov.png", creek_eye, creek_tgt, 24.0, (0.50, 0.76, 0.98), 0.75, 4.0),
        ("03_desert_arch_pov.png", desert_eye, desert_tgt, 24.0, (0.94, 0.62, 0.42), 0.60, 4.2),
        ("04_cave_interior_pov.png", cave_eye, cave_tgt, 22.0, (0.04, 0.03, 0.08), 0.08, 0.0),
        ("05_cloudbridge_pov.png", cloud_eye, cloud_tgt, 24.0, (0.86, 0.74, 0.62), 0.72, 3.6),
        ("07_y_junction_check.png", yjunc_eye, yjunc_tgt, 26.0, (0.52, 0.78, 0.96), 0.75, 4.0),
        ("12_glacial_lake_pov.png", lake_eye, lake_tgt, 22.0, (0.78, 0.72, 0.86), 0.75, 3.2),
        ("13_cloudbridge_tunnel_pov.png", tunnel_eye, tunnel_tgt, 24.0, (0.86, 0.74, 0.62), 0.72, 3.6),
        ("14_neon_city_pov.png", neon_eye, neon_tgt, 24.0, (0.04, 0.05, 0.14), 0.25, 0.3),
        ("15_karst_spring_pov.png", karst_eye, karst_tgt, 24.0, (0.50, 0.76, 0.98), 0.75, 4.0),
    ]

    rendered: list[Path] = []
    for fname, eye, tgt, lens_mm, sky_col, sky_str, sun_e in shots:
        bg.inputs["Color"].default_value = (*sky_col, 1.0)
        bg.inputs["Strength"].default_value = sky_str
        sun_data.energy = sun_e
        cam_data.lens = lens_mm
        vp = to_bl(*eye)
        vt = to_bl(*tgt)
        direction = (vt - vp).normalized()
        cam_obj.location = vp
        cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler("XYZ")
        out_p = PREVIEW_DIR / fname
        scene.render.filepath = str(out_p)
        bpy.ops.render.render(write_still=True)
        rendered.append(out_p)
        print(f"[Preview] Rendered -> {out_p}")

    # Dedicated close-up Prop Library Showcase (`08_props_showcase.png`) so every sculpted prop is visually audited!
    showcase_objs: list[bpy.types.Object] = []
    hidden_prev: list[tuple[bpy.types.Object, bool]] = []
    for o in bpy.data.objects:
        if o not in (sun_obj, cam_obj):
            hidden_prev.append((o, o.hide_render))
            o.hide_render = True

    stage_col = bpy.data.collections.new("Props_Showcase")
    bpy.context.scene.collection.children.link(stage_col)

    # Matte neutral studio floor plane at y = 0 (Three.js)
    bpy.ops.mesh.primitive_plane_add(size=120.0, location=(0.0, 0.0, 0.0))
    floor_obj = bpy.context.active_object
    floor_obj.name = "Showcase_Floor"
    floor_mat = bpy.data.materials.new("Mat_Showcase_Floor")
    floor_mat.use_nodes = True
    f_bsdf = floor_mat.node_tree.nodes.get("Principled BSDF")
    f_bsdf.inputs["Base Color"].default_value = (0.58, 0.68, 0.46, 1.0)
    f_bsdf.inputs["Roughness"].default_value = 0.88
    floor_obj.data.materials.append(floor_mat)
    showcase_objs.append(floor_obj)

    # Row 1 (front, z = +10): natural flora & rocks; Row 2 (back, z = -10): architecture & landmarks
    lineup = [
        ("pine", -20.0, 9.0, 0.95, 0.3),
        ("pine_snow", -13.0, 9.0, 0.95, -0.4),
        ("sakura_tree", -5.5, 9.0, 0.95, 0.2),
        ("autumn_tree", 2.0, 9.0, 0.95, -0.2),
        ("green_tree", 9.5, 9.0, 0.95, 0.5),
        ("palm", 16.5, 9.0, 0.92, -0.3),
        ("cactus", 22.5, 10.5, 1.05, 0.2),
        ("bush", -16.5, 14.5, 1.2, 0.4),
        ("rock_red", -9.5, 14.5, 1.0, 0.2),
        ("rock_grey", -2.5, 14.5, 1.0, 0.8),
        ("rock_snow", 4.5, 14.5, 1.0, -0.3),
        ("crystal_cluster", 11.5, 14.5, 1.0, 0.5),
        ("lamp_post", 18.0, 14.5, 1.0, -1.57),
        ("cabin", -18.0, -6.0, 1.0, 0.4),
        ("cabin_snow", -8.0, -6.0, 1.0, 0.3),
        ("windmill", 3.5, -7.0, 0.92, 0.25),
        ("torii", 18.5, -8.5, 0.72, 0.25),
    ]
    for pname, tx, tz, sc, ry in lineup:
        proto = props_lib.get(pname)
        if proto is None:
            continue
        inst = bpy.data.objects.new(f"Show_{pname}", proto.data)
        inst.location = to_bl(tx, 0.0, tz)
        inst.rotation_euler = Euler((0.0, 0.0, ry), "XYZ")
        inst.scale = (sc, sc, sc)
        stage_col.objects.link(inst)
        showcase_objs.append(inst)

    bg.inputs["Color"].default_value = (0.52, 0.76, 0.96, 1.0)
    bg.inputs["Strength"].default_value = 0.78
    sun_data.energy = 4.2
    cam_data.lens = 26.0
    vp = to_bl(1.5, 16.5, 44.0)
    vt = to_bl(0.5, 5.2, 2.0)
    cam_obj.location = vp
    cam_obj.rotation_euler = (vt - vp).normalized().to_track_quat("-Z", "Y").to_euler("XYZ")
    show_p = PREVIEW_DIR / "08_props_showcase.png"
    scene.render.filepath = str(show_p)
    bpy.ops.render.render(write_still=True)
    rendered.append(show_p)
    print(f"[Preview] Rendered -> {show_p}")

    for obj in showcase_objs:
        bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.collections.remove(stage_col)
    for o, prev_hide in hidden_prev:
        o.hide_render = prev_hide

    # Clean up temporary preview instances, lights, and camera
    for obj in created_insts + cave_lights + [sun_obj, cam_obj]:
        bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.collections.remove(inst_col)
    for pobj in props_lib.values():
        pobj.hide_render = False
        pobj.hide_viewport = False

    return rendered


def main() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)

    # 1. Generate canonical route_splines.json topology
    data = build_route_splines()

    # 2. Build all 5 core island meshes
    meshes = build_all_terrain_meshes(data)
    print("[Build] Island mesh stats:")
    total_tris = 0
    for name, obj in meshes.items():
        nv, nt = _assert_mesh_clean(obj)
        total_tris += nt
        print(f"  {name:16s}: {nv:6d} verts, {nt:6d} tris")

    # 3. Mandatory BVH Anti-Clipping QA Gate & spline Y/up calibration
    qa = _run_bvh_qa_and_calibrate(data, meshes)
    print(
        f"[BVH QA] PASSED: calibrated {qa['calibratedSamples']} samples, "
        f"maxPreCalibDY={qa['maxPreCalibrationDeltaY']:.4f}m, "
        f"obstructions={qa['clearanceObstructions']}"
    )

    # 4. Write BVH-calibrated route_splines.json
    DEFAULT_JSON_PATH.parent.mkdir(parents=True, exist_ok=True)
    DEFAULT_JSON_PATH.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[Export] Calibrated route_splines.json -> {DEFAULT_JSON_PATH}")

    # 5. Export Draco-compressed island_terrain.glb
    terrain_glb = OUT_DIR / "island_terrain.glb"
    terrain_bytes = _export_terrain_glb(meshes, terrain_glb)
    print(f"[Export] {terrain_glb} -> {terrain_bytes / 1024:.1f} KB ({terrain_bytes / (1024 * 1024):.2f} MB)")
    if terrain_bytes > int(3.5 * 1024 * 1024):
        raise AssertionError(f"island_terrain.glb ({terrain_bytes / (1024*1024):.2f} MB) exceeds 3.5 MB budget!")

    # 6. Build 21-prop library & export Draco pelican_props.glb
    props_lib = build_prop_library()
    prop_tris = 0
    for pname, pobj in props_lib.items():
        _, pnt = _assert_mesh_clean(pobj)
        prop_tris += pnt
    props_glb = OUT_DIR / "pelican_props.glb"
    props_bytes = export_props_glb(props_lib, props_glb)
    print(
        f"[Export] {props_glb} -> {len(props_lib)} props, {prop_tris} tris, "
        f"{props_bytes / 1024:.1f} KB"
    )
    if props_bytes > 500 * 1024:
        raise AssertionError(f"pelican_props.glb ({props_bytes / 1024:.1f} KB) exceeds 500 KB budget!")

    # 7. Generate BVH-grounded anti-clipping instances.json
    instances_json = OUT_DIR / "instances.json"
    instances_data = generate_prop_instances(data, meshes["Island_Terrain"], instances_json)
    total_insts = sum(len(v) for v in instances_data["props"].values())
    print(f"[Export] {instances_json} -> {total_insts} instances across {len(instances_data['props'])} prop kinds")
    for k, v in instances_data["props"].items():
        if v:
            print(f"    {k:16s}: {len(v):4d}")

    # 8. Save master .blend file (organize props into separate collection)
    props_col = bpy.data.collections.new("Props_Library")
    bpy.context.scene.collection.children.link(props_col)
    for pobj in props_lib.values():
        bpy.context.collection.objects.unlink(pobj)
        props_col.objects.link(pobj)
    blend_path = OUT_DIR / "pelican_island.blend"
    bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))
    print(f"[Export] Saved master blend -> {blend_path}")

    # 9. Render diagnostic preview PNGs (skippable via PELICAN_SKIP_PREVIEW=1 for fast rebuilds)
    if os.environ.get("PELICAN_SKIP_PREVIEW") != "1":
        _render_diagnostic_previews(data, props_lib, instances_data)
    print(f"[DONE] Wave 1 Island build complete! Total terrain tris={total_tris}, props={len(props_lib)}, instances={total_insts}")


if __name__ == "__main__":
    main()

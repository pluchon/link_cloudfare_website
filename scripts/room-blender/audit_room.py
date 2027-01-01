"""Close-up visual self-audit (no bake): builds the room and renders diagnostic views with UV-grid test textures.

Run:
    "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" --background --python scripts/room-blender/audit_room.py
"""
from __future__ import annotations

import sys
from pathlib import Path

import bpy

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from room_pkg.architecture import build_architecture
from room_pkg.ceiling_decor import build_ceiling_decor
from room_pkg.furniture import build_furniture
from room_pkg.materials import create_materials
from room_pkg.rest_nook import build_rest_nook
from room_pkg.scholar_corner import build_scholar_corner
from room_pkg.utils import OUT_DIR, apply_box_uv, clear_scene, link_obj, to_bl

OUT = OUT_DIR / "audit"
OUT.mkdir(parents=True, exist_ok=True)

SHOTS = [
    ("shelf", (-1.45, 2.16, -1.69), (-3.12, 2.13, -1.69), 36),
    ("writing", (-1.68, 1.40, -1.32), (-1.68, .85, -2.94), 25),
    ("scope", (.24, 1.57, 1.01), (1.48, 1.34, 1.92), 25),
    ("m_image3_rest_nook", (0.12, 1.50, 2.75), (-1.48, 0.14, 1.56), 25),
]


def _add_night_lights() -> list[bpy.types.Object]:
    from mathutils import Vector

    def mk(name, ltype, pos, energy, color, size=0.2, look_at=None, shape="DISK", spread_deg=80.0):
        ld = bpy.data.lights.new(name, ltype)
        ld.energy = energy
        ld.color = color
        if ltype == "POINT":
            ld.shadow_soft_size = size
        elif ltype == "AREA":
            ld.shape = shape
            ld.size = size
            ld.spread = __import__("math").radians(spread_deg)
        lo = bpy.data.objects.new(name, ld)
        vp = to_bl(*pos)
        lo.location = vp
        if look_at is not None:
            vt = to_bl(*look_at)
            d = (vt - vp).normalized()
            lo.rotation_euler = d.to_track_quat("-Z", "Y" if abs(d.z) >= 0.95 else "Z").to_euler("XYZ")
        return link_obj(lo)

    return [
        mk("N_DeskDown", "AREA", (-2.46, 1.02, -2.76), 26.0, (1.0, 0.74, 0.40), 0.28, (-1.92, 0.74, -2.82), "DISK", 70.0),
        mk("N_DeskBounce", "POINT", (-2.15, 1.16, -2.62), 3.5, (1.0, 0.72, 0.38), 0.22),
        mk("N_FloorDown", "AREA", (1.90, 1.66, -0.38), 34.0, (1.0, 0.74, 0.40), 0.48, (1.35, 0.0, 0.05), "DISK", 72.0),
        mk("N_FloorShade", "POINT", (1.90, 1.82, -0.38), 4.5, (1.0, 0.72, 0.38), 0.28),
        mk("N_Lantern", "POINT", (2.84, 0.68, 2.32), 12.0, (1.0, 0.68, 0.32), 0.14),
        mk("N_SconceE1", "POINT", (3.12, 2.08, -0.60), 6.5, (1.0, 0.70, 0.36), 0.18),
        mk("N_SconceE2", "POINT", (3.12, 2.08, 0.50), 6.5, (1.0, 0.70, 0.36), 0.18),
        mk("N_SconceS1", "POINT", (-1.15, 2.08, 3.12), 6.5, (1.0, 0.70, 0.36), 0.18),
        mk("N_SconceS2", "POINT", (1.15, 2.08, 3.12), 6.5, (1.0, 0.70, 0.36), 0.18),
    ]


def main() -> None:
    clear_scene()
    mats = create_materials()
    build_architecture(mats, lambda g, o: o, lambda o: o)
    build_furniture(mats, lambda g, o: o, lambda o: o)
    build_scholar_corner(mats, lambda g, o: o, lambda o: o)
    build_ceiling_decor(mats, lambda g, o: o, lambda o: o)
    build_rest_nook(mats, lambda g, o: o, lambda o: o)

    grid = bpy.data.images.new("UVTest", 512, 512, alpha=False)
    bpy.ops.image.new(name="UVGrid", width=512, height=512, generated_type="COLOR_GRID")
    grid = bpy.data.images["UVGrid"]
    for key in ("screen_crt", "face_cal", "screen_mon"):
        m = mats[key]
        nt = m.node_tree
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = grid
        bsdf = nt.nodes["Principled BSDF"]
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = 0.6

    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 32
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
    scene.render.resolution_x = 960
    scene.render.resolution_y = 540
    scene.view_settings.view_transform = "Standard"
    world = bpy.data.worlds.new("W")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (0.85, 0.9, 1.0, 1.0)
    bg.inputs["Strength"].default_value = 0.15

    fill_objs = []
    for i, (px, py, pz) in enumerate([(0.0, 3.2, 0.0), (-2.0, 3.0, -2.0), (2.0, 3.0, 2.0), (-2.0, 2.5, 2.0), (2.0, 2.5, -2.0)]):
        ld = bpy.data.lights.new(f"Fill{i}", "POINT")
        ld.energy = 55.0
        ld.shadow_soft_size = 0.5
        lo = bpy.data.objects.new(f"Fill{i}", ld)
        lo.location = to_bl(px, py, pz)
        link_obj(lo)
        fill_objs.append(lo)

    cam_data = bpy.data.cameras.new("AuditCam")
    cam = bpy.data.objects.new("AuditCam", cam_data)
    link_obj(cam)
    scene.camera = cam
    curtains = [bpy.data.objects.get("Curtain_Left"), bpy.data.objects.get("Curtain_Right")]

    for shot in SHOTS:
        name, eye, look, lens = shot[:4]
        sx = shot[4] if len(shot) > 4 else 1.0
        for c in curtains:
            if c:
                c.scale.x = sx
        cam_data.lens = lens
        vp, vt = to_bl(*eye), to_bl(*look)
        cam.location = vp
        cam.rotation_euler = (vt - vp).normalized().to_track_quat("-Z", "Y").to_euler("XYZ")
        scene.render.filepath = str(OUT / f"{name}.png")
        bpy.ops.render.render(write_still=True)
        print(f"[Audit] {name}")

    for fo in fill_objs:
        bpy.data.objects.remove(fo, do_unlink=True)
    bg.inputs["Color"].default_value = (0.02, 0.03, 0.09, 1.0)
    bg.inputs["Strength"].default_value = 0.012
    _add_night_lights()
    cam_data.lens = 20
    vp, vt = to_bl(-0.4, 1.65, 2.2), to_bl(0.6, 1.05, -1.2)
    cam.location = vp
    cam.rotation_euler = (vt - vp).normalized().to_track_quat("-Z", "Y").to_euler("XYZ")
    scene.render.filepath = str(OUT / "d_night_warm_glow.png")
    bpy.ops.render.render(write_still=True)
    print("[Audit] d_night_warm_glow")


if __name__ == "__main__":
    main()

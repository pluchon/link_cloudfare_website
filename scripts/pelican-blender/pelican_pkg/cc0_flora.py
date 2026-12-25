"""Supplemental CC0-1.0 natural vegetation, rocks & coastal boats loader.

Imports the 17 Quaternius CC0-1.0 GLBs from `scripts/pelican-blender/cc0_raw/` as
supplemental natural variants (NEVER overwriting or removing any handcrafted landmarks
in `props_lib.py` such as windmills, lighthouses, hot-air balloons, cabins, torii, or
neon skyline architecture).

Every imported mesh is normalized to canonical scale/pivot with buried root sink,
decimated to strict WebGL poly budgets, shaded with Ghibli/Short-Hike spherical
canopy normals + warm-sunlit / cool-underside vertex color grading, and bound to
the shared `Mat_Prop_Std` / `Mat_Prop_Emit` materials.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

RAW_DIR = Path(__file__).resolve().parent.parent / "cc0_raw"

ColorRGB = tuple[float, float, float]


def _srgb_to_linear(rgb: ColorRGB) -> ColorRGB:
    def _c(v: float) -> float:
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4

    return (_c(rgb[0]), _c(rgb[1]), _c(rgb[2]))


@dataclass(frozen=True)
class CC0FloraSpec:
    prop_key: str        # Prototype name in pelican_props.glb & instances.json
    filename: str        # Source file inside scripts/pelican-blender/cc0_raw/
    radius: float        # Spatial footprint radius (m) for scatter collision
    target_height: float # Normalized height in meters
    max_polys: int       # Strict triangle/poly budget
    sink_z: float        # Buried root/base sink below y=0 (m) to prevent slope floating
    palette: dict[str, ColorRGB]
    foliage_tokens: tuple[str, ...] = ()
    emit_tokens: tuple[str, ...] = ()
    smooth_all: bool = False


# All 17 CC0 assets as supplemental natural flora/rocks/boats (landmarks stay in props_lib.py!)
CC0_FLORA_SPECS: tuple[CC0FloraSpec, ...] = (
    CC0FloraSpec(
        prop_key="cc0_pine",
        filename="pine.glb",
        radius=2.4,
        target_height=9.4,
        max_polys=820,
        sink_z=0.35,
        palette={"tree": (0.42, 0.28, 0.19), "leaves": (0.21, 0.50, 0.32)},
        foliage_tokens=("leaves",),
    ),
    CC0FloraSpec(
        prop_key="cc0_pine_snow",
        filename="pine_snow.glb",
        radius=2.4,
        target_height=9.6,
        max_polys=820,
        sink_z=0.35,
        palette={"tree": (0.39, 0.28, 0.22), "leaves": (0.23, 0.46, 0.42)},
        foliage_tokens=("leaves",),
    ),
    CC0FloraSpec(
        prop_key="cc0_green_tree",
        filename="green_tree.glb",
        radius=2.6,
        target_height=8.2,
        max_polys=820,
        sink_z=0.32,
        palette={"tree": (0.46, 0.31, 0.20), "leaves": (0.34, 0.65, 0.32)},
        foliage_tokens=("leaves",),
    ),
    CC0FloraSpec(
        prop_key="cc0_autumn_tree",
        filename="autumn_tree.glb",
        radius=2.6,
        target_height=8.4,
        max_polys=820,
        sink_z=0.32,
        palette={"tree": (0.43, 0.27, 0.18), "leaves": (0.86, 0.44, 0.20)},
        foliage_tokens=("leaves",),
    ),
    CC0FloraSpec(
        prop_key="cc0_sakura_tree",
        filename="sakura_tree.glb",
        radius=2.7,
        target_height=8.0,
        max_polys=820,
        sink_z=0.32,
        palette={"tree": (0.48, 0.34, 0.29), "leaves": (0.94, 0.67, 0.77)},
        foliage_tokens=("leaves",),
    ),
    CC0FloraSpec(
        prop_key="cc0_palm",
        filename="palm.glb",
        radius=2.2,
        target_height=8.8,
        max_polys=1100,
        sink_z=0.35,
        palette={
            "wood": (0.56, 0.41, 0.26),
            "darkgreen": (0.26, 0.58, 0.31),
            "green": (0.42, 0.70, 0.33),
        },
        foliage_tokens=("green", "darkgreen"),
    ),
    CC0FloraSpec(
        prop_key="cc0_cactus",
        filename="cactus.glb",
        radius=1.3,
        target_height=3.4,
        max_polys=520,
        sink_z=0.22,
        palette={"green": (0.30, 0.58, 0.32), "lightorange": (0.92, 0.54, 0.34)},
        smooth_all=True,
    ),
    CC0FloraSpec(
        prop_key="cc0_bush",
        filename="bush.glb",
        radius=1.2,
        target_height=1.8,
        max_polys=360,
        sink_z=0.20,
        palette={"tree": (0.44, 0.30, 0.19), "leaves": (0.31, 0.64, 0.33)},
        foliage_tokens=("leaves",),
    ),
    CC0FloraSpec(
        prop_key="cc0_rock_grey",
        filename="rock_grey.glb",
        radius=2.2,
        target_height=2.4,
        max_polys=260,
        sink_z=0.35,
        palette={"rock": (0.54, 0.57, 0.62)},
    ),
    CC0FloraSpec(
        prop_key="cc0_rock_red",
        filename="rock_red.glb",
        radius=2.4,
        target_height=3.1,
        max_polys=260,
        sink_z=0.40,
        palette={"rock": (0.76, 0.42, 0.27)},
    ),
    CC0FloraSpec(
        prop_key="cc0_rock_snow",
        filename="rock_snow.glb",
        radius=2.2,
        target_height=2.6,
        max_polys=260,
        sink_z=0.35,
        palette={"rock": (0.50, 0.55, 0.64), "snow": (0.90, 0.94, 0.98)},
    ),
    CC0FloraSpec(
        prop_key="cc0_grass_tuft",
        filename="grass_tuft.glb",
        radius=0.55,
        target_height=0.95,
        max_polys=260,
        sink_z=0.08,
        palette={"leaves": (0.40, 0.70, 0.33)},
        foliage_tokens=("leaves",),
    ),
    CC0FloraSpec(
        prop_key="cc0_wildflower_patch",
        filename="wildflower_patch.glb",
        radius=0.65,
        target_height=0.80,
        max_polys=420,
        sink_z=0.06,
        palette={
            "green": (0.35, 0.66, 0.33),
            "cyan": (0.95, 0.64, 0.76),
            "yellow": (0.96, 0.84, 0.36),
        },
        foliage_tokens=("green", "cyan", "yellow"),
    ),
    CC0FloraSpec(
        prop_key="cc0_snow_deadwood",
        filename="snow_deadwood.glb",
        radius=1.35,
        target_height=4.4,
        max_polys=780,
        sink_z=0.24,
        palette={"white": (0.62, 0.59, 0.55), "black": (0.44, 0.41, 0.39)},
    ),
    CC0FloraSpec(
        prop_key="cc0_lamp_post",
        filename="lamp_post.glb",
        radius=0.85,
        target_height=5.6,
        max_polys=950,
        sink_z=0.22,
        palette={
            "green": (0.28, 0.34, 0.40),
            "glass": (0.98, 0.90, 0.70),
            "light": (1.00, 0.88, 0.60),
        },
        emit_tokens=("light", "glass"),
    ),
    CC0FloraSpec(
        prop_key="sailboat",
        filename="sailboat.glb",
        radius=3.2,
        target_height=8.4,
        max_polys=980,
        sink_z=0.35,
        palette={
            "darkwood": (0.43, 0.27, 0.18),
            "lightwood": (0.74, 0.56, 0.37),
            "steel": (0.66, 0.71, 0.76),
            "sail": (0.96, 0.94, 0.89),
        },
    ),
    CC0FloraSpec(
        prop_key="fishing_boat",
        filename="fishing_boat.glb",
        radius=2.2,
        target_height=1.75,
        max_polys=380,
        sink_z=0.24,
        palette={"darkwood": (0.41, 0.26, 0.18), "wood": (0.75, 0.54, 0.35)},
    ),
)

CC0_FLORA_RADII: dict[str, float] = {spec.prop_key: spec.radius for spec in CC0_FLORA_SPECS}


def _match_slot_token(mat_name: str, keys: tuple[str, ...] | list[str]) -> str | None:
    low = mat_name.lower().split(".")[0]
    for k in sorted(keys, key=len, reverse=True):
        if k in low:
            return k
    return None


def _import_merged_glb(glb_path: Path, name: str) -> bpy.types.Object:
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(glb_path))
    imported = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in imported if o.type == "MESH"]
    if not meshes:
        raise RuntimeError(f"No mesh found inside {glb_path}")

    bpy.ops.object.select_all(action="DESELECT")
    for obj in meshes:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")

    if len(meshes) > 1:
        bpy.ops.object.join()

    merged = bpy.context.view_layer.objects.active
    merged.name = name

    live_objs = set(bpy.data.objects)
    for obj in imported:
        if obj in live_objs and obj != merged:
            bpy.data.objects.remove(obj, do_unlink=True)

    bpy.ops.object.select_all(action="DESELECT")
    merged.select_set(True)
    bpy.context.view_layer.objects.active = merged
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return merged


def _normalize_bounds(obj: bpy.types.Object, target_height: float, sink_z: float) -> None:
    verts = obj.data.vertices
    xs = [v.co.x for v in verts]
    ys = [v.co.y for v in verts]
    zs = [v.co.z for v in verts]
    min_x, max_x = min(xs), max(xs)
    min_y, max_y = min(ys), max(ys)
    min_z, max_z = min(zs), max(zs)

    cur_h = max(max_z - min_z, 1e-4)
    scale = target_height / cur_h
    cx = 0.5 * (min_x + max_x)
    cy = 0.5 * (min_y + max_y)

    for v in verts:
        v.co.x = (v.co.x - cx) * scale
        v.co.y = (v.co.y - cy) * scale
        v.co.z = (v.co.z - min_z) * scale - sink_z
    obj.data.update()


def _decimate_if_needed(obj: bpy.types.Object, max_polys: int) -> None:
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.002)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()

    cur = len(obj.data.polygons)
    if cur <= max_polys:
        return
    ratio = max(0.56, min(0.95, max_polys / float(cur)))
    mod = obj.modifiers.new(name="BudgetDecimate", type="DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.ratio = ratio
    mod.use_collapse_triangulate = True
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)


def _bake_stylized_colors_and_normals(
    obj: bpy.types.Object,
    spec: CC0FloraSpec,
    mat_std: bpy.types.Material,
    mat_emit: bpy.types.Material,
) -> None:
    mesh = obj.data
    slot_names = [m.name if m else "" for m in mesh.materials]

    slot_color: list[ColorRGB] = []
    slot_is_foliage: list[bool] = []
    slot_is_emit: list[bool] = []
    palette_keys = list(spec.palette.keys())
    fallback_rgb = next(iter(spec.palette.values()))

    for sname in slot_names:
        matched = _match_slot_token(sname, palette_keys)
        slot_color.append(spec.palette[matched] if matched else fallback_rgb)
        slot_is_foliage.append(
            bool(spec.foliage_tokens) and _match_slot_token(sname, spec.foliage_tokens) is not None
        )
        slot_is_emit.append(
            bool(spec.emit_tokens) and _match_slot_token(sname, spec.emit_tokens) is not None
        )

    poly_colors: list[ColorRGB] = []
    poly_foliage: list[bool] = []
    poly_emit: list[bool] = []
    for p in mesh.polygons:
        idx = p.material_index
        if 0 <= idx < len(slot_color):
            poly_colors.append(slot_color[idx])
            poly_foliage.append(slot_is_foliage[idx])
            poly_emit.append(slot_is_emit[idx])
        else:
            poly_colors.append(fallback_rgb)
            poly_foliage.append(False)
            poly_emit.append(False)

    mesh.materials.clear()
    mesh.materials.append(mat_std)
    has_emit = any(poly_emit)
    if has_emit:
        mesh.materials.append(mat_emit)

    zs = [v.co.z for v in mesh.vertices]
    z_min, z_max = min(zs), max(zs)
    z_span = max(z_max - z_min, 1e-4)

    foliage_verts: list[Vector] = []
    if any(poly_foliage):
        seen_v: set[int] = set()
        for p, is_fol in zip(mesh.polygons, poly_foliage):
            if not is_fol:
                continue
            for vi in p.vertices:
                if vi not in seen_v:
                    seen_v.add(vi)
                    foliage_verts.append(mesh.vertices[vi].co.copy())

    canopy_center = Vector((0.0, 0.0, 0.0))
    if foliage_verts:
        for vco in foliage_verts:
            canopy_center += vco
        canopy_center /= len(foliage_verts)
        canopy_center.z -= z_span * 0.14

    smooth_flags = [True if (spec.smooth_all or is_fol) else False for is_fol in poly_foliage]
    mesh.polygons.foreach_set("use_smooth", smooth_flags)
    for p, is_em in zip(mesh.polygons, poly_emit):
        p.material_index = 1 if (has_emit and is_em) else 0

    for attr_name in list(mesh.color_attributes.keys()):
        mesh.color_attributes.remove(mesh.color_attributes[attr_name])
    col_attr = mesh.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="CORNER")

    loop_normals: list[tuple[float, float, float]] = [(0.0, 0.0, 1.0)] * len(mesh.loops)
    has_foliage_custom = bool(foliage_verts)

    for p, base_srgb, is_fol, is_em in zip(mesh.polygons, poly_colors, poly_foliage, poly_emit):
        p_norm = p.normal.copy()
        nz = float(p_norm.z)
        # Warm-sunlit upward facets & cool-shaded overhangs matching props_lib._finalize_prop
        if nz >= 0.0:
            warm_r = 1.0 + 0.07 * nz
            warm_g = 1.0 + 0.045 * nz
            warm_b = 1.0 + 0.01 * nz
        else:
            cool = -nz
            warm_r = 1.0 - 0.18 * cool
            warm_g = 1.0 - 0.14 * cool
            warm_b = 1.0 - 0.05 * cool

        for li in p.loop_indices:
            vco = mesh.vertices[mesh.loops[li].vertex_index].co
            ht = max(0.0, min(1.0, (vco.z - z_min) / z_span))

            if is_em:
                r, g, b = base_srgb
            elif is_fol:
                radial = vco - canopy_center
                radial_bias = max(0.0, min(1.0, radial.z / max(z_span * 0.35, 0.5) * 0.5 + 0.5))
                # Deeper cool underside, bright warm sun-kissed crown (clear shadow contrast!)
                ao = 0.72 + 0.30 * radial_bias
                r = max(0.0, min(1.0, base_srgb[0] * ao * (0.94 + 0.10 * radial_bias)))
                g = max(0.0, min(1.0, base_srgb[1] * ao * (0.96 + 0.06 * radial_bias)))
                b = max(0.0, min(1.0, base_srgb[2] * ao * (1.04 - 0.05 * radial_bias)))
                if spec.prop_key == "cc0_pine_snow" and (ht > 0.56 or nz > 0.42):
                    snow_t = max(0.0, min(1.0, (ht - 0.50) * 1.45 + max(0.0, nz - 0.34) * 0.85))
                    r = r * (1.0 - snow_t) + 0.93 * snow_t
                    g = g * (1.0 - snow_t) + 0.96 * snow_t
                    b = b * (1.0 - snow_t) + 1.00 * snow_t
            else:
                ao = 0.70 + 0.30 * (ht * ht * (3.0 - 2.0 * ht))
                r = max(0.0, min(1.0, base_srgb[0] * ao * warm_r))
                g = max(0.0, min(1.0, base_srgb[1] * ao * warm_g))
                b = max(0.0, min(1.0, base_srgb[2] * ao * warm_b))

            lin = _srgb_to_linear((r, g, b))
            col_attr.data[li].color = (lin[0], lin[1], lin[2], 1.0)

            if is_fol and has_foliage_custom:
                d = vco - canopy_center
                d.z *= 0.82
                if d.length > 1e-4:
                    d.normalize()
                    blended = (d * 0.78 + p_norm * 0.22).normalized()
                    loop_normals[li] = (float(blended.x), float(blended.y), float(blended.z))
                else:
                    loop_normals[li] = (float(p_norm.x), float(p_norm.y), float(p_norm.z))
            else:
                loop_normals[li] = (float(p_norm.x), float(p_norm.y), float(p_norm.z))

    if has_foliage_custom:
        try:
            mesh.normals_split_custom_set(loop_normals)
        except Exception:
            pass
    mesh.update()


def load_cc0_flora_library(
    mat_std: bpy.types.Material,
    mat_emit: bpy.types.Material,
) -> dict[str, bpy.types.Object]:
    """Import all available CC0 natural vegetation, rocks & boats into Blender scene."""
    loaded: dict[str, bpy.types.Object] = {}
    if not RAW_DIR.exists():
        print(f"[CC0 Flora] Warning: {RAW_DIR} not found, skipping supplemental CC0 assets")
        return loaded

    for spec in CC0_FLORA_SPECS:
        glb_path = RAW_DIR / spec.filename
        if not glb_path.exists():
            print(f"[CC0 Flora] Missing {glb_path.name}, skipping {spec.prop_key}")
            continue
        obj = _import_merged_glb(glb_path, spec.prop_key)
        _normalize_bounds(obj, spec.target_height, spec.sink_z)
        _decimate_if_needed(obj, spec.max_polys)
        _bake_stylized_colors_and_normals(obj, spec, mat_std, mat_emit)
        loaded[spec.prop_key] = obj

    print(f"[CC0 Flora] Loaded {len(loaded)}/17 supplemental CC0 vegetation/rock/boat prototypes")
    return loaded

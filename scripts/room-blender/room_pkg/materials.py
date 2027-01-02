"""PBR material registry preserving all src/features/study-room/textures.ts material slot names."""
from __future__ import annotations

import bpy


def make_mat(
    name: str,
    color: tuple[float, float, float],
    roughness: float = 0.65,
    metallic: float = 0.0,
    emission: tuple[float, float, float] | None = None,
    emission_strength: float = 0.0,
    alpha: float = 1.0,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission is not None and emission_strength > 0:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    if alpha < 1.0:
        bsdf.inputs["Alpha"].default_value = alpha
    return mat


def create_materials() -> dict[str, bpy.types.Material]:
    return {
        "velvet": make_mat("Mat_Velvet", (0.205, 0.039, 0.047), roughness=0.91),
        "felt": make_mat("Mat_Felt", (0.162, 0.079, 0.043), roughness=0.94),
        "leather": make_mat("Mat_Leather", (0.146, 0.052, 0.029), roughness=0.53),
        "graphite": make_mat("Mat_Graphite", (0.052, 0.046, 0.049), roughness=0.52),
        "gilt": make_mat("Mat_Gilt", (0.94, 0.62, 0.24), roughness=0.42, metallic=0.4),
        "floor": make_mat("Mat_Floor", (0.68, 0.50, 0.34), roughness=0.62),
        "wall": make_mat("Mat_WallInner", (0.88, 0.83, 0.76), roughness=0.88),
        "plinth": make_mat("Mat_Plinth", (0.28, 0.27, 0.28), roughness=0.76, metallic=0.04),
        "trim": make_mat("Mat_Trim", (0.90, 0.86, 0.80), roughness=0.62),
        "wood_light": make_mat("Mat_WoodLight", (0.76, 0.60, 0.44), roughness=0.50),
        "wood_mid": make_mat("Mat_WoodMid", (0.48, 0.32, 0.20), roughness=0.46),
        "wood_dark": make_mat("Mat_WoodDark", (0.24, 0.16, 0.11), roughness=0.44),
        "brass": make_mat("Mat_Brass", (0.82, 0.64, 0.30), roughness=0.26, metallic=0.86),
        "iron": make_mat("Mat_Iron", (0.07, 0.07, 0.08), roughness=0.55, metallic=0.65),
        "parchment": make_mat("Mat_Parchment", (0.93, 0.83, 0.60), roughness=0.80),
        "crimson": make_mat("Mat_Crimson", (0.62, 0.10, 0.14), roughness=0.62),
        "twine": make_mat("Mat_Twine", (0.66, 0.52, 0.32), roughness=0.90),
        "steel": make_mat("Mat_Steel", (0.24, 0.25, 0.28), roughness=0.36, metallic=0.72),
        "curtain": make_mat("Mat_Curtain", (0.76, 0.70, 0.84), roughness=0.86),
        "rug": make_mat("Mat_Rug", (0.86, 0.80, 0.74), roughness=0.92),
        "mandala_rug": make_mat("Mat_MandalaRug", (0.80, 0.66, 0.52), roughness=0.90),
        "star_chart": make_mat("Mat_StarChart", (0.88, 0.82, 0.70), roughness=0.65),
        "upholstery": make_mat("Mat_Upholstery", (0.84, 0.80, 0.76), roughness=0.88),
        "pillow": make_mat("Mat_Pillow", (0.74, 0.62, 0.82), roughness=0.86),
        "terracotta": make_mat("Mat_Terracotta", (0.64, 0.30, 0.20), roughness=0.86),
        "denim": make_mat("Mat_Denim", (0.20, 0.32, 0.48), roughness=0.88),
        "rattan": make_mat("Mat_Rattan", (0.68, 0.54, 0.36), roughness=0.84),
        "knit_cream": make_mat("Mat_KnitCream", (0.88, 0.83, 0.74), roughness=0.92),
        "ceramic": make_mat("Mat_Ceramic", (0.95, 0.92, 0.88), roughness=0.22),
        "tea_liquid": make_mat("Mat_TeaLiquid", (0.76, 0.34, 0.06), roughness=0.06),
        "pink": make_mat("Mat_PinkAccent", (0.94, 0.64, 0.74), roughness=0.34),
        "plant": make_mat("Mat_Plant", (0.32, 0.54, 0.38), roughness=0.55),
        "soil": make_mat("Mat_Soil", (0.20, 0.14, 0.10), roughness=0.96),
        "glass": make_mat("Mat_Glass", (0.86, 0.92, 0.98), roughness=0.08, alpha=0.22),
        "lamp_shade": make_mat("Mat_LampShade", (0.95, 0.86, 0.68), roughness=0.45),
        "glow": make_mat("Mat_WarmGlow", (1.0, 0.84, 0.56), roughness=0.2, emission=(1.0, 0.78, 0.48), emission_strength=2.2),
        "screen_crt": make_mat("Mat_ScreenCRT", (0.12, 0.16, 0.24), roughness=0.18),
        "screen_mon": make_mat("Mat_ScreenMonitor", (0.12, 0.14, 0.18), roughness=0.2),
        "face_cork": make_mat("Mat_FaceCork", (0.72, 0.56, 0.4), roughness=0.84),
        "art0": make_mat("Mat_Art0", (0.92, 0.9, 0.88), roughness=0.38),
        "art1": make_mat("Mat_Art1", (0.92, 0.9, 0.88), roughness=0.38),
        "art2": make_mat("Mat_Art2", (0.92, 0.9, 0.88), roughness=0.38),
        "plate0": make_mat("Mat_Plate0", (0.9, 0.88, 0.84), roughness=0.45),
        "plate1": make_mat("Mat_Plate1", (0.9, 0.88, 0.84), roughness=0.45),
        "plate2": make_mat("Mat_Plate2", (0.9, 0.88, 0.84), roughness=0.45),
        "plate3": make_mat("Mat_Plate3", (0.9, 0.88, 0.84), roughness=0.45),
        "plate4": make_mat("Mat_Plate4", (0.9, 0.88, 0.84), roughness=0.45),
    }

"""Blender 5.3 headless orchestrator for the 360° Medieval Scholar's Study Room.

Run:
    "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" --background --python scripts/room-blender/build_room.py
"""
from __future__ import annotations

import sys
from pathlib import Path
import bpy

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from room_pkg.architecture import build_architecture
from room_pkg.baking import bake_and_export
from room_pkg.ceiling_decor import build_ceiling_decor
from room_pkg.furniture import build_furniture
from room_pkg.materials import create_materials
from room_pkg.rest_nook import build_rest_nook
from room_pkg.scholar_corner import build_scholar_corner
from room_pkg.utils import clear_scene


def build_scene() -> None:
    clear_scene()
    mats = create_materials()
    static_groups: dict[str, list[bpy.types.Object]] = {}
    dynamic_objs: list[bpy.types.Object] = []

    def S(group_name: str, obj: bpy.types.Object) -> bpy.types.Object:
        static_groups.setdefault(group_name, []).append(obj)
        return obj

    def D(obj: bpy.types.Object) -> bpy.types.Object:
        dynamic_objs.append(obj)
        return obj

    build_architecture(mats, S, D)
    build_furniture(mats, S, D)
    build_scholar_corner(mats, S, D)
    build_ceiling_decor(mats, S, D)
    build_rest_nook(mats, S, D)
    bake_and_export(static_groups, dynamic_objs)


if __name__ == "__main__":
    build_scene()

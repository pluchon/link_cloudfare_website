"""Check the shared Pelican GLB exports without launching Blender."""

import json
import math
from pathlib import Path
import struct

OUT = Path(__file__).resolve().parent / "out"


def verify(path: Path, required: set[str], limit_kib: int | None = None) -> None:
    size = path.stat().st_size
    if limit_kib and size > limit_kib * 1024:
        raise ValueError(f"{path.name}: exceeds {limit_kib} KiB")
    with path.open("rb") as stream:
        magic, version, length, count, kind = struct.unpack("<4sIII4s", stream.read(20))
        if (magic, version, length, kind) != (b"glTF", 2, size, b"JSON") or count > size - 20:
            raise ValueError(f"{path.name}: invalid GLB header")
        doc = json.loads(stream.read(count))
    missing = required - {node.get("name") for node in doc["nodes"]}
    if missing:
        raise ValueError(f"{path.name}: missing nodes {sorted(missing)}")
    triangles = 0
    for mesh in doc["meshes"]:
        for prim in mesh["primitives"]:
            attrs = prim["attributes"]
            pos = doc["accessors"][attrs["POSITION"]]
            if "NORMAL" not in attrs or not all(math.isfinite(x) for x in pos["min"] + pos["max"]):
                raise ValueError(f"{path.name}: missing normals or invalid bounds")
            if prim.get("mode", 4) != 4:
                raise ValueError(f"{path.name}: expected triangle primitives")
            triangles += doc["accessors"][prim.get("indices", attrs["POSITION"])]["count"] // 3
    if not triangles:
        raise ValueError(f"{path.name}: empty geometry")
    print(f"{path.name}: {triangles} triangles, {size / 1024:.1f} KiB")


def main() -> None:
    suffixes = (
        "Bike_Frame", "Wheel_F", "Wheel_B", "Crank", "Handlebar",
        "Rider_Body", "Rider_Head", "Wing_L", "Wing_R", "Leg_L", "Leg_R",
        "Eye_Normal", "Eye_Happy", "Eye_Star", "Scarf_1", "Scarf_2", "Scarf_3",
        "Space_Helmet", "Rocket_Wings",
    )
    birds = ("white", "brown", "pink")
    riders = set()
    for name in (*birds, "penguin", "bear"):
        riders.add(f"rider_{name}")
        riders.update(f"{name}_{part}" for part in suffixes)
        if name in birds:
            riders.add(f"{name}_Rider_Pouch")
    verify(OUT / "pelican_riders.glb", riders, 800)
    verify(OUT / "pelican_fauna.glb", {
        "fauna_deer", "fauna_deer_head", "fauna_flamingo", "fauna_flamingo_head",
        "fauna_heron", "fauna_heron_head", "fauna_penguin", "fauna_penguin_wing_l",
        "fauna_penguin_wing_r", "fauna_polar_bear", "fauna_polar_bear_head",
        "fauna_camel", "fauna_camel_head", "fauna_sheep", "fauna_sheep_head",
    }, 420)
    verify(OUT / "pelican_items.glb", {
        "item_fish", "item_gold_fish", "item_bolt", "item_chili", "item_rocket", "item_magnet", "item_ring",
    })
    verify(OUT / "pelican_props.glb", set())


if __name__ == "__main__":
    main()

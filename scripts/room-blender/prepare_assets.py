"""Pack a completed local room bake without credentials or network access."""
import argparse
from pathlib import Path
from shutil import copyfile
from PIL import Image, ImageDraw, ImageFilter

OUT = Path(__file__).resolve().parent / "out" / "indirect"


def prepare_window_gobo() -> None:
    """生成 512px 中世纪拱形窗棂 SpotLight Gobo 遮罩（window_gobo.webp）。"""
    gobo_path = OUT / "window_gobo.webp"
    gobo_im = Image.new("L", (512, 512), 0)
    gobo_draw = ImageDraw.Draw(gobo_im)
    gobo_draw.rectangle([96, 224, 416, 476], fill=255)
    gobo_draw.ellipse([96, 64, 416, 384], fill=255)
    for gx in (198, 314):
        gobo_draw.rectangle([gx - 8, 64, gx + 8, 476], fill=0)
    for gy in (180, 286, 392):
        gobo_draw.rectangle([96, gy - 7, 416, gy + 7], fill=0)
    gobo_im = gobo_im.filter(ImageFilter.GaussianBlur(radius=2.2))
    gobo_im.save(gobo_path, "WEBP", quality=88, method=6)
    print(f"[Gobo] Generated window_gobo.webp ({gobo_path.stat().st_size // 1024} KB)")


def prepare_baked_webp() -> list[Path]:
    """将 Cycles 烘焙出的 PNG 平滑去噪并压成轻量化 WebP。"""
    specs = [
        ("room_ao.png", "room_ao.webp", 0.35, 88),
        ("room_dawn_lm.png", "room_dawn_lm.webp", 0.55, 88),
        ("room_noon_lm.png", "room_noon_lm.webp", 0.55, 88),
        ("room_noon_closed_lm.png", "room_noon_closed_lm.webp", 0.55, 88),
        ("room_dusk_lm.png", "room_dusk_lm.webp", 0.55, 88),
        ("room_night_lm.png", "room_night_lm.webp", 0.55, 88),
        ("first_frame.png", "first_frame.webp", 0.0, 86),
    ]
    for src_name, dst_name, blur_r, q in specs:
        src = OUT / src_name
        dst = OUT / dst_name
        if not src.is_file():
            raise FileNotFoundError(src)
        if dst.exists() and dst.stat().st_mtime >= src.stat().st_mtime:
            continue
        with Image.open(src) as im:
            if dst_name == "room_ao.webp":
                out_im = im.convert("L").filter(ImageFilter.GaussianBlur(radius=blur_r)).resize((1024, 1024), Image.Resampling.LANCZOS)
                out_im.save(dst, "WEBP", quality=75, method=6)
            else:
                out_im = im.filter(ImageFilter.GaussianBlur(radius=blur_r)) if blur_r > 0 else im
                out_im.save(dst, "WEBP", quality=q, method=6)
        print(f"[WebP] Converted {src_name} -> {dst_name} ({dst.stat().st_size // 1024} KB)")
    return [OUT / dest for _, dest, _, _ in specs]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--install", action="store_true", help="Replace only the runtime assets under src/room")
    args = parser.parse_args()
    prepare_window_gobo()
    textures = prepare_baked_webp()
    if args.install:
        target = Path(__file__).resolve().parents[2] / "src" / "room"
        files = [OUT / "study-room.glb", OUT / "window_gobo.webp", *textures]
        for src in files:
            if not src.is_file() or (target / src.name).is_symlink():
                raise ValueError(f"Invalid runtime asset: {src.name}")
        for src in files:
            copyfile(src, target / src.name)

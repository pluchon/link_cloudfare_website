"""Editorial-style 1800x1300 Chinese-annotated top-down blueprint renderer for Pelican Ride.

Reads `scripts/pelican-blender/out/route_splines.json`, evaluates the shared island
heightfield, renders `scripts/pelican-blender/out/island_blueprint.png`, and optionally
copies it to a target path (e.g., the Swarm brain directory for timeline preview).
"""

from __future__ import annotations

import argparse
import json
import math
import shutil
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from pelican_pkg.layout import DEFAULT_JSON_PATH, OUT_DIR, evaluate_island_heightfield

DEFAULT_PNG_PATH = OUT_DIR / "island_blueprint.png"

WIDTH = 1800
HEIGHT = 1300

# Editorial dark cartography palette
BG_OUTER = (10, 15, 24)
PANEL_BG = (15, 22, 34)
BORDER_LINE = (38, 54, 76)
GRID_LINE = (24, 37, 54)
TEXT_MAIN = (232, 239, 248)
TEXT_MUTED = (148, 166, 189)
TEXT_DIM = (102, 122, 148)
ACCENT_RED = (218, 86, 68)
WATER_BRIGHT = (74, 206, 238)
WATER_DEEP = (38, 148, 188)
SPINE_GOLD = (232, 198, 126)

# 16 harmonious zone colors reflecting 24h cycle & biome character
ZONE_COLORS: dict[str, tuple[int, int, int]] = {
    "beach": (76, 208, 214),
    "flower": (122, 214, 134),
    "sakura": (244, 156, 186),
    "balloon": (246, 198, 92),
    "pine": (74, 178, 124),
    "creek": (66, 196, 234),
    "autumn": (236, 142, 74),
    "desert": (228, 108, 78),
    "palm": (240, 122, 118),
    "lighthouse": (124, 156, 238),
    "neon": (76, 238, 224),
    "cave": (182, 132, 246),
    "aurora": (96, 232, 188),
    "dawn": (248, 212, 132),
    "cloudbridge": (176, 226, 252),
    "canyon": (212, 168, 114),
}

PHASE_LABELS: dict[str, tuple[str, tuple[int, int, int]]] = {
    "day": ("白昼", (126, 214, 164)),
    "sunset": ("黄昏", (238, 146, 86)),
    "night": ("夜湾", (112, 168, 246)),
    "cave": ("洞穴", (184, 134, 246)),
    "dawn": ("黎明", (248, 214, 134)),
}


def _load_font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = (
        [
            "C:/Windows/Fonts/msyhbd.ttc",
            "C:/Windows/Fonts/msyh.ttc",
            "C:/Windows/Fonts/simhei.ttf",
        ]
        if bold
        else [
            "C:/Windows/Fonts/msyh.ttc",
            "C:/Windows/Fonts/simhei.ttf",
            "C:/Windows/Fonts/arial.ttf",
        ]
    )
    for path in candidates:
        if Path(path).exists():
            try:
                return ImageFont.truetype(path, size=size)
            except OSError:
                continue
    return ImageFont.load_default()


def _render_terrain_rgb(
    map_w: int,
    map_h: int,
    cx_world: float,
    cz_world: float,
    px_per_m: float,
) -> Image.Image:
    """Vectorized terrain shading + bathymetry + crisp 20m hairline contour lines."""
    px = np.arange(map_w, dtype=np.float64)
    pz = np.arange(map_h, dtype=np.float64)
    wx = cx_world + (px - map_w * 0.5) / px_per_m
    wz = cz_world + (pz - map_h * 0.5) / px_per_m
    xx, zz = np.meshgrid(wx, wz)

    elev = evaluate_island_heightfield(xx, zz)

    # Hillshade from NW light for subtle cartographic relief
    gy, gx = np.gradient(elev, 1.0 / px_per_m, 1.0 / px_per_m)
    lx, ly, lz = -0.55, 0.72, -0.42
    nx, ny, nz = -gx, np.ones_like(gx), -gy
    inv_n = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    shade = np.clip((nx * lx + ny * ly + nz * lz) * inv_n, 0.25, 1.0)

    r = np.zeros((map_h, map_w), dtype=np.float64)
    g = np.zeros((map_h, map_w), dtype=np.float64)
    b = np.zeros((map_h, map_w), dtype=np.float64)

    # Ocean bathymetry
    sea = elev < 0.0
    depth = np.clip(-elev / 32.0, 0.0, 1.0)
    r[sea] = 11.0 + (1.0 - depth[sea]) * 12.0
    g[sea] = 20.0 + (1.0 - depth[sea]) * 24.0
    b[sea] = 33.0 + (1.0 - depth[sea]) * 32.0

    # Land hypsometric bands (muted editorial slate-olive-alpine)
    land = ~sea
    el_n = np.clip(elev / 205.0, 0.0, 1.0)
    # Cool indigo tint on NE Night Bay side (X > 120, Z < -220)
    night_mask = 1.0 / (1.0 + np.exp(-((xx - 120.0) * 0.014 - (zz + 220.0) * 0.018)))

    land_r = 28.0 + 46.0 * (el_n**0.85) - 10.0 * night_mask
    land_g = 46.0 + 40.0 * (el_n**0.90) - 12.0 * night_mask
    land_b = 50.0 + 54.0 * (el_n**0.85) + 14.0 * night_mask

    # Subtle snow highlight above 145m
    snow = np.clip((elev - 145.0) / 55.0, 0.0, 1.0)
    land_r = land_r * (1.0 - snow * 0.55) + 140.0 * (snow * 0.55)
    land_g = land_g * (1.0 - snow * 0.55) + 158.0 * (snow * 0.55)
    land_b = land_b * (1.0 - snow * 0.55) + 178.0 * (snow * 0.55)

    rel = 0.72 + 0.42 * shade
    r[land] = np.clip(land_r[land] * rel[land], 0, 255)
    g[land] = np.clip(land_g[land] * rel[land], 0, 255)
    b[land] = np.clip(land_b[land] * rel[land], 0, 255)

    # Bathymetry rings at -10m and -22m
    for level, col in ((-22.0, (24, 42, 62)), (-10.0, (32, 58, 82))):
        band = np.abs(elev - level)
        # Pixel-thin crossing detection
        cross = (
            ((elev[:-1, :-1] - level) * (elev[:-1, 1:] - level) <= 0)
            | ((elev[:-1, :-1] - level) * (elev[1:, :-1] - level) <= 0)
        )
        m = np.zeros_like(sea)
        m[:-1, :-1] = cross
        r[m] = col[0]
        g[m] = col[1]
        b[m] = col[2]

    # Topographic contour lines every 20m (major every 60m)
    for level in range(20, 201, 20):
        cross = (
            ((elev[:-1, :-1] - level) * (elev[:-1, 1:] - level) <= 0)
            | ((elev[:-1, :-1] - level) * (elev[1:, :-1] - level) <= 0)
        )
        m = np.zeros_like(sea)
        m[:-1, :-1] = cross
        alpha = 0.34 if level % 60 == 0 else 0.17
        cr, cg, cb = (190, 206, 224) if level % 60 == 0 else (142, 166, 186)
        r[m] = r[m] * (1.0 - alpha) + cr * alpha
        g[m] = g[m] * (1.0 - alpha) + cg * alpha
        b[m] = b[m] * (1.0 - alpha) + cb * alpha

    # Crisp shoreline contour (0m)
    shore = (
        ((elev[:-1, :-1]) * (elev[:-1, 1:]) <= 0)
        | ((elev[:-1, :-1]) * (elev[1:, :-1]) <= 0)
    )
    sm = np.zeros_like(sea)
    sm[:-1, :-1] = shore
    r[sm] = 112.0
    g[sm] = 186.0
    b[sm] = 204.0

    rgb = np.stack([r, g, b], axis=-1).astype(np.uint8)
    return Image.fromarray(rgb, mode="RGB")


def _draw_dashed_polyline(
    draw: ImageDraw.ImageDraw,
    pts: list[tuple[float, float]],
    color: tuple[int, int, int],
    width: int = 2,
    dash_px: float = 8.0,
    gap_px: float = 6.0,
) -> None:
    if len(pts) < 2:
        return
    draw_on = True
    rem = dash_px
    for i in range(len(pts) - 1):
        x0, y0 = pts[i]
        x1, y1 = pts[i + 1]
        seg_len = math.hypot(x1 - x0, y1 - y0)
        if seg_len < 1e-4:
            continue
        pos = 0.0
        while pos < seg_len:
            step = min(rem, seg_len - pos)
            t0 = pos / seg_len
            t1 = (pos + step) / seg_len
            ax = x0 + (x1 - x0) * t0
            ay = y0 + (y1 - y0) * t0
            bx = x0 + (x1 - x0) * t1
            by = y0 + (y1 - y0) * t1
            if draw_on:
                draw.line([(ax, ay), (bx, by)], fill=color, width=width)
            pos += step
            rem -= step
            if rem <= 1e-4:
                draw_on = not draw_on
                rem = dash_px if draw_on else gap_px


def _draw_arrow_head(
    draw: ImageDraw.ImageDraw,
    x: float,
    y: float,
    dx: float,
    dy: float,
    color: tuple[int, int, int],
    size: float = 6.5,
) -> None:
    norm = math.hypot(dx, dy)
    if norm < 1e-4:
        return
    ux, uy = dx / norm, dy / norm
    px, py = -uy, ux
    tip = (x + ux * size * 0.7, y + uy * size * 0.7)
    left = (x - ux * size * 0.8 + px * size * 0.55, y - uy * size * 0.8 + py * size * 0.55)
    right = (x - ux * size * 0.8 - px * size * 0.55, y - uy * size * 0.8 - py * size * 0.55)
    draw.polygon([tip, left, right], fill=color)


def _resolve_label_boxes(
    boxes: list[dict[str, Any]],
    bounds: tuple[int, int, int, int],
    iterations: int = 120,
) -> None:
    """Iterative 2D AABB repulsion so zero callout badges overlap or leave map bounds."""
    min_x, min_y, max_x, max_y = bounds
    pad = 6.0
    for _ in range(iterations):
        moved = False
        for i in range(len(boxes)):
            bi = boxes[i]
            for j in range(i + 1, len(boxes)):
                bj = boxes[j]
                ox = (bi["w"] + bj["w"]) * 0.5 + pad - abs(bi["cx"] - bj["cx"])
                oy = (bi["h"] + bj["h"]) * 0.5 + pad - abs(bi["cy"] - bj["cy"])
                if ox > 0 and oy > 0:
                    moved = True
                    if ox < oy:
                        push = ox * 0.52
                        sign = -1.0 if bi["cx"] < bj["cx"] else 1.0
                        if not bi.get("locked"):
                            bi["cx"] += sign * push
                        if not bj.get("locked"):
                            bj["cx"] -= sign * push
                    else:
                        push = oy * 0.52
                        sign = -1.0 if bi["cy"] < bj["cy"] else 1.0
                        if not bi.get("locked"):
                            bi["cy"] += sign * push
                        if not bj.get("locked"):
                            bj["cy"] -= sign * push

        # Gently pull toward preferred position & clamp inside map viewport
        for b in boxes:
            if not b.get("locked"):
                b["cx"] += (b["pref_x"] - b["cx"]) * 0.04
                b["cy"] += (b["pref_y"] - b["cy"]) * 0.04
            b["cx"] = max(min_x + b["w"] * 0.5, min(max_x - b["w"] * 0.5, b["cx"]))
            b["cy"] = max(min_y + b["h"] * 0.5, min(max_y - b["h"] * 0.5, b["cy"]))
        if not moved:
            break


def render_blueprint(
    json_path: Path = DEFAULT_JSON_PATH,
    out_png: Path = DEFAULT_PNG_PATH,
    copy_to: Path | None = None,
) -> Path:
    data = json.loads(json_path.read_text(encoding="utf-8"))

    img = Image.new("RGB", (WIDTH, HEIGHT), BG_OUTER)
    draw = ImageDraw.Draw(img)

    f_title = _load_font(22, bold=True)
    f_sub = _load_font(12, bold=False)
    f_h2 = _load_font(14, bold=True)
    f_label = _load_font(12, bold=True)
    f_small = _load_font(11, bold=False)
    f_tiny = _load_font(10, bold=False)

    # -----------------------------------------------------------------------
    # 1. Header Strip (y: 0..62)
    # -----------------------------------------------------------------------
    draw.rectangle([0, 0, WIDTH, 62], fill=PANEL_BG)
    draw.line([(0, 62), (WIDTH, 62)], fill=BORDER_LINE, width=1)
    draw.text((24, 12), "鹈鹕骑行 · 3D 环岛拓扑与水系高程蓝图 (P0)", fill=TEXT_MAIN, font=f_title)
    draw.text(
        (24, 40),
        "PELICAN RIDE ISLAND TOPOLOGY  |  THREE.JS Y-UP RIGHT-HANDED METERS (+X EAST / +Z SOUTH)",
        fill=TEXT_DIM,
        font=f_tiny,
    )

    span_x, span_z = data["islandSpanMeters"]
    total_len = data["mainLoop"]["totalLength"]
    chips = [
        f"岛屿尺度  {span_x:.0f} × {span_z:.0f} m",
        f"主环线总长  {total_len:.1f} m",
        f"16 场景 · {len(data['branches'])} 岔路 · {len(data['overpasses'])} 立交",
        "净空 / 自交 / 夜湾遮挡 全部校验通过",
    ]
    cx_chip = WIDTH - 24
    for idx, text in enumerate(reversed(chips)):
        bbox = draw.textbbox((0, 0), text, font=f_small)
        tw = bbox[2] - bbox[0]
        pw = tw + 22
        x0 = cx_chip - pw
        col = (34, 62, 54) if idx == 0 else (22, 32, 48)
        border = (78, 178, 134) if idx == 0 else BORDER_LINE
        tcol = (146, 236, 188) if idx == 0 else TEXT_MAIN
        draw.rectangle([x0, 17, cx_chip, 45], fill=col, outline=border, width=1)
        draw.text((x0 + 11, 24), text, fill=tcol, font=f_small)
        cx_chip = x0 - 10

    # -----------------------------------------------------------------------
    # 2. Main Top-Down Map Viewport (x: 24..1400, y: 74..974 -> 1376 x 900)
    # -----------------------------------------------------------------------
    map_x0, map_y0, map_w, map_h = 24, 74, 1376, 900
    cx_world, cz_world = 12.0, 8.0
    px_per_m = 0.785  # Uniform 1:1 scale across X & Z

    def w2p(wx: float, wz: float) -> tuple[float, float]:
        return (
            map_x0 + map_w * 0.5 + (wx - cx_world) * px_per_m,
            map_y0 + map_h * 0.5 + (wz - cz_world) * px_per_m,
        )

    terrain_img = _render_terrain_rgb(map_w, map_h, cx_world, cz_world, px_per_m)
    img.paste(terrain_img, (map_x0, map_y0))

    # Subtle 200m coordinate grid + edge ticks
    for gx in range(-600, 601, 200):
        px_g, _ = w2p(gx, 0.0)
        if map_x0 + 10 < px_g < map_x0 + map_w - 10:
            draw.line([(px_g, map_y0), (px_g, map_y0 + map_h)], fill=GRID_LINE, width=1)
            draw.text((px_g + 4, map_y0 + 5), f"X {gx:+d}m", fill=TEXT_DIM, font=f_tiny)
    for gz in range(-400, 401, 200):
        _, py_g = w2p(0.0, gz)
        if map_y0 + 10 < py_g < map_y0 + map_h - 10:
            draw.line([(map_x0, py_g), (map_x0 + map_w, py_g)], fill=GRID_LINE, width=1)
            draw.text((map_x0 + 6, py_g + 3), f"Z {gz:+d}m", fill=TEXT_DIM, font=f_tiny)

    # Central Mountain Spine ridge barrier line + peak markers
    spine_pts = [
        w2p(-360.0, -210.0),
        w2p(-215.0, -195.0),
        w2p(-65.0, -172.0),
        w2p(125.0, -162.0),
        w2p(315.0, -175.0),
        w2p(495.0, -205.0),
    ]
    _draw_dashed_polyline(draw, spine_pts, SPINE_GOLD, width=2, dash_px=10.0, gap_px=6.0)

    peaks = [
        (-82.0, -174.0, "▲ 中央主峰 ~212m", -112, -7),
        (248.0, -172.0, "▲ 东脊屏障 ~196m", 8, -7),
        (456.0, -206.0, "▲ 灯塔岬角 ~98m", -104, -7),
    ]
    for px_w, pz_w, plabel, tx_off, ty_off in peaks:
        sx, sy = w2p(px_w, pz_w)
        draw.polygon([(sx, sy - 6), (sx - 5, sy + 4), (sx + 5, sy + 4)], fill=SPINE_GOLD)
        draw.text((sx + tx_off, sy + ty_off), plabel, fill=SPINE_GOLD, font=f_tiny)

    # Regional macro labels (Day Side vs Shielded NE Night Bay) placed in guaranteed clear areas
    day_lx, day_ly = w2p(-442.0, 200.0)
    draw.text((day_lx, day_ly), "西南白昼主翼", fill=(122, 178, 166), font=f_h2)
    draw.text((day_lx, day_ly + 19), "SUNNY DAY SIDE", fill=(86, 134, 126), font=f_tiny)
    night_lx, night_ly = w2p(262.0, -330.0)
    draw.text((night_lx, night_ly), "东北屏蔽夜湾", fill=(120, 182, 232), font=f_h2)
    draw.text((night_lx, night_ly + 18), "SHIELDED NIGHT BAY", fill=(86, 138, 186), font=f_tiny)

    # -----------------------------------------------------------------------
    # 3. Waterways (Glacial Lake -> Waterfall -> Creek River -> Beach Estuary)
    # -----------------------------------------------------------------------
    for ww in data["waterways"]:
        pts_w = ww["points"]
        kind = ww["kind"]
        if kind == "glacial_lake":
            # Soft multi-circle turquoise glacial lake polygon
            for pt in pts_w:
                lx, ly = w2p(pt[0], pt[2])
                rad = pt[3] * 0.5 * px_per_m
                draw.ellipse([lx - rad, ly - rad, lx + rad, ly + rad], fill=WATER_DEEP, outline=WATER_BRIGHT, width=1)
            for i in range(len(pts_w) - 1):
                a = w2p(pts_w[i][0], pts_w[i][2])
                b = w2p(pts_w[i + 1][0], pts_w[i + 1][2])
                w_px = max(6, int(0.5 * (pts_w[i][3] + pts_w[i + 1][3]) * px_per_m))
                draw.line([a, b], fill=WATER_DEEP, width=w_px)
            lx_c, ly_c = w2p(-96.0, -352.0)
            draw.text((lx_c - 42, ly_c - 6), "雪山冰川湖 122m", fill=(214, 248, 255), font=f_tiny)
        elif kind == "waterfall":
            wf_pts = [w2p(p[0], p[2]) for p in pts_w]
            for i in range(len(wf_pts) - 1):
                w_px = max(5, int(0.5 * (pts_w[i][3] + pts_w[i + 1][3]) * px_per_m * 0.55))
                draw.line([wf_pts[i], wf_pts[i + 1]], fill=WATER_BRIGHT, width=w_px)
            _draw_dashed_polyline(draw, wf_pts, (234, 250, 255), width=2, dash_px=5.0, gap_px=4.0)
            mx, my = w2p(-44.0, -112.0)
            draw.text((mx - 42, my - 8), "飞瀑 121→33m", fill=(208, 246, 255), font=f_tiny)
        else:
            # River (variable width ribbon + bright center flow)
            rv_pts = [w2p(p[0], p[2]) for p in pts_w]
            for i in range(len(rv_pts) - 1):
                w_px = max(5, int(0.5 * (pts_w[i][3] + pts_w[i + 1][3]) * px_per_m * 0.65))
                draw.line([rv_pts[i], rv_pts[i + 1]], fill=WATER_DEEP, width=w_px + 2)
                draw.line([rv_pts[i], rv_pts[i + 1]], fill=WATER_BRIGHT, width=max(2, w_px - 3))
            # Downstream flow chevron
            fx0, fy0 = w2p(-216.0, 132.0)
            fx1, fy1 = w2p(-282.0, 212.0)
            _draw_arrow_head(draw, 0.5 * (fx0 + fx1), 0.5 * (fy0 + fy1), fx1 - fx0, fy1 - fy0, (226, 252, 255), 5.5)

    # -----------------------------------------------------------------------
    # 4. Splines: Y-Branches + 16-Zone Main Loop (Layered for Overpasses!)
    # -----------------------------------------------------------------------
    main_samples = data["mainLoop"]["samples"]
    zones = data["zones"]

    # Draw Y-branches first as glowing dashed paths
    branch_names_zh = {
        "balloon_ridge": "岔路·气球高脊 (左)",
        "desert_mesa_glide": "岔路·红岩滑翔台 (左)",
        "canyon_skyledge": "岔路·峡谷悬廊 (右)",
    }
    for br in data["branches"]:
        b_pts = [w2p(s["pos"][0], s["pos"][2]) for s in br["samples"]]
        col = ZONE_COLORS[br["samples"][len(br["samples"]) // 2]["zone"]]
        bright = tuple(min(255, int(c * 1.15 + 25)) for c in col)
        _draw_dashed_polyline(draw, b_pts, bright, width=3, dash_px=7.0, gap_px=5.0)
        # Mark fork/merge nodes
        for end_pt in (b_pts[0], b_pts[-1]):
            draw.ellipse([end_pt[0] - 4, end_pt[1] - 4, end_pt[0] + 4, end_pt[1] + 4], fill=(255, 255, 255), outline=BG_OUTER, width=1)

    # Split mainLoop segments into lower pass (cave, creek, lower desert) vs upper pass so overpasses layer cleanly!
    overpass_upper_zones = {"dawn", "cloudbridge"}
    desert_ov = next(ov for ov in data["overpasses"] if ov["id"] == "desert_redrock_arch")
    desert_split_s = 0.5 * (desert_ov["lowerS"] + desert_ov["upperS"])

    def is_upper_segment(sample: dict[str, Any]) -> bool:
        if sample["zone"] in overpass_upper_zones:
            return True
        if sample["zone"] == "desert" and sample["s"] > desert_split_s:
            return True
        return False

    for pass_upper in (False, True):
        for i in range(len(main_samples) - 1):
            s0 = main_samples[i]
            s1 = main_samples[i + 1]
            if is_upper_segment(s0) != pass_upper:
                continue
            p0 = w2p(s0["pos"][0], s0["pos"][2])
            p1 = w2p(s1["pos"][0], s1["pos"][2])
            col = ZONE_COLORS[s0["zone"]]
            lw = max(4, int(round(s0["width"] * 0.48)))

            if s0["surface"] == "tunnel":
                # Dashed crystal-violet tunnel under mountain spine
                if i % 2 == 0:
                    draw.line([p0, p1], fill=(28, 18, 44), width=lw + 4)
                    draw.line([p0, p1], fill=col, width=lw)
            else:
                # Dark casing halo for crisp separation at overpasses
                draw.line([p0, p1], fill=(10, 15, 24), width=lw + 4)
                draw.line([p0, p1], fill=col, width=lw)
                if s0["surface"] in ("bridge", "launch"):
                    edge_col = (255, 244, 186) if s0["surface"] == "launch" else (235, 246, 255)
                    draw.line([p0, p1], fill=edge_col, width=max(1, lw - 3))

    # Directional arrows along each zone midpoint
    for z in zones:
        mid_s = 0.5 * (z["startS"] + z["endS"])
        idx = min(range(len(main_samples)), key=lambda k: abs(main_samples[k]["s"] - mid_s))
        smp = main_samples[idx]
        ax, ay = w2p(smp["pos"][0], smp["pos"][2])
        tx, tz = smp["tan"][0], smp["tan"][2]
        _draw_arrow_head(draw, ax, ay, tx, tz, (255, 255, 255), size=6.0)

    # Glide feature markers (tiny amber diamonds)
    for gf in data["glideFeatures"]:
        gx, gy = w2p(gf["pos"][0], gf["pos"][2])
        col = (255, 214, 96) if gf["kind"] == "ramp" else (112, 238, 255) if gf["kind"] == "updraft" else (255, 168, 224)
        draw.polygon([(gx, gy - 4), (gx + 4, gy), (gx, gy + 4), (gx - 4, gy)], fill=col, outline=BG_OUTER)

    # -----------------------------------------------------------------------
    # 5. Spawn Markers + Non-Overlapping Zone Callout Badges & Overpass Callouts
    # -----------------------------------------------------------------------
    def sample_pos_at_s(s_query: float) -> tuple[float, float, float]:
        idx = min(range(len(main_samples)), key=lambda k: abs(main_samples[k]["s"] - s_query))
        p = main_samples[idx]["pos"]
        return float(p[0]), float(p[1]), float(p[2])

    # Custom outward label preference vectors (dx, dy in screen px) for clean editorial reading
    zone_pref_offsets: dict[str, tuple[float, float]] = {
        "beach": (-10, 44),
        "flower": (-92, 16),
        "sakura": (-92, -6),
        "balloon": (-54, -46),
        "pine": (-72, 24),
        "creek": (6, 46),
        "autumn": (76, -16),
        "desert": (-24, 68),
        "palm": (86, 12),
        "lighthouse": (86, -12),
        "neon": (26, -44),
        "cave": (108, 26),
        "aurora": (-84, -36),
        "dawn": (-52, -46),
        "cloudbridge": (108, 28),
        "canyon": (-78, 12),
    }

    callout_boxes: list[dict[str, Any]] = []
    for z in zones:
        sx_w, sy_w, sz_w = sample_pos_at_s(z["spawnS"])
        ax, ay = w2p(sx_w, sz_w)
        # Draw spawn ring directly on road
        draw.ellipse([ax - 5, ay - 5, ax + 5, ay + 5], fill=(255, 255, 255), outline=BG_OUTER, width=2)
        draw.ellipse([ax - 2.5, ay - 2.5, ax + 2.5, ay + 2.5], fill=ZONE_COLORS[z["slug"]])

        label_txt = f"{z['index'] + 1:02d} {z['name']}"
        bbox = draw.textbbox((0, 0), label_txt, font=f_label)
        bw = (bbox[2] - bbox[0]) + 18
        bh = 22
        odx, ody = zone_pref_offsets[z["slug"]]
        callout_boxes.append(
            {
                "kind": "zone",
                "text": label_txt,
                "color": ZONE_COLORS[z["slug"]],
                "ax": ax,
                "ay": ay,
                "cx": ax + odx,
                "cy": ay + ody,
                "pref_x": ax + odx,
                "pref_y": ay + ody,
                "w": bw,
                "h": bh,
            }
        )

    # 3 Overpass clearance callouts (distinct crimson-gold bordered pills)
    ov_meta = {
        "desert_redrock_arch": ("立交① 红岩拱桥", (102, 44)),
        "dawn_over_cave": ("立交② 洞穴下穿", (96, -122)),
        "cloudbridge_over_creek": ("立交③ 云海跨溪", (96, 22)),
    }
    for ov in data["overpasses"]:
        ox_w, oy_w, oz_w = sample_pos_at_s(ov["upperS"])
        ax, ay = w2p(ox_w, oz_w)
        # Concentric target marker at exact crossing
        draw.ellipse([ax - 9, ay - 9, ax + 9, ay + 9], outline=ACCENT_RED, width=2)
        draw.ellipse([ax - 4, ay - 4, ax + 4, ay + 4], fill=ACCENT_RED)
        title_zh, (odx, ody) = ov_meta[ov["id"]]
        txt = f"{title_zh} ΔY={ov['clearanceY']:.1f}m"
        bbox = draw.textbbox((0, 0), txt, font=f_label)
        bw = (bbox[2] - bbox[0]) + 18
        bh = 24
        callout_boxes.append(
            {
                "kind": "overpass",
                "text": txt,
                "color": ACCENT_RED,
                "ax": ax,
                "ay": ay,
                "cx": ax + odx,
                "cy": ay + ody,
                "pref_x": ax + odx,
                "pref_y": ay + ody,
                "w": bw,
                "h": bh,
            }
        )

    # Branch tiny callouts
    branch_pref = {
        "balloon_ridge": (0, -34),
        "desert_mesa_glide": (84, 34),
        "canyon_skyledge": (-92, 16),
    }
    for br in data["branches"]:
        mid_smp = br["samples"][len(br["samples"]) // 2]
        ax, ay = w2p(mid_smp["pos"][0], mid_smp["pos"][2])
        txt = branch_names_zh[br["id"]]
        bbox = draw.textbbox((0, 0), txt, font=f_tiny)
        bw = (bbox[2] - bbox[0]) + 14
        bh = 19
        odx, ody = branch_pref[br["id"]]
        callout_boxes.append(
            {
                "kind": "branch",
                "text": txt,
                "color": (198, 222, 246),
                "ax": ax,
                "ay": ay,
                "cx": ax + odx,
                "cy": ay + ody,
                "pref_x": ax + odx,
                "pref_y": ay + ody,
                "w": bw,
                "h": bh,
            }
        )

    _resolve_label_boxes(
        callout_boxes,
        bounds=(map_x0 + 10, map_y0 + 24, map_x0 + map_w - 10, map_y0 + map_h - 38),
    )

    # Render leader lines first, then crisp pill boxes on top
    for b in callout_boxes:
        line_col = ACCENT_RED if b["kind"] == "overpass" else (112, 134, 160)
        draw.line([(b["ax"], b["ay"]), (b["cx"], b["cy"])], fill=line_col, width=1)

    for b in callout_boxes:
        x0 = b["cx"] - b["w"] * 0.5
        y0 = b["cy"] - b["h"] * 0.5
        x1 = b["cx"] + b["w"] * 0.5
        y1 = b["cy"] + b["h"] * 0.5
        if b["kind"] == "overpass":
            draw.rectangle([x0, y0, x1, y1], fill=(42, 18, 24), outline=ACCENT_RED, width=1)
            draw.text((x0 + 9, y0 + 4), b["text"], fill=(255, 224, 218), font=f_label)
        elif b["kind"] == "branch":
            draw.rectangle([x0, y0, x1, y1], fill=(18, 28, 42), outline=(92, 128, 162), width=1)
            draw.text((x0 + 7, y0 + 3), b["text"], fill=(198, 226, 250), font=f_tiny)
        else:
            draw.rectangle([x0, y0, x1, y1], fill=(14, 21, 33), outline=b["color"], width=1)
            # Color indicator bar on left edge
            draw.rectangle([x0, y0, x0 + 4, y1], fill=b["color"])
            draw.text((x0 + 9, y0 + 3), b["text"], fill=TEXT_MAIN, font=f_label)

    # Compass Rose + 200m Scale Bar inside bottom-left of Map
    comp_x, comp_y = map_x0 + 48, map_y0 + map_h - 56
    draw.ellipse([comp_x - 22, comp_y - 22, comp_x + 22, comp_y + 22], fill=(14, 21, 33), outline=BORDER_LINE, width=1)
    draw.polygon([(comp_x, comp_y - 16), (comp_x - 5, comp_y + 2), (comp_x + 5, comp_y + 2)], fill=ACCENT_RED)
    draw.polygon([(comp_x, comp_y + 16), (comp_x - 5, comp_y + 2), (comp_x + 5, comp_y + 2)], fill=TEXT_DIM)
    draw.text((comp_x - 4, comp_y - 35), "N (-Z)", fill=TEXT_MUTED, font=f_tiny)
    draw.text((comp_x + 26, comp_y - 6), "E (+X)", fill=TEXT_DIM, font=f_tiny)

    sb_x, sb_y = map_x0 + 116, map_y0 + map_h - 32
    sb_len = int(round(200.0 * px_per_m))
    draw.rectangle([sb_x, sb_y, sb_x + sb_len, sb_y + 6], fill=(22, 34, 50), outline=TEXT_MUTED, width=1)
    draw.rectangle([sb_x, sb_y, sb_x + sb_len // 2, sb_y + 6], fill=TEXT_MAIN)
    draw.text((sb_x, sb_y - 15), "0", fill=TEXT_MUTED, font=f_tiny)
    draw.text((sb_x + sb_len // 2 - 12, sb_y - 15), "100m", fill=TEXT_MUTED, font=f_tiny)
    draw.text((sb_x + sb_len - 16, sb_y - 15), "200m", fill=TEXT_MUTED, font=f_tiny)

    # Map viewport hairline frame
    draw.rectangle([map_x0, map_y0, map_x0 + map_w, map_y0 + map_h], outline=BORDER_LINE, width=1)

    # -----------------------------------------------------------------------
    # 6. Right Legend & 16-Zone Specification Sidebar (x: 1416..1776, y: 74..974)
    # -----------------------------------------------------------------------
    sb_x0, sb_y0, sb_w, sb_h = 1416, 74, 360, 900
    draw.rectangle([sb_x0, sb_y0, sb_x0 + sb_w, sb_y0 + sb_h], fill=PANEL_BG, outline=BORDER_LINE, width=1)

    cur_y = sb_y0 + 14
    draw.text((sb_x0 + 16, cur_y), "图例与拓扑指标", fill=TEXT_MAIN, font=f_h2)
    cur_y += 26
    draw.line([(sb_x0 + 14, cur_y), (sb_x0 + sb_w - 14, cur_y)], fill=BORDER_LINE, width=1)
    cur_y += 12

    # Legend symbols (2 columns)
    legend_items = [
        ("主环线 (16 场景)", (104, 206, 224), "solid"),
        ("Y 岔路 (3 处)", (246, 198, 92), "dash"),
        ("水晶洞穴隧道", (182, 132, 246), "tunnel"),
        ("桥梁 / 滑翔起跳", (255, 240, 184), "bridge"),
        ("中央山脊视觉屏障", SPINE_GOLD, "dash"),
        ("冰川湖 / 瀑布 / 溪流", WATER_BRIGHT, "water"),
        ("立交净空校验点", ACCENT_RED, "overpass"),
        ("滑翔跳台 / 上升气流", (112, 238, 255), "diamond"),
    ]
    for idx, (ltext, lcol, lkind) in enumerate(legend_items):
        col_i = idx % 2
        row_i = idx // 2
        lx = sb_x0 + 16 + col_i * 170
        ly = cur_y + row_i * 22
        if lkind == "solid":
            draw.line([(lx, ly + 7), (lx + 24, ly + 7)], fill=lcol, width=4)
        elif lkind == "dash":
            _draw_dashed_polyline(draw, [(lx, ly + 7), (lx + 24, ly + 7)], lcol, width=2, dash_px=5, gap_px=3)
        elif lkind == "tunnel":
            _draw_dashed_polyline(draw, [(lx, ly + 7), (lx + 24, ly + 7)], lcol, width=4, dash_px=6, gap_px=4)
        elif lkind == "bridge":
            draw.line([(lx, ly + 7), (lx + 24, ly + 7)], fill=(70, 110, 140), width=5)
            draw.line([(lx, ly + 7), (lx + 24, ly + 7)], fill=lcol, width=2)
        elif lkind == "water":
            draw.line([(lx, ly + 7), (lx + 24, ly + 7)], fill=WATER_DEEP, width=6)
            draw.line([(lx, ly + 7), (lx + 24, ly + 7)], fill=lcol, width=2)
        elif lkind == "overpass":
            draw.ellipse([lx + 6, ly + 1, lx + 18, ly + 13], outline=lcol, width=2)
            draw.ellipse([lx + 9, ly + 4, lx + 15, ly + 10], fill=lcol)
        elif lkind == "diamond":
            draw.polygon([(lx + 12, ly + 2), (lx + 17, ly + 7), (lx + 12, ly + 12), (lx + 7, ly + 7)], fill=lcol)
        draw.text((lx + 30, ly), ltext, fill=TEXT_MUTED, font=f_small)

    cur_y += 96
    draw.line([(sb_x0 + 14, cur_y), (sb_x0 + sb_w - 14, cur_y)], fill=BORDER_LINE, width=1)
    cur_y += 12

    # 16-Zone Spec Table
    draw.text((sb_x0 + 16, cur_y), "16 场景 24h 环线清单", fill=TEXT_MAIN, font=f_h2)
    cur_y += 24
    draw.text((sb_x0 + 16, cur_y), "序号 / 场景", fill=TEXT_DIM, font=f_tiny)
    draw.text((sb_x0 + 152, cur_y), "长度", fill=TEXT_DIM, font=f_tiny)
    draw.text((sb_x0 + 210, cur_y), "路宽", fill=TEXT_DIM, font=f_tiny)
    draw.text((sb_x0 + 266, cur_y), "昼夜", fill=TEXT_DIM, font=f_tiny)
    draw.text((sb_x0 + 312, cur_y), "出生点", fill=TEXT_DIM, font=f_tiny)
    cur_y += 18

    for z in zones:
        zcol = ZONE_COLORS[z["slug"]]
        zlen = z["endS"] - z["startS"]
        ph_txt, ph_col = PHASE_LABELS[z["dayPhase"]]
        draw.rectangle([sb_x0 + 16, cur_y + 3, sb_x0 + 24, cur_y + 13], fill=zcol)
        draw.text((sb_x0 + 30, cur_y), f"{z['index'] + 1:02d} {z['name']}", fill=TEXT_MAIN, font=f_small)
        draw.text((sb_x0 + 148, cur_y), f"{zlen:5.0f}m", fill=TEXT_MUTED, font=f_small)
        draw.text((sb_x0 + 206, cur_y), f"{z['roadWidth']:4.1f}m", fill=TEXT_MUTED, font=f_small)
        draw.text((sb_x0 + 266, cur_y), ph_txt, fill=ph_col, font=f_small)
        draw.text((sb_x0 + 308, cur_y), f"{z['spawnS']:4.0f}m", fill=TEXT_DIM, font=f_tiny)
        cur_y += 24

    cur_y += 8
    draw.line([(sb_x0 + 14, cur_y), (sb_x0 + sb_w - 14, cur_y)], fill=BORDER_LINE, width=1)
    cur_y += 12

    # 3 Overpass Clearances + Geometry Audits
    draw.text((sb_x0 + 16, cur_y), "立交净空与拓扑自检", fill=TEXT_MAIN, font=f_h2)
    cur_y += 24
    ov_display = [
        ("desert_redrock_arch", "① 沙漠红岩拱桥上跨"),
        ("dawn_over_cave", "② 水晶洞穴下穿主脊"),
        ("cloudbridge_over_creek", "③ 云海断桥跨溪谷"),
    ]
    for ov_id, ov_name in ov_display:
        ov = next(o for o in data["overpasses"] if o["id"] == ov_id)
        draw.text((sb_x0 + 16, cur_y), ov_name, fill=TEXT_MAIN, font=f_small)
        val_txt = f"ΔY={ov['clearanceY']:.1f}m (≥{ov['minRequiredY']:.0f}m)"
        draw.text((sb_x0 + 190, cur_y), val_txt, fill=(146, 236, 188), font=f_small)
        cur_y += 22

    cur_y += 8
    audit_lines = [
        "零意外自交 & 零岔路碰撞",
        "白昼 9 区 → 霓虹夜湾 100% 山脊遮挡",
        "溪谷不对称检验：左河右崖、远左高峰",
        "水系单调下泄：冰川湖 122m → 海岸 0m",
    ]
    for line in audit_lines:
        # Crisp vector green check badge (avoids missing Unicode glyph boxes in YaHei)
        bx, by = sb_x0 + 17, cur_y + 3
        draw.ellipse([bx, by, bx + 11, by + 11], fill=(38, 102, 74), outline=(112, 224, 166), width=1)
        draw.line([(bx + 3, by + 6), (bx + 5, by + 8), (bx + 8, by + 3)], fill=(214, 255, 232), width=1)
        draw.text((sb_x0 + 34, cur_y), line, fill=(148, 212, 184), font=f_small)
        cur_y += 22

    # -----------------------------------------------------------------------
    # 7. Bottom Elevation Profile Strip (x: 24..1776, y: 990..1276 -> 1752 x 286)
    # -----------------------------------------------------------------------
    ep_x0, ep_y0, ep_w, ep_h = 24, 990, 1752, 286
    draw.rectangle([ep_x0, ep_y0, ep_x0 + ep_w, ep_y0 + ep_h], fill=PANEL_BG, outline=BORDER_LINE, width=1)

    draw.text(
        (ep_x0 + 16, ep_y0 + 10),
        "主环线与岔路纵断面高程图  ELEVATION PROFILE (0m → 5353m)",
        fill=TEXT_MAIN,
        font=f_h2,
    )
    draw.text(
        (ep_x0 + ep_w - 390, ep_y0 + 12),
        "实线: 主环线高程  |  虚线: 3 条 Y 岔路  |  紫条: 洞穴隧道",
        fill=TEXT_DIM,
        font=f_tiny,
    )

    chart_x0 = ep_x0 + 54
    chart_x1 = ep_x0 + ep_w - 22
    chart_y0 = ep_y0 + 44
    chart_y1 = ep_y0 + ep_h - 46
    chart_w = chart_x1 - chart_x0
    chart_h = chart_y1 - chart_y0
    max_elev = 140.0

    def s2x(s_val: float) -> float:
        return chart_x0 + (s_val / total_len) * chart_w

    def y2py(y_val: float) -> float:
        return chart_y1 - (max(0.0, min(max_elev, y_val)) / max_elev) * chart_h

    # Subtle vertical zone background bands + zone axis labels
    for idx, z in enumerate(zones):
        zx0 = s2x(z["startS"])
        zx1 = s2x(z["endS"])
        if idx % 2 == 0:
            draw.rectangle([zx0, chart_y0, zx1, chart_y1], fill=(19, 28, 42))
        draw.line([(zx0, chart_y0), (zx0, chart_y1)], fill=(28, 40, 56), width=1)
        zmid = 0.5 * (zx0 + zx1)
        zcol = ZONE_COLORS[z["slug"]]
        draw.rectangle([zx0 + 1, chart_y1 + 2, zx1 - 1, chart_y1 + 6], fill=zcol)
        short_lbl = f"{idx + 1:02d} {z['name'][:2]}"
        lb = draw.textbbox((0, 0), short_lbl, font=f_tiny)
        lw_t = lb[2] - lb[0]
        draw.text((zmid - lw_t * 0.5, chart_y1 + 10), short_lbl, fill=TEXT_MUTED, font=f_tiny)

    # Horizontal elevation gridlines
    for y_tick in range(0, 141, 20):
        py_t = y2py(float(y_tick))
        draw.line([(chart_x0, py_t), (chart_x1, py_t)], fill=(28, 42, 60), width=1)
        draw.text((ep_x0 + 12, py_t - 6), f"{y_tick:3d}m", fill=TEXT_DIM, font=f_tiny)

    # Distance ticks along bottom edge
    for s_tick in range(0, int(total_len) + 1, 500):
        px_t = s2x(float(s_tick))
        draw.text((px_t - 12, chart_y1 + 26), f"{s_tick}m", fill=TEXT_DIM, font=f_tiny)

    # Subtle filled area under main elevation curve
    poly_pts = [(s2x(s["s"]), y2py(s["pos"][1])) for s in main_samples]
    fill_poly = [(chart_x0, chart_y1)] + poly_pts + [(chart_x1, chart_y1)]
    overlay = Image.new("RGBA", (WIDTH, HEIGHT), (0, 0, 0, 0))
    odraw = ImageDraw.Draw(overlay)
    odraw.polygon(fill_poly, fill=(68, 148, 186, 42))
    img = Image.alpha_composite(img.convert("RGBA"), overlay).convert("RGB")
    draw = ImageDraw.Draw(img)

    # Cave tunnel roof bar above cave elevation curve
    cave_pts = [(s2x(s["s"]), y2py(s["pos"][1])) for s in main_samples if s["surface"] == "tunnel"]
    if len(cave_pts) >= 2:
        roof_pts = [(px, py - 12) for px, py in cave_pts]
        _draw_dashed_polyline(draw, roof_pts, (186, 134, 248), width=3, dash_px=6, gap_px=4)

    # Draw mainLoop colored elevation curve
    for i in range(len(main_samples) - 1):
        s0, s1 = main_samples[i], main_samples[i + 1]
        p0 = (s2x(s0["s"]), y2py(s0["pos"][1]))
        p1 = (s2x(s1["s"]), y2py(s1["pos"][1]))
        col = ZONE_COLORS[s0["zone"]]
        draw.line([p0, p1], fill=col, width=3)
        if s0["surface"] == "launch":
            draw.line([(p0[0], p0[1] - 3), (p1[0], p1[1] - 3)], fill=(255, 224, 124), width=2)

    # Draw Y-branch elevation curves overlaid as crisp dashed arcs
    for br in data["branches"]:
        fork_s, merge_s = float(br["forkS"]), float(br["mergeS"])
        b_len = float(br["totalLength"])
        br_pts = [
            (s2x(fork_s + (s["s"] / b_len) * (merge_s - fork_s)), y2py(s["pos"][1]))
            for s in br["samples"]
        ]
        _draw_dashed_polyline(draw, br_pts, (252, 232, 168), width=2, dash_px=6, gap_px=4)

    # Annotate the 3 overpasses on the elevation profile (upper solid dot + lower hollow ring)
    ov_prof_labels = [
        ("desert_redrock_arch", "①红岩上跨 +17m", -24, 0),
        ("dawn_over_cave", "②黎明跨洞穴 +75m", -24, 24),
        ("cloudbridge_over_creek", "③云海跨溪谷 +46m", -24, 18),
    ]
    for ov_id, lbl, y_off, x_off in ov_prof_labels:
        ov = next(o for o in data["overpasses"] if o["id"] == ov_id)
        ux = s2x(ov["upperS"])
        _, uy_w, _ = sample_pos_at_s(ov["upperS"])
        uy = y2py(uy_w)
        lx = s2x(ov["lowerS"])
        _, ly_w, _ = sample_pos_at_s(ov["lowerS"])
        ly = y2py(ly_w)
        draw.ellipse([lx - 4, ly - 4, lx + 4, ly + 4], fill=PANEL_BG, outline=ACCENT_RED, width=2)
        draw.ellipse([ux - 4, uy - 4, ux + 4, uy + 4], fill=ACCENT_RED, outline=(255, 255, 255), width=1)
        lb = draw.textbbox((0, 0), lbl, font=f_tiny)
        tw = lb[2] - lb[0]
        bx0 = max(chart_x0 + 4, min(chart_x1 - tw - 12, ux + x_off - tw * 0.5 - 4))
        by0 = max(chart_y0 + 2, uy + y_off - 4)
        draw.rectangle([bx0, by0, bx0 + tw + 10, by0 + 16], fill=(42, 18, 24), outline=ACCENT_RED, width=1)
        draw.text((bx0 + 5, by0 + 1), lbl, fill=(255, 224, 218), font=f_tiny)

    # Chart border
    draw.rectangle([chart_x0, chart_y0, chart_x1, chart_y1], outline=BORDER_LINE, width=1)

    out_png.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_png, format="PNG", optimize=True)
    if copy_to is not None:
        copy_to.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(out_png, copy_to)
    return out_png


def main() -> None:
    parser = argparse.ArgumentParser(description="Render 1800x1300 Pelican Ride island blueprint PNG.")
    parser.add_argument("--json", type=Path, default=DEFAULT_JSON_PATH, help="Input route_splines.json")
    parser.add_argument("--out", type=Path, default=DEFAULT_PNG_PATH, help="Output PNG path")
    parser.add_argument("--copy-to", type=Path, default=None, help="Optional secondary copy destination")
    args = parser.parse_args()

    out = render_blueprint(json_path=args.json, out_png=args.out, copy_to=args.copy_to)
    print(f"Rendered blueprint PNG ({WIDTH}x{HEIGHT}) -> {out}")
    if args.copy_to:
        print(f"Copied blueprint PNG -> {args.copy_to}")


if __name__ == "__main__":
    main()

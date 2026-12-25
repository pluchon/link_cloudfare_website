import { requireContext2D } from '@shared/utils/dom';
import * as THREE from 'three';
import type { RoomGalleryItem, RoomPayload, RoomThemeConfig } from './types';

// 严格遵守 AGENTS.md：不加载 Web 字体，仅使用系统字体栈
const FONT_SANS = '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif';
const FONT_SERIF = '"Songti SC", "STSong", "Noto Serif SC", Georgia, serif';
const FONT_MONO = 'ui-monospace, "Cascadia Mono", SFMono-Regular, Consolas, monospace';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mixHex(a: string, b: string, t: number): string {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  return `rgb(${Math.round(r1 + (r2 - r1) * t)}, ${Math.round(g1 + (g2 - g1) * t)}, ${Math.round(b1 + (b2 - b1) * t)})`;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = requireContext2D(canvas);
  return [canvas, ctx];
}

function configureColorTex(
  tex: THREE.CanvasTexture,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  // glTF 2.0 导出的 UV 坐标系以左上角为原点，动态 CanvasTexture 须关闭 flipY 才能正立显示
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = repeatX === 1 ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapT = repeatY === 1 ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function wrapCjkLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const lines: string[] = [];
  let cur = '';
  for (const ch of text) {
    if (ch === '\n') {
      lines.push(cur);
      cur = '';
      if (lines.length >= maxLines) break;
      continue;
    }
    const next = cur + ch;
    if (ctx.measureText(next).width > maxWidth && cur.length > 0) {
      lines.push(cur);
      cur = ch;
      if (lines.length >= maxLines) break;
    } else {
      cur = next;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  if (lines.length === maxLines && text.length > lines.join('').length) {
    lines[maxLines - 1] = `${lines[maxLines - 1].slice(0, -1)}…`;
  }
  return lines;
}

export interface UpdatableTexture {
  texture: THREE.CanvasTexture;
  update(theme: RoomThemeConfig): void;
}

export interface TvScreenHandle {
  texture: THREE.CanvasTexture;
  tick(elapsed: number, theme: RoomThemeConfig, reducedMotion: boolean, lite?: boolean): void;
}

export function createFloorRoughnessMap(): THREE.CanvasTexture {
  const [rCanvas, rCtx] = makeCanvas(256, 256);

  const randR = seededRand(88);
  // Clean wood-grain-aligned matte roughness (0.84-0.90 -> 214..230), 256×256 for fast startup
  rCtx.fillStyle = 'rgb(222,222,222)';
  rCtx.fillRect(0, 0, 256, 256);
  rCtx.lineWidth = 1.0;
  for (let g = 0; g < 120; g++) {
    const gx = randR() * 256;
    const val = Math.round(214 + randR() * 16);
    rCtx.strokeStyle = `rgb(${val},${val},${val})`;
    rCtx.globalAlpha = 0.45 + randR() * 0.35;
    rCtx.beginPath();
    rCtx.moveTo(gx, 0);
    rCtx.bezierCurveTo(
      gx + (randR() - 0.5) * 3,
      85,
      gx + (randR() - 0.5) * 3,
      170,
      gx + (randR() - 0.5) * 2,
      256,
    );
    rCtx.stroke();
  }
  rCtx.globalAlpha = 1;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(3.0, 3.0);
  roughnessMap.needsUpdate = true;
  return roughnessMap;
}

export function createFloorTextures(initialTheme: RoomThemeConfig): {
  map: UpdatableTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const [canvas, ctx] = makeCanvas(512, 512);
  const roughnessMap = createFloorRoughnessMap();

  const cols = 8;
  const plankW = 512 / cols;
  const plankH = 256;

  const drawColor = (theme: RoomThemeConfig) => {
    const rand = seededRand(42);
    ctx.fillStyle = theme.floorBase;
    ctx.fillRect(0, 0, 512, 512);

    for (let c = 0; c < cols; c++) {
      const stagger = (c % 2) * 128;
      for (let row = -1; row < 3; row++) {
        const x = c * plankW;
        const y = row * plankH + stagger;
        const shade = 0.05 + rand() * 0.2;
        ctx.fillStyle = mixHex(theme.floorBase, theme.floorGrain, shade);
        ctx.fillRect(x, y, plankW, plankH);

        ctx.strokeStyle = mixHex(theme.floorGrain, theme.woodDark, 0.24);
        ctx.lineWidth = 1;
        ctx.globalAlpha = 0.22;
        for (let g = 0; g < 9; g++) {
          const gx = x + 4 + rand() * (plankW - 8);
          ctx.beginPath();
          ctx.moveTo(gx, y);
          ctx.bezierCurveTo(
            gx + (rand() - 0.5) * 6,
            y + plankH * 0.35,
            gx + (rand() - 0.5) * 6,
            y + plankH * 0.65,
            gx + (rand() - 0.5) * 3,
            y + plankH,
          );
          ctx.stroke();
        }
        ctx.globalAlpha = 1;

        ctx.strokeStyle = mixHex(theme.floorGrain, '#000000', 0.28);
        ctx.lineWidth = 1.4;
        ctx.strokeRect(x + 0.5, y + 0.5, plankW - 1, plankH - 1);
      }
    }
  };

  drawColor(initialTheme);
  const mapTex = configureColorTex(new THREE.CanvasTexture(canvas), 1.6, 1.6);
  roughnessMap.repeat.set(1.6, 1.6);

  return {
    map: {
      texture: mapTex,
      update(theme) {
        drawColor(theme);
        mapTex.needsUpdate = true;
      },
    },
    roughnessMap,
  };
}

export function createPlasterTexture(initialTheme: RoomThemeConfig): UpdatableTexture {
  const [canvas, ctx] = makeCanvas(256, 256);

  const draw = (theme: RoomThemeConfig) => {
    const rand = seededRand(19);
    ctx.fillStyle = theme.plaster;
    ctx.fillRect(0, 0, 256, 256);
    // Clean warm ivory micro-grain fallback (zero blotchy circles)
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = rand() > 0.5 ? '#ffffff' : theme.plasterAlt;
      ctx.globalAlpha = 0.012 + rand() * 0.014;
      ctx.fillRect(Math.floor(rand() * 256), Math.floor(rand() * 256), 1.5, 1.5);
    }
    ctx.globalAlpha = 1;
  };

  draw(initialTheme);
  const tex = configureColorTex(new THREE.CanvasTexture(canvas), 2.5, 2.5);
  return {
    texture: tex,
    update(theme) {
      draw(theme);
      tex.needsUpdate = true;
    },
  };
}
export function createRugTexture(initialTheme: RoomThemeConfig): UpdatableTexture {
  const [canvas, ctx] = makeCanvas(512, 512);

  const draw = (theme: RoomThemeConfig) => {
    const rand = seededRand(209);
    const cx = 256;
    const cy = 256;

    ctx.fillStyle = theme.rugBase;
    ctx.fillRect(0, 0, 512, 512);

    for (let r = 10; r < 252; r += 5) {
      ctx.strokeStyle = mixHex(theme.rugBase, theme.rugPattern, 0.06 + rand() * 0.05);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.strokeStyle = theme.rugPattern;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, 232, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = theme.rugBorder;
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 7]);
    ctx.beginPath();
    ctx.arc(cx, cy, 212, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = mixHex(theme.rugPattern, theme.rugBorder, 0.35);
    ctx.lineWidth = 2;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const r0 = i % 2 === 0 ? 186 : 196;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * 206, cy + Math.sin(a) * 206);
      ctx.stroke();
    }

    ctx.strokeStyle = theme.rugPattern;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(cx, cy, 146, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = mixHex(theme.rugPattern, theme.pinkAccent, 0.5);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 134, 62, -0.42, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(cx, cy, 134, 62, 0.42, 0, Math.PI * 2);
    ctx.stroke();

    const drawStar = (x: number, y: number, rOut: number, rIn: number, fill: string) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
        const rad = i % 2 === 0 ? rOut : rIn;
        const px = x + Math.cos(a) * rad;
        const py = y + Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    };
    drawStar(cx, cy, 34, 8, theme.rugPattern);
    drawStar(cx + 106, cy - 58, 12, 3.2, theme.pinkAccent);
    drawStar(cx - 110, cy + 54, 10, 2.8, theme.rugBorder);
  };

  draw(initialTheme);
  const tex = configureColorTex(new THREE.CanvasTexture(canvas), 1, 1);
  return {
    texture: tex,
    update(theme) {
      draw(theme);
      tex.needsUpdate = true;
    },
  };
}
export function createShelfPlateTexture(
  code: string,
  label: string,
  total: number,
  initialTheme: RoomThemeConfig,
): UpdatableTexture {
  const [canvas, ctx] = makeCanvas(256, 64);

  const draw = (theme: RoomThemeConfig) => {
    ctx.fillStyle = '#181b26';
    ctx.fillRect(0, 0, 256, 64);

    ctx.strokeStyle = theme.metalBrass;
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, 248, 56);

    ctx.fillStyle = theme.accent;
    ctx.fillRect(14, 16, 6, 32);

    ctx.fillStyle = '#f0ede4';
    ctx.font = `600 22px ${FONT_SANS}`;
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 30, 33);

    ctx.fillStyle = '#9aa0b4';
    ctx.font = `500 15px ${FONT_MONO}`;
    ctx.textAlign = 'right';
    ctx.fillText(`${code} · ${total}册`, 240, 33);
    ctx.textAlign = 'left';
  };

  draw(initialTheme);
  const tex = configureColorTex(new THREE.CanvasTexture(canvas), 1, 1);
  return {
    texture: tex,
    update(theme) {
      draw(theme);
      tex.needsUpdate = true;
    },
  };
}
export function createCalendarTexture(
  payload: RoomPayload,
  initialTheme: RoomThemeConfig,
): UpdatableTexture {
  const [canvas, ctx] = makeCanvas(320, 420);

  const draw = (theme: RoomThemeConfig) => {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Taipei',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());

    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    const year = Number(get('year') || '2026');
    const month = Number(get('month') || '11');
    const day = Number(get('day') || '21');
    const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const weekNames = ['日', '一', '二', '三', '四', '五', '六'];
    const todayWeekday = weekNames[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];

    const latestMs = payload.latestNoticeAt ? Date.parse(payload.latestNoticeAt) : 0;
    const hasFresh = latestMs > 0 && Date.now() - latestMs < 24 * 60 * 60 * 1000;
    const latestTitle = payload.notices[0]?.title ?? '基地公告栏';

    ctx.fillStyle = '#2a2e40';
    ctx.fillRect(0, 0, 320, 420);

    ctx.fillStyle = theme.accent;
    ctx.fillRect(0, 0, 320, 56);

    ctx.fillStyle = '#ffffff';
    ctx.font = `600 18px ${FONT_MONO}`;
    ctx.textBaseline = 'middle';
    ctx.fillText(`${year}.${String(month).padStart(2, '0')} // NOTICE`, 18, 28);

    if (hasFresh) {
      ctx.fillStyle = '#ff4d4f';
      ctx.beginPath();
      ctx.arc(294, 28, 8, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = '#f2efe8';
    ctx.font = `700 84px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText(String(day).padStart(2, '0'), 96, 128);

    ctx.textAlign = 'left';
    ctx.fillStyle = theme.accent;
    ctx.font = `600 22px ${FONT_SANS}`;
    ctx.fillText(`星期${todayWeekday}`, 178, 108);
    ctx.fillStyle = '#9ea2b0';
    ctx.font = `500 15px ${FONT_MONO}`;
    ctx.fillText(`共 ${payload.notices.length} 条公告`, 178, 142);

    ctx.strokeStyle = '#383c4c';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(20, 184);
    ctx.lineTo(300, 184);
    ctx.stroke();

    const startX = 28;
    const colW = 40;
    ctx.font = `500 13px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    weekNames.forEach((w, i) => {
      ctx.fillStyle = i === 0 || i === 6 ? theme.accent : '#8c909e';
      ctx.fillText(w, startX + i * colW + 14, 208);
    });

    for (let d = 1; d <= daysInMonth; d++) {
      const idx = firstWeekday + (d - 1);
      const col = idx % 7;
      const row = Math.floor(idx / 7);
      const cx = startX + col * colW + 14;
      const cy = 232 + row * 25;
      if (d === day) {
        ctx.fillStyle = theme.accent;
        ctx.fillRect(cx - 12, cy - 10, 24, 20);
        ctx.fillStyle = '#ffffff';
      } else {
        ctx.fillStyle = '#d8d7d2';
      }
      ctx.fillText(String(d), cx, cy + 1);
    }

    ctx.textAlign = 'left';
    ctx.fillStyle = '#222636';
    ctx.fillRect(16, 360, 288, 44);
    ctx.strokeStyle = theme.accent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(16, 360);
    ctx.lineTo(16, 404);
    ctx.stroke();

    ctx.fillStyle = '#eceae4';
    ctx.font = `600 14px ${FONT_SANS}`;
    const shortTitle = latestTitle.length > 15 ? `${latestTitle.slice(0, 15)}…` : latestTitle;
    ctx.fillText(shortTitle, 28, 383);
  };

  draw(initialTheme);
  const tex = configureColorTex(new THREE.CanvasTexture(canvas), 1, 1);
  return {
    texture: tex,
    update(theme) {
      draw(theme);
      tex.needsUpdate = true;
    },
  };
} // 书桌电脑屏幕：直接渲染本站真实 /about/「关于」页面内容（导航栏 + 诺诺头像名片 + 同心圆弧 + 社交链接 + 技能标签 + 自述正文）
export function createMonitorTexture(
  payload: RoomPayload,
  initialTheme: RoomThemeConfig,
): UpdatableTexture {
  const [canvas, ctx] = makeCanvas(640, 380);
  let avatarImg: HTMLImageElement | null = null;
  let currentTheme = initialTheme;
  const tex = configureColorTex(new THREE.CanvasTexture(canvas), 1, 1);

  const draw = (theme: RoomThemeConfig) => {
    currentTheme = theme;
    const bg = '#0f1119';
    const bgElev = '#161924';
    const line = '#2a2e3d';
    const fg = '#eceae4';
    const fgMuted = '#a4a7b5';
    const fgFaint = '#727585';

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 640, 380);

    // 1. 顶部站点导航栏（复刻 SiteHeader）
    ctx.fillStyle = '#12151f';
    ctx.fillRect(0, 0, 640, 28);
    ctx.fillStyle = line;
    ctx.fillRect(0, 28, 640, 1);

    ctx.fillStyle = theme.accent;
    ctx.beginPath();
    ctx.arc(18, 14, 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = fg;
    ctx.font = `600 11px ${FONT_SERIF}`;
    ctx.textBaseline = 'middle';
    ctx.fillText(payload.site.name, 28, 14);

    const navLabels = ['项目', '工具', '探究', '日常', '诺萌', '|', '标签', '关于'];
    let nx = 382;
    ctx.font = `500 10px ${FONT_SANS}`;
    for (const lbl of navLabels) {
      if (lbl === '|') {
        ctx.fillStyle = line;
        ctx.fillRect(nx, 8, 1, 12);
        nx += 10;
        continue;
      }
      ctx.fillStyle = lbl === '关于' ? theme.accent : fgMuted;
      ctx.fillText(lbl, nx, 14);
      if (lbl === '关于') {
        ctx.fillRect(nx, 25, 20, 1.5);
      }
      nx += 30;
    }

    // 2. 关于页名片卡片（左头像 170x186 + 右详情与右上角同心半圆环）
    const cx = 20;
    const cy = 42;
    const cw = 600;
    const ch = 220;
    const avW = 166;

    ctx.fillStyle = bgElev;
    ctx.fillRect(cx, cy, cw, ch);
    ctx.strokeStyle = line;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(cx, cy, cw, ch);

    // 左侧真实诺诺头像
    ctx.save();
    ctx.beginPath();
    ctx.rect(cx + 1, cy + 1, avW - 1, ch - 2);
    ctx.clip();
    if (avatarImg?.complete && avatarImg.naturalWidth > 0) {
      const sc = Math.max(avW / avatarImg.naturalWidth, ch / avatarImg.naturalHeight);
      const dw = avatarImg.naturalWidth * sc;
      const dh = avatarImg.naturalHeight * sc;
      ctx.drawImage(avatarImg, cx + (avW - dw) * 0.5, cy + (ch - dh) * 0.5, dw, dh);
    } else {
      ctx.fillStyle = '#202436';
      ctx.fillRect(cx, cy, avW, ch);
      ctx.fillStyle = theme.accent;
      ctx.font = `600 12px ${FONT_MONO}`;
      ctx.textAlign = 'center';
      ctx.fillText('NUONUO', cx + avW * 0.5, cy + ch * 0.5);
      ctx.textAlign = 'left';
    }
    ctx.restore();

    // 中缝发丝线
    const bx = cx + avW;
    ctx.fillStyle = line;
    ctx.fillRect(bx, cy, 1.5, ch);

    // 右上角同心轨道环发丝线（复刻 about.astro .card__rings）
    ctx.save();
    ctx.beginPath();
    ctx.rect(bx + 1, cy + 1, cw - avW - 2, ch - 2);
    ctx.clip();
    const rx0 = cx + cw - 36;
    const ry0 = cy;
    [22, 42, 64, 88, 114].forEach((rad, i) => {
      ctx.strokeStyle = i % 2 === 1 ? 'rgba(138, 146, 174, 0.35)' : 'rgba(160, 168, 196, 0.25)';
      ctx.lineWidth = 1;
      ctx.setLineDash(i % 2 === 1 ? [3, 4] : []);
      ctx.beginPath();
      ctx.arc(rx0, ry0, rad, 0, Math.PI * 2);
      ctx.stroke();
    });
    ctx.setLineDash([]);
    ctx.fillStyle = theme.accent;
    ctx.beginPath();
    ctx.arc(rx0 - 44, ry0 + 46, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 姓名 + 一句话介绍
    const px = bx + 20;
    ctx.fillStyle = fg;
    ctx.font = `700 21px ${FONT_SERIF}`;
    ctx.fillText(payload.profile.name, px, cy + 28);

    ctx.fillStyle = fgMuted;
    ctx.font = `400 11.5px ${FONT_SANS}`;
    const bioLines = wrapCjkLines(ctx, payload.profile.bio, cw - avW - 44, 2);
    bioLines.forEach((l, i) => {
      ctx.fillText(l, px, cy + 54 + i * 17);
    });

    // 社交链接小胶囊
    let lx = px;
    const ly = cy + 98;
    ctx.font = `500 10px ${FONT_SANS}`;
    for (const lk of payload.profile.links.slice(0, 5)) {
      const txt = `${lk.label} ↗`;
      const tw = ctx.measureText(txt).width + 14;
      if (lx + tw > cx + cw - 12) break;
      ctx.strokeStyle = line;
      ctx.lineWidth = 1;
      ctx.fillStyle = '#12151f';
      ctx.fillRect(lx, ly - 10, tw, 20);
      ctx.strokeRect(lx, ly - 10, tw, 20);
      ctx.fillStyle = fg;
      ctx.fillText(txt, lx + 7, ly);
      lx += tw + 6;
    }

    // 分隔发丝线 + 真实技能标签阵
    ctx.fillStyle = line;
    ctx.fillRect(px, cy + 122, cw - avW - 36, 1);

    let sx = px;
    let sy = cy + 142;
    ctx.font = `500 9.5px ${FONT_MONO}`;
    for (const sk of payload.profile.skills.slice(0, 14)) {
      const sw = ctx.measureText(sk).width + 12;
      if (sx + sw > cx + cw - 14) {
        sx = px;
        sy += 21;
      }
      if (sy > cy + ch - 12) break;
      ctx.strokeStyle = line;
      ctx.lineWidth = 1;
      ctx.strokeRect(sx, sy - 8, sw, 16);
      ctx.fillStyle = fgMuted;
      ctx.fillText(sk, sx + 6, sy);
      sx += sw + 5;
    }

    // 3. 下方正文档案纸页（PROFILE · NOTES // ABOUT 01）
    const ay = 276;
    const ah = 90;
    ctx.fillStyle = bgElev;
    ctx.fillRect(cx, ay, cw, ah);
    ctx.strokeStyle = line;
    ctx.strokeRect(cx, ay, cw, ah);

    // 头部栏
    ctx.fillStyle = fgFaint;
    ctx.font = `600 9.5px ${FONT_MONO}`;
    ctx.fillText('PROFILE · NOTES', cx + 16, ay + 15);
    ctx.textAlign = 'right';
    ctx.fillStyle = theme.accent;
    ctx.fillText('ABOUT // 01', cx + cw - 16, ay + 15);
    ctx.textAlign = 'left';
    ctx.fillStyle = line;
    ctx.fillRect(cx + 12, ay + 25, cw - 24, 1);

    // 真实 my_introduction.md 开篇正文
    ctx.fillStyle = fgMuted;
    ctx.font = `400 11px ${FONT_SANS}`;
    const introText =
      payload.profile.intro ||
      '我是诺诺，计算机专业本科在读，主攻 Java 后端和 AI 应用工程。这里就是我的笔记本。';
    const introLines = wrapCjkLines(ctx, introText, cw - 32, 3);
    introLines.forEach((l, i) => {
      ctx.fillText(l, cx + 16, ay + 41 + i * 17);
    });
  };

  draw(initialTheme);

  if (payload.profile.avatar) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const sep = payload.profile.avatar.includes('?') ? '&' : '?';
    img.onload = () => {
      avatarImg = img;
      draw(currentTheme);
      tex.needsUpdate = true;
    };
    img.src = `${payload.profile.avatar}${sep}nn_tex=1`;
  }

  return {
    texture: tex,
    update(theme) {
      draw(theme);
      tex.needsUpdate = true;
    },
  };
}
export function createCorkBoardTexture(
  payload: RoomPayload,
  initialTheme: RoomThemeConfig,
): UpdatableTexture {
  const [canvas, ctx] = makeCanvas(512, 360);

  const draw = (theme: RoomThemeConfig) => {
    const rand = seededRand(77);

    ctx.fillStyle = '#68503c';
    ctx.fillRect(0, 0, 512, 360);
    for (let i = 0; i < 1400; i++) {
      ctx.fillStyle = rand() > 0.5 ? '#7c6048' : '#523e2e';
      ctx.globalAlpha = 0.26;
      ctx.fillRect(rand() * 512, rand() * 360, 2 + rand() * 4, 2 + rand() * 3);
    }
    ctx.globalAlpha = 1;

    ctx.fillStyle = '#1b1e28';
    ctx.fillRect(156, 16, 200, 36);
    ctx.strokeStyle = theme.accent;
    ctx.lineWidth = 2;
    ctx.strokeRect(156, 16, 200, 36);
    ctx.fillStyle = '#f0ede6';
    ctx.font = `600 16px ${FONT_SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`站内标签 · ${payload.tags.length} 个主题`, 256, 34);

    const topTags = payload.tags.slice(0, 9);
    const pinColors = [theme.accent, '#eab308', '#38bdf8', '#4ade80'];
    const noteBg = ['#2b2f40', '#322d24', '#25322e'];

    topTags.forEach((item, idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const cx = 92 + col * 164 + (rand() - 0.5) * 14;
      const cy = 104 + row * 94 + (rand() - 0.5) * 10;
      const rot = (rand() - 0.5) * 0.14;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rot);

      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(-62, -30, 128, 68);
      ctx.fillStyle = noteBg[idx % noteBg.length];
      ctx.fillRect(-64, -34, 128, 68);
      ctx.strokeStyle = '#3c4050';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(-64, -34, 128, 68);

      ctx.fillStyle = pinColors[idx % pinColors.length];
      ctx.beginPath();
      ctx.arc(0, -24, 5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#eceae4';
      ctx.font = `600 15px ${FONT_SANS}`;
      const title = item.tag.length > 8 ? `${item.tag.slice(0, 8)}…` : item.tag;
      ctx.fillText(`# ${title}`, 0, 0);

      ctx.fillStyle = theme.accent;
      ctx.font = `500 12px ${FONT_MONO}`;
      ctx.fillText(`${item.count} 篇笔记`, 0, 21);

      ctx.restore();
    });
    ctx.textAlign = 'left';
  };

  draw(initialTheme);
  const tex = configureColorTex(new THREE.CanvasTexture(canvas), 1, 1);
  return {
    texture: tex,
    update(theme) {
      draw(theme);
      tex.needsUpdate = true;
    },
  };
} // 复古电视 CRT 屏幕：展示《鹈鹕骑车》开局 / 选角色界面（对应 pelican-ride.astro 与 rider.ts）
const PELICAN_CARDS: ReadonlyArray<{ name: string; swatch: readonly [string, string, string] }> = [
  { name: '白鹈鹕', swatch: ['#fbfaf6', '#f2a23a', '#3d3f49'] },
  { name: '褐鹈鹕', swatch: ['#8a8478', '#6a3f2c', '#f2e2a8'] },
  { name: '粉背鹈鹕', swatch: ['#f3e7e4', '#ecc4c4', '#f2c870'] },
  { name: '企鹅', swatch: ['#23262e', '#f7f6f2', '#f2a23a'] },
  { name: '白熊', swatch: ['#f6f3ea', '#e6e1d4', '#2b2d33'] },
];

export function createTvScreenController(
  _payload: RoomPayload,
  initialTheme: RoomThemeConfig,
): TvScreenHandle {
  const [canvas, ctx] = makeCanvas(512, 384);
  const texture = configureColorTex(new THREE.CanvasTexture(canvas), 1, 1);
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  let lastDraw = -1;

  const drawFrame = (t: number, theme: RoomThemeConfig) => {
    const accent = theme.accent || '#c6462f';
    let bestScore = 1280;
    try {
      const saved = Number(
        localStorage.getItem('pelican_best') || localStorage.getItem('pelican-best') || '0',
      );
      if (Number.isFinite(saved) && saved > 0) bestScore = Math.round(saved);
    } catch {
      // ignore storage errors
    }

    // 1. 深海晚霞渐变背景（呼应跨海大桥背景）
    const bgGrad = ctx.createLinearGradient(0, 0, 0, 384);
    bgGrad.addColorStop(0, '#14192b');
    bgGrad.addColorStop(0.55, '#1e243c');
    bgGrad.addColorStop(1, '#101422');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, 512, 384);

    // 2. 掌机顶部铭牌条（NUONUO · PELICAN RIDE）与最高分
    ctx.fillStyle = '#0d101c';
    ctx.fillRect(0, 0, 512, 34);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(0, 34, 512, 1);

    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#9aa3be';
    ctx.font = `600 11px ${FONT_MONO}`;
    ctx.fillText('NUONUO · PELICAN RIDE', 18, 17);

    // 右上角最高分徽章
    ctx.textAlign = 'right';
    ctx.fillStyle = '#f8c766';
    ctx.font = `700 12px ${FONT_MONO}`;
    ctx.fillText(`BEST ${String(bestScore).padStart(5, '0')}`, 494, 17);

    // 3. 游戏主标题「鹈鹕骑车」与副标
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f8f4ea';
    ctx.font = `700 32px ${FONT_SERIF}`;
    ctx.fillText('鹈鹕骑车', 256, 76);

    ctx.fillStyle = accent;
    ctx.fillRect(214, 98, 84, 2);

    ctx.fillStyle = '#9aa3be';
    ctx.font = `500 11px ${FONT_MONO}`;
    ctx.fillText('SELECT YOUR RIDER · 选角色出发', 256, 114);

    // 4. 5 张角色选择卡（对应 rider.ts CHARACTERS）
    const activeIdx = Math.floor(t * 0.65) % PELICAN_CARDS.length;
    const cardW = 84;
    const cardH = 128;
    const gap = 10;
    const startX = (512 - (cardW * 5 + gap * 4)) / 2;
    const cardY = 136;

    PELICAN_CARDS.forEach((char, idx) => {
      const cx = startX + idx * (cardW + gap);
      const isSelected = idx === activeIdx;

      ctx.fillStyle = isSelected ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 19, 32, 0.78)';
      ctx.fillRect(cx, cardY, cardW, cardH);

      ctx.strokeStyle = isSelected ? accent : 'rgba(154, 163, 190, 0.28)';
      ctx.lineWidth = isSelected ? 2 : 1;
      ctx.strokeRect(cx, cardY, cardW, cardH);

      // 选中角标
      if (isSelected) {
        ctx.fillStyle = accent;
        ctx.fillRect(cx, cardY, cardW, 4);
      }

      // 角色小剪影徽章（头部圆 + 标志色点）
      const midX = cx + cardW / 2;
      ctx.fillStyle = char.swatch[0];
      ctx.strokeStyle = '#181a24';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(midX, cardY + 42, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // 喙 / 特征点
      ctx.fillStyle = char.swatch[1];
      ctx.beginPath();
      ctx.arc(midX + 10, cardY + 44, 6, 0, Math.PI * 2);
      ctx.fill();

      // 三色 Swatch 色块（与 pelican-ride.astro 一致）
      char.swatch.forEach((col, si) => {
        const sx = midX - 18 + si * 13;
        ctx.fillStyle = col;
        ctx.fillRect(sx, cardY + 72, 10, 10);
        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        ctx.lineWidth = 0.8;
        ctx.strokeRect(sx, cardY + 72, 10, 10);
      });

      // 角色名
      ctx.fillStyle = isSelected ? '#ffffff' : '#b9c0d4';
      ctx.font = `${isSelected ? '700' : '500'} 12px ${FONT_SANS}`;
      ctx.fillText(char.name, midX, cardY + 105);
    });

    // 5. 底部按键提示与开始按钮框
    ctx.fillStyle = accent;
    ctx.fillRect(166, 288, 180, 34);
    ctx.strokeStyle = '#fff4dc';
    ctx.lineWidth = 1;
    ctx.strokeRect(166, 288, 180, 34);
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 14px ${FONT_SANS}`;
    ctx.fillText('点击进入 · 开始骑行', 256, 305);

    ctx.fillStyle = '#8b93ab';
    ctx.font = `500 11px ${FONT_MONO}`;
    ctx.fillText('← → 压车   ↑ 冲刺   SPACE 猛冲', 256, 346);
    ctx.textAlign = 'left';

    // 6. 轻微 CRT 扫描线 + 暗角框
    ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
    for (let y = 0; y < 384; y += 4) {
      ctx.fillRect(0, y, 512, 1.2);
    }
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.lineWidth = 12;
    ctx.strokeRect(0, 0, 512, 384);
    texture.needsUpdate = true;
  };

  drawFrame(0, initialTheme);

  return {
    texture,
    tick(elapsed, theme, reducedMotion, lite = false) {
      if (reducedMotion) {
        if (lastDraw < 0) {
          lastDraw = 0;
          drawFrame(0, theme);
        }
        return;
      }
      const interval = lite ? 1.0 : 0.45;
      if (lastDraw >= 0 && elapsed - lastDraw < interval) return;
      lastDraw = elapsed;
      drawFrame(elapsed, theme);
    },
  };
}

export function createGalleryFrameTexture(
  item: RoomGalleryItem | undefined,
  index: number,
  initialTheme: RoomThemeConfig,
): UpdatableTexture {
  const [canvas, ctx] = makeCanvas(512, 384);
  let loadedImg: HTMLImageElement | null = null;
  let currentTheme = initialTheme;
  const tex = configureColorTex(new THREE.CanvasTexture(canvas), 1, 1);

  const draw = (theme: RoomThemeConfig) => {
    currentTheme = theme;
    ctx.fillStyle = '#e8e5dd';
    ctx.fillRect(0, 0, 512, 384);

    const mx = 40;
    const my = 34;
    const mw = 432;
    const mh = 292;

    if (loadedImg?.complete && loadedImg.naturalWidth > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(mx, my, mw, mh);
      ctx.clip();

      if (item?.cutout) {
        ctx.fillStyle = '#252734';
        ctx.fillRect(mx, my, mw, mh);
      }

      const scale = Math.max(mw / loadedImg.naturalWidth, mh / loadedImg.naturalHeight);
      const dw = loadedImg.naturalWidth * scale;
      const dh = loadedImg.naturalHeight * scale;
      ctx.drawImage(loadedImg, mx + (mw - dw) / 2, my + (mh - dh) / 2, dw, dh);
      ctx.restore();
    } else {
      const bg = ['#e9dde5', '#dde6ef', '#e3ece0'][index % 3];
      ctx.fillStyle = bg;
      ctx.fillRect(mx, my, mw, mh);
      ctx.fillStyle = theme.accent;
      ctx.globalAlpha = 0.22;
      ctx.beginPath();
      ctx.arc(mx + mw * 0.65, my + mh * 0.42, 68, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    ctx.strokeStyle = 'rgba(0, 0, 0, 0.16)';
    ctx.lineWidth = 2;
    ctx.strokeRect(mx, my, mw, mh);

    if (item?.title) {
      ctx.fillStyle = '#4a4742';
      ctx.font = `500 13px ${FONT_SANS}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const caption = item.title.length > 20 ? `${item.title.slice(0, 20)}…` : item.title;
      ctx.fillText(caption, 256, 355);
      ctx.textAlign = 'left';
    }
  };

  draw(initialTheme);

  if (item?.thumb) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const sep = item.thumb.includes('?') ? '&' : '?';
    img.onload = () => {
      loadedImg = img;
      draw(currentTheme);
      tex.needsUpdate = true;
    };
    img.src = `${item.thumb}${sep}nn_tex=1`;
  }

  return {
    texture: tex,
    update(theme) {
      draw(theme);
      tex.needsUpdate = true;
    },
  };
}

/** Framed medieval double-hemisphere celestial star chart for Mat_StarChart. */
export function createStarChartTexture(initialTheme: RoomThemeConfig): UpdatableTexture {
  const [canvas, ctx] = makeCanvas(512, 360);

  const draw = (theme: RoomThemeConfig) => {
    const rand = seededRand(8801);
    ctx.fillStyle = '#efe5cf';
    ctx.fillRect(0, 0, 512, 360);

    // Subtle aged parchment vignette & double border
    ctx.strokeStyle = '#6c563c';
    ctx.lineWidth = 3;
    ctx.strokeRect(12, 12, 488, 336);
    ctx.lineWidth = 1;
    ctx.strokeRect(18, 18, 476, 324);

    // Two celestial hemispheres
    for (const cx of [146, 366]) {
      const cy = 180;
      const r = 98;
      ctx.fillStyle = '#e7dac0';
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#5c4732';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Concentric declination & ecliptic rings
      for (const rr of [34, 66, 90]) {
        ctx.strokeStyle = 'rgba(92, 71, 50, 0.35)';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.arc(cx, cy, rr, 0, Math.PI * 2);
        ctx.stroke();
      }
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
        ctx.stroke();
      }

      // Ecliptic band
      ctx.strokeStyle = theme.accentSoft;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(cx, cy + 8, r * 0.85, r * 0.68, 0.28, 0, Math.PI * 2);
      ctx.stroke();

      // Stars & constellation lines
      const pts: Array<[number, number]> = [];
      for (let s = 0; s < 26; s++) {
        const ang = rand() * Math.PI * 2;
        const dist = Math.sqrt(rand()) * (r - 12);
        const sx = cx + Math.cos(ang) * dist;
        const sy = cy + Math.sin(ang) * dist;
        pts.push([sx, sy]);
        ctx.fillStyle = '#3b2d1f';
        ctx.beginPath();
        ctx.arc(sx, sy, 1 + rand() * 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(74, 55, 36, 0.45)';
      ctx.lineWidth = 0.8;
      for (let c = 0; c < pts.length - 1; c += 3) {
        ctx.beginPath();
        ctx.moveTo(pts[c][0], pts[c][1]);
        ctx.lineTo(pts[c + 1][0], pts[c + 1][1]);
        if (c + 2 < pts.length) ctx.lineTo(pts[c + 2][0], pts[c + 2][1]);
        ctx.stroke();
      }
    }

    // Corner compass rose medallions
    for (const [mx, my] of [
      [44, 44],
      [468, 44],
      [44, 316],
      [468, 316],
    ]) {
      ctx.strokeStyle = 'rgba(92, 71, 50, 0.48)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(mx, my, 14, 0, Math.PI * 2);
      ctx.stroke();
    }
  };

  draw(initialTheme);
  const tex = configureColorTex(new THREE.CanvasTexture(canvas), 1, 1);
  return {
    texture: tex,
    update(theme) {
      draw(theme);
      tex.needsUpdate = true;
    },
  };
}

/** Circular woven medieval mandala rug for Mat_MandalaRug. */
export function createMandalaRugTexture(initialTheme: RoomThemeConfig): UpdatableTexture {
  const [canvas, ctx] = makeCanvas(512, 512);

  const draw = (theme: RoomThemeConfig) => {
    const cx = 256;
    const cy = 256;
    ctx.fillStyle = theme.rugBase;
    ctx.fillRect(0, 0, 512, 512);

    const rings = [
      { r: 236, stroke: theme.rugBorder, w: 12 },
      { r: 214, stroke: theme.rugPattern, w: 4 },
      { r: 176, stroke: theme.rugBorder, w: 8 },
      { r: 132, stroke: theme.rugPattern, w: 3 },
      { r: 84, stroke: theme.rugBorder, w: 6 },
      { r: 42, stroke: theme.rugPattern, w: 3 },
    ];
    for (const rg of rings) {
      ctx.strokeStyle = rg.stroke;
      ctx.lineWidth = rg.w;
      ctx.beginPath();
      ctx.arc(cx, cy, rg.r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 16-petal radial motif
    ctx.strokeStyle = theme.rugPattern;
    ctx.lineWidth = 2;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 44, cy + Math.sin(a) * 44);
      ctx.lineTo(cx + Math.cos(a) * 208, cy + Math.sin(a) * 208);
      ctx.stroke();
    }
  };

  draw(initialTheme);
  const tex = configureColorTex(new THREE.CanvasTexture(canvas), 1, 1);
  return {
    texture: tex,
    update(theme) {
      draw(theme);
      tex.needsUpdate = true;
    },
  };
}

/** Vintage Roman-numeral parchment clock dial for Mat_WallClockDial. */
export function createWallClockDialTexture(initialTheme: RoomThemeConfig): UpdatableTexture {
  const [canvas, ctx] = makeCanvas(512, 512);
  const romans = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];

  const draw = (theme: RoomThemeConfig) => {
    const cx = 256;
    const cy = 256;
    const isDark = theme.mode === 'dark';

    const grad = ctx.createRadialGradient(cx, cy, 24, cx, cy, 250);
    grad.addColorStop(0, isDark ? '#efe3cb' : '#fbf4e6');
    grad.addColorStop(0.76, isDark ? '#dcc9a6' : '#eedec2');
    grad.addColorStop(1, isDark ? '#b89f74' : '#d2bc93');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    // Outer & inner vintage railroad minute tracks
    ctx.strokeStyle = '#3b2b1d';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, 232, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, 220, 0, Math.PI * 2);
    ctx.stroke();

    for (let m = 0; m < 60; m++) {
      const a = (m / 60) * Math.PI * 2 - Math.PI / 2;
      const isHour = m % 5 === 0;
      const r0 = isHour ? 210 : 220;
      const r1 = 232;
      ctx.lineWidth = isHour ? 3.2 : 1.4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.stroke();
    }

    // Subtle astrolabe inner ring
    ctx.strokeStyle = 'rgba(138, 102, 48, 0.42)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, 138, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, 128, 0, Math.PI * 2);
    ctx.stroke();

    // Roman numerals
    ctx.fillStyle = '#2d1f14';
    ctx.font = `600 30px ${FONT_SERIF}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
      const rx = cx + Math.cos(a) * 176;
      const ry = cy + Math.sin(a) * 176;
      ctx.save();
      ctx.translate(rx, ry);
      ctx.fillText(romans[i], 0, 1);
      ctx.restore();
    }
  };

  draw(initialTheme);
  const tex = configureColorTex(new THREE.CanvasTexture(canvas), 1, 1);
  return {
    texture: tex,
    update(theme) {
      draw(theme);
      tex.needsUpdate = true;
    },
  };
}

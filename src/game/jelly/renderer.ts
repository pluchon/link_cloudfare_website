// 果冻 2048 的 Canvas 2D 绘制器：延续全站 1px 发丝线与克制几何语法。
// - 支持任意刷新率（60Hz–240Hz）的子步位置插值（alpha），消除离散物理步带来的掉帧抖动。
// - 高光细弧按果冻连续旋转角在 B 样条轮廓上连续采样，绝不发生离散顶点跳变瞬移。
// - 预览折线紧贴井壁折返，画布内只保留极简数字得分，不堆砌多余中文提示。

import { requireContext2D } from '@shared/utils/dom';
import { type Blob, predictLanding, topOf, type World } from './physics';
import {
  DANGER_LIMIT,
  DANGER_SLACK,
  DANGER_Y,
  DEW_VALUE,
  type LaunchPlan,
  MAX_PULL,
  TRAY_BOTTOM,
  TRAY_TOP,
  WELL_BOTTOM,
  WELL_H,
  WELL_TOP,
} from './rules';

export interface Popup {
  text: string;
  x: number;
  y: number;
  t: number;
  color: string;
}

export interface Ripple {
  x: number;
  y: number;
  r0: number;
  r1: number;
  t: number;
  dur: number;
  color: string;
  double: boolean;
}

export interface RenderState {
  world: World;
  width: number;
  scale: number;
  dpr: number;
  alpha: number;
  stepDt: number;
  dangerT: number;
  grabbed: Blob | null;
  launchPlan: LaunchPlan | null;
  popups: readonly Popup[];
  ripples: readonly Ripple[];
  toastT: number;
  simT: number;
}

const HUES = [340, 12, 36, 52, 95, 150, 178, 204, 228, 265];
// 固定左上光源方向角（约 -132°），配合连续 B 样条求值保证高光弧线平滑无跳变
const LIGHT_ANGLE = -2.3;
const rxBuf = new Float32Array(32);
const ryBuf = new Float32Array(32);

export function createRenderer(canvas: HTMLCanvasElement) {
  const ctx = requireContext2D(canvas);
  const frameCanvas = document.createElement('canvas');
  const fctx = requireContext2D(frameCanvas);
  const aimPath: number[] = [];
  const colorCache = new Map<number, string>();

  let dark = false;
  let frameKey = '';
  let theme = {
    fg: '#000',
    muted: '#666',
    faint: '#999',
    line: '#ddd',
    strong: '#ccc',
    accent: '#c6462f',
    pink: '#f3a3bd',
    mono: 'monospace',
    serif: 'serif',
  };

  function readTheme() {
    const cs = getComputedStyle(document.documentElement);
    const v = (name: string) => cs.getPropertyValue(name).trim();
    dark = document.documentElement.dataset.theme === 'dark';
    colorCache.clear();
    theme = {
      fg: v('--fg'),
      muted: v('--fg-muted'),
      faint: v('--fg-faint'),
      line: v('--line'),
      strong: v('--line-strong'),
      accent: v('--accent'),
      pink: v('--icon-pink'),
      mono: v('--font-mono'),
      serif: v('--font-serif'),
    };
  }

  function colorOf(level: number): string {
    let color = colorCache.get(level);
    if (color) return color;
    if (level <= 0) color = dark ? 'hsl(188 74% 74%)' : 'hsl(192 64% 40%)';
    else if (level === 11) color = theme.accent;
    else if (level > 11) color = theme.fg;
    else {
      const hue = HUES[Math.max(0, level - 1)];
      color = dark ? `hsl(${hue} 66% 70%)` : `hsl(${hue} 58% 44%)`;
    }
    colorCache.set(level, color);
    return color;
  }

  function label(
    text: string,
    x: number,
    y: number,
    align: CanvasTextAlign,
    color = theme.faint,
    c = ctx,
  ) {
    c.fillStyle = color;
    c.font = `9px ${theme.mono}`;
    c.textAlign = align;
    c.textBaseline = 'middle';
    c.fillText(text, x, y);
  }

  function paintFrame(c: CanvasRenderingContext2D, world: World, px: number) {
    const { trayL, trayR, wellL, wellR } = world.bounds;

    c.fillStyle = theme.line;
    for (let y = WELL_TOP + 24; y < WELL_BOTTOM; y += 24) {
      for (let x = wellL + 24; x < wellR; x += 24) c.fillRect(x - 0.9, y - 0.9, 1.8, 1.8);
    }

    c.lineWidth = px;
    c.strokeStyle = theme.line;
    c.strokeRect(trayL, TRAY_TOP, trayR - trayL, TRAY_BOTTOM - TRAY_TOP);
    c.strokeStyle = theme.strong;
    c.beginPath();
    for (const [x, y, dx, dy] of [
      [trayL, TRAY_TOP, 1, 1],
      [trayR, TRAY_TOP, -1, 1],
      [trayL, TRAY_BOTTOM, 1, -1],
      [trayR, TRAY_BOTTOM, -1, -1],
    ]) {
      c.moveTo(x + dx * 10, y);
      c.lineTo(x, y);
      c.lineTo(x, y + dy * 10);
    }
    c.stroke();

    c.beginPath();
    c.moveTo(wellL, WELL_TOP);
    c.lineTo(wellL, WELL_BOTTOM);
    c.lineTo(wellR, WELL_BOTTOM);
    c.lineTo(wellR, WELL_TOP);
    c.stroke();

    c.strokeStyle = theme.line;
    c.beginPath();
    for (let y = WELL_BOTTOM - 20, i = 1; y > WELL_TOP; y -= 20, i++) {
      const long = i % 5 === 0;
      c.moveTo(wellL, y);
      c.lineTo(wellL + (long ? 9 : 4), y);
      c.moveTo(wellR, y);
      c.lineTo(wellR - (long ? 9 : 4), y);
    }
    c.stroke();

    c.fillStyle = theme.pink;
    c.beginPath();
    c.arc(trayL + 10, TRAY_TOP + 10, 2.2, 0, Math.PI * 2);
    c.fill();
    label('TRAY', trayL + 17, TRAY_TOP + 10.5, 'left', theme.faint, c);
  }

  function drawFrame(state: RenderState, px: number) {
    const key = `${canvas.width}x${canvas.height}|${state.width}|${theme.line}|${theme.strong}|${theme.pink}|${theme.faint}`;
    if (key !== frameKey) {
      frameKey = key;
      frameCanvas.width = canvas.width;
      frameCanvas.height = canvas.height;
      fctx.setTransform(state.scale, 0, 0, state.scale, 0, 0);
      fctx.clearRect(0, 0, state.width, WELL_H);
      paintFrame(fctx, state.world, px);
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(frameCanvas, 0, 0);
    ctx.restore();
  }

  // 计算当前渲染帧的插值顶点与插值质心
  function interpolateBlob(b: Blob, alpha: number): [number, number] {
    const n = b.n;
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < n; i++) {
      const ix = b.prevX[i] + (b.x[i] - b.prevX[i]) * alpha;
      const iy = b.prevY[i] + (b.y[i] - b.prevY[i]) * alpha;
      rxBuf[i] = ix;
      ryBuf[i] = iy;
      cx += ix;
      cy += iy;
    }
    return [cx / n, cy / n];
  }

  function blobPathFromBuffer(n: number, cx: number, cy: number, inset = 0) {
    ctx.beginPath();
    if (inset === 0) {
      ctx.moveTo((rxBuf[n - 1] + rxBuf[0]) / 2, (ryBuf[n - 1] + ryBuf[0]) / 2);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        ctx.quadraticCurveTo(
          rxBuf[i],
          ryBuf[i],
          (rxBuf[i] + rxBuf[j]) / 2,
          (ryBuf[i] + ryBuf[j]) / 2,
        );
      }
    } else {
      const k = 1 - inset;
      const pxOf = (idx: number) => cx + (rxBuf[idx] - cx) * k;
      const pyOf = (idx: number) => cy + (ryBuf[idx] - cy) * k;
      ctx.moveTo((pxOf(n - 1) + pxOf(0)) / 2, (pyOf(n - 1) + pyOf(0)) / 2);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        ctx.quadraticCurveTo(pxOf(i), pyOf(i), (pxOf(i) + pxOf(j)) / 2, (pyOf(i) + pyOf(j)) / 2);
      }
    }
    ctx.closePath();
  }

  // 在果冻外圈二次 B 样条上按连续实数参数 u 求值，高光弧线随旋转与形变平滑滑动，彻底消除离散顶点跳变瞬移
  function sampleSpline(
    n: number,
    cx: number,
    cy: number,
    u: number,
    insetK: number,
  ): [number, number] {
    const wrapped = ((u % n) + n) % n;
    const i = Math.floor(wrapped);
    const s = wrapped - i;
    const prev = (i + n - 1) % n;
    const next = (i + 1) % n;

    const m0x = (rxBuf[prev] + rxBuf[i]) * 0.5;
    const m0y = (ryBuf[prev] + ryBuf[i]) * 0.5;
    const m1x = (rxBuf[i] + rxBuf[next]) * 0.5;
    const m1y = (ryBuf[i] + ryBuf[next]) * 0.5;

    const oms = 1 - s;
    const bx = oms * oms * m0x + 2 * oms * s * rxBuf[i] + s * s * m1x;
    const by = oms * oms * m0y + 2 * oms * s * ryBuf[i] + s * s * m1y;
    return [cx + (bx - cx) * insetK, cy + (by - cy) * insetK];
  }

  function drawSpecularArc(b: Blob, cx: number, cy: number, color: string, px: number) {
    const n = b.n;
    const uCenter = ((((LIGHT_ANGLE - b.angle) / (Math.PI * 2)) % 1) + 1) * n;
    const halfSpan = n * 0.125;
    const steps = 8;
    const insetK = 0.78;

    ctx.beginPath();
    for (let k = 0; k <= steps; k++) {
      const u = uCenter - halfSpan + (2 * halfSpan * k) / steps;
      const [sx, sy] = sampleSpline(n, cx, cy, u, insetK);
      if (k === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.strokeStyle = color;
    ctx.globalAlpha = dark ? 0.44 : 0.34;
    ctx.lineWidth = px * 1.1;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  function drawGuide(state: RenderState, blob: Blob, plan: LaunchPlan, px: number): Blob | null {
    const [icx, icy] = interpolateBlob(blob, state.alpha);
    const pred = predictLanding(
      state.world,
      blob,
      plan.vx,
      plan.vy,
      plan.intoWell,
      plan.maxPreviewBounces,
      state.stepDt,
      aimPath,
    );
    const n = aimPath.length;
    const reach2 = (blob.bound + 6 + plan.len * 0.85) ** 2;
    let from = -1;
    const { wellL, wellR } = state.world.bounds;
    for (let i = 2; i < n; i += 2) {
      const hitWall = plan.intoWell && (aimPath[i] <= wellL + 2 || aimPath[i] >= wellR - 2);
      if (hitWall || (aimPath[i] - icx) ** 2 + (aimPath[i + 1] - icy) ** 2 >= reach2) {
        from = i;
        break;
      }
    }
    let ex: number;
    let ey: number;
    if (from >= 0) {
      ex = aimPath[from];
      ey = aimPath[from + 1];
    } else {
      ex = icx + (plan.ox / plan.len) * (blob.bound + 6 + plan.len * 0.85);
      ey = icy + (plan.oy / plan.len) * (blob.bound + 6 + plan.len * 0.85);
    }
    const dist = Math.hypot(ex - icx, ey - icy) || 1;
    const ux = (ex - icx) / dist;
    const uy = (ey - icy) / dist;
    const sx = icx + ux * (blob.bound + 6);
    const sy = icy + uy * (blob.bound + 6);
    const stroke = plan.intoWell ? theme.accent : theme.pink;

    // 满蓄力时仅用外圈细虚线张力环表达高档，不附加任何文字说明
    if (plan.tier === 'high') {
      ctx.save();
      blobPathFromBuffer(blob.n, icx, icy, -0.13);
      ctx.strokeStyle = stroke;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = px;
      ctx.setLineDash([3, 3]);
      ctx.stroke();
      ctx.restore();
    }

    ctx.strokeStyle = stroke;
    ctx.globalAlpha = 0.42 + 0.52 * (plan.len / MAX_PULL);
    ctx.lineWidth = px * (plan.tier === 'high' ? 1.75 : plan.tier === 'mid' ? 1.45 : 1.2);
    ctx.setLineDash(plan.tier === 'low' ? [2.5, 4] : [4.5, 3.5]);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(ex - ux * 7 - uy * 4, ey - uy * 7 + ux * 4);
    ctx.lineTo(ex, ey);
    ctx.lineTo(ex - ux * 7 + uy * 4, ey - uy * 7 - ux * 4);
    ctx.stroke();

    if (from >= 0 && from < n - 2) {
      ctx.strokeStyle = stroke;
      ctx.globalAlpha = plan.tier === 'high' ? 0.58 : 0.45;
      ctx.lineWidth = px * (plan.tier === 'high' ? 1.2 : 1);
      ctx.setLineDash([2, 5]);
      ctx.beginPath();
      ctx.moveTo(ex, ey);
      for (let i = from + 2; i < n; i += 2) ctx.lineTo(aimPath[i], aimPath[i + 1]);
      ctx.stroke();
      ctx.setLineDash([]);

      for (let i = 0; i < pred.bouncePoints.length; i += 2) {
        ctx.globalAlpha = 0.78;
        ctx.beginPath();
        ctx.arc(pred.bouncePoints[i], pred.bouncePoints[i + 1], 2.5, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (pred.landed) {
        const lx = aimPath[n - 2];
        const ly = aimPath[n - 1];
        ctx.globalAlpha = 0.75;
        ctx.beginPath();
        ctx.arc(lx, ly, pred.target ? 5.5 : 4.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = stroke;
        ctx.beginPath();
        ctx.arc(lx, ly, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    return pred.target;
  }

  function drawBlobBody(
    state: RenderState,
    b: Blob,
    px: number,
    isAimTarget: boolean,
    isDangerCulprit: boolean,
  ) {
    const [icx, icy] = interpolateBlob(b, state.alpha);
    const isDew = b.value === DEW_VALUE;
    const color = colorOf(b.level);
    blobPathFromBuffer(b.n, icx, icy);
    ctx.fillStyle = color;
    ctx.globalAlpha = isDew ? (dark ? 0.24 : 0.18) : dark ? 0.2 : 0.15;
    ctx.fill();
    ctx.globalAlpha = 1;

    const held = b === state.grabbed;
    ctx.strokeStyle = held || isDangerCulprit ? theme.accent : color;
    ctx.lineWidth = px * (held ? 2.2 : isDangerCulprit ? 2 : 1.5);
    if (isDangerCulprit && !held) ctx.setLineDash([4, 3]);
    ctx.stroke();
    ctx.setLineDash([]);

    drawSpecularArc(b, icx, icy, color, px);

    if (isDew) {
      ctx.save();
      blobPathFromBuffer(b.n, icx, icy, 0.36);
      ctx.strokeStyle = theme.pink;
      ctx.globalAlpha = 0.75;
      ctx.lineWidth = px * 1.1;
      ctx.setLineDash([2.5, 3]);
      ctx.stroke();
      ctx.restore();
    }

    if (isAimTarget) {
      ctx.save();
      const pulse = state.world.reducedMotion ? 1 : 0.65 + 0.35 * Math.sin(state.simT * 10);
      blobPathFromBuffer(b.n, icx, icy, -0.14);
      ctx.strokeStyle = theme.accent;
      ctx.globalAlpha = 0.8 * pulse;
      ctx.lineWidth = px * 1.3;
      ctx.setLineDash([3.5, 3]);
      ctx.stroke();
      ctx.restore();
    }

    const text = isDew ? '×2' : String(b.value);
    const size = isDew ? b.r * 0.64 : Math.min(b.r * 0.78, (b.r * 2.1) / text.length);
    ctx.save();
    ctx.translate(icx, icy);
    if (b.zone === 'well' && !held && !isDew) ctx.rotate(b.angle);
    ctx.fillStyle = isDew ? theme.pink : color;
    ctx.font = `700 ${Math.round(size * 2) / 2}px ${theme.mono}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, size * 0.04);
    ctx.restore();
  }

  function drawBlob(
    state: RenderState,
    b: Blob,
    px: number,
    aimTarget: Blob | null,
    dangerOn: boolean,
  ) {
    const culprit =
      dangerOn &&
      b.zone === 'well' &&
      b !== state.grabbed &&
      b.age >= 0.9 &&
      topOf(b) < DANGER_Y - DANGER_SLACK;
    if (b.entering) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(
        state.world.bounds.trayL,
        0,
        state.world.bounds.trayR - state.world.bounds.trayL,
        WELL_H,
      );
      ctx.clip();
      drawBlobBody(state, b, px, b === aimTarget, culprit);
      ctx.restore();
    } else {
      drawBlobBody(state, b, px, b === aimTarget, culprit);
    }
  }

  function drawRipples(ripples: readonly Ripple[], px: number) {
    for (const rp of ripples) {
      const p = Math.min(1, rp.t / rp.dur);
      const r = rp.r0 + (rp.r1 - rp.r0) * (1 - (1 - p) * (1 - p));
      ctx.strokeStyle = rp.color;
      ctx.lineWidth = px * 1.15;
      ctx.globalAlpha = (1 - p) * 0.55;
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, r, 0, Math.PI * 2);
      ctx.stroke();
      if (rp.double && p > 0.12) {
        const p2 = (p - 0.12) / 0.88;
        const r2 = rp.r0 * 0.85 + (rp.r1 * 0.82 - rp.r0 * 0.85) * p2;
        ctx.globalAlpha = (1 - p2) * 0.36;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, r2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    ctx.globalAlpha = 1;
  }

  function draw(state: RenderState) {
    const px = state.dpr / state.scale;
    const { world, width, dangerT } = state;
    ctx.setTransform(state.scale, 0, 0, state.scale, 0, 0);
    ctx.clearRect(0, 0, width, WELL_H);
    ctx.lineJoin = 'round';
    drawFrame(state, px);

    const heat = Math.min(1, dangerT / DANGER_LIMIT);
    ctx.setLineDash([6, 5]);
    ctx.strokeStyle = heat > 0 ? theme.accent : theme.faint;
    ctx.globalAlpha = heat > 0 ? 0.55 + 0.45 * heat : 0.7;
    ctx.lineWidth = px * (1 + heat);
    ctx.beginPath();
    ctx.moveTo(world.bounds.wellL, DANGER_Y);
    ctx.lineTo(world.bounds.wellR, DANGER_Y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    label(
      'LIMIT',
      world.bounds.wellL + 14,
      DANGER_Y - 8,
      'left',
      heat > 0 ? theme.accent : theme.faint,
    );
    if (heat > 0) {
      ctx.fillStyle = theme.accent;
      ctx.font = `600 11px ${theme.mono}`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillText(
        `${Math.max(0, DANGER_LIMIT - dangerT).toFixed(1)}s`,
        world.bounds.wellR - 4,
        DANGER_Y - 4,
      );
    }

    let aimTarget: Blob | null = null;
    if (state.grabbed && world.grab && state.launchPlan) {
      aimTarget = drawGuide(state, state.grabbed, state.launchPlan, px);
    }

    drawRipples(state.ripples, px);

    const dangerOn = heat > 0;
    for (const b of world.blobs) if (b.hop <= 0) drawBlob(state, b, px, aimTarget, dangerOn);
    for (const b of world.blobs) if (b.hop > 0) drawBlob(state, b, px, aimTarget, dangerOn);

    const popShift = world.reducedMotion ? 8 : 30;
    for (const p of state.popups) {
      ctx.globalAlpha = 1 - p.t / 0.9;
      ctx.fillStyle = p.color;
      ctx.font = `600 12px ${theme.mono}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(p.text, p.x, p.y - p.t * popShift);
    }
    ctx.globalAlpha = 1;

    if (state.toastT > 0) {
      ctx.globalAlpha = Math.min(1, state.toastT / 0.6);
      ctx.fillStyle = theme.accent;
      ctx.font = `600 34px ${theme.serif}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('2048 达成', width / 2, (DANGER_Y + WELL_BOTTOM) / 2 - 60);
      ctx.globalAlpha = 1;
    }
  }

  readTheme();

  return {
    readTheme,
    colorOf,
    accentColor: () => theme.accent,
    pinkColor: () => theme.pink,
    draw,
  };
}

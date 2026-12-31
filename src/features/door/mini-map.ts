import { STAR_NODES, type StarNodeSpec } from '@shared/cosmos/nodes';
import type { MiniPoint } from '@shared/cosmos/starmap';

export interface MiniMapExtras {
  shipPos?: { x: number; y: number; z: number } | null;
  litIds?: ReadonlySet<string>;
  targetId?: string | null;
  trackPoints?: ReadonlyArray<{ x: number; y: number; z: number }>;
}

const PHI_RINGS: { r: number; alpha: number; dash?: number[] }[] = [
  { r: 20.0, alpha: 0.18 },
  { r: 32.36, alpha: 0.22 },
  { r: 52.36, alpha: 0.22, dash: [3, 4] },
  { r: 84.72, alpha: 0.26 },
  { r: 137.08, alpha: 0.28, dash: [4, 5] },
  { r: 196.0, alpha: 0.48 },
];

const B_SPIRAL = 0.30634896;
const SPIRAL_OFF = -0.6;
const MAX_THETA = 7.4508;

// 模块初始化预计算全部静态几何查找表，避免每次重绘反复执行数百次三角与指数运算
const RING_STEPS = 56;
const RING_COS = new Float32Array(RING_STEPS + 1);
const RING_SIN = new Float32Array(RING_STEPS + 1);
for (let i = 0; i <= RING_STEPS; i++) {
  const a = (i / RING_STEPS) * Math.PI * 2;
  RING_COS[i] = Math.cos(a);
  RING_SIN[i] = Math.sin(a);
}

const SPIRE_DIRS: { cos: number; sin: number; is90: boolean; rEnd: number }[] = Array.from(
  { length: 12 },
  (_, k) => {
    const a = (k / 12) * Math.PI * 2;
    const is90 = k % 3 === 0;
    return { cos: Math.cos(a), sin: Math.sin(a), is90, rEnd: is90 ? 226 : 212 };
  },
);

const SPIRAL_PTS: [number, number][] = Array.from({ length: 65 }, (_, i) => {
  const th = (i / 64) * MAX_THETA;
  const rr = 20 * Math.exp(B_SPIRAL * th);
  const aa = th + SPIRAL_OFF;
  return [Math.cos(aa) * rr, Math.sin(aa) * rr];
});

const SLOAN_CLOUDS: [number, number, number, string][] = Array.from({ length: 17 }, (_, i) => {
  const t = (i / 16) * 2 - 1;
  return [
    t * 154 + Math.sin(t * 2.3) * 20,
    62 + Math.sin(t * 2.1 + 0.4) * 22 + Math.cos(t * 4.0) * 9,
    -104 - Math.cos(t * 1.45) * 32 + Math.sin(t * 2.8) * 12,
    i % 2 === 0 ? 'rgba(232, 118, 152, 0.14)' : 'rgba(104, 188, 255, 0.13)',
  ];
});

const STREAM_TINTS = [
  'rgba(110, 231, 183, 0.11)',
  'rgba(255, 158, 199, 0.12)',
  'rgba(124, 226, 255, 0.11)',
  'rgba(255, 157, 118, 0.12)',
];

const STREAM_CLOUDS: [number, number, number, string][] = [];
for (let b = 0; b < 4; b++) {
  for (let i = 1; i <= 5; i++) {
    const t = i / 6;
    let pt: [number, number, number];
    if (b === 0) {
      pt = [
        -8 + 96 * t + Math.sin(t * 3.8) * 7,
        4 + 72 * t + Math.sin(t * Math.PI) * 14,
        6 - 120 * t - Math.sin(t * 2.4) * 9,
      ];
    } else if (b === 1) {
      pt = [
        -112 + 120 * t + Math.cos(t * 3.2) * 7,
        12 + 36 * t + Math.sin(t * 3.1) * 9,
        42 - 126 * t + Math.sin(t * 2.5) * 9,
      ];
    } else if (b === 2) {
      pt = [
        10 + 102 * t + Math.sin(t * 3.0) * 6,
        -4 - 64 * t - Math.sin(t * Math.PI) * 10,
        -2 + 66 * t - Math.sin(t * 2.4) * 8,
      ];
    } else {
      pt = [
        -8 - 106 * t + Math.cos(t * 2.8) * 6,
        -2 - 42 * t - Math.sin(t * Math.PI) * 6,
        2 + 56 * t + Math.sin(t * 2.4) * 7,
      ];
    }
    STREAM_CLOUDS.push([pt[0], pt[1], pt[2], STREAM_TINTS[b]]);
  }
}

// 右上角无框悬浮斯隆长城星盘视窗：按全包络边界（含高拱斯隆长城星云与 246 箭首）精确缩排，四边零截断
export function renderMiniMap(
  canvas: HTMLCanvasElement,
  miniPoints: MiniPoint[],
  simTime: number,
  activeGalaxyId?: string | null,
  extras?: MiniMapExtras,
  nodes: StarNodeSpec[] = STAR_NODES,
) {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (w < 8 || h < 8) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const pw = Math.round(w * dpr);
  const ph = Math.round(h * dpr);
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  // 水平包络 ±255、垂直包络 [-112, +168]（顶部预留高拱星云与晕边余量），cyScreen 落于 0.64h 保证顶部绝不截断
  const yaw = -0.34 + Math.sin(simTime * 0.12) * 0.16;
  const pitch = 0.4;
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const scale = Math.min(w * 0.00168, h * 0.00268);
  const cx = w * 0.5;
  const cyScreen = h * 0.64;

  const project = (x: number, y: number, z: number) => {
    const rx = x * cy - z * sy;
    const rz = x * sy + z * cy;
    const ry = y * cp - rz * sp;
    const tz = y * sp + rz * cp;
    const persp = 460 / Math.max(460 + tz, 150);
    return {
      x: cx + rx * scale * persp,
      y: cyScreen - ry * scale * persp,
    };
  };

  // 1. 斯隆长城主拱脊与四条拉尼亚凯亚星云体积柔晕
  const prevComp = ctx.globalCompositeOperation;
  ctx.globalCompositeOperation = 'lighter';
  const sloanRad = Math.max(7, Math.min(w, h) * 0.14);
  for (let i = 0; i < SLOAN_CLOUDS.length; i++) {
    const [sx, sySloan, sz, tint] = SLOAN_CLOUDS[i];
    const p = project(sx, sySloan, sz);
    const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, sloanRad);
    grad.addColorStop(0, tint);
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(p.x, p.y, sloanRad, 0, Math.PI * 2);
    ctx.fill();
  }
  const streamRad = Math.max(5.5, Math.min(w, h) * 0.11);
  for (let i = 0; i < STREAM_CLOUDS.length; i++) {
    const [lx, ly, lz, tint] = STREAM_CLOUDS[i];
    const p = project(lx, ly, lz);
    const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, streamRad);
    grad.addColorStop(0, tint);
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(p.x, p.y, streamRad, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalCompositeOperation = prevComp;

  // 2. φ 黄金分割同心星盘环（20 -> 32.4 -> 52.4 -> 84.7 -> 137.1 -> 196）
  ctx.lineWidth = 0.85;
  for (const ring of PHI_RINGS) {
    ctx.save();
    if (ring.dash) ctx.setLineDash(ring.dash);
    ctx.strokeStyle = `rgba(116, 188, 255, ${ring.alpha})`;
    ctx.beginPath();
    for (let i = 0; i <= RING_STEPS; i++) {
      const p = project(RING_COS[i] * ring.r, 0, RING_SIN[i] * ring.r);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  // 3. 12 枚大方位角向外延展收尖锋针（90° 至 226，30° 至 212，不闭合为外圈）
  for (let k = 0; k < SPIRE_DIRS.length; k++) {
    const s = SPIRE_DIRS[k];
    const p0 = project(s.cos * 196, 0, s.sin * 196);
    const p1 = project(s.cos * s.rEnd, 0, s.sin * s.rEnd);
    ctx.strokeStyle = s.is90 ? 'rgba(156, 214, 255, 0.72)' : 'rgba(118, 184, 255, 0.42)';
    ctx.lineWidth = s.is90 ? 1.0 : 0.75;
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.stroke();
  }

  // 4. 黄金对数螺线
  ctx.strokeStyle = 'rgba(148, 216, 255, 0.38)';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  for (let i = 0; i < SPIRAL_PTS.length; i++) {
    const p = project(SPIRAL_PTS[i][0], 0, SPIRAL_PTS[i][1]);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  ctx.stroke();

  // 5. 与主场景同速（0.14 rad/s）的淡香槟金扫描指针与微缩镂空菱镖箭首
  const sweepA = simTime * 0.14;
  const cosS = Math.cos(sweepA);
  const sinS = Math.sin(sweepA);
  const pStart = project(cosS * 6, 0, sinS * 6);
  const pTail = project(cosS * 224, 0, sinS * 224);
  const pTip = project(cosS * 246, 0, sinS * 246);
  const pL = project(cosS * 231 - sinS * 6.5, 0, sinS * 231 + cosS * 6.5);
  const pR = project(cosS * 231 + sinS * 6.5, 0, sinS * 231 - cosS * 6.5);
  ctx.strokeStyle = 'rgba(248, 216, 158, 0.62)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(pStart.x, pStart.y);
  ctx.lineTo(pTail.x, pTail.y);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(pTail.x, pTail.y);
  ctx.lineTo(pL.x, pL.y);
  ctx.lineTo(pTip.x, pTip.y);
  ctx.lineTo(pR.x, pR.y);
  ctx.closePath();
  ctx.stroke();

  // 6. 纤维网细星点
  ctx.globalAlpha = 0.62;
  for (let i = 0; i < miniPoints.length; i++) {
    const pt = miniPoints[i];
    const p = project(pt.x, pt.y, pt.z);
    ctx.fillStyle = pt.color;
    ctx.fillRect(p.x - 0.5, p.y - 0.5, 1.0, 1.0);
  }
  ctx.globalAlpha = 1;

  if (extras?.trackPoints && extras.trackPoints.length > 1) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 224, 172, 0.52)';
    ctx.lineWidth = 1.1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    for (let i = 0; i < extras.trackPoints.length; i++) {
      const pt = extras.trackPoints[i];
      const p = project(pt.x, pt.y, pt.z);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  // 7. 核心星系与渐隐光丝垂影；身处某个黑洞星系核内时，用开放双翼卡尺准星锁定当前位置
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const [nx, ny, nz] = node.position;
    const top = project(nx, ny, nz);
    const base = project(nx, 0, nz);
    const isActive = activeGalaxyId === node.id;
    const isLit = extras?.litIds?.has(node.id) ?? false;
    const isTarget = extras?.targetId === node.id;

    if (Math.abs(ny) > 0.2) {
      const lg = ctx.createLinearGradient(top.x, top.y, base.x, base.y);
      lg.addColorStop(0, isActive || isLit ? node.color : 'rgba(210, 232, 255, 0.55)');
      lg.addColorStop(0.52, 'rgba(180, 214, 255, 0.08)');
      lg.addColorStop(1, isActive || isLit ? node.color : 'rgba(210, 232, 255, 0.45)');
      ctx.strokeStyle = lg;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(top.x, top.y);
      ctx.lineTo(base.x, base.y);
      ctx.stroke();

      ctx.fillStyle = node.color;
      ctx.globalAlpha = 0.72;
      ctx.fillRect(base.x - 0.65, base.y - 0.65, 1.3, 1.3);
      ctx.globalAlpha = 1;
    }

    const rDot = isActive ? 2.4 : isLit ? 2.1 : node.id === 'base' ? 2.1 : 1.65;
    ctx.fillStyle = node.color;
    ctx.beginPath();
    ctx.arc(top.x, top.y, rDot, 0, Math.PI * 2);
    ctx.fill();

    if (isLit && !isActive) {
      ctx.strokeStyle = node.color;
      ctx.globalAlpha = 0.68;
      ctx.beginPath();
      ctx.arc(top.x, top.y, 4.0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    if (isActive || isTarget) {
      const pulse = (isActive ? 5.0 : 4.3) + 1.3 * Math.sin(simTime * 3.2);
      ctx.strokeStyle = node.color;
      ctx.globalAlpha = isActive ? 0.9 : 0.65;
      ctx.lineWidth = 0.95;
      const arm = 2.3;
      ctx.beginPath();
      ctx.moveTo(top.x - pulse, top.y - pulse + arm);
      ctx.lineTo(top.x - pulse, top.y - pulse);
      ctx.lineTo(top.x - pulse + arm, top.y - pulse);
      ctx.moveTo(top.x + pulse - arm, top.y - pulse);
      ctx.lineTo(top.x + pulse, top.y - pulse);
      ctx.lineTo(top.x + pulse, top.y - pulse + arm);
      ctx.moveTo(top.x - pulse, top.y + pulse - arm);
      ctx.lineTo(top.x - pulse, top.y + pulse);
      ctx.lineTo(top.x - pulse + arm, top.y + pulse);
      ctx.moveTo(top.x + pulse - arm, top.y + pulse);
      ctx.lineTo(top.x + pulse, top.y + pulse);
      ctx.lineTo(top.x + pulse, top.y + pulse - arm);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  if (extras?.shipPos) {
    const sp = project(extras.shipPos.x, extras.shipPos.y, extras.shipPos.z);
    const sb = project(extras.shipPos.x, 0, extras.shipPos.z);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.beginPath();
    ctx.moveTo(sb.x, sb.y);
    ctx.lineTo(sp.x, sp.y);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(sp.x, sp.y - 3.6);
    ctx.lineTo(sp.x + 3.2, sp.y);
    ctx.lineTo(sp.x, sp.y + 3.6);
    ctx.lineTo(sp.x - 3.2, sp.y);
    ctx.closePath();
    ctx.fill();
  }
}

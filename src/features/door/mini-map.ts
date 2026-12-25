import { STAR_NODES, type StarNodeSpec } from '@shared/cosmos/nodes';
import type { MiniPoint } from '@shared/cosmos/starmap';
export interface MiniMapExtras {
  shipPos?: { x: number; y: number; z: number } | null;
  litIds?: ReadonlySet<string>;
  targetId?: string | null;
  trackPoints?: ReadonlyArray<{ x: number; y: number; z: number }>;
}

// 右上角独立斯隆长城深空视窗：在幽深黑底之上勾勒发光星云丝带、同心星盘与核心星系定位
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

  // 沉稳极慢旋转全景（避免头部朝向造成的晃动）
  const yaw = 0.24 + simTime * 0.024;
  const pitch = 0.28;
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const scale = Math.min(w * 0.0029, h * 0.0049);
  const cx = w * 0.5;
  const cyScreen = h * 0.62;

  const project = (x: number, y: number, z: number) => {
    const rx = x * cy - z * sy;
    const rz = x * sy + z * cy;
    const ry = y * cp - rz * sp;
    const tz = y * sp + rz * cp;
    const persp = 360 / Math.max(360 + tz, 120);
    return {
      x: cx + rx * scale * persp,
      y: cyScreen - ry * scale * persp,
    };
  };

  // 同心参考坐标环
  ctx.lineWidth = 1;
  for (const r of [42, 96, 150]) {
    ctx.strokeStyle = r === 150 ? 'rgba(130, 196, 255, 0.34)' : 'rgba(116, 178, 255, 0.18)';
    ctx.beginPath();
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      const p = project(Math.cos(a) * r, 0, Math.sin(a) * r);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
  }

  // 斯隆长城星云柔光主带（柔和多层电离丝带缩影）
  const prevComp = ctx.globalCompositeOperation;
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i <= 14; i++) {
    const u = i / 14;
    const t = u * 2 - 1;
    const sx = t * 154 + Math.sin(t * 2.3) * 20;
    const sySloan = 62 + Math.sin(t * 2.1 + 0.4) * 22 + Math.cos(t * 4.0) * 9;
    const sz = -104 - Math.cos(t * 1.45) * 32 + Math.sin(t * 2.8) * 12;
    const p = project(sx, sySloan, sz);
    const rad = Math.max(6, Math.min(w, h) * 0.11);
    const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rad);
    grad.addColorStop(0, i % 2 === 0 ? 'rgba(235, 118, 124, 0.13)' : 'rgba(110, 198, 255, 0.13)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalCompositeOperation = prevComp;

  // 斯隆长城主拱脊细线
  ctx.strokeStyle = 'rgba(218, 236, 255, 0.2)';
  ctx.beginPath();
  for (let i = 0; i <= 24; i++) {
    const u = i / 24;
    const t = u * 2 - 1;
    const sx = t * 154 + Math.sin(t * 2.3) * 20;
    const sySloan = 62 + Math.sin(t * 2.1 + 0.4) * 22 + Math.cos(t * 4.0) * 9;
    const sz = -104 - Math.cos(t * 1.45) * 32 + Math.sin(t * 2.8) * 12;
    const p = project(sx, sySloan, sz);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  ctx.stroke();

  // 星流细星点
  for (const pt of miniPoints) {
    const p = project(pt.x, pt.y, pt.z);
    ctx.fillStyle = pt.color;
    ctx.globalAlpha = 0.72;
    ctx.fillRect(p.x - 0.55, p.y - 0.55, 1.1, 1.1);
  }
  ctx.globalAlpha = 1;

  if (extras?.trackPoints && extras.trackPoints.length > 1) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 224, 172, 0.52)';
    ctx.lineWidth = 1.15;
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

  // 核心星系标点；身处某个黑洞星系核内时，用呼吸十字准星高亮该星系
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const [nx, ny, nz] = node.position;
    const top = project(nx, ny, nz);
    const base = project(nx, 0, nz);
    const isActive = activeGalaxyId === node.id;
    const isLit = extras?.litIds?.has(node.id) ?? false;
    const isTarget = extras?.targetId === node.id;

    if (Math.abs(ny) > 0.2) {
      ctx.strokeStyle = isActive || isLit ? node.color : 'rgba(210, 232, 255, 0.4)';
      ctx.beginPath();
      ctx.moveTo(base.x, base.y);
      ctx.lineTo(top.x, top.y);
      ctx.stroke();
    }

    const rDot = isActive ? 2.6 : isLit ? 2.4 : 1.9;
    ctx.fillStyle = node.color;
    ctx.beginPath();
    ctx.arc(top.x, top.y, rDot, 0, Math.PI * 2);
    ctx.fill();

    if (isLit && !isActive) {
      ctx.strokeStyle = node.color;
      ctx.globalAlpha = 0.72;
      ctx.beginPath();
      ctx.arc(top.x, top.y, 4.4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    if (isActive || isTarget) {
      const pulseR = (isActive ? 5.5 : 4.8) + 1.8 * Math.sin(simTime * 3.4);
      ctx.strokeStyle = node.color;
      ctx.globalAlpha = isActive ? 0.88 : 0.65;
      ctx.beginPath();
      ctx.arc(top.x, top.y, pulseR, 0, Math.PI * 2);
      ctx.stroke();
      if (isActive) {
        ctx.beginPath();
        ctx.moveTo(top.x - pulseR - 3, top.y);
        ctx.lineTo(top.x - pulseR + 1, top.y);
        ctx.moveTo(top.x + pulseR - 1, top.y);
        ctx.lineTo(top.x + pulseR + 3, top.y);
        ctx.moveTo(top.x, top.y - pulseR - 3);
        ctx.lineTo(top.x, top.y - pulseR + 1);
        ctx.moveTo(top.x, top.y + pulseR - 1);
        ctx.lineTo(top.x, top.y + pulseR + 3);
        ctx.stroke();
      }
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

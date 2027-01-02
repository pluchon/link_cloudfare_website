// 果冻 2048 的软体物理（Position Based Dynamics，Müller 等 2005 / 2007）。
// - 每个果冻由一圈质点组成，每子步依次满足：抗压软拉边长、表面张力、精确面积守恒（内部液体压强）与旋转形状匹配。
// - 软核防穿模（CORE = 0.53）：既允许果冻在挤压下明显变形、钻缝贴合，又保证两个果冻中心绝不交错翻面。
// - 重量分级物理：小果冻轻盈高弹、撞墙整团清脆折返；大果冻沉重肉感、压扁幅度更大且回弹晃动更慢。
// - 三档蓄力耦合：按住拉拽时沿拉力方向产生面积守恒的流线拉伸（高档带紧绷微颤）；高档发射带有破障冲劲，促成合成时释放 Q 弹气浪震松周围小果冻。

import {
  type ChargeTier,
  canDewUpgrade,
  DEW_CONDENSE_TIME,
  DEW_VALUE,
  levelOf,
  MAX_BANK_BOUNCES,
  MAX_CHARGE_STRETCH,
  WELL_TOP,
} from './rules';

export type Zone = 'tray' | 'well';
export type BlobState = 'idle' | 'held' | 'falling' | 'merging';

export interface Blob {
  id: number;
  value: number;
  level: number;
  n: number;
  x: Float32Array;
  y: Float32Array;
  px: Float32Array;
  py: Float32Array;
  // 上一物理子步结束时的快照，供高刷/任意帧率渲染做平滑子步插值，彻底消除丢帧卡顿感
  prevX: Float32Array;
  prevY: Float32Array;
  qx: Float32Array;
  qy: Float32Array;
  r: number;
  targetR: number;
  invMass: number;
  cx: number;
  cy: number;
  angle: number;
  bound: number;
  zone: Zone;
  state: BlobState;
  age: number;
  entering: number;
  partner: Blob | null;
  mergeT: number;
  // 拉拽方向单位向量、伪足伸出长度与蓄力进度（0..1）
  sx: number;
  sy: number;
  reach: number;
  charge: number;
  tier: ChargeTier;
  tremor: number;
  // 高蓄力发射后的破障剩余时间，首次落定或超时后清零
  power: number;
  // 本发投射的有效撞墙反弹次数及悬赏激活态
  bounces: number;
  bankActive: boolean;
  wallCool: number;
  lastWall: number;
  // 越过井口进入井内后永久锁上井口顶盖，挤压时绝不越过井口弹回暂存区
  enteredWell: boolean;
  // 凝露果冻落井后未碰到可升级目标的等待时间
  dewWait: number;
  cool: number;
  near: Blob | null;
  hop: number;
  contact: number;
  rv: number;
  sq: number;
  sqv: number;
  qnx: number;
  qny: number;
  pvx: number;
  pvy: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  ph2: number;
  ph3: number;
  sp2: number;
  sp3: number;
  wobble: number;
}

export interface Bounds {
  trayL: number;
  trayR: number;
  trayTop: number;
  trayBottom: number;
  wellL: number;
  wellR: number;
  wellTop?: number;
  wellBottom: number;
}

export interface Grab {
  blob: Blob;
  ax: number;
  ay: number;
  tx: number;
  ty: number;
  charge: number;
  tier: ChargeTier;
}

export interface AimPrediction {
  landed: boolean;
  bounces: number;
  target: Blob | null;
  bouncePoints: number[];
}

const GRAVITY = 1500;
const DAMP = 0.996;
const CONTACT_STEPS = 3;
const SLOW_SPEED = 120;
const FAST_SPEED = 400;
const SLOW_DAMP = 0.75;
const ITERATIONS = 4;
const EDGE_STIFF = 0.6;
const EDGE_STRETCH = 0.04;
const TRAY_SHAPE_STIFF = 0.028;
const WELL_SHAPE_STIFF = 0.019;
const FLOOR_FRICTION = 0.5;
const LOW_TIER_FLOOR_DAMP = 0.32;
const CEIL_BOUNCE = 0.38;
const BOUNCE_MIN = 1.5;
const WALL_HIT_SPEED = 135;
const WALL_COOL_TIME = 0.07;
const TRAY_BOUNCE = 0.6;
const MERGE_TIME = 0.1;
const ESCAPE = 2.5;
const SKIN = 0.5;
const TENSION = 0.12;
// 软核比例降到 0.53：保留近一半半径的可挤压肉感，同时严防中心交错穿模
const CORE = 0.53;
const CORE_STEP = 1.6;
const STACK = 0.05;
const STACK_MAX = 2.8;
const CREEP = 0.65;
const CREEP_MAX = 46;
const TRAY_FRICTION = 0.9;
const PULL = 320;
const HOLD_MOVE = 12;
const HOP_TIME = 1.4;
const HOP_SETTLE = 70;
const POD_WIDTH = 0.34;
const POD_MAX = 0.88;
const POD_GAP = 7;
const POD_EASE = 68;
const POD_FOLLOW = 0.1;
const HOLD_SHAPE = 0.13;
const HOLD_DAMP = 0.85;
const MERGE_COOL = 0.22;
const SQ_HIT = 95;
const SQ_FAST = 155;
const SQ_KICK = 0.0135;
const SQ_K = 480;
const SQ_C = 3.9;
const SQ_POP = 2.6;
const NEAR_GAP = 4.5;
const POP_K = 860;
const POP_C = 10.5;
const POP = 0.17;
const SAG_BASE = 0.075;
const SAG_PER_LEVEL = 0.009;
const WOBBLE_TRAY = 0.13;
const WOBBLE_WELL = 0.065;
const TRAY_SPIN = 0.5;
const HIGH_POWER_TIME = 0.55;
const BANK_SETTLE_AGE = 0.55;
const MOVING_SPEED = 260;
const ENTER_TIMEOUT = 1.6;

// 阶梯加速半径曲线：托盘内 2..64（半径 18..49）灵巧不卡框；井内 128..2048（半径 57.5..98.8）体量陡增，真正能撑满井口
export function radiusOf(level: number): number {
  if (level <= 0) return 21.5;
  const extra = Math.max(0, level - 2);
  return Math.min(18 + 5.0 * (level - 1) + 0.38 * extra * extra, 108);
}

// 按数字等级（重量）分级墙壁恢复系数：小果冻轻盈乒乓高弹，大果冻沉重闷弹
export function wallRestitution(level: number): number {
  if (level <= 1) return 0.74;
  return Math.max(0.14, 0.74 - 0.062 * (level - 1));
}

let nextId = 1;

export function makeBlob(value: number, cx: number, cy: number, zone: Zone, startR?: number): Blob {
  const level = levelOf(value);
  const targetR = radiusOf(level);
  const r = startR ?? targetR;
  const n = 16 + 2 * Math.min(Math.max(1, level), 8);
  const massRatio = level <= 0 ? 0.92 : targetR / 18;
  const blob: Blob = {
    id: nextId++,
    value,
    level,
    n,
    x: new Float32Array(n),
    y: new Float32Array(n),
    px: new Float32Array(n),
    py: new Float32Array(n),
    prevX: new Float32Array(n),
    prevY: new Float32Array(n),
    qx: new Float32Array(n),
    qy: new Float32Array(n),
    r,
    targetR,
    invMass: 1 / (massRatio * massRatio),
    cx,
    cy,
    angle: 0,
    bound: r,
    zone,
    state: 'idle',
    age: 0,
    entering: 0,
    partner: null,
    mergeT: 0,
    sx: 0,
    sy: 1,
    reach: 0,
    charge: 0,
    tier: 'low',
    tremor: 0,
    power: 0,
    bounces: 0,
    bankActive: false,
    wallCool: 0,
    lastWall: 0,
    enteredWell: zone === 'well',
    dewWait: 0,
    cool: 0,
    near: null,
    hop: 0,
    contact: 0,
    rv: 0,
    sq: 0,
    sqv: 0,
    qnx: 0,
    qny: 1,
    pvx: 0,
    pvy: 0,
    minX: cx,
    maxX: cx,
    minY: cy,
    maxY: cy,
    ph2: Math.random() * Math.PI * 2,
    ph3: Math.random() * Math.PI * 2,
    sp2: (0.5 + Math.random() * 0.6) * (Math.random() < 0.5 ? -1 : 1),
    sp3: (0.7 + Math.random() * 0.8) * (Math.random() < 0.5 ? -1 : 1),
    wobble: zone === 'tray' ? WOBBLE_TRAY : WOBBLE_WELL,
  };
  restShape(blob);
  for (let i = 0; i < n; i++) {
    blob.x[i] = blob.px[i] = blob.prevX[i] = cx + blob.qx[i];
    blob.y[i] = blob.py[i] = blob.prevY[i] = cy + blob.qy[i];
  }
  updateFrame(blob);
  return blob;
}

function restShape(b: Blob) {
  const a2 = b.wobble;
  const a3 = b.wobble * 0.6;
  const k = b.r / Math.sqrt(1 + (a2 * a2 + a3 * a3) / 2);
  for (let i = 0; i < b.n; i++) {
    const t = (i / b.n) * Math.PI * 2;
    const rr = k * (1 + a2 * Math.sin(2 * t + b.ph2) + a3 * Math.sin(3 * t + b.ph3));
    b.qx[i] = Math.cos(t) * rr;
    b.qy[i] = Math.sin(t) * rr;
  }
}

export function translate(b: Blob, dx: number, dy: number) {
  for (let i = 0; i < b.n; i++) {
    b.x[i] += dx;
    b.y[i] += dy;
    b.px[i] += dx;
    b.py[i] += dy;
    b.prevX[i] += dx;
    b.prevY[i] += dy;
  }
  b.cx += dx;
  b.cy += dy;
  b.minX += dx;
  b.maxX += dx;
  b.minY += dy;
  b.maxY += dy;
}

function shift(b: Blob, dx: number, dy: number) {
  for (let i = 0; i < b.n; i++) {
    b.x[i] += dx;
    b.y[i] += dy;
  }
  b.cx += dx;
  b.cy += dy;
  b.minX += dx;
  b.maxX += dx;
  b.minY += dy;
  b.maxY += dy;
}

function coreOf(b: Blob): number {
  return b.r * CORE;
}

export function hopInTray(b: Blob, vx: number, vy: number, dt: number) {
  const pullCharge = b.charge;
  b.state = 'idle';
  b.charge = 0;
  b.hop = HOP_TIME;
  kickReleaseWobble(b, vx, vy, pullCharge);
  setVelocity(b, vx, vy, dt);
}

function kickReleaseWobble(b: Blob, vx: number, vy: number, charge: number) {
  const speed = Math.hypot(vx, vy);
  if (speed < 1e-3) return;
  b.qnx = vx / speed;
  b.qny = vy / speed;
  // 松手瞬间把蓄力拉长的形变转入欠阻尼回弹弹簧，飞出途中就带着 Q 弹颤动
  b.sq = -(0.14 + 0.16 * charge);
  b.sqv = 2.6 + 2.8 * charge;
}

export function launchIntoWell(
  b: Blob,
  vx: number,
  vy: number,
  tier: ChargeTier,
  dt: number,
): void {
  const pullCharge = b.charge;
  const wellTop = WELL_TOP;
  b.zone = 'well';
  b.state = 'falling';
  b.age = 0;
  b.charge = 0;
  b.reach = 0;
  b.tier = tier;
  b.power = tier === 'high' ? HIGH_POWER_TIME : 0;
  b.bounces = 0;
  b.bankActive = true;
  b.wallCool = 0;
  b.lastWall = 0;
  b.enteredWell = b.minY >= wellTop;
  b.dewWait = 0;
  kickReleaseWobble(b, vx, vy, pullCharge);
  setVelocity(b, vx, vy, dt);
}

function wouldPairMerge(aValue: number, bValue: number, intoWell: boolean): boolean {
  if (aValue === DEW_VALUE) return intoWell && canDewUpgrade(bValue);
  if (bValue === DEW_VALUE) return intoWell && canDewUpgrade(aValue);
  return aValue === bValue;
}

// 预测飞行轨迹与落点：支持 0 / 1 / 2 次墙壁折返；将每段抛物线端点平滑贴合到真实墙面线（wellL / wellR），落点回到真实质心
export function predictLanding(
  world: World,
  b: Blob,
  vx: number,
  vy: number,
  intoWell: boolean,
  maxBounces: number,
  dt: number,
  path: number[],
): AimPrediction {
  const bounds = world.bounds;
  const r = b.targetR;
  const rWall = intoWell ? r * 0.72 : r;
  const zone: Zone = intoWell ? 'well' : 'tray';
  const left = intoWell ? bounds.wellL : bounds.trayL;
  const right = intoWell ? bounds.wellR : bounds.trayR;
  const wellTop = bounds.wellTop ?? WELL_TOP;
  const floor = intoWell ? bounds.wellBottom : bounds.trayBottom;
  const wallRest = intoWell ? wallRestitution(b.level) : TRAY_BOUNCE;
  let entered = intoWell && b.minY >= wellTop;
  let x = b.cx;
  let y = b.cy;
  let ux = vx * dt;
  let uy = vy * dt;
  let bounces = 0;
  const g = GRAVITY * dt * dt;
  path.length = 0;
  const bouncePoints: number[] = [];
  // 记录每段折线的起止下标与起止横向贴墙偏移，让折返点严丝合缝贴在井壁上，同时起点与最终落点保持精确质心
  const segStarts: number[] = [0];
  const segStartOffsets: number[] = [0];
  const segEndOffsets: number[] = [];
  let curStartOffset = 0;

  function finalizePath(endOffset: number) {
    segEndOffsets.push(endOffset);
    const totalPairs = path.length / 2;
    for (let s = 0; s < segStarts.length; s++) {
      const p0 = segStarts[s];
      const p1 = s + 1 < segStarts.length ? segStarts[s + 1] : totalPairs - 1;
      const d0 = segStartOffsets[s];
      const d1 = segEndOffsets[s] ?? 0;
      const span = Math.max(1, p1 - p0);
      for (let p = p0; p <= p1; p++) {
        // 折返共用点只偏移一次
        if (s > 0 && p === p0) continue;
        const t = (p - p0) / span;
        path[p * 2] += d0 + (d1 - d0) * t;
      }
    }
  }

  path.push(x, y);

  for (let k = 1; k <= 420; k++) {
    ux *= DAMP;
    uy = uy * DAMP + g;
    x += ux;
    y += uy;
    if (intoWell && !entered && y - r >= wellTop) entered = true;
    const top = intoWell ? (entered ? wellTop : 0) : bounds.trayTop;

    if (y - r < top && uy < 0) {
      path.push(x, top + r);
      finalizePath(0);
      return { landed: false, bounces, target: null, bouncePoints };
    }
    if (x - rWall < left && ux < 0) {
      x = left + rWall;
      path.push(x, y);
      const wallOffset = left + 1.2 - x;
      if (!intoWell || bounces >= maxBounces) {
        finalizePath(wallOffset);
        return { landed: false, bounces, target: null, bouncePoints };
      }
      ux = -ux * wallRest;
      bounces++;
      bouncePoints.push(left + 1.2, y);
      segEndOffsets.push(wallOffset);
      segStarts.push(path.length / 2 - 1);
      curStartOffset = wallOffset;
      segStartOffsets.push(curStartOffset);
      continue;
    }
    if (x + rWall > right && ux > 0) {
      x = right - rWall;
      path.push(x, y);
      const wallOffset = right - 1.2 - x;
      if (!intoWell || bounces >= maxBounces) {
        finalizePath(wallOffset);
        return { landed: false, bounces, target: null, bouncePoints };
      }
      ux = -ux * wallRest;
      bounces++;
      bouncePoints.push(right - 1.2, y);
      segEndOffsets.push(wallOffset);
      segStarts.push(path.length / 2 - 1);
      curStartOffset = wallOffset;
      segStartOffsets.push(curStartOffset);
      continue;
    }

    if (k % 3 === 0) path.push(x, y);

    if (y + r >= floor) {
      path.push(x, floor - r);
      finalizePath(0);
      return { landed: true, bounces, target: null, bouncePoints };
    }
    for (const o of world.blobs) {
      if (o === b || o.zone !== zone) continue;
      if (x + r < o.minX || x - r > o.maxX || y + r < o.minY || y - r > o.maxY) continue;
      const reach = r + o.bound * 0.85;
      if (bounces === 0 && Math.hypot(b.cx - o.cx, b.cy - o.cy) < reach) continue;
      if (Math.hypot(x - o.cx, y - o.cy) < reach) {
        path.push(x, y);
        finalizePath(0);
        const target = wouldPairMerge(b.value, o.value, intoWell) ? o : null;
        return { landed: true, bounces, target, bouncePoints };
      }
    }
  }
  finalizePath(0);
  return { landed: false, bounces, target: null, bouncePoints };
}

export function setVelocity(b: Blob, vx: number, vy: number, dt: number) {
  for (let i = 0; i < b.n; i++) {
    b.px[i] = b.x[i] - vx * dt;
    b.py[i] = b.y[i] - vy * dt;
  }
  b.pvx = vx;
  b.pvy = vy;
}

function squash(b: Blob, dt: number) {
  const [vx, vy] = velocity(b, dt);
  const dx = b.pvx - vx;
  const dy = b.pvy - vy;
  const hit = Math.hypot(dx, dy);
  b.pvx = vx;
  b.pvy = vy;
  const before = Math.hypot(dx + vx, dy + vy);
  if (hit > SQ_HIT && before > SQ_FAST && b.state !== 'held') {
    const w = Math.min(1, hit / 600);
    const nx = b.qnx * (1 - w) + (dx / hit) * w;
    const ny = b.qny * (1 - w) + (dy / hit) * w;
    const nl = Math.hypot(nx, ny) || 1;
    b.qnx = nx / nl;
    b.qny = ny / nl;
    b.sqv += Math.min(hit, 1500) * SQ_KICK;
  }
  if (b.sq !== 0 || b.sqv !== 0) {
    // 大果冻固有频率更低、最大压扁幅度略大，晃动更有沉甸甸的布丁肉感
    const freq = 1 / Math.sqrt(1 + 0.22 * Math.max(0, b.level - 1));
    const k = SQ_K * freq * freq;
    const c = SQ_C * freq;
    const maxSq = 0.29 + 0.009 * Math.min(b.level, 10);
    b.sqv += (-k * b.sq - c * b.sqv) * dt;
    b.sq = Math.max(-maxSq, Math.min(maxSq, b.sq + b.sqv * dt));
    if (Math.abs(b.sq) < 1e-3 && Math.abs(b.sqv) < 0.02) {
      b.sq = 0;
      b.sqv = 0;
    }
  }
}

export function velocity(b: Blob, dt: number): [number, number] {
  let vx = 0;
  let vy = 0;
  for (let i = 0; i < b.n; i++) {
    vx += b.x[i] - b.px[i];
    vy += b.y[i] - b.py[i];
  }
  return [vx / b.n / dt, vy / b.n / dt];
}

export function topOf(b: Blob): number {
  let top = Infinity;
  for (let i = 0; i < b.n; i++) top = Math.min(top, b.y[i]);
  return top;
}

export function updateFrame(b: Blob) {
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < b.n; i++) {
    cx += b.x[i];
    cy += b.y[i];
  }
  cx /= b.n;
  cy /= b.n;
  let bound = 0;
  let sin = 0;
  let cos = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < b.n; i++) {
    const x = b.x[i];
    const y = b.y[i];
    const rx = x - cx;
    const ry = y - cy;
    bound = Math.max(bound, rx * rx + ry * ry);
    cos += b.qx[i] * rx + b.qy[i] * ry;
    sin += b.qx[i] * ry - b.qy[i] * rx;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  b.cx = cx;
  b.cy = cy;
  b.bound = Math.sqrt(bound);
  b.angle = Math.atan2(sin, cos);
  b.minX = minX;
  b.maxX = maxX;
  b.minY = minY;
  b.maxY = maxY;
}

export function containsPoint(b: Blob, x: number, y: number): boolean {
  if (x < b.minX || x > b.maxX || y < b.minY || y > b.maxY) return false;
  return inside(b, x, y);
}

function inside(b: Blob, x: number, y: number): boolean {
  let hit = false;
  for (let i = 0, j = b.n - 1; i < b.n; j = i++) {
    const yi = b.y[i];
    const yj = b.y[j];
    if (yi > y !== yj > y && x < ((b.x[j] - b.x[i]) * (y - yi)) / (yj - yi) + b.x[i]) hit = !hit;
  }
  return hit;
}

const nx = new Float32Array(32);
const ny = new Float32Array(32);
const pod = new Float32Array(32);

function solveShape(b: Blob, reducedMotion: boolean) {
  const n = b.n;

  const edge = 2 * b.r * Math.sin(Math.PI / n);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const dx = b.x[j] - b.x[i];
    const dy = b.y[j] - b.y[i];
    const d = Math.sqrt(dx * dx + dy * dy) || 1e-6;
    const k = ((d - edge) / d) * 0.5 * (d < edge ? EDGE_STIFF : EDGE_STRETCH);
    b.x[i] += dx * k;
    b.y[i] += dy * k;
    b.x[j] -= dx * k;
    b.y[j] -= dy * k;
  }

  for (let i = 0; i < n; i++) {
    const p = (i + n - 1) % n;
    const q = (i + 1) % n;
    nx[i] = ((b.x[p] + b.x[q]) / 2 - b.x[i]) * TENSION;
    ny[i] = ((b.y[p] + b.y[q]) / 2 - b.y[i]) * TENSION;
  }
  for (let i = 0; i < n; i++) {
    b.x[i] += nx[i];
    b.y[i] += ny[i];
  }

  const area0 = Math.PI * b.r * b.r;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    area += b.x[i] * b.y[j] - b.x[j] * b.y[i];
  }
  area *= 0.5;
  let norm = 0;
  for (let i = 0; i < n; i++) {
    nx[i] = 0.5 * (b.y[(i + 1) % n] - b.y[(i + n - 1) % n]);
    ny[i] = 0.5 * (b.x[(i + n - 1) % n] - b.x[(i + 1) % n]);
    norm += nx[i] * nx[i] + ny[i] * ny[i];
  }
  if (norm > 1e-9) {
    const lambda = (area0 - area) / norm;
    for (let i = 0; i < n; i++) {
      b.x[i] += lambda * nx[i];
      b.y[i] += lambda * ny[i];
    }
  }

  updateFrame(b);
  const c = Math.cos(b.angle);
  const s = Math.sin(b.angle);
  // 只有真正接触井底/堆叠或已落定时才按重力摊扁，空中自由下落保持流线与回弹颤动
  const resting = b.state !== 'held' && b.hop <= 0 && (b.contact > 0 || b.age > 0.08);
  const sag = resting ? SAG_BASE + SAG_PER_LEVEL * b.level : 0;
  const reach = b.reach;
  const ux = b.sx;
  const uy = b.sy;
  const baseStiff = b.zone === 'tray' ? TRAY_SHAPE_STIFF : WELL_SHAPE_STIFF;
  // 蓄力形变：沿拉力方向流线拉长、法向收窄（上限 MAX_CHARGE_STRETCH），满蓄时叠一层细微绷紧微颤
  const shiver =
    b.state === 'held' && b.tier === 'high' && !reducedMotion ? Math.sin(b.tremor) * 0.022 : 0;
  const chargeStretch = b.state === 'held' ? MAX_CHARGE_STRETCH * b.charge + shiver : 0;

  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i++) {
    let gx = c * b.qx[i] - s * b.qy[i];
    let gy = s * b.qx[i] + c * b.qy[i];
    if (sag) {
      gx *= 1 + sag;
      gy /= 1 + sag;
    }
    if (chargeStretch !== 0) {
      const along = gx * ux + gy * uy;
      const px = gx - ux * along;
      const py = gy - uy * along;
      const stretchK = 1 + chargeStretch;
      gx = ux * along * stretchK + px / stretchK;
      gy = uy * along * stretchK + py / stretchK;
    }
    if (b.sq !== 0) {
      const along = gx * b.qnx + gy * b.qny;
      const px = gx - b.qnx * along;
      const py = gy - b.qny * along;
      gx = b.qnx * along * (1 - b.sq) + px * (1 + b.sq);
      gy = b.qny * along * (1 - b.sq) + py * (1 + b.sq);
    }
    pod[i] = 0;
    if (reach > 0.01) {
      const gl = Math.hypot(gx, gy) || 1;
      const along = (gx * ux + gy * uy) / gl;
      const t = (along - (1 - POD_WIDTH)) / POD_WIDTH;
      if (t > 0) {
        const sm = t * t * (3 - 2 * t);
        pod[i] = sm;
        const push = reach * sm * sm;
        gx += ux * push;
        gy += uy * push;
      }
    }
    nx[i] = gx;
    ny[i] = gy;
    mx += gx;
    my += gy;
  }
  mx /= n;
  my /= n;
  const heldStiff = b.state === 'held' ? Math.max(baseStiff, 0.055) : baseStiff;
  for (let i = 0; i < n; i++) {
    const stiff = heldStiff + (HOLD_SHAPE - heldStiff) * pod[i];
    b.x[i] += (b.cx + nx[i] - mx - b.x[i]) * stiff;
    b.y[i] += (b.cy + ny[i] - my - b.y[i]) * stiff;
  }
}

function bounceMin(b: Blob, arr: Float32Array, i: number, wall: number, bounce: number) {
  const v = arr[i] - (arr === b.x ? b.px[i] : b.py[i]);
  arr[i] = wall;
  const prev = arr === b.x ? b.px : b.py;
  // 只有朝墙内撞过去（v < -BOUNCE_MIN）才反向反弹；已经在往外离开的点保留离墙速度，避免二次翻转吸在墙上
  prev[i] = v < -BOUNCE_MIN ? wall + v * bounce : v > 0 ? wall - v : wall;
  b.contact = CONTACT_STEPS;
}

function bounceMax(b: Blob, arr: Float32Array, i: number, wall: number, bounce: number) {
  const v = arr[i] - (arr === b.x ? b.px[i] : b.py[i]);
  arr[i] = wall;
  const prev = arr === b.x ? b.px : b.py;
  prev[i] = v > BOUNCE_MIN ? wall + v * bounce : v < 0 ? wall - v : wall;
  b.contact = CONTACT_STEPS;
}

// 井内果冻高速撞墙：按果冻重量等级执行整团质心折返反弹并触发压扁，避免只有边缘两三个点反弹导致动能被内耗吃光
function resolveWellWallRebound(world: World, b: Blob, dt: number) {
  if (b.zone !== 'well' || b.state === 'merging') return;
  updateFrame(b);
  const { wellL, wellR } = world.bounds;
  const [vx] = velocity(b, dt);
  let hitSide = 0;
  if (b.minX <= wellL + 0.5 && vx < -WALL_HIT_SPEED) hitSide = -1;
  else if (b.maxX >= wellR - 0.5 && vx > WALL_HIT_SPEED) hitSide = 1;
  if (hitSide === 0) return;

  const rest = wallRestitution(b.level);
  const pen = hitSide < 0 ? wellL - b.minX : wellR - b.maxX;
  if (pen !== 0) translate(b, pen, 0);

  const targetVx = -vx * rest;
  const dvx = (targetVx - vx) * dt;
  for (let i = 0; i < b.n; i++) {
    b.px[i] -= dvx;
  }
  b.pvx = targetVx;
  b.qnx = hitSide;
  b.qny = 0;
  b.sqv += Math.min(Math.abs(vx), 1200) * 0.011;
  b.contact = CONTACT_STEPS;

  if (b.bankActive && (b.wallCool <= 0 || b.lastWall !== hitSide)) {
    b.wallCool = WALL_COOL_TIME;
    b.lastWall = hitSide;
    if (b.bounces < MAX_BANK_BOUNCES) {
      b.bounces++;
      world.onWallBounce?.(b, hitSide, Math.abs(vx));
    }
  }
}

function solveBounds(b: Blob, bounds: Bounds) {
  if (b.zone === 'tray') {
    const held = b.state === 'held';
    const left = b.entering < 0 ? -1e4 : bounds.trayL;
    const right = b.entering > 0 ? 1e4 : bounds.trayR;
    const bounce = held ? 0 : TRAY_BOUNCE;
    for (let i = 0; i < b.n; i++) {
      if (b.x[i] < left) bounceMin(b, b.x, i, left, bounce);
      else if (b.x[i] > right) bounceMax(b, b.x, i, right, bounce);
      if (b.y[i] < bounds.trayTop) bounceMin(b, b.y, i, bounds.trayTop, bounce);
      else if (b.y[i] > bounds.trayBottom) {
        bounceMax(b, b.y, i, bounds.trayBottom, 0);
        b.px[i] = b.x[i] - (b.x[i] - b.px[i]) * TRAY_FRICTION;
      }
    }
    return;
  }
  const rest = wallRestitution(b.level);
  const wellTop = bounds.wellTop ?? WELL_TOP;
  const ceiling = b.enteredWell ? wellTop : 0;
  const floorFriction = b.bankActive && b.tier === 'low' ? LOW_TIER_FLOOR_DAMP : FLOOR_FRICTION;
  solveCoreBounds(b, bounds.wellL, bounds.wellR, ceiling, bounds.wellBottom);
  for (let i = 0; i < b.n; i++) {
    if (b.y[i] > bounds.wellBottom) {
      bounceMax(b, b.y, i, bounds.wellBottom, 0);
      b.px[i] = b.x[i] - (b.x[i] - b.px[i]) * floorFriction;
    } else if (b.y[i] < ceiling) {
      bounceMin(b, b.y, i, ceiling, b.enteredWell ? 0.2 : CEIL_BOUNCE);
    }
    if (b.x[i] < bounds.wellL) bounceMin(b, b.x, i, bounds.wellL, rest);
    else if (b.x[i] > bounds.wellR) bounceMax(b, b.x, i, bounds.wellR, rest);
  }
}

function solveCoreBounds(b: Blob, left: number, right: number, ceiling: number, floor: number) {
  const c = coreOf(b);
  if (b.cy + c > floor) shift(b, 0, Math.max(-CORE_STEP, floor - c - b.cy));
  else if (b.enteredWell && b.cy - c < ceiling)
    shift(b, 0, Math.min(CORE_STEP, ceiling + c - b.cy));
  if (b.cx - c < left) shift(b, Math.min(CORE_STEP, left + c - b.cx), 0);
  else if (b.cx + c > right) shift(b, Math.max(-CORE_STEP, right - c - b.cx), 0);
}

function shareOf(a: Blob, b: Blob): number {
  const aHeld = a.state === 'held';
  if (aHeld !== (b.state === 'held')) {
    const held = aHeld ? a : b;
    const other = aHeld ? b : a;
    if (other.cy >= held.cy - held.r * 0.5) return aHeld ? 1 : 0;
  }
  const e =
    a.zone === 'well' ? Math.max(-STACK_MAX, Math.min(STACK_MAX, (a.cy - b.cy) * STACK)) : 0;
  // 高蓄力破障期：临时压低自身退让权重（相当于约 2.2 倍冲撞推力），更容易犁开表层挡路果冻
  const powerA = a.power > 0 ? 0.45 : 1;
  const powerB = b.power > 0 ? 0.45 : 1;
  const wa = a.invMass * powerA * Math.exp(-e);
  const wb = b.invMass * powerB;
  return wa / (wa + wb);
}

function solveCore(a: Blob, b: Blob): boolean {
  if (a.zone === 'tray') return false;
  const min = coreOf(a) + coreOf(b);
  let ux = b.cx - a.cx;
  let uy = b.cy - a.cy;
  const d2 = ux * ux + uy * uy;
  if (d2 >= min * min) return false;
  const d = Math.sqrt(d2);
  if (d < 1e-3) {
    ux = 0;
    uy = 1;
  } else {
    ux /= d;
    uy /= d;
  }
  const push = Math.min(min - d, CORE_STEP);
  const s = shareOf(a, b);
  shift(a, -ux * push * s, -uy * push * s);
  shift(b, ux * push * (1 - s), uy * push * (1 - s));
  a.contact = b.contact = CONTACT_STEPS;
  return true;
}

function pushOut(a: Blob, b: Blob): boolean {
  let touched = false;
  const share = shareOf(a, b);
  const fx = a.cx - b.cx;
  const fy = a.cy - b.cy;
  for (let i = 0; i < a.n; i++) {
    const x = a.x[i];
    const y = a.y[i];
    if (x < b.minX || x > b.maxX || y < b.minY || y > b.maxY) continue;
    if (!inside(b, x, y)) continue;
    touched = true;
    a.contact = b.contact = CONTACT_STEPS;
    let best = Infinity;
    let bj = 0;
    let bt = 0;
    let qx = 0;
    let qy = 0;
    let anyBest = Infinity;
    let anyJ = 0;
    let anyT = 0;
    let anyX = 0;
    let anyY = 0;
    for (let j = 0; j < b.n; j++) {
      const k = (j + 1) % b.n;
      const ex = b.x[k] - b.x[j];
      const ey = b.y[k] - b.y[j];
      const len2 = ex * ex + ey * ey || 1e-9;
      const t = Math.max(0, Math.min(1, ((x - b.x[j]) * ex + (y - b.y[j]) * ey) / len2));
      const cx = b.x[j] + ex * t;
      const cy = b.y[j] + ey * t;
      const d2 = (x - cx) * (x - cx) + (y - cy) * (y - cy);
      if (d2 < anyBest) {
        anyBest = d2;
        anyJ = j;
        anyT = t;
        anyX = cx;
        anyY = cy;
      }
      if (d2 < best && (cx - b.cx) * fx + (cy - b.cy) * fy > 0) {
        best = d2;
        bj = j;
        bt = t;
        qx = cx;
        qy = cy;
      }
    }
    if (best === Infinity) {
      best = anyBest;
      bj = anyJ;
      bt = anyT;
      qx = anyX;
      qy = anyY;
    }
    const dist = Math.sqrt(best) || 1e-6;
    const mx = ((qx - x) / dist) * (dist + SKIN);
    const my = ((qy - y) / dist) * (dist + SKIN);
    a.x[i] += mx * share;
    a.y[i] += my * share;
    const k = (bj + 1) % b.n;
    const s = 1 / ((1 - bt) * (1 - bt) + bt * bt);
    const ex = mx * (1 - share);
    const ey = my * (1 - share);
    b.x[bj] -= ex * (1 - bt) * s;
    b.y[bj] -= ey * (1 - bt) * s;
    b.x[k] -= ex * bt * s;
    b.y[k] -= ey * bt * s;
  }
  return touched;
}

export interface MergeContext {
  bounces: number;
  highImpact: boolean;
  dewUsed: boolean;
}

export interface World {
  blobs: Blob[];
  bounds: Bounds;
  grab: Grab | null;
  reducedMotion: boolean;
  canMerge: (a: Blob, b: Blob) => boolean;
  onMerge: (blob: Blob, from: [Blob, Blob], meta: MergeContext) => void;
  onWallBounce?: (blob: Blob, side: number, speed: number) => void;
  onDewCondense?: (blob: Blob) => void;
}

export function createWorld(
  bounds: Bounds,
  hooks: Pick<World, 'canMerge' | 'onMerge'> &
    Partial<Pick<World, 'onWallBounce' | 'onDewCondense'>>,
): World {
  return { blobs: [], bounds, grab: null, reducedMotion: false, ...hooks };
}

function integrate(world: World, dt: number) {
  const g = world.grab;
  const bounds = world.bounds;
  const trayCx = (bounds.trayL + bounds.trayR) / 2;
  const dt2 = dt * dt;
  const slowStep = SLOW_SPEED * dt;
  const fastStep = FAST_SPEED * dt;

  for (const b of world.blobs) {
    const held = g?.blob === b;
    if (!g && b.zone === 'tray' && b.state === 'idle' && b.hop <= 0 && b.contact > 0) {
      const creep = Math.max(-CREEP_MAX, Math.min(CREEP_MAX, (trayCx - b.cx) * CREEP));
      translate(b, creep * dt, 0);
    }
    let ax = 0;
    let ay = held ? 0 : GRAVITY;
    const damp = held ? HOLD_DAMP : DAMP;

    const prevReach = b.reach;
    b.reach = 0;
    if (held && g) {
      b.charge = g.charge;
      b.tier = g.tier;
      b.tremor += dt * 44;
      const ox = Math.max(-HOLD_MOVE, Math.min(HOLD_MOVE, (g.tx - g.ax) * 0.15));
      ax += (g.ax + ox - b.cx) * PULL;
      ay += (g.ay - b.cy) * PULL;
      const dx = g.tx - b.cx;
      const dy = g.ty - b.cy;
      const dlen = Math.hypot(dx, dy);
      if (dlen > 1e-3) {
        const ux = dx / dlen;
        const uy = dy / dlen;
        const toX =
          ux > 1e-6
            ? (bounds.trayR - b.cx) / ux
            : ux < -1e-6
              ? (bounds.trayL - b.cx) / ux
              : Infinity;
        const toY =
          uy > 1e-6
            ? (bounds.trayBottom - b.cy) / uy
            : uy < -1e-6
              ? (bounds.trayTop - b.cy) / uy
              : Infinity;
        const room = Math.max(0, Math.min(toX, toY) - b.r - POD_GAP);
        const podCap = b.r * (0.45 + POD_MAX * 0.55 * (0.35 + 0.65 * g.charge));
        const target = Math.min(podCap, room) * (1 - Math.exp(-dlen / POD_EASE));
        b.sx = ux;
        b.sy = uy;
        b.reach = prevReach + (target - prevReach) * POD_FOLLOW;
      }
    } else {
      b.charge = 0;
    }

    for (let i = 0; i < b.n; i++) {
      let vx = (b.x[i] - b.px[i]) * damp;
      let vy = (b.y[i] - b.py[i]) * damp;
      if (!held && b.contact > 0) {
        const v = Math.hypot(vx, vy);
        if (v < fastStep) {
          const t = Math.max(0, (v - slowStep) / (fastStep - slowStep));
          const k = SLOW_DAMP + (1 - SLOW_DAMP) * t * t * (3 - 2 * t);
          vx *= k;
          vy *= k;
        }
      }
      b.px[i] = b.x[i];
      b.py[i] = b.y[i];
      b.x[i] += vx + ax * dt2;
      b.y[i] += vy + ay * dt2;
    }
  }

  for (const b of world.blobs) {
    if (b.state !== 'merging' || !b.partner) continue;
    const p = b.partner;
    const mx = (p.cx - b.cx) * 0.18;
    const my = (p.cy - b.cy) * 0.18;
    for (let i = 0; i < b.n; i++) {
      b.x[i] += mx;
      b.y[i] += my;
    }
  }
}

function collide(world: World) {
  const list = world.blobs;
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j];
      if (a.zone !== b.zone || a.partner === b) continue;
      if (a.maxX < b.minX || b.maxX < a.minX || a.maxY < b.minY || b.maxY < a.minY) continue;
      const aIn = containsPoint(b, a.cx, a.cy);
      if (aIn || containsPoint(a, b.cx, b.cy)) {
        const inner = aIn ? a : b;
        const outer = aIn ? b : a;
        let ux = inner.cx - outer.cx;
        let uy = inner.cy - outer.cy;
        const d = Math.hypot(ux, uy);
        if (d < 1e-3) {
          ux = 0;
          uy = -1;
        } else {
          ux /= d;
          uy /= d;
        }
        translate(inner, ux * ESCAPE, uy * ESCAPE);
        translate(outer, -ux * ESCAPE * 0.3, -uy * ESCAPE * 0.3);
      }
      const hitA = pushOut(a, b);
      const hitB = pushOut(b, a);
      const hitC = solveCore(a, b);
      if ((hitA || hitB || hitC) && mergeable(world, a, b)) {
        if (a.cool > 0 || b.cool > 0) {
          a.near = b;
          b.near = a;
        } else {
          startMerge(a, b);
        }
      }
    }
  }
}

function mergeable(world: World, a: Blob, b: Blob): boolean {
  if (a.state === 'merging' || b.state === 'merging' || a.entering !== 0 || b.entering !== 0) {
    return false;
  }
  // 凝露果冻只在井内生效，触碰 <= 256 的果冻即可融合将其升级
  if (a.value === DEW_VALUE || b.value === DEW_VALUE) {
    if (a.zone !== 'well') return false;
    const other = a.value === DEW_VALUE ? b : a;
    return canDewUpgrade(other.value);
  }
  return a.value === b.value && world.canMerge(a, b);
}

function startMerge(a: Blob, b: Blob) {
  a.state = b.state = 'merging';
  a.partner = b;
  b.partner = a;
  a.mergeT = b.mergeT = 0;
  a.near = b.near = null;
}

function resolveNear(world: World) {
  for (const a of world.blobs) {
    const b = a.near;
    if (!b || a.cool > 0 || b.cool > 0) continue;
    a.near = null;
    if (b.near === a) b.near = null;
    if (!world.blobs.includes(b) || a.zone !== b.zone || !mergeable(world, a, b)) continue;
    const gap = Math.max(b.minX - a.maxX, a.minX - b.maxX, b.minY - a.maxY, a.minY - b.maxY);
    if (gap < NEAR_GAP) startMerge(a, b);
  }
}

// 满蓄力促成合成或大果冻合成时释放柔和径向气浪，把周围压在缝隙里的小果冻轻轻震松
export function applyShockwave(world: World, center: Blob, strength: number, dt: number): void {
  const reach = center.targetR * 2.35 + 26;
  for (const o of world.blobs) {
    if (o === center || o.zone !== 'well' || o.state === 'merging') continue;
    const dx = o.cx - center.cx;
    const dy = o.cy - center.cy;
    const dist = Math.hypot(dx, dy);
    if (dist >= reach || dist < 1e-3) continue;
    const falloff = 1 - dist / reach;
    const light = Math.min(1.3, Math.sqrt(o.invMass));
    let nx = dx / dist;
    let ny = dy / dist - 0.32;
    const nl = Math.hypot(nx, ny) || 1;
    nx /= nl;
    ny /= nl;
    const impulse = (165 + 95 * strength) * falloff * light * dt;
    for (let i = 0; i < o.n; i++) {
      o.px[i] -= nx * impulse;
      o.py[i] -= ny * impulse;
    }
    o.sqv += 0.9 * falloff;
    o.age = Math.min(o.age, 0.35);
  }
}

function finishMerges(world: World, dt: number) {
  const done: Blob[] = [];
  for (const a of world.blobs) {
    if (a.state !== 'merging' || !a.partner || done.includes(a)) continue;
    a.mergeT += dt;
    const b = a.partner;
    const close = Math.hypot(a.cx - b.cx, a.cy - b.cy) < Math.max(a.r, b.r) * 0.6;
    if (a.mergeT < MERGE_TIME && !close) continue;
    done.push(a, b);
    const wa = a.r * a.r;
    const wb = b.r * b.r;
    const cx = (a.cx * wa + b.cx * wb) / (wa + wb);
    const cy = (a.cy * wa + b.cy * wb) / (wa + wb);
    const [vax, vay] = velocity(a, dt);
    const [vbx, vby] = velocity(b, dt);

    const dewUsed = a.value === DEW_VALUE || b.value === DEW_VALUE;
    const baseValue = dewUsed ? Math.max(a.value, b.value) : a.value;
    const nextValue = baseValue * 2;
    const bounces =
      a.zone === 'well' ? Math.max(a.bankActive ? a.bounces : 0, b.bankActive ? b.bounces : 0) : 0;
    const highImpact =
      a.zone === 'well' &&
      ((a.bankActive && a.tier === 'high') || (b.bankActive && b.tier === 'high'));

    const merged = makeBlob(nextValue, cx, cy, a.zone, Math.max(a.r, b.r));
    merged.rv = merged.targetR * POP * Math.sqrt(POP_K);
    merged.cool = MERGE_COOL;
    merged.sqv = SQ_POP;
    merged.bounces = bounces;
    merged.tier = highImpact ? 'high' : 'low';
    merged.bankActive = bounces > 0 || highImpact;
    setVelocity(merged, (vax + vbx) / 4, (vay + vby) / 4, dt);
    merged.state = a.zone === 'well' ? 'falling' : 'idle';
    merged.age = Math.max(a.age, b.age);

    world.blobs.push(merged);
    if (a.zone === 'well' && (highImpact || nextValue >= 128)) {
      applyShockwave(world, merged, highImpact ? 1 : 0.65, dt);
    }
    world.onMerge(merged, [a, b], { bounces, highImpact, dewUsed });
  }
  if (done.length) {
    if (world.grab && done.includes(world.grab.blob)) world.grab = null;
    world.blobs = world.blobs.filter((b) => !done.includes(b));
  }
}

export function condenseDewBlob(b: Blob, nextValue: number): void {
  const level = levelOf(nextValue);
  b.value = nextValue;
  b.level = level;
  b.targetR = radiusOf(level);
  const massRatio = b.targetR / 18;
  b.invMass = 1 / (massRatio * massRatio);
  b.rv = b.targetR * POP * 0.8 * Math.sqrt(POP_K);
  b.sqv = SQ_POP * 0.8;
  b.cool = MERGE_COOL * 0.5;
  b.dewWait = 0;
}

export function step(world: World, dt: number) {
  const wellTop = world.bounds.wellTop ?? WELL_TOP;
  for (const b of world.blobs) {
    b.prevX.set(b.x);
    b.prevY.set(b.y);
    if (b.zone === 'well' && !b.enteredWell && (b.minY >= wellTop || b.cy - b.r * 0.6 >= wellTop)) {
      b.enteredWell = true;
    }
    if (b.contact > 0) b.contact--;
    if (b.wallCool > 0) b.wallCool -= dt;
    if (b.power > 0) {
      b.power -= dt;
      if (b.power < 0) b.power = 0;
    }
    if (b.bankActive && b.zone === 'well' && b.age >= BANK_SETTLE_AGE) {
      b.bankActive = false;
      b.bounces = 0;
    }
    // 井里全是 >256 的大果冻时，落定的凝露果冻自动凝结为 16，绝不留在井里当死块
    if (b.value === DEW_VALUE && b.zone === 'well' && b.state !== 'merging') {
      if (b.contact > 0 && b.age > 0.25) {
        b.dewWait += dt;
        if (b.dewWait >= DEW_CONDENSE_TIME) {
          world.onDewCondense?.(b);
        }
      }
    }
    const goal = b.targetR;
    const growing = b.r !== goal || b.rv !== 0;
    if (growing) {
      b.rv += ((goal - b.r) * POP_K - b.rv * POP_C) * dt;
      b.r += b.rv * dt;
      if (Math.abs(goal - b.r) < 0.02 && Math.abs(b.rv) < 0.5) {
        b.r = goal;
        b.rv = 0;
      }
    }
    if (b.cool > 0) b.cool -= dt;
    if (b.hop > 0) {
      b.hop -= dt;
      const [vx, vy] = velocity(b, dt);
      if (b.hop < HOP_TIME - 0.1 && b.contact > 0 && vx * vx + vy * vy < HOP_SETTLE * HOP_SETTLE)
        b.hop = 0;
    }
    const wobble = b.zone === 'tray' ? WOBBLE_TRAY : WOBBLE_WELL;
    const settling = Math.abs(wobble - b.wobble) > 1e-4;
    if (settling) b.wobble += (wobble - b.wobble) * Math.min(1, dt * 2);
    if (b.zone === 'tray' && !world.reducedMotion) {
      b.ph2 += b.sp2 * TRAY_SPIN * dt;
      b.ph3 += b.sp3 * TRAY_SPIN * dt;
    }
    if ((b.zone === 'tray' && !world.reducedMotion) || settling || growing) restShape(b);
    if (b.entering) {
      const insideTray =
        b.entering < 0 ? b.cx - b.bound > world.bounds.trayL : b.cx + b.bound < world.bounds.trayR;
      if (insideTray) b.entering = 0;
    }
  }
  integrate(world, dt);
  resolveNear(world);
  for (let k = 0; k < ITERATIONS; k++) {
    for (const b of world.blobs) {
      solveShape(b, world.reducedMotion);
      if (k === 0) resolveWellWallRebound(world, b, dt);
      solveBounds(b, world.bounds);
    }
    collide(world);
    for (const b of world.blobs) {
      solveBounds(b, world.bounds);
      updateFrame(b);
    }
  }
  for (const b of world.blobs) {
    if (b.zone === 'well' && !b.enteredWell && (b.minY >= wellTop || b.cy - b.r * 0.6 >= wellTop)) {
      b.enteredWell = true;
    }
    squash(b, dt);
    if (b.zone === 'tray') {
      b.age += dt;
      if (b.entering && b.age > ENTER_TIMEOUT) b.entering = 0;
    } else {
      const [vx, vy] = velocity(b, dt);
      b.age = vx * vx + vy * vy > MOVING_SPEED * MOVING_SPEED ? 0 : b.age + dt;
    }
  }
  finishMerges(world, dt);
}

// 果冻 2048 的纯业务规则：尺寸常量、三档蓄力与重量射程耦合、入井方向判定、借壁反弹指数倍率与凝露果冻判定。
// 不依赖 DOM 或 Canvas，可独立单测验证。

export const WELL_H = 600;
export const MIN_W = 400;
// PC 宽屏收紧到紧凑井宽（560），避免旧版 1000 宽造成「游泳池」难以堆满
export const MAX_W = 560;

export const TRAY_TOP = 10;
export const TRAY_BOTTOM = 122;
export const WELL_TOP = 138;
export const WELL_BOTTOM = 590;
export const DANGER_Y = 196;

export const DANGER_SLACK = 6;
export const DANGER_GRACE = 0.9;
export const DANGER_LIMIT = 2.5;

// 托盘高 112，64 号果冻直径约 98 刚好不顶框
export const TRAY_CAP = 64;
// 凝露果冻（value = 0）：高难操作奖励的无状态特殊水滴，触碰 <= 256 的井内果冻直接将其升级 ×2；久置未命中则凝结为 16
export const DEW_VALUE = 0;
export const DEW_MAX_TARGET = 256;
export const DEW_CONDENSE_VALUE = 16;
export const DEW_CONDENSE_TIME = 1.8;

export const MIN_PULL = 14;
export const MAX_PULL = 116;
export const DROP_MARGIN = 8;
// 按住不放会温和补一点蓄力进度（照顾窄屏边缘手指拉不开），但有硬上限
export const HOLD_FULL_TIME = 0.42;
export const HOLD_CHARGE_BONUS = 0.18;
export const MAX_CHARGE_STRETCH = 0.26;

export const MAX_BANK_BOUNCES = 4;
const BANK_MULTIPLIERS = [1, 1.5, 2, 4, 8] as const;

export const LADDER = [2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192] as const;

export type ChargeTier = 'low' | 'mid' | 'high';

export interface LaunchPlan {
  ox: number;
  oy: number;
  len: number;
  pullRatio: number;
  charge: number;
  tier: ChargeTier;
  intoWell: boolean;
  vx: number;
  vy: number;
  maxPreviewBounces: 0 | 1 | 2;
  stretch: number;
}

export function levelOf(value: number): number {
  return value <= 0 ? 0 : Math.round(Math.log2(value));
}

// 温和重量系数：数字越大越沉，同等蓄力飞得更近但落地动量更重；凝露果冻最轻盈
export function massFactorOf(level: number): number {
  if (level <= 0) return 0.88;
  return 1 + 0.16 * (level - 1);
}

export function chargeTierOf(charge: number): ChargeTier {
  if (charge >= 0.74) return 'high';
  if (charge >= 0.36) return 'mid';
  return 'low';
}

export function computeCharge(pullLen: number, holdSeconds = 0): number {
  if (pullLen < MIN_PULL) return 0;
  const pullRatio = Math.min(1, (pullLen - MIN_PULL) / (MAX_PULL - MIN_PULL));
  const holdBonus = Math.min(1, Math.max(0, holdSeconds) / HOLD_FULL_TIME) * HOLD_CHARGE_BONUS;
  // 只有已经拉开一定幅度时，长按才辅助锁满高蓄力，避免刚点下轻拉就误入满蓄
  return Math.min(1, pullRatio + holdBonus * Math.min(1, pullRatio * 1.6));
}

// 区分「在托盘里横拉弹跳」与「发射入井」：既要越过托盘底沿，又要有明确向下的角度或深度，消除触屏横滑误丢入井
export function isDropIntoWell(cx: number, cy: number, tx: number, ty: number): boolean {
  if (ty < TRAY_BOTTOM + DROP_MARGIN) return false;
  const ox = tx - cx;
  const oy = ty - cy;
  return oy > Math.abs(ox) * 0.42 || ty >= TRAY_BOTTOM + 32;
}

export function computeLaunchPlan(
  cx: number,
  cy: number,
  level: number,
  tx: number,
  ty: number,
  holdSeconds = 0,
): LaunchPlan | null {
  let ox = tx - cx;
  let oy = ty - cy;
  const rawLen = Math.hypot(ox, oy);
  if (rawLen < MIN_PULL) return null;
  const len = Math.min(MAX_PULL, rawLen);
  if (rawLen > MAX_PULL) {
    ox *= MAX_PULL / rawLen;
    oy *= MAX_PULL / rawLen;
  }
  const pullRatio = Math.min(1, (len - MIN_PULL) / (MAX_PULL - MIN_PULL));
  const charge = computeCharge(len, holdSeconds);
  const tier = chargeTierOf(charge);
  const intoWell = isDropIntoWell(cx, cy, tx, ty);
  const mass = massFactorOf(level);

  let speedScale: number;
  let maxPreviewBounces: 0 | 1 | 2 = 0;
  if (!intoWell) {
    speedScale = (5.2 + 2.0 * charge) / Math.sqrt(mass);
  } else {
    const impulse = tier === 'high' ? 9.8 : tier === 'mid' ? 8.0 : 6.2;
    speedScale = impulse / mass;
    maxPreviewBounces = tier === 'high' ? 2 : tier === 'mid' ? 1 : 0;
  }

  return {
    ox,
    oy,
    len,
    pullRatio,
    charge,
    tier,
    intoWell,
    vx: ox * speedScale,
    vy: oy * speedScale,
    maxPreviewBounces,
    stretch: MAX_CHARGE_STRETCH * charge,
  };
}

// 借壁反弹指数倍率：仅在最终促成井内合成时兑现，空撞墙壁不刷分
export function bankMultiplier(bounces: number): number {
  const clamped = Math.min(MAX_BANK_BOUNCES, Math.max(0, Math.floor(bounces)));
  return BANK_MULTIPLIERS[clamped];
}

export function scoreWellMerge(mergedValue: number, bounces: number): number {
  return Math.round(mergedValue * bankMultiplier(bounces));
}

export function canDewUpgrade(targetValue: number): boolean {
  return targetValue > 0 && targetValue <= DEW_MAX_TARGET;
}

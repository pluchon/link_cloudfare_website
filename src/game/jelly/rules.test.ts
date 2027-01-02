import { describe, expect, it } from 'vitest';
import {
  bankMultiplier,
  canDewUpgrade,
  computeLaunchPlan,
  MAX_CHARGE_STRETCH,
  scoreWellMerge,
  TRAY_BOTTOM,
} from './rules';

describe('jelly charge, weight launch, and bank scoring rules', () => {
  it('progresses through low, mid, and high charge tiers with capped deformation', () => {
    const low = computeLaunchPlan(200, 95, 1, 200, 132, 0);
    const mid = computeLaunchPlan(200, 95, 1, 200, 165, 0.1);
    const high = computeLaunchPlan(200, 95, 1, 200, 260, 0.8);

    expect(low?.tier).toBe('low');
    expect(low?.maxPreviewBounces).toBe(0);
    expect(mid?.tier).toBe('mid');
    expect(mid?.maxPreviewBounces).toBe(1);
    expect(high?.tier).toBe('high');
    expect(high?.maxPreviewBounces).toBe(2);
    expect(high?.charge).toBe(1);
    expect(high?.stretch).toBeCloseTo(MAX_CHARGE_STRETCH, 5);
  });

  it('couples launch velocity with jelly weight so lighter jellies fly faster at equal pull', () => {
    const light = computeLaunchPlan(200, 95, 1, 260, 195, 0.3);
    const heavy = computeLaunchPlan(200, 95, 6, 260, 195, 0.3);

    if (!light || !heavy) throw new Error('Expected valid launch plans');
    const lightSpeed = Math.hypot(light.vx, light.vy);
    const heavySpeed = Math.hypot(heavy.vx, heavy.vy);
    expect(lightSpeed).toBeGreaterThan(heavySpeed * 1.5);
  });

  it('keeps shallow horizontal swipes inside the tray while angled downward pulls enter the well', () => {
    // 2 号小果冻坐在托盘底（cy ≈ 103），手指横滑略微擦过托盘底边时不应误丢入井
    const horizontalSwipe = computeLaunchPlan(120, 103, 1, 205, TRAY_BOTTOM + 12, 0.1);
    const angledDrop = computeLaunchPlan(120, 103, 1, 190, TRAY_BOTTOM + 38, 0.2);

    expect(horizontalSwipe?.intoWell).toBe(false);
    expect(angledDrop?.intoWell).toBe(true);
  });

  it('applies exponential bank multipliers up to x8 and upgrades only <= 256 with dew', () => {
    expect([0, 1, 2, 3, 4, 7].map(bankMultiplier)).toEqual([1, 1.5, 2, 4, 8, 8]);
    expect(scoreWellMerge(64, 0)).toBe(64);
    expect(scoreWellMerge(64, 1)).toBe(96);
    expect(scoreWellMerge(64, 3)).toBe(256);
    expect(scoreWellMerge(64, 5)).toBe(512);

    expect(canDewUpgrade(2)).toBe(true);
    expect(canDewUpgrade(256)).toBe(true);
    expect(canDewUpgrade(512)).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import {
  DOOR_BOOT_STAGES,
  getDoorAtlasLayerProgress,
  getDoorBootLabel,
  getDoorBootPercent,
} from './boot-progress';

describe('door boot progress helpers', () => {
  it('holds below 100% until done and reveals final label only at 100%', () => {
    expect(getDoorBootPercent(0.95, false)).toBe(95);
    expect(getDoorBootPercent(0.999, false)).toBe(95);
    expect(getDoorBootLabel(0.999, false)).toBe('正在接入斯隆长城');

    expect(getDoorBootPercent(0.97, true)).toBe(97);
    expect(getDoorBootLabel(0.97, true)).toBe('正在接入斯隆长城');

    expect(getDoorBootPercent(0.997, true)).toBe(100);
    expect(getDoorBootLabel(0.997, true)).toBe('观测甲板就绪');
  });

  it('progresses monotonically through all 6 pure-Chinese stages', () => {
    const samples = [0, 0.25, 0.5, 0.72, 0.9, 1];
    const seen = samples.map((r, i) => getDoorBootLabel(r, i === samples.length - 1));
    expect(seen).toEqual(DOOR_BOOT_STAGES.map((s) => s.label));
  });

  it('drives all 5 classical atlas layers smoothly from 0 to 1', () => {
    expect(getDoorAtlasLayerProgress(0)).toEqual([0, 0, 0, 0, 0]);
    expect(getDoorAtlasLayerProgress(1)).toEqual([1, 1, 1, 1, 1]);
    const mid = getDoorAtlasLayerProgress(0.5);
    expect(mid[0]).toBe(1);
    expect(mid[1]).toBeGreaterThan(0.7);
    expect(mid[2]).toBeGreaterThan(0.3);
    expect(mid[3]).toBe(0);
    expect(mid[4]).toBe(0);
  });
});

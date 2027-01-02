import { describe, expect, it } from 'vitest';
import { CRITICAL_IMPACT, impactAt, lightPaths } from './light-paths';

describe('Schwarzschild light paths', () => {
  const { width, height, data } = lightPaths().image;
  if (!(data instanceof Float32Array)) throw new Error('Light paths require a float texture');
  const sample = (x: number, y: number, channel: number) => data[(y * width + x) * 4 + channel];
  it('terminates at the horizon or a turning point and never bridges the critical ray', () => {
    expect(impactAt(width / 2 - 1)).toBeLessThan(CRITICAL_IMPACT);
    expect(impactAt(width / 2)).toBeGreaterThan(CRITICAL_IMPACT);
    for (let i = 0; i < width; i++) {
      const b = impactAt(i),
        peak = sample(i, 0, 3);
      if (b < CRITICAL_IMPACT) expect(peak).toBeCloseTo(b, 5);
      else expect(1 - peak ** 2 + peak ** 3 / b).toBeCloseTo(0, 5);
      expect(sample(i, height - 1, 0)).toBe(peak);
      expect(sample(i, height - 1, 1)).toBe(sample(i, 0, 2));
    }
  });
  it('resolves winding images and tends to weak-field deflection 2/b', () => {
    expect(sample(width / 2, 0, 2)).toBeGreaterThan(2 * Math.PI);
    const i = width - 1;
    expect((sample(i, 0, 2) * 2 - Math.PI) * impactAt(i)).toBeCloseTo(2, 1);
    expect(data.every(Number.isFinite)).toBe(true);
  });
});

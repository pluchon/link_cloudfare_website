import { describe, expect, it } from 'vitest';
import { decodeSurvey } from './coordinates';

describe('DR17 spherical coordinates', () => {
  it('preserves both distance limits and east/north directions', () => {
    const buf = new ArrayBuffer(18);
    const view = new DataView(buf);
    [0, 0, 0, 32768, 21845, 32768, 65535, 65535, 65535].forEach((value, i) => {
      view.setUint16(i * 2, value, true);
    });
    const coords = decodeSurvey(buf, 3);
    for (const [i, [ra, dec, distance]] of [
      [150, -4, 150],
      [185, 0, 225],
      [220, 8, 300],
    ].entries()) {
      const [x, y, z] = coords.slice(3 * i, 3 * i + 3);
      const r = Math.hypot(x, y, z);
      expect(r).toBeCloseTo(distance, 2);
      expect(185 + (Math.atan2(x, -z) * 180) / Math.PI).toBeCloseTo(ra, 2);
      expect((Math.asin(y / r) * 180) / Math.PI).toBeCloseTo(dec, 2);
    }
  });

  it('rejects partial payloads and HTML fallback responses', () => {
    expect(() => decodeSurvey(new ArrayBuffer(6), 2)).toThrow('SDSS');
  });
});

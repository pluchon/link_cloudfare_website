import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeSurvey, surveyLayer } from './coordinates';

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
    expect(() => surveyLayer(new ArrayBuffer(12), 2, false)).toThrow('SDSS');
    expect(() => decodeSurvey(new ArrayBuffer(6), 2)).toThrow('SDSS');
  });
  it('centres both layers on the same junction without flattening the catalogue', () => {
    for (const [layer, count] of [
      ['overview', 4096],
      ['detail', 23676],
    ] as const) {
      const bytes = Uint8Array.from(
        readFileSync(new URL(`./${layer}.bin`, import.meta.url)),
      ).buffer;
      const original = decodeSurvey(bytes.slice(0, count * 6), count);
      const { points, density, ridges } = surveyLayer(bytes, count, layer === 'overview');
      if (layer === 'overview') {
        expect(ridges.length).toBeGreaterThan(6000);
        for (let i = 0; i < ridges.length; i += 6) {
          expect(
            Math.hypot(
              ridges[i] - ridges[i + 3],
              ridges[i + 1] - ridges[i + 4],
              ridges[i + 2] - ridges[i + 5],
            ),
          ).toBeLessThan(14.5);
        }
      } else expect(ridges.length).toBe(0);
      expect(density.length).toBe(count);
      const distance = (p: Float32Array) => Math.hypot(p[0] - p[3], p[1] - p[4], p[2] - p[5]);
      expect(distance(points) / distance(original)).toBeCloseTo(1.42, 4);
      let near = 0;
      for (let i = 0; i < count; i++) {
        if (
          density[i] > 140 &&
          Math.hypot(points[i * 3], points[i * 3 + 1], points[i * 3 + 2]) < 14
        )
          near++;
      }
      expect(near).toBeGreaterThan(count * 0.003);
    }
  });
});

import { RenderScale } from '@shared/utils/render-scale';
import { PerspectiveCamera, ShaderLib, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { layoutShelf } from './books';
import { fitShelf, HOTSPOT_PRESETS } from './camera';
import { applyLightmap } from './lightmap';

it.each(['project', 'tool', 'explore', 'daily', 'xiaomeng'] as const)(
  'fits one to twenty books in %s',
  (key) => {
    const center = HOTSPOT_PRESETS[`shelf-${key}`].preset.target[2];
    for (const count of [1, 3, 12, 20]) {
      const { left, right, widths } = layoutShelf(
        key,
        Array.from({ length: count }, (_, i) => ({ id: String(i) })),
      );
      expect(Math.min(...widths)).toBeGreaterThan(0.031);
      expect(left).toBeGreaterThanOrEqual(center - (key === 'xiaomeng' ? 1.2 : 0.57));
      expect(right + 0.105).toBeLessThan(center + 0.38);
      if (count < 4 && key !== 'xiaomeng') expect((left + right) / 2).toBeCloseTo(center);
    }
  },
);

describe('shelf framing', () => {
  for (const aspect of [320 / 694, 375 / 812, 1050 / 650, 0.4]) {
    it.each([1, 3, 12, 20])(`keeps visible books in frame: ${aspect} x %i books`, (count) => {
      for (const [name, { preset }] of Object.entries(HOTSPOT_PRESETS)) {
        if (!name.startsWith('shelf-')) continue;
        const left = preset.target[2] - (name === 'shelf-xiaomeng' ? 1.19 : 0.56);
        const right = left + count * 0.044;
        const pose = fitShelf(preset, { left, right, floor: 1 }, aspect);
        const camera = new PerspectiveCamera(pose.fov, aspect, 0.02, 20);
        camera.position.set(...pose.pos);
        camera.lookAt(...pose.target);
        camera.updateMatrixWorld();
        for (const z of [left, right, preset.target[2]]) {
          const pt = new Vector3(-2.98, 1.13, z).project(camera);
          expect(Math.abs(pt.x)).toBeLessThan(1);
          expect(Math.abs(pt.y)).toBeLessThan(0.65);
        }
      }
    });
  }
});
it('patches the actual Three standard shader, including the closed curtain', () => {
  const source = applyLightmap(ShaderLib.standard.fragmentShader);
  expect(source).toContain('texture2D( uCurtainClosedLm');
  expect(source).toContain('uLightmapMix');
  expect(applyLightmap('fallback')).toBe('fallback');
});
it('ignores background time and recovers after two stable windows', () => {
  const scale = new RenderScale();
  const sample = (ms: number, frames: number, phase = 'deck') =>
    Array.from({ length: frames }, () => scale.sample(phase, ms, 0.8, 0.62, 0.95)).at(-1);
  expect(sample(35, 30)).toBeCloseTo(0.68);
  expect(sample(16, 30)).toBeNull();
  expect(sample(500, 1)).toBeNull();
  expect(sample(16, 30)).toBeNull();
  expect(sample(16, 30, 'map')).toBeNull();
  expect(sample(16, 30, 'map')).toBeCloseTo(0.88);
});

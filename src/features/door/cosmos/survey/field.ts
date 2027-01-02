import { canPrefetch } from '@shared/utils/network';
import * as THREE from 'three';
import { pointField } from '../point-field';
import type { MiniPoint } from '../starmap';
import { surveyLayer } from './coordinates';
import detailUrl from './detail.bin?url';
import overviewUrl from './overview.bin?url';

const layers = [
  { url: overviewUrl, count: 4096 },
  { url: detailUrl, count: 23676 },
];

function galaxyField(positions: Float32Array, density: Uint8Array) {
  const colors = new Float32Array(positions.length);
  const sizes = new Float32Array(positions.length / 3);
  // Magnitudes and colours are illustrative, never used to place galaxies.
  for (let i = 0; i < sizes.length; i++) {
    const weight = (density[i] / 255) ** 2;
    const light = 0.13 + 0.87 * weight;
    const warm = i % 7 === 0;
    colors[i * 3] = light * (warm ? 1 : 0.58);
    colors[i * 3 + 1] = light * (warm ? 0.75 : 0.81);
    colors[i * 3 + 2] = light * (warm ? 0.51 : 1);
    sizes[i] = 1.55 + weight * 0.8 + (i % 19 === 0 ? 0.65 : 0);
  }
  return pointField(positions, colors, sizes);
}

export function createSurvey(group: THREE.Group, mini: MiniPoint[]) {
  const controller = new AbortController();
  const loaded: ReturnType<typeof pointField>[] = [];
  const appeared: number[] = [];
  const threads = new THREE.LineSegments(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({
      color: 0x8bcfff,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
  );
  threads.visible = false;
  let waiting = false;
  let inView = false;
  let failures = 0;
  let retryAt = 0;

  function request(count: number, now: number) {
    if (waiting || controller.signal.aborted || loaded.length >= count) return;
    if (failures >= 2 || now < retryAt) return;
    waiting = true;
    void loadLayer(loaded.length);
  }

  async function loadLayer(index: number) {
    const { url, count } = layers[index];
    try {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) throw new Error(`Survey HTTP ${response.status}`);
      const buffer = await response.arrayBuffer();
      if (controller.signal.aborted) return;
      const { points, density, ridges } = surveyLayer(buffer, count, index === 0);
      const field = galaxyField(points, density);
      group.add(field.points);
      loaded.push(field);
      appeared.push(performance.now());
      if (!index) {
        threads.geometry.setAttribute('position', new THREE.BufferAttribute(ridges, 3));
        group.add(threads);
        for (let i = 0; i < points.length; i += 12) {
          mini.push({
            x: points[i],
            y: points[i + 1],
            z: points[i + 2],
          });
        }
      }
      failures = 0;
    } catch (error) {
      if (controller.signal.aborted) return;
      // Each visible layer gets one delayed retry. A new visit can try again.
      failures++;
      retryAt = performance.now() + 2000;
      if (import.meta.env.DEV) console.warn('Survey load failed', url, error);
    } finally {
      waiting = false;
    }
  }
  return {
    warm() {
      if (!failures && canPrefetch()) request(1, performance.now());
    },
    update(u: number, ratio: number, lite: boolean) {
      if (!inView && u >= 0.76) {
        failures = 0;
        retryAt = 0;
      }
      inView = u >= 0.76;
      threads.visible = inView && loaded.length > 0;
      if (!inView) {
        for (const field of loaded) field.points.visible = false;
        return;
      }
      const now = performance.now();
      const detail = u > 0.88 && !lite && canPrefetch();
      request(detail ? 2 : 1, now);
      const fade = THREE.MathUtils.smoothstep(u, 0.76, 0.91);
      const full = loaded.length > 1 ? THREE.MathUtils.smoothstep(now - appeared[1], 0, 800) : 0;
      // The local fit describes density, not physical links. Fade at close range.
      if (threads.visible) {
        threads.material.opacity =
          THREE.MathUtils.smoothstep(now - appeared[0], 0, 800) *
          THREE.MathUtils.smoothstep(u, 0.85, 0.94) *
          (0.19 - 0.08 * full);
      }
      for (let i = 0; i < loaded.length; i++) {
        const alpha = i === 0 ? 1 - 0.37 * full : 0.6;
        loaded[i].show(
          1,
          fade * alpha * THREE.MathUtils.smoothstep(now - appeared[i], 0, 800),
          ratio,
        );
      }
    },
    dispose() {
      controller.abort();
      threads.removeFromParent();
      threads.geometry.dispose();
      threads.material.dispose();
      for (const field of loaded) field.dispose();
    },
  };
}

import { canPrefetch } from '@shared/utils/network';
import { mulberry32 } from '@shared/utils/prng';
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
    sizes[i] = 1.47 + weight * 0.66 + (i % 19 === 0 ? 0.65 : 0);
  }
  return pointField(positions, colors, sizes);
}

// 只在已有密度主轴附近采样表现纤维，不改变观测点或向缩略图添加模拟星系。
function filamentField(ridges: Float32Array) {
  const random = mulberry32(1701);
  const samples = 8;
  const count = (ridges.length / 6) * samples;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const start = new THREE.Vector3();
  const end = new THREE.Vector3();
  const point = new THREE.Vector3();
  const bend = new THREE.Vector3();
  let index = 0;
  for (let i = 0; i < ridges.length; i += 6) {
    start.fromArray(ridges, i);
    end.fromArray(ridges, i + 3);
    bend.set(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(1.6);
    const width = 0.45 + random() * 1.1;
    for (let j = 0; j < samples; j++, index++) {
      const t = (j + random()) / samples;
      const taper = 4 * t * (1 - t);
      point.lerpVectors(start, end, t).addScaledVector(bend, taper);
      const spread = width * (1.5 - taper);
      positions[index * 3] = point.x + (random() - 0.5) * spread;
      positions[index * 3 + 1] = point.y + (random() - 0.5) * spread;
      positions[index * 3 + 2] = point.z + (random() - 0.5) * spread;
      const light = taper * (0.45 + random() * 0.55);
      colors[index * 3] = light * 0.34;
      colors[index * 3 + 1] = light * 0.67;
      colors[index * 3 + 2] = light;
      sizes[index] = 1.35 + random() * 0.6;
    }
  }
  return pointField(positions, colors, sizes);
}

export function createSurvey(group: THREE.Group, mini: MiniPoint[]) {
  const controller = new AbortController();
  const loaded: ReturnType<typeof pointField>[] = [];
  const appeared: number[] = [];
  let threads: ReturnType<typeof pointField> | undefined;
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
        threads = filamentField(ridges);
        group.add(threads.points);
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
      if (!inView) {
        if (threads) threads.points.visible = false;
        for (const field of loaded) field.points.visible = false;
        return;
      }
      const now = performance.now();
      const detail = u > 0.88 && !lite && canPrefetch();
      request(detail ? 2 : 1, now);
      const fade = THREE.MathUtils.smoothstep(u, 0.76, 0.91);
      const full = loaded.length > 1 ? THREE.MathUtils.smoothstep(now - appeared[1], 0, 800) : 0;
      threads?.show(
        1,
        THREE.MathUtils.smoothstep(now - appeared[0], 0, 800) *
          THREE.MathUtils.smoothstep(u, 0.85, 0.94) *
          (0.49 - 0.22 * full),
        ratio,
      );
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
      threads?.dispose();
      for (const field of loaded) field.dispose();
    },
  };
}

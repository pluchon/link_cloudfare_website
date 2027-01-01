import { canPrefetch } from '@shared/utils/network';
import * as THREE from 'three';
import { pointField } from '../point-field';
import type { MiniPoint } from '../starmap';
import { decodeSurvey } from './coordinates';
import detailUrl from './detail.bin?url';
import overviewUrl from './overview.bin?url';

const layers = [
  { url: overviewUrl, count: 4096 },
  { url: detailUrl, count: 23676 },
];

function galaxyField(positions: Float32Array) {
  const colors = new Float32Array(positions.length);
  const sizes = new Float32Array(positions.length / 3);
  // Magnitudes and colours are illustrative, never used to place galaxies.
  for (let i = 0; i < sizes.length; i++) {
    const blue = i % 5 < 3;
    colors[i * 3] = blue ? 0.48 : 1;
    colors[i * 3 + 1] = blue ? 0.74 : 0.75;
    colors[i * 3 + 2] = blue ? 1 : 0.54;
    sizes[i] = i % 29 === 0 ? 7 : 1.8 + (i % 11) * 0.18;
  }
  return pointField(positions, colors, sizes);
}

export function createSurvey(group: THREE.Group, mini: MiniPoint[], status?: HTMLButtonElement) {
  const controller = new AbortController();
  const loaded: ReturnType<typeof pointField>[] = [];
  const appeared: number[] = [];
  let waiting = false;
  let failed = false;
  let detail = false;

  async function request() {
    if (waiting || failed || controller.signal.aborted || loaded.length >= (detail ? 2 : 1)) return;
    waiting = true;
    const index = loaded.length;
    const { url, count } = layers[index];
    try {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) throw new Error(`Survey HTTP ${response.status}`);
      const buffer = await response.arrayBuffer();
      if (controller.signal.aborted) return;
      const points = decodeSurvey(buffer, count);
      const field = galaxyField(points);
      field.points.rotation.x = -0.09;
      group.add(field.points);
      loaded.push(field);
      appeared.push(performance.now());
      if (!index) {
        for (let i = 0; i < points.length; i += 24) {
          mini.push({
            x: points[i] * 0.78,
            y: points[i + 1] * 0.78,
            z: points[i + 2] * 0.78,
            color: '#acd2ed',
          });
        }
      }
      if (status) status.hidden = true;
    } catch {
      if (controller.signal.aborted) return;
      failed = true;
      if (status) {
        status.textContent = index ? '当前为概览 · 重试细节' : '巡天数据未载入 · 重试';
        status.hidden = false;
      }
    } finally {
      waiting = false;
    }
    if (detail && loaded.length === 1 && !failed) void request();
  }
  function retry() {
    failed = false;
    void request();
  }
  status?.addEventListener('click', retry);
  return {
    warm() {
      if (canPrefetch()) void request();
    },
    update(u: number, distance: number, ratio: number, lite: boolean) {
      if (u < 0.76) {
        detail = false;
        for (const field of loaded) field.points.visible = false;
        return;
      }
      detail = u > 0.88 && !lite && canPrefetch();
      if (!waiting && !failed && (!loaded.length || (detail && loaded.length < 2))) void request();
      const now = performance.now();
      const fade = THREE.MathUtils.smoothstep(u, 0.76, 0.91);
      const full = loaded.length > 1 ? THREE.MathUtils.smoothstep(now - appeared[1], 0, 800) : 0;
      // Compress distance for the chart, keeping the measured axes at identical scale.
      const scale = distance * 0.0041 * Math.exp((0.94 - u) * 3);
      for (let i = 0; i < loaded.length; i++) {
        const alpha = i === 0 ? 0.61 - 0.3 * full : 0.24;
        loaded[i].show(
          scale,
          fade * alpha * THREE.MathUtils.smoothstep(now - appeared[i], 0, 800),
          ratio,
        );
      }
    },
    dispose() {
      controller.abort();
      status?.removeEventListener('click', retry);
      for (const field of loaded) field.dispose();
    },
  };
}

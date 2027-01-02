import { expect, it, vi } from 'vitest';
import { cappedDpr, FrameFence } from './frame-budget';
import { RenderScale } from './render-scale';

it.each([
  [3840, 2160, 1800000, 0.8],
  [2560, 1440, 2073600, 0.85],
  [1280, 800, 540000, 0.78],
])('can still shed load at the pixel cap on a %d x %d viewport', (w, h, pixels, floor) => {
  const cap = cappedDpr(w, h, 2, pixels);
  const scale = new RenderScale();
  let ratio = cap;
  for (let i = 0; i < 120; i++) ratio = scale.sample('local', 42, ratio, floor, cap) ?? ratio;
  expect(ratio).toBeLessThan(cap);
  expect(ratio).toBeGreaterThanOrEqual(cap * 0.8);
  for (let i = 0; i < 240; i++) ratio = scale.sample('local', 16, ratio, floor, cap) ?? ratio;
  expect(ratio).toBeCloseTo(cap);
});

it.each([
  [3840, 2160, 2, 1800000],
  [375, 812, 3, 540000],
  [320, 568, 2, 620000],
  [14400, 100, 1, 2073600],
])(
  'bounds a %d × %d buffer even when the normal minimum scale is too high',
  (w, h, dpr, budget) => {
    const ratio = cappedDpr(w, h, dpr, budget);
    expect(Math.floor(w * ratio) * Math.floor(h * ratio)).toBeLessThanOrEqual(budget);
    expect(Math.max(w, h) * ratio).toBeLessThanOrEqual(4096);
    expect(ratio).toBeLessThanOrEqual(dpr);
  },
);

it('reports a pending frame until completion, times out and fails closed on context loss', () => {
  const gl = {
    SIGNALED: 1,
    UNSIGNALED: 0,
    SYNC_STATUS: 2,
    SYNC_GPU_COMMANDS_COMPLETE: 3,
    isContextLost: vi.fn(() => false),
    getSyncParameter: vi.fn(() => 0),
    fenceSync: vi.fn(() => ({})),
    deleteSync: vi.fn(),
  };
  const fence = new FrameFence(gl as unknown as WebGL2RenderingContext);
  expect(fence.poll(0)).toBe('ready');
  expect(fence.submit(0)).toBe(true);
  expect(fence.poll(80)).toBe('pending');
  expect(fence.poll(1000)).toBe('failed');
  expect(gl.fenceSync).toHaveBeenCalledTimes(1);
  fence.clear();
  expect(fence.submit(1001)).toBe(true);
  gl.getSyncParameter.mockReturnValue(1);
  expect(fence.poll(1017)).toBe('ready');
  expect(gl.deleteSync).toHaveBeenCalledTimes(2);
  gl.isContextLost.mockReturnValue(true);
  expect(fence.poll(1020)).toBe('failed');
});

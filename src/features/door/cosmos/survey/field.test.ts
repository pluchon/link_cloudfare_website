import { Group, Points } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { createSurvey } from './field';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('bounds silent retries and lets a new visit recover without loading detail on mobile', async () => {
  const fetch = vi.fn().mockRejectedValue(new Error('offline'));
  vi.stubGlobal('fetch', fetch);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
  const group = new Group();
  const survey = createSurvey(group, []);
  const draw = () => survey.update(1, 1, true);
  draw();
  await Promise.resolve();
  for (let i = 0; i < 60; i++) draw();
  expect(fetch).toHaveBeenCalledTimes(1);
  clock.mockReturnValue(2100);
  draw();
  await Promise.resolve();
  clock.mockReturnValue(9000);
  draw();
  expect(fetch).toHaveBeenCalledTimes(2);
  survey.update(0, 1, true);
  fetch.mockResolvedValue(new Response(new ArrayBuffer(4096 * 13)));
  draw();
  await vi.waitFor(() => expect(group.children).toHaveLength(2));
  draw();
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(group.children.every((layer) => layer instanceof Points)).toBe(true);
  survey.update(0, 1, true);
  expect(group.children.every((layer) => !layer.visible)).toBe(true);
  survey.dispose();
  expect(group.children).toHaveLength(0);
});

it('discards a response after the scene was disposed', async () => {
  const fetch = vi.fn().mockResolvedValue(new Response(new ArrayBuffer(4096 * 13)));
  vi.stubGlobal('fetch', fetch);
  const group = new Group();
  const survey = createSurvey(group, []);
  survey.update(1, 1, true);
  survey.dispose();
  expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(group.children).toHaveLength(0);
});

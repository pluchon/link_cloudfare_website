import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { prefetchTargetAssets } from './prefetch';

const html = () => new Response('<main></main>', { headers: { 'content-type': 'text/html' } });
const request = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('location', new URL('https://site.test/'));
  vi.stubGlobal('fetch', request);
  vi.stubGlobal('document', { createElement: () => ({ content: { querySelectorAll: () => [] } }) });
});
afterEach(() => {
  vi.runAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  request.mockReset();
});
it('shares in-flight work and short-lived successes, keeping query strings distinct', async () => {
  request.mockImplementation(async () => html());
  const first = prefetchTargetAssets('/door/');
  expect(first).toBeDefined();
  expect(prefetchTargetAssets('/door/#point')).toBe(first);
  await first?.promise;
  expect(first?.ratio).toBe(1);
  expect(prefetchTargetAssets('/door/')).toBe(first);
  await prefetchTargetAssets('/door/?new')?.promise;
  expect(request).toHaveBeenCalledTimes(2);
  vi.advanceTimersByTime(31000);
  await prefetchTargetAssets('/door/')?.promise;
  expect(request).toHaveBeenCalledTimes(3);
});
it.each([
  new Response(null, { status: 404 }),
  new Response(null, { status: 302, headers: { location: '/gate/' } }),
  new Response('not html'),
  null,
])('retries failed navigations (%#)', async (response) => {
  if (response) request.mockResolvedValueOnce(response);
  else request.mockRejectedValueOnce(new TypeError('offline'));
  request.mockResolvedValueOnce(html());
  const first = prefetchTargetAssets('/door/');
  await first?.promise;
  expect(first?.ratio).not.toBe(1);
  const next = prefetchTargetAssets('/door/');
  await next?.promise;
  expect(next?.ratio).toBe(1);
  expect(request).toHaveBeenCalledTimes(2);
});
it('does not cache a missing model as ready', async () => {
  request
    .mockResolvedValueOnce(html())
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(new Response())
    .mockResolvedValueOnce(new Response());
  const task = prefetchTargetAssets('/');
  await task?.promise;
  expect(task?.ratio).toBeLessThan(1);
  expect(request).toHaveBeenCalledTimes(4);
  const urls = request.mock.calls.map(([url]) => new URL(String(url)));
  expect(urls.every((url) => url.origin === location.origin)).toBe(true);
  expect(urls[1].pathname).toMatch(/study-room.*\.glb$/);
  expect(urls[2].pathname).toBe('/room/draco/draco_decoder.wasm');
  expect(urls[3].pathname).toBe('/room/draco/draco_wasm_wrapper.js');
  request
    .mockResolvedValueOnce(html())
    .mockResolvedValueOnce(new Response())
    .mockResolvedValueOnce(new Response())
    .mockResolvedValueOnce(new Response());
  const retry = prefetchTargetAssets('/');
  await retry?.promise;
  expect(retry?.ratio).toBe(1);
  expect(request).toHaveBeenCalledTimes(8);
});
it('a cancelled request cannot remove the replacement', async () => {
  request
    .mockImplementationOnce(
      (_url, init) =>
        new Promise((_resolve, reject) =>
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))),
        ),
    )
    .mockResolvedValueOnce(html());
  const prior = prefetchTargetAssets('/door/');
  prior?.cancel();
  const current = prefetchTargetAssets('/door/');
  await Promise.all([prior?.promise, current?.promise]);
  expect(prefetchTargetAssets('/door/')).toBe(current);
  expect(current?.ratio).toBe(1);
});
it('skips speculative downloads across origins and on constrained connections', () => {
  expect(prefetchTargetAssets('https://example.com/')).toBeUndefined();
  for (const connection of [{ saveData: true }, { effectiveType: '2g' }, { effectiveType: '3g' }]) {
    vi.stubGlobal('navigator', { connection });
    expect(prefetchTargetAssets('/')).toBeUndefined();
  }
  expect(request).not.toHaveBeenCalled();
});

it('times out stalled fetches so a future visit can retry', async () => {
  request
    .mockImplementationOnce(
      (_url, init) =>
        new Promise((_resolve, reject) =>
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))),
        ),
    )
    .mockResolvedValueOnce(html());
  const task = prefetchTargetAssets('/door/');
  await vi.advanceTimersByTimeAsync(8000);
  await task?.promise;
  const retry = prefetchTargetAssets('/door/');
  await retry?.promise;
  expect(retry?.ratio).toBe(1);
  expect(request).toHaveBeenCalledTimes(2);
});

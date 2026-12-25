import { expect, it, vi } from 'vitest';
import { onPageMount } from './lifecycle';

it('disposes the previous page once on swap or repeated mount', () => {
  const events = new EventTarget();
  vi.stubGlobal('document', events);
  try {
    const cleanup = vi.fn();
    const mount = vi.fn(() => cleanup);
    onPageMount(mount);
    for (const event of ['page-load', 'page-load', 'before-swap', 'before-swap', 'page-load']) {
      events.dispatchEvent(new Event(`astro:${event}`));
    }
    expect(mount).toHaveBeenCalledTimes(3);
    expect(cleanup).toHaveBeenCalledTimes(2);
    expect(cleanup.mock.invocationCallOrder[0]).toBeLessThan(mount.mock.invocationCallOrder[1]);
  } finally {
    vi.unstubAllGlobals();
  }
});

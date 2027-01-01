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

it('mounts late scripts immediately and replaces only a changed root', () => {
  let root: object | null = {};
  const events = Object.assign(new EventTarget(), { body: {}, querySelector: () => root });
  vi.stubGlobal('document', events);
  try {
    const dispose = vi.fn();
    const setup = vi.fn(() => dispose);
    onPageMount(setup, 'main');
    expect(setup).toHaveBeenCalledTimes(1);
    const load = () => events.dispatchEvent(new Event('astro:page-load'));
    load();
    expect(setup).toHaveBeenCalledTimes(1);
    root = {};
    load();
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(setup).toHaveBeenCalledTimes(2);
    root = null;
    load();
    events.dispatchEvent(new Event('astro:before-swap'));
    expect(dispose).toHaveBeenCalledTimes(2);
  } finally {
    vi.unstubAllGlobals();
  }
});

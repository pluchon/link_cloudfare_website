import { describe, expect, it, vi } from 'vitest';
import { createLightmapCache, visibleMaps } from './lightmap-cache';

describe('room lightmap requests', () => {
  it('does not fetch a zero-weight neighbour or a hidden curtain pass', () => {
    expect(visibleMaps(12.5, false)).toEqual(['noon']);
    expect(visibleMaps(12.5, true)).toEqual(['noon', 'noon_closed']);
    expect(visibleMaps(22.5, false)).toEqual(['night']);
    expect(visibleMaps(1, false)).toEqual(['night', 'dawn']);
  });

  it('shares pending requests, retries a failure, then reuses the texture', async () => {
    const fetchMap = vi
      .fn<() => Promise<number | null>>()
      .mockResolvedValueOnce(null)
      .mockResolvedValue(1);
    const maps = createLightmapCache(fetchMap);
    const request = maps.request('dawn');
    expect(maps.request('dawn')).toBe(request);
    expect(await request).toBeNull();
    expect(await maps.request('dawn')).toBe(1);
    expect(await maps.request('dawn')).toBe(1);
    expect(fetchMap).toHaveBeenCalledTimes(2);
  });
});

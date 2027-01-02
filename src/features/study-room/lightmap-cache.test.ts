import { describe, expect, it, vi } from 'vitest';
import { createLightmapCache, visibleMaps } from './lightmap-cache';

describe('room lightmap requests', () => {
  it('does not fetch a zero-weight neighbour or a hidden curtain pass', () => {
    expect(visibleMaps('day', false)).toEqual(['noon']);
    expect(visibleMaps('day', true)).toEqual(['noon_closed']);
    expect(visibleMaps('sunset', false)).toEqual(['sunset']);
    expect(visibleMaps('sunset', true)).toEqual(['noon_closed']);
    expect(visibleMaps('night', false)).toEqual(['night']);
    expect(visibleMaps('night', true)).toEqual(['night']);
  });

  it('shares pending requests, retries a failure, then reuses the texture', async () => {
    const fetchMap = vi
      .fn<() => Promise<number | null>>()
      .mockResolvedValueOnce(null)
      .mockResolvedValue(1);
    const maps = createLightmapCache(fetchMap);
    const request = maps.request('noon_closed');
    expect(maps.request('noon_closed')).toBe(request);
    expect(await request).toBeNull();
    expect(await maps.request('noon_closed')).toBe(1);
    expect(await maps.request('noon_closed')).toBe(1);
    expect(fetchMap).toHaveBeenCalledTimes(2);
  });
});

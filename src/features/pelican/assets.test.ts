import { expect, it, vi } from 'vitest';
import { pelicanAssetUrl } from './assets';
import manifest from './pelican-assets.json';

it('serves the flight preview locally and keeps development paths out of production', () => {
  try {
    vi.stubEnv('DEV', true);
    expect(pelicanAssetUrl('next_views.json')).toBe('/__pelican_dev/next_views.json');
    expect(pelicanAssetUrl('sea_bridge.glb')).toBe('/__pelican_dev/sea_bridge.glb');
    vi.stubEnv('DEV', false);
    expect(pelicanAssetUrl('sea_bridge.glb')).toBe(manifest['sea_bridge.glb']);
    expect(() => pelicanAssetUrl('next_views.json')).toThrow('Missing Pelican asset');
    for (const [file, url] of Object.entries(manifest)) {
      const asset = new URL(url);
      expect(asset.protocol).toBe('https:');
      expect(asset.pathname.endsWith(`/${file}`)).toBe(true);
    }
  } finally {
    vi.unstubAllEnvs();
  }
});

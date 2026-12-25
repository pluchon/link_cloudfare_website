import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import pelicanAssets from './pelican-assets.json';

export type PelicanAssetFilename = keyof typeof pelicanAssets;

export interface PelicanGltfLoaderBundle {
  readonly loader: GLTFLoader;
  readonly draco: DRACOLoader;
  dispose(): void;
}

const MANIFEST: Readonly<Record<string, string>> = pelicanAssets;
const DRACO_DECODER_PATH = '/room/draco/';

/**
 * Resolve a Pelican 3D island asset URL:
 * - In local `astro dev`, serves directly from `/__pelican_dev/<filename>` (avoiding OSS hotlink checks).
 * - In production builds, resolves to the OSS URL from `pelican-assets.json` (with dev fallback if unset).
 */
export function pelicanAssetUrl(filename: PelicanAssetFilename | (string & {})): string {
  if (import.meta.env.DEV) {
    return `/__pelican_dev/${filename}`;
  }
  const ossUrl = MANIFEST[filename];
  if (typeof ossUrl === 'string' && ossUrl.length > 0) {
    return ossUrl;
  }
  return `/__pelican_dev/${filename}`;
}

/**
 * Create a GLTFLoader preconfigured with the site's local WASM DRACOLoader (`/room/draco/`).
 * Call `dispose()` once all initial GLB assets are loaded or when tearing down the scene.
 */
export function createPelicanGltfLoader(): PelicanGltfLoaderBundle {
  const draco = new DRACOLoader();
  draco.setDecoderPath(DRACO_DECODER_PATH);
  const loader = new GLTFLoader();
  loader.setDRACOLoader(draco);
  return {
    loader,
    draco,
    dispose() {
      draco.dispose();
    },
  };
}

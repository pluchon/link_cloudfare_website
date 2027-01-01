import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import pelicanAssets from './pelican-assets.json';

export type PelicanAssetFilename = keyof typeof pelicanAssets;

export interface PelicanGltfLoaderBundle {
  readonly loader: GLTFLoader;
  readonly draco: DRACOLoader;
  dispose(): void;
}

const DRACO_DECODER_PATH = '/room/draco/';

// 飞览的 next_* 只在本地导出。正式骑行的文件名必须来自发布清单。
export function pelicanAssetUrl(filename: PelicanAssetFilename | `next_${string}`): string {
  if (import.meta.env.DEV) return `/__pelican_dev/${filename}`;
  if (!isPublishedAsset(filename)) throw new Error(`Missing Pelican asset: ${filename}`);
  return pelicanAssets[filename];
}

function isPublishedAsset(filename: string): filename is PelicanAssetFilename {
  return Object.hasOwn(pelicanAssets, filename);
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

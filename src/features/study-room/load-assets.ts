import { roomAssets } from '@shared/assets/room';
import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { getLightmapBlend, type LightmapKey } from './lighting';
export function loadRoomAssets(
  hour: number,
  isMobile: boolean,
  isDisposed: () => boolean,
  onProgress?: (ratio: number, text: string) => void,
) {
  const disposableTextures: THREE.Texture[] = [];
  const manifest = roomAssets as Record<string, string>;
  const texLoader = new THREE.TextureLoader();
  texLoader.setCrossOrigin('anonymous');

  const loadTex = (url: string | undefined, srgb: boolean): Promise<THREE.Texture | null> => {
    if (!url) return Promise.resolve(null);
    return new Promise((resolve) => {
      texLoader.load(
        url,
        (tex) => {
          if (isDisposed()) {
            tex.dispose();
            resolve(null);
            return;
          }
          tex.flipY = false;
          tex.channel = 1;
          tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          tex.needsUpdate = true;
          disposableTextures.push(tex);
          resolve(tex);
        },
        undefined,
        () => resolve(null),
      );
    });
  };

  const loadLocalColorTex = (
    url: string,
    repeatX: number,
    repeatY: number,
  ): Promise<THREE.Texture | null> =>
    new Promise((resolve) => {
      texLoader.load(
        url,
        (tex) => {
          if (isDisposed()) {
            tex.dispose();
            resolve(null);
            return;
          }
          tex.flipY = true;
          tex.channel = 0;
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.wrapS = THREE.RepeatWrapping;
          tex.wrapT = THREE.RepeatWrapping;
          tex.repeat.set(repeatX, repeatY);
          tex.anisotropy = isMobile ? 2 : 4;
          tex.needsUpdate = true;
          disposableTextures.push(tex);
          resolve(tex);
        },
        undefined,
        () => resolve(null),
      );
    });

  const LIGHTMAP_MANIFEST_KEYS: Record<LightmapKey, string> = {
    dawn: 'room_dawn_lm',
    noon: 'room_noon_lm',
    dusk: 'room_dusk_lm',
    night: 'room_night_lm',
  };

  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath('/room/draco/');
  dracoLoader.preload();
  const gltfLoader = new GLTFLoader();
  gltfLoader.setDRACOLoader(dracoLoader);
  gltfLoader.setCrossOrigin('anonymous');

  const initialBlend = getLightmapBlend(hour);
  const initialLmKeys = Array.from(
    new Set<LightmapKey>([initialBlend.primary, initialBlend.secondary]),
  );
  const glbUrl = manifest.study_room;

  onProgress?.(0.1, '建立资源通道 · 预热 Draco 解码器');

  const glbPromise = glbUrl
    ? gltfLoader.loadAsync(glbUrl, (evt) => {
        if (isDisposed()) return;
        if (evt.lengthComputable && evt.total > 0) {
          const pct = Math.min(1, evt.loaded / evt.total);
          onProgress?.(0.28 + pct * 0.42, '加载 3D 书房几何结构');
        } else {
          onProgress?.(0.45, '加载 3D 书房几何结构');
        }
      })
    : null;
  const aoPromise = loadTex(manifest.room_ao, false);
  const initialLmPromises = initialLmKeys.map((k) =>
    loadTex(manifest[LIGHTMAP_MANIFEST_KEYS[k]], true).then((tex) => [k, tex] as const),
  );
  const goboPromise = loadTex(manifest.window_gobo, false);
  const plasterWebpPromise = loadLocalColorTex('/room/tex/plaster.webp', 2.5, 2.5);
  const oakWebpPromise = loadLocalColorTex('/room/tex/oak.webp', 3.0, 3.0);
  const curtainWebpPromise = loadLocalColorTex('/room/tex/curtain.webp', 2.0, 2.0);
  const stoneWebpPromise = loadLocalColorTex('/room/tex/stone.webp', 2.0, 2.0);

  return {
    disposableTextures,
    manifest,
    loadTex,
    LIGHTMAP_MANIFEST_KEYS,
    dracoLoader,
    glbPromise,
    aoPromise,
    initialBlend,
    initialLmPromises,
    goboPromise,
    plasterWebpPromise,
    oakWebpPromise,
    curtainWebpPromise,
    stoneWebpPromise,
  };
}

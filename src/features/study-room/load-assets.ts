import { roomAssets } from '@shared/assets/room';
import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { RoomPhase } from './day-cycle';
import { createLightmapCache, visibleMaps } from './lightmap-cache';

export function loadRoomAssets(
  phase: RoomPhase,
  isMobile: boolean,
  isDisposed: () => boolean,
  onProgress?: (ratio: number, text: string) => void,
) {
  const disposableTextures: THREE.Texture[] = [];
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

  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath('/room/draco/');
  if (isMobile) dracoLoader.setWorkerLimit(2);
  const gltfLoader = new GLTFLoader();
  gltfLoader.setDRACOLoader(dracoLoader);
  gltfLoader.setCrossOrigin('anonymous');

  const maps = createLightmapCache((key) => loadTex(roomAssets[`room_${key}_lm`], true));
  const glbUrl = roomAssets.study_room;

  onProgress?.(0.1, '准备书房模型与光照');

  // Only the room uses Draco. GLTFLoader starts the decoder when it finds the extension.
  const glbPromise = gltfLoader
    .loadAsync(glbUrl, (evt) => {
      if (isDisposed()) return;
      if (evt.lengthComputable && evt.total > 0) {
        const pct = Math.min(1, evt.loaded / evt.total);
        onProgress?.(0.28 + pct * 0.42, '加载 3D 书房几何结构');
      } else {
        onProgress?.(0.45, '加载 3D 书房几何结构');
      }
    })
    .finally(() => dracoLoader.dispose());
  const aoPromise = loadTex(roomAssets.room_ao, false);
  const initialLmPromises = visibleMaps(phase, false).map(maps.request);
  const goboPromise = loadTex(roomAssets.window_gobo, false);
  const plasterWebpPromise = loadLocalColorTex('/room/tex/plaster.webp', 2.5, 2.5);
  const oakWebpPromise = loadLocalColorTex('/room/tex/oak.webp', 3.0, 3.0);
  const curtainWebpPromise = loadLocalColorTex('/room/tex/curtain.webp', 2.0, 2.0);

  return {
    disposableTextures,
    maps,
    glbPromise,
    aoPromise,
    initialLmPromises,
    goboPromise,
    plasterWebpPromise,
    oakWebpPromise,
    curtainWebpPromise,
  };
}

import * as THREE from 'three';
import { createPelicanGltfLoader, pelicanAssetUrl } from '../assets';
import { disposeObjectSubtree } from './dispose-model';
import { type PropInstancesData, parsePropInstances } from './instances';
import { SplineGraph } from './spline-graph';
import { parseRouteSplines } from './spline-schema';

interface Destination {
  graph: SplineGraph;
  instances: PropInstancesData | null;
  terrain: THREE.Group | null;
}

export function createIslandTransfer(scene: THREE.Scene) {
  let seaBridgeGroup: THREE.Group | null = null;
  let disposed = false;
  let ready: Destination | null = null;
  let pending = false;
  let retryAt = 0;
  const controller = new AbortController();
  const disposeSeaBridge = (): void => {
    if (!seaBridgeGroup) return;
    disposeObjectSubtree(seaBridgeGroup);
    seaBridgeGroup.removeFromParent();
    seaBridgeGroup = null;
  };

  const loadSeaBridgeOnce = async (): Promise<void> => {
    if (seaBridgeGroup || disposed) return;
    const bundle = createPelicanGltfLoader();
    try {
      const gltf = await bundle.loader.loadAsync(pelicanAssetUrl('sea_bridge.glb'));
      if (disposed || seaBridgeGroup) {
        disposeObjectSubtree(gltf.scene);
        return;
      }
      gltf.scene.traverse((node) => {
        if (node instanceof THREE.Mesh) {
          node.castShadow = true;
          node.receiveShadow = true;
          const hasVCol = Boolean(node.geometry.getAttribute('color'));
          const mats = Array.isArray(node.material) ? node.material : [node.material];
          for (const m of mats) {
            if (m instanceof THREE.MeshStandardMaterial) {
              m.vertexColors = hasVCol;
              m.roughness = Math.max(m.roughness, 0.7);
              m.metalness = Math.min(m.metalness, 0.14);
            }
          }
        }
      });
      seaBridgeGroup = gltf.scene;
      scene.add(seaBridgeGroup);
    } catch {
      // Optional standalone bridge fallback
    } finally {
      bundle.dispose();
    }
  };

  // 等三项都返回再判定，避免路线先失败后无人接收解码完成的地形。
  async function prepare() {
    if (disposed || pending || ready || performance.now() < retryAt) return;
    pending = true;
    const bundle = createPelicanGltfLoader();
    let terrain: THREE.Group | null = null;
    try {
      const { signal } = controller;
      const [route, instances, model] = await Promise.all([
        fetch(pelicanAssetUrl('island2_route.json'), { signal }).catch(() => null),
        fetch(pelicanAssetUrl('island2_instances.json'), { signal }).catch(() => null),
        bundle.loader.loadAsync(pelicanAssetUrl('island2_terrain.glb')).catch(() => null),
      ]);
      terrain = model?.scene ?? null;
      if (disposed || !route?.ok) return;
      const graph = new SplineGraph(parseRouteSplines(await route.json()));
      const data = instances?.ok
        ? await instances
            .json()
            .then(parsePropInstances)
            .catch(() => null)
        : null;
      if (disposed) return;
      ready = { graph, instances: data, terrain };
      terrain = null;
    } catch {
      // 路线无效时保留当前场景，避免每帧重发请求。
    } finally {
      if (terrain) disposeObjectSubtree(terrain);
      if (!ready) retryAt = performance.now() + 3000;
      bundle.dispose();
      pending = false;
    }
  }

  return {
    loadSeaBridgeOnce,
    disposeSeaBridge,
    prepare,
    takeAtBridge(branch: string, x: number) {
      if (branch !== 'sea_bridge_spur' || x < 440) return null;
      const destination = ready;
      ready = null;
      return destination;
    },
    dispose() {
      disposed = true;
      controller.abort();
      disposeSeaBridge();
      if (ready?.terrain) disposeObjectSubtree(ready.terrain);
      ready = null;
    },
  };
}

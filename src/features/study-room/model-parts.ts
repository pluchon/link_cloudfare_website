import * as THREE from 'three';
import type { BooksManager } from './books';
import { resolveHotspotId } from './hotspots';
import type { HotspotId } from './types';

// Blender 命名约定集中在模型装配阶段。拾取时保留遮挡物，避免穿墙选中书架。
const clockHands = new Map<string, { hand: 'hour' | 'minute' | 'second'; pivot: number }>([
  ['Wall_Clock_HourHand', { hand: 'hour', pivot: 0.034 }],
  ['Wall_Clock_MinuteHand', { hand: 'minute', pivot: 0.05 }],
  ['Wall_Clock_SecondHand', { hand: 'second', pivot: 0.054 }],
] as const);

export function createModelParts(canvas: HTMLCanvasElement, camera: THREE.Camera) {
  const hands: Partial<Record<'hour' | 'minute' | 'second', THREE.Mesh>> = {};
  const hotspotPickMeshes: THREE.Object3D[] = [];
  const curtainPickMeshes: THREE.Object3D[] = [];
  const opaqueRoomMeshes: THREE.Object3D[] = [];
  let curtainLeft: THREE.Object3D | null = null;
  let curtainRight: THREE.Object3D | null = null;
  const hotspotMeshesById = new Map<HotspotId, THREE.Mesh[]>();
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();

  function register(mesh: THREE.Mesh, glbRoot: THREE.Object3D) {
    if (mesh.name === 'Mesh_WindowGlass') {
      opaqueRoomMeshes.push(mesh);
      return;
    }
    if (mesh.name === 'Mesh_SkylightGlass') {
      mesh.userData.hotspotId = 'scope-door' satisfies HotspotId;
      hotspotPickMeshes.push(mesh);
      return;
    }
    const firstMatName =
      (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material)?.name || '';
    const isGlassOrGlow =
      firstMatName === 'Mat_Glass' ||
      firstMatName === 'Mat_WarmGlow' ||
      firstMatName === 'Mat_LampShade';
    const isCurtainOrShade =
      mesh.name === 'Curtain_Left' ||
      mesh.name === 'Curtain_Right' ||
      mesh.parent?.name === 'Curtain_Left' ||
      mesh.parent?.name === 'Curtain_Right' ||
      mesh.name === 'Mesh_LampShade' ||
      mesh.name === 'FL_Shade';
    const isSurfaceOnly =
      mesh.name.startsWith('Arch_Room') ||
      firstMatName === 'Mat_Floor' ||
      firstMatName === 'Mat_Rug' ||
      firstMatName === 'Mat_MandalaRug';
    mesh.receiveShadow = !isGlassOrGlow;
    mesh.castShadow = !isGlassOrGlow && !isSurfaceOnly && !isCurtainOrShade;

    const clock = clockHands.get(mesh.name);
    if (clock) {
      mesh.geometry.computeBoundingBox();
      const box = mesh.geometry.boundingBox;
      if (box && Math.abs(box.min.y + box.max.y) < 0.01) mesh.geometry.translate(0, clock.pivot, 0);
      hands[clock.hand] = mesh;
      mesh.userData.hotspotId = 'clock-time' satisfies HotspotId;
      hotspotPickMeshes.push(mesh);
      return;
    }
    if (mesh.name === 'Curtain_Left' || mesh.parent?.name === 'Curtain_Left') {
      curtainLeft = mesh.name === 'Curtain_Left' ? mesh : mesh.parent;
      mesh.userData.isCurtain = true;
      curtainPickMeshes.push(mesh);
      return;
    }
    if (mesh.name === 'Curtain_Right' || mesh.parent?.name === 'Curtain_Right') {
      curtainRight = mesh.name === 'Curtain_Right' ? mesh : mesh.parent;
      mesh.userData.isCurtain = true;
      curtainPickMeshes.push(mesh);
      return;
    }

    const hotspotId = resolveHotspotId(mesh, glbRoot);
    if (hotspotId) {
      mesh.userData.hotspotId = hotspotId;
      hotspotPickMeshes.push(mesh);
      const list = hotspotMeshesById.get(hotspotId) ?? [];
      list.push(mesh);
      hotspotMeshesById.set(hotspotId, list);
    } else if (mesh.name.startsWith('Arch_Room') || mesh.name.startsWith('Arch_Bookcase')) {
      opaqueRoomMeshes.push(mesh);
    }
  }

  const targets: THREE.Object3D[] = [];
  const hits: THREE.Intersection[] = [];
  const pickAt = (
    books: Pick<BooksManager, 'hitMeshes' | 'getActiveBook'>,
    clientX: number,
    clientY: number,
  ): { bookId?: string; furnitureId?: HotspotId; isCurtain?: boolean } => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return {};
    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);

    targets.length = hits.length = 0;
    if (!books.getActiveBook()) targets.push(...books.hitMeshes);
    targets.push(...curtainPickMeshes, ...hotspotPickMeshes, ...opaqueRoomMeshes);
    raycaster.intersectObjects(targets, false, hits);
    if (hits.length > 0) {
      const first = hits[0].object;
      if (first.userData.isCurtain) return { isCurtain: true };
      const bookId = first.userData.bookId as string | undefined;
      if (bookId && !books.getActiveBook()) return { bookId };
      const furnitureId = first.userData.hotspotId as HotspotId | undefined;
      if (furnitureId) return { furnitureId };
    }
    return {};
  };

  return {
    register,
    hands,
    hotspotMeshesById,
    pickAt,
    scaleCurtains(scale: number) {
      if (curtainLeft) curtainLeft.scale.x = scale;
      if (curtainRight) curtainRight.scale.x = scale;
    },
  };
}

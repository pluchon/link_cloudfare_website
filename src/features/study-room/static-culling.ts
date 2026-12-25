import {
  Box3,
  type BufferGeometry,
  type Camera,
  DynamicDrawUsage,
  Frustum,
  Matrix4,
  Mesh,
  type Object3D,
  Vector3,
} from 'three';

interface Cell {
  bounds: Box3;
  indices: number[];
  visible: boolean;
}

// The GLB combines furniture across several walls by material. Keep one draw
// per material and move visible cells to the front of its existing index buffer.
export function partitionStatic(geometry: BufferGeometry) {
  const index = geometry.index;
  const pos = geometry.getAttribute('position');
  if (
    !pos ||
    !index ||
    index.count < 12000 ||
    geometry.groups.length ||
    geometry.drawRange.start !== 0 ||
    geometry.drawRange.count !== Infinity
  )
    return;
  const cells = new Map<string, Cell>();
  const v = new Vector3();
  for (let i = 0; i < index.count; i += 3) {
    v.fromBufferAttribute(pos, index.getX(i));
    const key = [Math.floor(v.x / 1.8), Math.floor(v.y / 2), Math.floor(v.z / 1.8)].join('/');
    let cell = cells.get(key);
    if (!cell) {
      cell = { bounds: new Box3(), indices: [], visible: true };
      cells.set(key, cell);
    }
    // Keep each triangle intact and expand to all three corners, even across a cell border.
    for (let j = i; j < i + 3; j++) {
      const id = index.getX(j);
      cell.indices.push(id);
      cell.bounds.expandByPoint(v.fromBufferAttribute(pos, id));
    }
  }
  if (cells.size < 2) return;
  index.setUsage(DynamicDrawUsage);
  let visibleCount = index.count;
  return (frustum: Frustum) => {
    let changed = false;
    for (const cell of cells.values()) {
      const next = frustum.intersectsBox(cell.bounds);
      if (cell.visible !== next) changed = true;
      cell.visible = next;
    }
    if (changed) {
      let write = 0;
      for (const visible of [true, false]) {
        for (const cell of cells.values()) {
          if (cell.visible !== visible) continue;
          index.array.set(cell.indices, write);
          write += cell.indices.length;
        }
        if (visible) visibleCount = write;
      }
      index.needsUpdate = true;
    }
    return visibleCount;
  };
}

export function createRoomCulling(root: Object3D) {
  const projection = new Matrix4(),
    local = new Matrix4(),
    frustum = new Frustum();
  const updates: Array<() => void> = [];
  const seen = new Set<BufferGeometry>();
  const shared = new Set<BufferGeometry>();
  root.traverse((obj) => {
    if (!(obj instanceof Mesh)) return;
    if (seen.has(obj.geometry)) shared.add(obj.geometry);
    seen.add(obj.geometry);
  });
  root.updateWorldMatrix(true, true);
  root.traverse((mesh) => {
    if (
      !(mesh instanceof Mesh) ||
      'isSkinnedMesh' in mesh ||
      'isInstancedMesh' in mesh ||
      Array.isArray(mesh.material) ||
      mesh.material.transparent ||
      shared.has(mesh.geometry)
    )
      return;
    if (!/^(Decor_Lounge|Arch_Room)/.test(mesh.parent?.name ?? '')) return;
    const geometry = mesh.geometry;
    const select = partitionStatic(geometry);
    if (!select) return;
    let count = geometry.index.count;
    updates.push(() => {
      local.multiplyMatrices(projection, mesh.matrixWorld);
      count = select(frustum.setFromProjectionMatrix(local));
    });
    // Shadows render before onBeforeRender. Restore full geometry for picking
    // and the next shadow pass, including off-screen casters.
    mesh.onBeforeRender = () => geometry.setDrawRange(0, count);
    mesh.onAfterRender = () => geometry.setDrawRange(0, Infinity);
  });
  // Static batches never move. A lighting-only frame can reuse the last selection.
  const previous = new Matrix4();
  let initialized = false;
  return (camera: Camera) => {
    camera.updateMatrixWorld();
    projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (initialized && previous.equals(projection)) return;
    initialized = true;
    previous.copy(projection);
    for (const update of updates) update();
  };
}

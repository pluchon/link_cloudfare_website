import * as T from 'three';

export interface Cell {
  bounds: T.Box3;
  indices: number[];
}

export class SurveyView {
  readonly frustum = new T.Frustum();
  private readonly clip = new T.Matrix4();
  private readonly projection = new T.Matrix4();
  private readonly facing = new T.Quaternion();
  private readonly sphere = new T.Sphere();
  readonly eye = new T.Vector3(0, 1e6, 0);
  aerial = 0;

  update(camera: T.PerspectiveCamera, force = false) {
    if (
      !force &&
      this.eye.distanceToSquared(camera.position) < 0.36 &&
      Math.abs(this.facing.dot(camera.quaternion)) > 0.999992 &&
      this.projection.equals(camera.projectionMatrix)
    )
      return false;
    this.eye.copy(camera.position);
    this.facing.copy(camera.quaternion);
    this.projection.copy(camera.projectionMatrix);
    this.aerial = T.MathUtils.smoothstep(this.eye.y, 120, 250);
    camera.updateMatrixWorld();
    this.clip.copy(camera.projectionMatrix);
    // A little extra angle for sub-degree turns between rebuilds.
    this.clip.elements[0] *= 0.96;
    this.clip.elements[5] *= 0.96;
    this.clip.multiply(camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.clip);
    for (let i = 0; i < 6; i++) this.frustum.planes[i].constant += 0.75;
    return true;
  }

  sees(bounds: T.Box3, range: number) {
    const distance = bounds.distanceToPoint(this.eye);
    return distance <= range && (distance <= 15 || this.frustum.intersectsBox(bounds));
  }

  contains(centres: Float32Array, i: number) {
    this.sphere.center.fromArray(centres, i * 4);
    this.sphere.radius = centres[i * 4 + 3];
    return this.frustum.intersectsSphere(this.sphere);
  }
}

// Immutable source transforms, separate from the compact draw and shadow buffers.
// Island GLBs store world-space transforms on identity parents.
export class Scatter {
  readonly cells: Cell[] = [];
  readonly source: Float32Array;
  readonly centres: Float32Array;
  readonly cost: number;
  constructor(
    readonly mesh: T.InstancedMesh,
    size: number,
    extra?: T.Box3,
  ) {
    this.source = new Float32Array(mesh.instanceMatrix.array);
    this.centres = new Float32Array(mesh.count * 4);
    this.cost = triangles(mesh);
    const grid = new Map<string, Cell>();
    const world = new T.Box3();
    const shape = new T.Box3();
    const local = new T.Box3();
    const matrix = new T.Matrix4();
    const sphere = new T.Sphere();
    mesh.geometry.computeBoundingBox();
    if (mesh.geometry.boundingBox) local.copy(mesh.geometry.boundingBox);
    if (extra) local.union(extra);
    for (let i = 0; i < mesh.count; i++) {
      matrix.fromArray(this.source, i * 16);
      const e = matrix.elements;
      const id = `${Math.floor(e[12] / size)},${Math.floor(e[14] / size)}`;
      let cell = grid.get(id);
      if (!cell) {
        cell = { bounds: new T.Box3(), indices: [] };
        grid.set(id, cell);
        this.cells.push(cell);
      }
      shape.copy(local).applyMatrix4(matrix);
      shape.getBoundingSphere(sphere);
      sphere.center.toArray(this.centres, i * 4);
      this.centres[i * 4 + 3] = sphere.radius;
      cell.bounds.union(shape);
      cell.indices.push(i);
      world.union(shape);
    }
    mesh.boundingSphere = world.getBoundingSphere(new T.Sphere());
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  }

  write(i: number, target: T.InstancedMesh, n: number) {
    const dst = target.instanceMatrix.array;
    for (let j = 0; j < 16; j++) dst[n * 16 + j] = this.source[i * 16 + j];
  }
}

export function triangles(mesh: T.Mesh) {
  return (mesh.geometry.index?.count ?? mesh.geometry.getAttribute('position').count) / 3;
}

// Reuse the update span. Three clears the list after uploading each attribute.
export function uploader(mesh: T.InstancedMesh) {
  const attr = mesh.instanceMatrix;
  const span = { start: 0, count: 0 };
  return (n: number) => {
    mesh.count = n;
    mesh.visible = n > 0;
    if (!n) return;
    span.count = n * 16;
    attr.updateRanges[0] = span;
    attr.needsUpdate = true;
  };
}

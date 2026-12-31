import * as T from 'three';

// Two metres per voxel. R stores the spill of amber shopfronts and lanterns,
// G the cool tower ribbons. One filtered lookup replaces per-lamp light loops.
export function harborLight(scene: T.Scene) {
  const width = 144;
  const height = 56;
  const depth = 204;
  const data = new Uint8Array(2 * width * height * depth);
  const origin = new T.Vector3(432, -4, -472);
  const point = new T.Vector3();
  function stamp(p: T.Vector3, radius: number, strength: number, cool = false) {
    point.subVectors(p, origin).multiplyScalar(0.5).addScalar(-0.5);
    const r = radius / 2;
    const x0 = Math.max(0, Math.ceil(point.x - r));
    const y0 = Math.max(0, Math.ceil(point.y - r));
    const z0 = Math.max(0, Math.ceil(point.z - r));
    for (let z = z0; z < depth && z <= point.z + r; z++) {
      for (let y = y0; y < height && y <= point.y + r; y++) {
        for (let x = x0; x < width && x <= point.x + r; x++) {
          const d = point.distanceToSquared(cell.set(x, y, z)) / (r * r);
          if (d >= 1) continue;
          const i = 2 * ((z * height + y) * width + x) + Number(cool);
          data[i] = Math.max(data[i], Math.round(255 * strength * (1 - d) ** 3));
        }
      }
    }
  }

  const cell = new T.Vector3();
  const p = new T.Vector3();
  const a = new T.Vector3();
  const b = new T.Vector3();
  const matrix = new T.Matrix4();
  scene.traverse((mesh) => {
    if (!(mesh instanceof T.Mesh)) return;
    if (mesh instanceof T.InstancedMesh) {
      const shop = mesh.name.startsWith('Awning');
      if (!shop && !/^(Gaslight|Lantern_)/.test(mesh.name)) return;
      mesh.geometry.computeBoundingBox();
      const center = mesh.geometry.boundingBox?.getCenter(a);
      if (!center) return;
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix);
        if (shop) {
          // First-floor glazing sits behind the overhanging canvas.
          for (let j = -2; j <= 2; j++)
            stamp(p.set(j * 2.8, 2.1, 0.44).applyMatrix4(matrix), 5, 0.42);
        } else {
          stamp(p.copy(center).applyMatrix4(matrix), 8, 1);
        }
      }
      return;
    }
    if (!/^(Skyline_filaments|Marina_lanterns|Harbour.*belvederes|Lantern_rims)/.test(mesh.name))
      return;
    const pos = mesh.geometry.getAttribute('position');
    const dye = mesh.geometry.getAttribute('color');
    const lamp = mesh.name.startsWith('Marina') || mesh.name.startsWith('Lantern');
    const indices = mesh.geometry.index?.array;
    const count = indices?.length ?? pos.count;
    for (let i = 0; i < count; i += 3) {
      for (let j = 0; j < 3; j++) {
        const u = i + j;
        const v = i + ((j + 1) % 3);
        const index = indices?.[u] ?? u;
        a.fromBufferAttribute(pos, index);
        b.fromBufferAttribute(pos, indices?.[v] ?? v);
        const cool = dye.getZ(index) > dye.getX(index);
        const steps = Math.ceil(a.distanceTo(b) / 1.65);
        for (let k = 0; k < steps; k++) {
          stamp(p.lerpVectors(a, b, k / steps), lamp ? 9 : 4.8, lamp ? 0.83 : 0.55, cool);
        }
      }
    }
  });
  const field = new T.Data3DTexture(data, width, height, depth);
  field.format = T.RGFormat;
  field.magFilter = field.minFilter = T.LinearFilter;
  field.needsUpdate = true;
  return field;
}

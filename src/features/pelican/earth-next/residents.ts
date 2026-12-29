import * as T from 'three';

// Keep each foot correction paired with its original transform when compacting.
export function residents() {
  const batches: Array<{
    mesh: T.InstancedMesh;
    matrices: Float32Array;
    contacts: Float32Array;
    feet: T.InstancedBufferAttribute;
    range: number;
  }> = [];
  const shade = {
    points: { value: Array.from({ length: 10 }, () => new T.Vector4()) },
    count: { value: 0 },
  };
  const eye = new T.Vector3(Infinity, 0, 0);
  return {
    shade,
    add(mesh: T.Mesh, kind: string) {
      if (!(mesh instanceof T.InstancedMesh)) throw new Error('原住民实例缺失');
      const feet = mesh.geometry.getAttribute('_CONTACT');
      if (
        !(feet instanceof T.InstancedBufferAttribute) ||
        feet.itemSize !== 4 ||
        feet.count !== mesh.count
      )
        throw new Error('地面接触数据缺失');
      const range =
        kind === 'NativeButterfly'
          ? 40
          : kind === 'NativePetal'
            ? 56
            : kind === 'NativeFox'
              ? 87
              : 125;
      mesh.computeBoundingSphere();
      batches.push({
        mesh,
        matrices: new Float32Array(mesh.instanceMatrix.array),
        contacts: new Float32Array(feet.array),
        feet,
        range,
      });
    },
    step(p: T.Vector3) {
      if (eye.distanceToSquared(p) < 0.36) return;
      eye.copy(p);
      shade.count.value = 0;
      for (const { mesh, matrices, feet, contacts, range } of batches) {
        let n = 0;
        if (p.y < 350)
          for (let i = 0; i < matrices.length; i += 16) {
            const x = matrices[i + 12] - p.x,
              y = matrices[i + 13] - p.y,
              z = matrices[i + 14] - p.z;
            if (x * x + y * y + z * z > range * range) continue;
            if (
              (range === 87 ||
                mesh.name.startsWith('Sea_NativeSheep') ||
                mesh.name.startsWith('Sea_NativeDeer')) &&
              shade.count.value < 10 &&
              x * x + y * y + z * z < 50 * 50
            ) {
              const radius = matrices[i + 5] * (range === 87 ? 0.54 : 0.81);
              shade.points.value[shade.count.value++].set(
                matrices[i + 12],
                matrices[i + 13],
                matrices[i + 14],
                radius,
              );
            }
            for (let j = 0; j < 16; j++) mesh.instanceMatrix.array[n * 16 + j] = matrices[i + j];
            for (let j = 0; j < 4; j++) feet.array[n * 4 + j] = contacts[i / 4 + j];
            n++;
          }
        mesh.count = n;
        mesh.visible = n > 0;
        if (n) mesh.instanceMatrix.needsUpdate = feet.needsUpdate = true;
      }
    },
  };
}

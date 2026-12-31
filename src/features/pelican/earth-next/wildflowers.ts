import * as T from 'three';
import { Scatter, type SurveyView, uploader } from './spatial';

// Reuse an actual terrain hit per patch instead of averaging positions across a slope.
function patches(source: ArrayLike<number>, material: T.Material) {
  const roots = new Map<string, number>();
  for (let i = 0; i < source.length; i += 16) {
    const id = `${Math.floor(source[i + 12] / 1.36)},${Math.floor(source[i + 14] / 1.36)}`;
    roots.set(id, i);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute(
    'position',
    new T.Float32BufferAttribute(
      [
        -1, -0.28, 0, 1, -0.28, 0, -1, 1.04, 0, 1, 1.04, 0, 0, -0.28, -1, 0, -0.28, 1, 0, 1.04, -1,
        0, 1.04, 1,
      ],
      3,
    ),
  );
  geometry.setAttribute(
    'uv',
    new T.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1, 0, 0, 1, 0, 0, 1, 1, 1], 2),
  );
  geometry.setIndex([0, 1, 2, 2, 1, 3, 4, 5, 6, 6, 5, 7]);
  geometry.computeVertexNormals();
  const mesh = new T.InstancedMesh(geometry, material, roots.size);
  const matrix = new T.Matrix4();
  const scale = new T.Vector3();
  let n = 0;
  for (const i of roots.values()) {
    const a = i / 16;
    matrix.makeRotationY(a * 2.223);
    const r = 0.84 + 0.21 * ((a * 0.3761) % 1);
    matrix.scale(scale.set(r, 0.73 + 0.41 * ((a * 0.7489) % 1), r));
    mesh.setMatrixAt(n++, matrix.setPosition(source[i + 12], source[i + 13], source[i + 14]));
  }
  return mesh;
}

function flowerLayer(mesh: T.InstancedMesh, mid: boolean) {
  const width = mid ? 1.16 : 0.68;
  const padding = new T.Box3(new T.Vector3(-width, -0.3, -width), new T.Vector3(width, 1.2, width));
  const group = new Scatter(mesh, 48, padding);
  const upload = uploader(mesh);
  const point = new T.Vector3();
  return (view: SurveyView, end: number) => {
    let n = 0;
    const max = (end + 1) ** 2;
    for (let b = 0; b < group.cells.length; b++) {
      const cell = group.cells[b];
      if (!view.sees(cell.bounds, end + 1)) continue;
      for (let j = 0; j < cell.indices.length; j++) {
        const i = cell.indices[j];
        const distance = point.fromArray(group.source, i * 16 + 12).distanceToSquared(view.eye);
        if (distance > max || (mid && distance < 16 ** 2)) continue;
        if (distance > 9 && !view.contains(group.centres, i)) continue;
        group.write(i, mesh, n++);
      }
    }
    upload(n);
    return n * group.cost;
  };
}

export function wildflowers() {
  const near: ReturnType<typeof flowerLayer>[] = [];
  const middle: ReturnType<typeof flowerLayer>[] = [];
  const reach = { value: 85 };
  return {
    reach,
    add(o: T.InstancedMesh, material?: T.Material) {
      const matrix = new T.Matrix4();
      const scale = new T.Vector3();
      for (let i = 0; i < o.count; i++) {
        const a = i * 16 + 12;
        const data = o.instanceMatrix.array;
        const size = 0.8 + 0.49 * ((i * 0.4297) % 1);
        matrix.makeRotationY(i * 1.733);
        matrix.scale(scale.set(size * 1.14, size * 1.04, size * 1.14));
        o.setMatrixAt(i, matrix.setPosition(data[a], data[a + 1], data[a + 2]));
      }
      near.push(flowerLayer(o, false));
      if (!material) return;
      const layer = patches(o.instanceMatrix.array, material);
      layer.name = `Swath${o.name}`;
      middle.push(flowerLayer(layer, true));
      return layer;
    },
    step(view: SurveyView, range: number) {
      let cost = 0;
      reach.value = Math.max(17, range * (1 - view.aerial));
      for (let i = 0; i < near.length; i++) cost += near[i](view, 28);
      for (let i = 0; i < middle.length; i++) cost += middle[i](view, reach.value);
      return cost;
    },
  };
}

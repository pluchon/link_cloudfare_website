import * as T from 'three';

interface Block {
  mesh: T.Mesh;
  bounds: T.Sphere;
  priority: number;
  score: number;
  triangles: number;
}
// Three's frame counters include the depth pass. Reserve both calls and triangles for it.
export function casters() {
  const blocks: Block[] = [];
  const world = new T.Sphere();
  return {
    add(mesh: T.Mesh, material: string) {
      if (
        [
          'Vapor',
          'Trail',
          'Glow',
          'BloomField',
          'Prism',
          'Shaft',
          'Reflection',
          'River',
          'Ocean',
          'Lake',
          'Grass',
          'Shrub',
          'Pine',
        ].includes(material)
      )
        return;
      const shape = mesh instanceof T.InstancedMesh ? mesh : mesh.geometry;
      if (!shape.boundingSphere) shape.computeBoundingSphere();
      if (!shape.boundingSphere) return;
      const triangles =
        (mesh.geometry.index?.count ?? mesh.geometry.getAttribute('position').count) / 3;
      const priority = ['Ice', 'Rust', 'Harbor', 'Masonry'].includes(material)
        ? 0
        : material === 'Land'
          ? 100
          : 45;
      blocks.push({ mesh, bounds: shape.boundingSphere, priority, score: 0, triangles });
    },
    fit(focus: T.Vector3, wide: boolean) {
      for (const block of blocks) {
        const { mesh, bounds, priority } = block;
        mesh.updateWorldMatrix(true, false);
        world.copy(bounds).applyMatrix4(mesh.matrixWorld);
        block.score = priority + world.distanceToPoint(focus) + Math.min(250, world.radius * 0.27);
      }
      blocks.sort((a, b) => a.score - b.score);
      let calls = 21;
      let remaining = wide ? 31000 : 36000;
      for (const { mesh, triangles, score } of blocks) {
        const cost = triangles * (mesh instanceof T.InstancedMesh ? mesh.count : 1);
        mesh.castShadow = mesh.visible && calls > 0 && cost <= remaining && (wide || score < 480);
        if (mesh.castShadow) {
          calls--;
          remaining -= cost;
        }
      }
    },
  };
}

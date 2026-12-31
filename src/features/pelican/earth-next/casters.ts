import * as T from 'three';

interface Block {
  mesh: T.Mesh;
  bounds: T.Box3;
  priority: number;
  score: number;
  triangles: number;
}
// Three's frame counters include the depth pass. Reserve both calls and triangles for it.
export function casters() {
  const blocks: Block[] = [];
  const world = new T.Box3();
  const compare = (a: Block, b: Block) => a.score - b.score;
  return {
    add(mesh: T.Mesh, material: string) {
      if (mesh.name.startsWith('Aerostat')) return;
      if (
        [
          'Vapor',
          'Footpath',
          'Spray',
          'Spume',
          'Rush',
          'Trail',
          'Glow',
          'Floret',
          'Crown',
          'Prism',
          'Shaft',
          'Reflection',
          'River',
          'Ocean',
          'Lagoon',
          'Kelp',
          'Lake',
          'Grass',
          'Shrub',
          'Pine',
        ].includes(material)
      )
        return;
      const shape = mesh instanceof T.InstancedMesh ? mesh : mesh.geometry;
      if (!shape.boundingBox) shape.computeBoundingBox();
      if (!shape.boundingBox) return;
      const triangles =
        (mesh.geometry.index?.count ?? mesh.geometry.getAttribute('position').count) / 3;
      // Give the main silhouettes first call on the existing triangle budget.
      // A sphere around a long strip of terrain often encloses a whole town.
      const priority =
        material === 'Harbor' ||
        /^(Glacier_viaduct|Keystone|Wind_window|Harbour.*roof|Awning|Limestone_cornices|Stone_portals|Rib_sockets)/.test(
          mesh.name,
        )
          ? -64
          : material === 'Ice' || material === 'Masonry' || material === 'Viaduct'
            ? 0
            : material === 'Land'
              ? 22
              : 45;
      blocks.push({ mesh, bounds: shape.boundingBox, priority, score: 0, triangles });
    },
    fit(focus: T.Vector3, wide: boolean, reserved = 0, volume?: T.Frustum) {
      for (const block of blocks) {
        const { mesh, bounds, priority } = block;
        mesh.updateWorldMatrix(true, false);
        world.copy(bounds).applyMatrix4(mesh.matrixWorld);
        block.score =
          volume && !volume.intersectsBox(world)
            ? Infinity
            : priority + world.distanceToPoint(focus);
      }
      blocks.sort(compare);
      let calls = 21;
      let remaining = (wide ? 31000 : 36000) - reserved;
      for (const { mesh, triangles, score } of blocks) {
        const cost = triangles * (mesh instanceof T.InstancedMesh ? mesh.count : 1);
        mesh.castShadow =
          mesh.visible && calls > 0 && cost <= remaining && score < (wide ? Infinity : 480);
        if (mesh.castShadow) {
          calls--;
          remaining -= cost;
        }
      }
    },
  };
}

import * as T from 'three';
import { type Scatter, uploader } from './spatial';

// The camera's visible list cannot supply shadows. Trees beyond a screen edge
// can still shade the road. Reuse their original low LOD and source transforms.
export function canopyShadows(scene: T.Scene, shadow: T.DirectionalLightShadow) {
  const pools: {
    group: Scatter;
    proxy: T.InstancedMesh;
    upload: ReturnType<typeof uploader>;
    count: number;
  }[] = [];
  const point = new T.Vector3();
  const frustum = shadow.getFrustum();
  return {
    add(group: Scatter) {
      const { mesh } = group;
      const proxy = new T.InstancedMesh(mesh.geometry, mesh.material, mesh.count);
      proxy.name = `Shadow${mesh.name}`;
      proxy.castShadow = true;
      proxy.visible = false;
      // Three r186 asks each mesh about both the color and shadow frusta.
      proxy.intersectsFrustum = (pass) => pass === frustum;
      scene.add(proxy);
      pools.push({ group, proxy, upload: uploader(proxy), count: 0 });
    },
    fit(focus: T.Vector3, eye: T.Vector3, extent: number, wide: boolean) {
      let available = wide ? 0 : 18000;
      for (let i = 0; i < pools.length; i++) pools[i].count = 0;
      // Spend near to far across all species, so no single distant grove can
      // exhaust the depth pass. Keep an apron for off-axis sunlight.
      for (let ring = 0; available > 0 && ring < 5; ring++) {
        const outer = (ring + 1) * extent * 0.34;
        const inner = ring * extent * 0.34;
        for (let j = 0; j < pools.length; j++) {
          const pool = pools[j];
          const group = pool.group;
          if (available < group.cost) continue;
          for (let c = 0; c < group.cells.length; c++) {
            const cell = group.cells[c];
            if (
              cell.bounds.distanceToPoint(focus) > outer &&
              cell.bounds.distanceToPoint(eye) > outer
            )
              continue;
            for (let k = 0; k < cell.indices.length && available >= group.cost; k++) {
              const i = cell.indices[k];
              point.fromArray(group.source, i * 16 + 12);
              const d = Math.min(point.distanceToSquared(focus), point.distanceToSquared(eye));
              if (d < inner * inner || d >= outer * outer) continue;
              group.write(i, pool.proxy, pool.count++);
              available -= group.cost;
            }
          }
        }
      }
      let cost = 0;
      for (let j = 0; j < pools.length; j++) {
        const pool = pools[j];
        pool.upload(pool.count);
        cost += pool.count * pool.group.cost;
      }
      return cost;
    },
  };
}

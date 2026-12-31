import * as T from 'three';
import type { Quality } from './quality';
import { Scatter, type SurveyView, triangles, uploader } from './spatial';

export function decoration(mesh: T.InstancedMesh, detail?: T.InstancedMesh) {
  // The hammock and beams share their support range even with a crowded foreground.
  const support = /^(Coconut|Guard)/.test(mesh.name);
  const shrub = mesh.name.startsWith('Shrublet');
  const small = /^(Grass|Shrub|Gravel|Shingle|Pine)/.test(mesh.name);
  const radius = small ? 275 : mesh.name.startsWith('Spruce') ? 495 : 645;
  detail?.geometry.computeBoundingBox();
  const group = new Scatter(
    mesh,
    small && !shrub ? 48 : 160,
    detail?.geometry.boundingBox ?? undefined,
  );
  const low = uploader(mesh);
  const high = detail ? uploader(detail) : undefined;
  const full = detail ? triangles(detail) : 0;
  if (detail) {
    detail.boundingSphere = mesh.boundingSphere;
    detail.instanceMatrix.setUsage(T.DynamicDrawUsage);
  }
  const candidates = new Uint32Array(mesh.count);
  const band = new Uint8Array(mesh.count);
  const point = new T.Vector3();
  const detailed = new Uint8Array(mesh.count);
  let count = 0;
  let close = 0;
  return {
    group,
    collect(view: SurveyView, q: Quality, bands: Uint32Array) {
      count = close = 0;
      const overview = view.aerial;
      const range = (shrub ? q.shrub : q.tree) * (1 - overview);
      const spread = small ? 0 : T.MathUtils.smoothstep(view.eye.y, 210, 530);
      for (let c = 0; c < group.cells.length; c++) {
        const cell = group.cells[c];
        if (!view.sees(cell.bounds, spread > 0 ? Infinity : radius)) continue;
        for (let j = 0; j < cell.indices.length; j++) {
          const i = cell.indices[j];
          point.fromArray(group.source, i * 16 + 12);
          const distance = point.distanceTo(view.eye);
          if (distance > 15 && !view.contains(group.centres, i)) continue;
          // Re-enter slightly closer to avoid oscillating on a crest.
          if (detail && distance < range * (detailed[i] ? 1 : 0.96)) {
            detailed[i] = 1;
            group.write(i, detail, close++);
            continue;
          }
          detailed[i] = 0;
          let b = distance < radius ? Math.floor(distance / 10) : bands.length;
          if (support && distance < 390) b = Math.min(b, 18);
          if (spread > 0) {
            // The same spatial rank keeps split spruce crowns and trunks together.
            const seed = Math.sin(point.x * 12.9898 + point.z * 78.233) * 43758.5453;
            const rank = seed - Math.floor(seed);
            if (rank < spread) b = Math.min(b, Math.floor(rank * 65));
          }
          if (b >= bands.length) continue;
          candidates[count] = i;
          band[count++] = b;
          bands[b] += group.cost;
        }
      }
      high?.(close);
      return close * full;
    },
    draw(reach: number) {
      let n = 0;
      for (let j = 0; j < count; j++) if (band[j] < reach) group.write(candidates[j], mesh, n++);
      low(n);
    },
  };
}

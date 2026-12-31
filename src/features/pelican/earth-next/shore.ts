import * as T from 'three';

// The ocean vertices are 30 m apart. Trace the actual y=0 triangle cuts once
// at load time, so a metre-wide wave can follow even the small sand spits.
// Mainland tiles use world coordinates. Offshore islands use the shelf bake.
export function shoreDistance(tiles: T.Mesh[]) {
  const size = 2048;
  const reach = 8;
  const data = new Uint8Array(size * size).fill(255);
  const a = new T.Vector3();
  const b = new T.Vector3();
  const c = new T.Vector3();
  const left = new T.Vector3();
  const right = new T.Vector3();
  function cut(tip: T.Vector3, u: T.Vector3, v: T.Vector3) {
    left.lerpVectors(tip, u, tip.y / (tip.y - u.y));
    right.lerpVectors(tip, v, tip.y / (tip.y - v.y));
    const dx = right.x - left.x;
    const dz = right.z - left.z;
    const inv = 1 / Math.max(1e-8, dx * dx + dz * dz);
    const x = left.x + size / 2 - 0.5;
    const z = left.z + size / 2 - 0.5;
    const x0 = Math.max(0, Math.ceil(x + Math.min(dx, 0) - reach));
    const z0 = Math.max(0, Math.ceil(z + Math.min(dz, 0) - reach));
    const x1 = Math.min(size - 1, x + Math.max(dx, 0) + reach);
    const z1 = Math.min(size - 1, z + Math.max(dz, 0) + reach);
    for (let j = z0; j <= z1; j++) {
      for (let i = x0; i <= x1; i++) {
        const t = T.MathUtils.clamp(((i - x) * dx + (j - z) * dz) * inv, 0, 1);
        const r2 = (i - x - t * dx) ** 2 + (j - z - t * dz) ** 2;
        const id = j * size + i;
        data[id] = Math.min(data[id], Math.round((255 / reach) * Math.sqrt(r2)));
      }
    }
  }
  for (const { geometry } of tiles) {
    const p = geometry.getAttribute('position');
    const indices = geometry.index?.array;
    const count = indices?.length ?? p.count;
    for (let i = 0; i < count; i += 3) {
      const ia = indices?.[i] ?? i;
      const ib = indices?.[i + 1] ?? i + 1;
      const ic = indices?.[i + 2] ?? i + 2;
      const dryA = p.getY(ia) > 0;
      const dryB = p.getY(ib) > 0;
      const dryC = p.getY(ic) > 0;
      if (dryA === dryB && dryB === dryC) continue;
      a.fromBufferAttribute(p, ia);
      b.fromBufferAttribute(p, ib);
      c.fromBufferAttribute(p, ic);
      if (dryA === dryB) cut(c, a, b);
      else if (dryA === dryC) cut(b, a, c);
      else cut(a, b, c);
    }
  }
  const texture = new T.DataTexture(data, size, size, T.RedFormat);
  texture.magFilter = texture.minFilter = T.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

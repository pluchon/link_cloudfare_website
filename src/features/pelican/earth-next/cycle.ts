import * as T from 'three';

const smooth = T.MathUtils.smoothstep;

export function cycle(root: HTMLElement, signal: AbortSignal) {
  const button = root.querySelector<HTMLButtonElement>('[data-light]');
  const zones = { value: new T.Vector4(0, 0, 0, 0) };
  const target = new T.Vector4();
  let regional = false;
  button?.addEventListener(
    'click',
    () => {
      regional = !regional;
      button.textContent = regional ? '随区昼夜光' : '通览光';
      button.setAttribute('aria-pressed', String(regional));
    },
    { signal },
  );
  return {
    zones,
    step(p: T.Vector3, dt: number) {
      const west = smooth(-p.x, 110, 430);
      const sunset = smooth(p.x, 100, 400) * smooth(p.z, -92, 253);
      const night = smooth(p.x, 294, 570) * smooth(-p.z, -23, 144);
      const dawn = smooth(-p.z, 265, 476) * (1 - night);
      target.set(west * (1 - dawn), sunset * (1 - night), night, dawn);
      target.multiplyScalar(regional ? 1 - smooth(p.y, 360, 880) : 0);
      zones.value.lerp(target, 1 - Math.exp(-dt * 3.3));
    },
  };
}

export function details() {
  const animated: { o: T.Mesh; y: number }[] = [];
  const clusters: { o: T.InstancedMesh; source: Float32Array; radius: number; cost: number }[] = [];
  const anchor = new T.Vector3(0, 1e6, 0);
  const point = new T.Vector3();
  const bands = new Uint32Array(66);
  const small: { o: T.Mesh; bounds: T.Sphere; cost: number; reach: number }[] = [];
  // High views sample large silhouettes evenly across the island. Paired trunks
  // and crowns use the same position seed. Ground scatter never gains range.
  function band(p: T.Vector3, radius: number) {
    const distance = point.distanceTo(p);
    const local = distance < radius ? Math.floor(distance / 10) : bands.length;
    if (radius <= 300 || p.y < 210) return local;
    const seed = Math.sin(point.x * 12.9898 + point.z * 78.233) * 43758.5453;
    const rank = seed - Math.floor(seed);
    return rank < smooth(p.y, 210, 650) ? Math.min(local, Math.floor(rank * 65)) : local;
  }
  let capacity = 403000; // reserve sky and transparent second passes
  return {
    add(o: T.Mesh) {
      if (/^(Aerostat|Rotor|Sweep)/.test(o.name)) animated.push({ o, y: o.position.y });
      const cost = (o.geometry.index?.count ?? o.geometry.getAttribute('position').count) / 3;
      if (o instanceof T.InstancedMesh && !/^(Baluster|Quay)/.test(o.name)) {
        const radius = /^(Grass|Shrub|Gravel|Shingle|Pine)/.test(o.name)
          ? 275
          : /^Spruce/.test(o.name)
            ? 495
            : 645;
        clusters.push({ o, source: new Float32Array(o.instanceMatrix.array), radius, cost });
        o.computeBoundingSphere();
      } else if (
        /^(Near(?!.*cabin)|Soft|Flower|Boardwalk|Aquamarine|Frost|Navigation)/.test(o.name)
      ) {
        o.geometry.computeBoundingSphere();
        const bounds = o.geometry.boundingSphere;
        if (bounds)
          small.push({ o, bounds, cost, reach: /^(Near|Soft|Flower)/.test(o.name) ? 290 : 545 });
      } else capacity -= cost * (o instanceof T.InstancedMesh ? o.count : 1);
    },
    step(p: T.Vector3, t: number) {
      for (const { o, y } of animated) {
        if (o.name.startsWith('Rotor')) o.rotation.z = t * 0.51;
        else if (o.name.startsWith('Sweep')) o.rotation.y = t * 0.32;
        else o.position.y = y + Math.sin(t * 0.39 + o.position.x) * 3.1;
      }
      if (anchor.distanceToSquared(p) < 36 && anchor.y < 650 === p.y < 650) return;
      anchor.copy(p);
      // Limit the most distant instances by concentric 10-metre bands, independent of yaw.
      let reach = bands.length;
      {
        let available = capacity + smooth(p.y, 420, 650) * 42000;
        for (const { o, bounds, reach, cost } of small) {
          o.visible = p.y < 650 && bounds.distanceToPoint(p) < reach;
          if (o.visible) available -= cost;
        }
        bands.fill(0);
        for (const { source, radius, cost } of clusters) {
          for (let i = 12; i < source.length; i += 16) {
            point.fromArray(source, i);
            const j = band(p, radius);
            if (j < bands.length) bands[j] += cost;
          }
        }

        for (let j = 0; j < bands.length; j++) {
          available -= bands[j];
          if (available < 0) {
            reach = j;
            break;
          }
        }
      }
      // Keep the original bounds for whole-cluster culling. Repack only when flying.
      for (const { o, source, radius } of clusters) {
        let n = 0;
        for (let i = 0; i < source.length; i += 16) {
          point.fromArray(source, i + 12);
          if (
            band(p, radius) >= reach &&
            !(p.y < 175 && /^(Autumn|Sakura)/.test(o.name) && point.distanceToSquared(p) < 2500)
          )
            continue;
          for (let j = 0; j < 16; j++) o.instanceMatrix.array[n++] = source[i + j];
        }
        o.count = n / 16;
        o.visible = n > 0;
        o.instanceMatrix.needsUpdate = true;
      }
    },
  };
}

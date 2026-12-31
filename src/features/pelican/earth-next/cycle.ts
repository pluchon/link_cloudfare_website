import * as T from 'three';
import { decoration } from './decoration';
import { type Quality, tiers } from './quality';
import { SurveyView, triangles } from './spatial';
import { wildflowers } from './wildflowers';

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
  const clusters: ReturnType<typeof decoration>[] = [];
  const bands = new Uint32Array(66);
  const view = new SurveyView();
  const small: { o: T.Mesh; bounds: T.Sphere; cost: number; reach: number }[] = [];
  const flowers = wildflowers();
  const crowns = new Map<string, T.InstancedMesh>();
  const bluffs = new Map<string, { near?: T.Mesh; far?: T.Mesh; bounds: T.Sphere }>();
  const pairs: Array<{ near?: T.Mesh; far?: T.Mesh; bounds: T.Sphere }> = [];
  let last: Quality | undefined;
  return {
    flowers,
    add(o: T.Mesh) {
      if (/^(Aerostat|Rotor|Sweep)/.test(o.name)) animated.push({ o, y: o.position.y });
      const coast = /^(Wavecut|Headland)(\d+)/.exec(o.name);
      if (coast) {
        let pair = bluffs.get(coast[2]);
        if (!pair) {
          pair = { bounds: new T.Sphere() };
          bluffs.set(coast[2], pair);
          pairs.push(pair);
        }
        if (coast[1] === 'Wavecut') {
          pair.near = o;
          o.geometry.computeBoundingSphere();
          if (o.geometry.boundingSphere) pair.bounds.copy(o.geometry.boundingSphere);
        } else pair.far = o;
        return;
      }
      if (o instanceof T.InstancedMesh && !/^(Baluster|Quay)/.test(o.name)) {
        if (o.name.startsWith('Floret')) {
          flowers.add(o);
          return;
        }
        if (
          o.name.startsWith('Detail') &&
          o.material instanceof T.MeshStandardMaterial &&
          (o.material.name === 'Crown' || o.material.name === 'Frond')
        ) {
          crowns.set(o.name.slice(6), o);
          return;
        }
        const cluster = decoration(o, crowns.get(o.name));
        clusters.push(cluster);
        return cluster.group;
      }
      const local =
        /^(Near(?!.*cabin)|Soft|Flower|Boardwalk|Aquamarine|Frost|Navigation|Ripples|Onsen|Quay_rails|Orbital|Stone_portals|Paved_lanes|Low_quay)/.test(
          o.name,
        );
      const shape = o instanceof T.InstancedMesh ? o : o.geometry;
      if (!shape.boundingSphere) shape.computeBoundingSphere();
      if (shape.boundingSphere)
        small.push({
          o,
          bounds: shape.boundingSphere.clone().translate(o.position),
          cost: triangles(o) * (o instanceof T.InstancedMesh ? o.count : 1),
          reach: local ? (/^(Near|Soft|Flower)/.test(o.name) ? 290 : 545) : Infinity,
        });
    },
    step(camera: T.PerspectiveCamera, t: number, q: Quality = tiers[0]) {
      for (let i = 0; i < animated.length; i++) {
        const { o, y } = animated[i];
        if (o.name.startsWith('Rotor')) o.rotation.z = t * 0.51;
        else if (o.name.startsWith('Sweep')) o.rotation.y = t * 0.32;
        else o.position.y = y + Math.sin(t * 0.39 + o.position.x) * 3.1;
      }
      if (!view.update(camera, last !== q)) return;
      last = q;
      // Reserve the near field before filling the distant silhouette budget.
      // Only visible geometry spends it. The two flight regimes blend over 130m.
      let available = T.MathUtils.lerp(545000, 468000, view.aerial) - flowers.step(view, q.flowers);
      for (let i = 0; i < pairs.length; i++) {
        const { near, far, bounds } = pairs[i];
        const close = !far || bounds.distanceToPoint(view.eye) < (near?.visible ? 475 : 410);
        if (near) near.visible = close;
        if (far) far.visible = !close;
        const active = close ? near : far;
        if (active && view.frustum.intersectsSphere(bounds)) available -= triangles(active);
      }
      for (let i = 0; i < small.length; i++) {
        const { o, bounds, cost, reach } = small[i];
        if (reach !== Infinity)
          o.visible = view.eye.y < 650 && bounds.distanceToPoint(view.eye) < reach;
        if (o.visible && view.frustum.intersectsSphere(bounds)) available -= cost;
      }
      bands.fill(0);
      for (let i = 0; i < clusters.length; i++) available -= clusters[i].collect(view, q, bands);
      let reach = 0;
      while (reach < bands.length && available >= bands[reach]) available -= bands[reach++];
      const minimum =
        view.eye.y < 0 ? 2 : Math.round(19 * (1 - T.MathUtils.smoothstep(view.eye.y, 250, 520)));
      for (let i = 0; i < clusters.length; i++) clusters[i].draw(Math.max(minimum, reach));
    },
  };
}

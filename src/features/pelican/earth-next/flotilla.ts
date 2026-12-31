import * as T from 'three';
import lanes from './lanes.json';
import { bowWave, plume, wake } from './trails';

// Round control polygons before sampling so that harbour turns have a finite radius.
function roundTurns(points: T.Vector3[]) {
  for (let i = 0; i < 2; i++)
    points = points.flatMap((v, j) =>
      [0.25, 0.75].map((t) => v.clone().lerp(points[(j + 1) % points.length], t)),
    );
  return points;
}
function course(path: number[][], air: boolean) {
  const points = path.map(([x, y, z = 0]) => new T.Vector3(x, z, -y));
  const curve = new T.CatmullRomCurve3(air ? points : roundTurns(points), true);
  curve.arcLengthDivisions = 3000;
  const length = curve.getLength();
  const samples = curve.getSpacedPoints(Math.ceil(length));
  return {
    length,
    at(distance: number, p: T.Vector3) {
      const t = (T.MathUtils.euclideanModulo(distance, length) * (samples.length - 1)) / length;
      const i = Math.min(Math.floor(t), samples.length - 2);
      return p.lerpVectors(samples[i], samples[i + 1], t - i);
    },
  };
}

export function flotilla(root: T.Object3D, scene: T.Scene) {
  const get = (id: string) => {
    const o = root.children.find((m) => m.name.startsWith(`Sea_${id}_`));
    if (!o) throw new Error(`未找到外海模型 ${id}`);
    return o;
  };
  const prop = get('Prop');
  const arrival = new URLSearchParams(location.search).get('detail') === 'arrival';
  const ships = (['Ferry', 'Cargo', 'Skylark'] as const).map((id) => {
    const o = get(id);
    const air = id === 'Skylark';
    const track = course(lanes[id], air);
    const speed = air ? track.length / 48 : id === 'Ferry' ? 7.4 : 5.2;
    const trail = air ? null : wake(scene, track, id === 'Ferry' ? 22 : 27);
    const mist = plume(scene, track, air, id === 'Cargo');
    const breaking = air ? null : bowWave(scene, id === 'Cargo');
    return {
      id,
      o,
      track,
      speed,
      air,
      trail,
      breaking,
      mist,
      distance: arrival && id === 'Ferry' ? track.length * 0.697 : 0,
    };
  });
  const anchored = (['Tug', 'Dory', 'Seine'] as const).map((id) => ({
    o: get(id),
    angle: lanes[id][2],
  }));
  const next = new T.Vector3(),
    prev = new T.Vector3(),
    far = new T.Vector3();
  const target = new T.Vector3();
  let previousTime = 0;
  return (t: number, camera: T.Camera, follow: string) => {
    for (const [i, { o, angle }] of anchored.entries()) {
      o.position.y = 0.12 * Math.sin(t * 1.1 + i);
      o.rotation.set(
        0.035 * Math.sin(t * 1.33 + i),
        angle + 0.038 * Math.sin(t * 0.43 + i),
        0.022 * Math.cos(t * 1.07 + i),
        'YZX',
      );
    }
    const dt = t - previousTime;
    previousTime = t;
    for (const ship of ships) {
      const { id, o, track, speed, air, trail, mist } = ship;
      const approach =
        id === 'Ferry'
          ? 1 -
            0.68 *
              T.MathUtils.smoothstep(-o.position.z, 60, 220) *
              T.MathUtils.smoothstep(o.position.x, 650, 760)
          : 1;
      ship.distance += dt * speed * approach;
      const d = ship.distance;
      track.at(d, o.position);
      track.at(d + 7, next);
      track.at(d - 7, prev);
      next.sub(prev).normalize();
      const yaw = Math.atan2(-next.z, next.x);
      let pitch = 0.006 * Math.sin(t * 1.31),
        roll = 0.014 * Math.sin(t * 0.91);
      if (air) {
        track
          .at(d + 120, far)
          .sub(o.position)
          .normalize();
        roll = T.MathUtils.clamp(3 * (far.z * next.x - far.x * next.z), -0.45, 0.45);
        pitch = Math.asin(next.y);
      } else o.position.y += 0.091 * Math.sin(t * 1.27);
      o.rotation.set(roll, yaw, pitch, 'YZX');
      if (air) {
        prop.position.copy(o.position).addScaledVector(next, 6.12);
        prop.quaternion.copy(o.quaternion);
        prop.rotateX(t * 34);
      }
      trail?.(d, t, approach);
      mist(d, t, o);
      ship.breaking?.(o, t, approach);
      if (
        follow === id.toLowerCase() ||
        ((follow === 'wake' || follow === 'arrival') && id === 'Ferry')
      ) {
        if (air) camera.position.set(23, 9, 25);
        else if (follow === 'arrival') camera.position.set(-49, 44, 64);
        else if (follow === 'wake') camera.position.set(-71, 24, 32);
        else camera.position.set(34, 13, 61);
        camera.position.applyAxisAngle(T.Object3D.DEFAULT_UP, yaw).add(o.position);
        target.copy(o.position);
        target.y += air ? 0 : 4;
        camera.lookAt(target);
      }
    }
  };
}

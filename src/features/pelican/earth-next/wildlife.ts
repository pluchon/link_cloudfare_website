import * as T from 'three';
import { seaSpray } from './sea-spray';

const { sin, cos, atan2, PI } = Math;
const smooth = T.MathUtils.smoothstep;
const thermals = [
  [183, 138, 350],
  [156, 114, 367],
  [110, 75, 248],
];
const splashes = [4.2, 6.1, 9.6, 14.7, 19.3, 22.5];
const river = [
  [-8.89, 23.88, 136, 0.045],
  [20.65, 17.85, 270, 0.045],
  [-19.74, 9.112, 474, 0.039],
];

function school(root: T.Object3D, scene: T.Scene, id: string, count: number) {
  const source = root.children.find((m) => m.name.startsWith(`Sea_${id}_`));
  if (!(source instanceof T.Mesh)) throw new Error(`缺少生态模型 ${id}`);
  const geometry = source.geometry;
  const stroke = new T.InstancedBufferAttribute(new Float32Array(2 * count), 2);
  geometry.setAttribute('stroke', stroke);
  const flock = new T.InstancedMesh(geometry, source.material, count);
  source.removeFromParent();
  flock.frustumCulled = false;
  scene.add(flock);
  return {
    reset() {
      flock.count = 0;
    },
    put(p: T.Object3D, wing: number, wrist: number) {
      p.updateMatrix();
      stroke.setXY(flock.count, wing, wrist);
      flock.setMatrixAt(flock.count++, p.matrix);
    },
    flush() {
      flock.visible = flock.count > 0;
      if (flock.visible) flock.instanceMatrix.needsUpdate = stroke.needsUpdate = true;
    },
  };
}

export function wildlife(root: T.Object3D, scene: T.Scene) {
  const whale = school(root, scene, 'Humpback', 1),
    pod = school(root, scene, 'Dolphin', 4),
    fish = school(root, scene, 'Trout', 3);
  const gull = school(root, scene, 'Gull', 20),
    eagle = school(root, scene, 'Eagle', 3);
  const vessel = root.children.find((m) => m.name.startsWith('Sea_Ferry_'));
  if (!vessel) throw new Error('找不到追船海鸥的渡轮');
  const ferry = vessel;
  const spray = seaSpray(scene);
  const all = [whale, pod, fish, gull, eagle, spray];
  const rig = new T.Object3D(),
    p = rig.position;
  const focus = new T.Vector3(),
    vent = new T.Vector3();
  const detail = new URLSearchParams(location.search).get('detail');
  const lead = detail === 'fluke' ? 15 : 5;
  function cetacean(t: number) {
    const u = (t + lead) % 32;
    const turn = smooth(u, 12, 20);
    const x = -533 + (u - 11) * 2.05;
    const lift = smooth(u, 1, 8);
    p.set(x, -7 + 7.97 * lift - 5.76 * turn - 15 * smooth(u, 20, 26), 1160);
    rig.rotation.set(0.1 * sin(0.39 * u), 0, 0.16 * (1 - smooth(u, 6, 13)) - 1.23 * turn, 'YZX');
    rig.scale.setScalar(1);
    if (u > 1 && u < 25) whale.put(rig, 0.67 * sin(u * 1.13), 0.004 + 0.007 * sin(PI * turn));
    vent.set(5.6, 3.47, 0).applyQuaternion(rig.quaternion).add(p);
    spray.blow(vent, u - 7.1);
    for (const [j, when] of splashes.entries()) {
      spray.ring(
        -533 + (when - 11) * 2.05 + (j < 3 ? 4 : -3),
        0,
        1160,
        (u - when) / 5.9,
        j === 5 ? 14 : 11,
      );
    }
  }
  function swimmers(t: number) {
    rig.scale.setScalar(1);
    for (let i = 0; i < 4; i++) {
      const rate = 0.258;
      const beat = (t + i * 1.19 + 0.3) % 4.95;
      const q = beat - 1.23;
      const a = t * rate - i * 0.185;
      const r = 27 + i * 2;
      const w = 14 + (i % 2) * 6;
      const speed = rate * Math.hypot(r * sin(a), w * cos(a));
      const height = 2.82 + i * 0.23;
      p.set(-119 + r * cos(a), height * (1 - q * q), 812 + w * sin(a));
      if (p.y > -2.3) {
        rig.rotation.set(
          0.15 * sin(beat * 3),
          atan2(-w * cos(a), -r * sin(a)),
          atan2(-2 * height * q, speed),
          'YZX',
        );
        pod.put(rig, 0.155 * sin(beat * 6 + i), 0.055);
      }
      for (let j = 0; j < 2; j++) {
        const age = beat - 0.23 - j * 2;
        const b = a - age * rate;
        spray.ring(-119 + r * cos(b), 0, 812 + w * sin(b), age / 1.62, 2.82);
      }
    }
  }
  function trout(t: number, camera: T.Camera) {
    for (let i = 0; i < river.length; i++) {
      const [x, y, z, slope] = river[i];
      if (camera.position.distanceToSquared(focus.set(x, y, z)) > 155 ** 2) continue;
      const beat = (t + i * 2.3) % (5.1 + i * 0.61);
      const u = (beat - 1.16) / 0.569;
      p.set(x + 2.28 * u, y + 1.53 * (1 - u * u), z);
      if (Math.abs(u) < 1.28) {
        rig.rotation.set(0.26 * sin(beat * 5), 0, atan2(-3.06 * u, 2.28), 'YZX');
        rig.scale.setScalar(1.18);
        fish.put(rig, sin(t * 16 + i), 0);
      }
      for (let j = 0; j < 2; j++)
        spray.ring(x + (j ? 2.28 : -2.28), y, z, (beat - 0.591 - j * 1.138) / 1.3, 1.32, slope);
    }
  }
  function wings(t: number, i: number, yaw: number, bank: number, large: boolean) {
    const phase = t * (large ? 2.85 : 5.9) + i * 2.39;
    const flap = smooth(
      cos(t * (large ? 0.52 : 0.95) + i * 1.87 + (large ? 4.3 : 0)),
      large ? 0.38 : -0.35,
      0.91,
    );
    rig.rotation.set(bank, yaw, 0.047 * sin(phase * 0.38), 'YZX');
    rig.scale.setScalar((large ? 1.74 : 1) + 0.11 * sin(i * 17));
    (large ? eagle : gull).put(
      rig,
      0.109 + flap * 0.56 * sin(phase),
      -0.16 + flap * 0.41 * sin(phase - 1.38),
    );
  }
  function birds(t: number, camera: T.Camera, follow: string) {
    for (let i = 0; i < 20; i++) {
      let yaw = 0;
      if (i < 4) {
        const dx = -34 - i * 7.8 + 3 * sin(t * 0.52 + i);
        p.set(
          dx,
          15.6 + i * 1.82 + 1.46 * sin(t * 0.71 + i),
          (i % 2 ? 1 : -1) * (6 + i * 2) + 3.8 * sin(t * 0.57 + i),
        );
        yaw = ferry.rotation.y;
        p.applyAxisAngle(T.Object3D.DEFAULT_UP, yaw).add(ferry.position);
        if (follow === 'gulls' && i === 1) {
          camera.position
            .set(-75, 23, 32)
            .applyAxisAngle(T.Object3D.DEFAULT_UP, yaw)
            .add(ferry.position);
          focus.set(-23, 11, 0).applyAxisAngle(T.Object3D.DEFAULT_UP, yaw).add(ferry.position);
          camera.lookAt(focus);
        }
      } else {
        const rock = i < 12;
        const a = t * (0.17 + 0.017 * cos(i)) + i * 0.79;
        const r = 46 + 9 * sin(i * 5),
          w = 37 + 6 * cos(i * 7);
        p.set(
          (rock ? 0 : 642) + r * cos(a),
          (rock ? 91 : 33) + 5 * sin(a * 2 + i),
          (rock ? 1156 : -281) + w * sin(a),
        );
        yaw = atan2(-w * cos(a), -r * sin(a));
        if (i === 12 && follow === 'gullWatch') {
          camera.position.set(11, 3.1, 3.5).add(p);
          camera.lookAt(p);
        }
      }
      if (camera.position.distanceToSquared(p) < 465 ** 2)
        wings(t, i, yaw, 0.19 * sin(i + t * 0.69), false);
    }
    for (let i = 0; i < 3; i++) {
      const a = t * (0.081 + 0.007 * i) + i * 2.83;
      const [r, w, h] = thermals[i];
      p.set(
        (i === 2 ? -26 : 0) + r * cos(a),
        h + 8 * sin(a * 2),
        (i === 2 ? -453 : -609) + w * sin(a),
      );
      const yaw = atan2(-w * cos(a), -r * sin(a));
      if (i === 0 && follow === 'eagle') {
        camera.position.set(6.7, 4, -10).applyAxisAngle(T.Object3D.DEFAULT_UP, yaw).add(p);
        camera.lookAt(p);
      }
      if (camera.position.distanceToSquared(p) < 620 ** 2)
        wings(t, i + 21, yaw, 0.23 + 0.08 * sin(a), true);
    }
  }
  return (t: number, camera: T.Camera, follow: string) => {
    for (const batch of all) batch.reset();
    if (camera.position.y < 650 || follow === 'eagle' || follow === 'gulls') {
      birds(t, camera, follow);
      if (camera.position.distanceToSquared(focus.set(-533, 0, 1160)) < 590 ** 2) cetacean(t);
      if (camera.position.distanceToSquared(focus.set(-119, 0, 812)) < 362 ** 2) swimmers(t);
      trout(t, camera);
    }
    for (const batch of all) batch.flush();
  };
}

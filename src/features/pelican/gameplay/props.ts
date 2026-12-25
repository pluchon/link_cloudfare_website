import { mulberry32 } from '@shared/utils/prng';
// 景物的造型：每一样都是几个简单几何体拼起来、按面上色，没有贴图和模型文件。
// 同一种景物全场景共用一份几何体，摆放交给 island-world.ts 的实例化网格

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

import type { FishForm, PropKind, TokenKind } from './prop-types';

export interface PropShape {
  // 受光照的部分
  lit?: THREE.BufferGeometry;
  // 自己发光的部分（窗户、灯泡），夜里也亮，开着泛光时会晕出一圈光
  glow?: THREE.BufferGeometry;
}

interface Place {
  p?: [number, number, number];
  r?: [number, number, number];
  s?: [number, number, number] | number;
}

const dummy = new THREE.Object3D();
const tint = new THREE.Color();

// 给一个几何体整块上色，并摆到指定的位置、角度、大小
export function part(
  geometry: THREE.BufferGeometry,
  hex: number,
  place: Place = {},
): THREE.BufferGeometry {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  if (flat !== geometry) geometry.dispose();
  // 法线最后拼完统一重算，这里先去掉，手写的三角片和现成几何体才能拼到一起
  flat.deleteAttribute('uv');
  flat.deleteAttribute('normal');
  dummy.position.set(...(place.p ?? [0, 0, 0]));
  dummy.rotation.set(...(place.r ?? [0, 0, 0]));
  const scale = place.s ?? 1;
  if (typeof scale === 'number') dummy.scale.setScalar(scale);
  else dummy.scale.set(...scale);
  dummy.updateMatrix();
  flat.applyMatrix4(dummy.matrix);
  tint.setHex(hex);
  const count = flat.getAttribute('position').count;
  const color = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    color[i * 3] = tint.r;
    color[i * 3 + 1] = tint.g;
    color[i * 3 + 2] = tint.b;
  }
  flat.setAttribute('color', new THREE.BufferAttribute(color, 3));
  return flat;
}

// 按绕竖轴的角度给每个面轮流上色，画出阳伞上一瓣一瓣的条纹
function stripes(
  geometry: THREE.BufferGeometry,
  colors: readonly number[],
  bands: number,
): THREE.BufferGeometry {
  const position = geometry.getAttribute('position');
  const color = geometry.getAttribute('color');
  for (let i = 0; i < position.count; i += 3) {
    const x = (position.getX(i) + position.getX(i + 1) + position.getX(i + 2)) / 3;
    const z = (position.getZ(i) + position.getZ(i + 1) + position.getZ(i + 2)) / 3;
    const band = Math.floor(((Math.atan2(z, x) + Math.PI) / (Math.PI * 2)) * bands) % bands;
    tint.setHex(colors[band % colors.length]);
    for (let k = 0; k < 3; k += 1) color.setXYZ(i + k, tint.r, tint.g, tint.b);
  }
  return geometry;
}

export function join(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // 已经拼过一次的零件带着法线，没拼过的不带；统一去掉再拼，最后重算
  parts.forEach((item) => {
    item.deleteAttribute('normal');
  });
  const merged = mergeGeometries(parts, false);
  parts.forEach((item) => {
    item.dispose();
  });
  merged.computeVertexNormals();
  return merged;
}

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const tube = (top: number, bottom: number, h: number, sides = 7) =>
  new THREE.CylinderGeometry(top, bottom, h, sides);
const cone = (r: number, h: number, sides = 7) => new THREE.ConeGeometry(r, h, sides);
const blob = (r: number, detail = 1) => new THREE.IcosahedronGeometry(r, detail);

function flowers(petalA: number, petalB: number): PropShape {
  const random = mulberry32(petalA);
  const parts: THREE.BufferGeometry[] = [
    part(blob(0.5, 0), 0x6faf6a, { p: [0, 0.05, 0], s: [1.9, 0.22, 1.9] }),
  ];
  for (let i = 0; i < 9; i += 1) {
    const angle = random() * Math.PI * 2;
    const radius = 0.15 + random() * 0.85;
    const height = 0.3 + random() * 0.25;
    parts.push(
      part(new THREE.OctahedronGeometry(0.16, 0), i % 3 ? petalA : petalB, {
        p: [Math.cos(angle) * radius, height, Math.sin(angle) * radius],
      }),
    );
  }
  return { lit: join(parts) };
}

function sailboat(): PropShape {
  const sail = new THREE.BufferGeometry();
  sail.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([0.1, 0.9, 0, 0.1, 5.2, 0, 2.6, 0.9, 0], 3),
  );
  const jib = new THREE.BufferGeometry();
  jib.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-0.1, 1.1, 0, -1.7, 1.1, 0, -0.1, 4.2, 0], 3),
  );
  return {
    lit: join([
      part(box(4.2, 0.7, 1.3), 0xfaf6ee, { p: [0, 0.3, 0] }),
      part(box(4.3, 0.18, 1.34), 0xd9503a, { p: [0, 0.62, 0] }),
      part(tube(0.05, 0.05, 5, 4), 0x6b4a36, { p: [0, 3, 0] }),
      part(sail, 0xfffdf6),
      part(jib, 0xf6dfb0),
    ]),
  };
}

function parasol(): PropShape {
  const canopy = part(cone(1.9, 0.8, 8), 0xe56a54, { p: [0, 2.6, 0] });
  stripes(canopy, [0xe56a54, 0xfdf6ea], 8);
  return {
    lit: join([
      canopy,
      part(tube(0.05, 0.05, 2.6, 5), 0xf6efe0, { p: [0, 1.3, 0], r: [0, 0, 0.08] }),
      part(box(0.8, 0.1, 1.9), 0x58b9c9, { p: [0.9, 0.25, 0.3], r: [0, 0.4, 0] }),
    ]),
  };
}

// 两块斜插在沙里的冲浪板
function surfboard(): PropShape {
  return {
    lit: join([
      part(blob(1, 1), 0x4fb3a4, { p: [0, 1.25, 0], r: [0, 0, 0.14], s: [0.34, 1.3, 0.07] }),
      part(box(0.07, 1.9, 0.09), 0xfdf6ea, { p: [0, 1.25, 0.03], r: [0, 0, 0.14] }),
      part(blob(1, 1), 0xf2c14e, {
        p: [0.75, 1.1, 0.25],
        r: [0, 0.5, -0.2],
        s: [0.32, 1.15, 0.07],
      }),
    ]),
  };
}

// 夜里挂着灯笼的帆船
function sailboatLit(): PropShape {
  return {
    lit: sailboat().lit,
    glow: join([
      part(blob(0.26, 0), 0xffd98a, { p: [0, 5.6, 0] }),
      part(blob(0.2, 0), 0xffd98a, { p: [1.9, 0.95, 0] }),
    ]),
  };
}

// 石灯笼
function stoneLantern(): PropShape {
  return {
    lit: join([
      part(box(0.8, 0.22, 0.8), 0x9a9ca8, { p: [0, 0.11, 0] }),
      part(tube(0.16, 0.2, 1.1, 6), 0xa9abb6, { p: [0, 0.77, 0] }),
      part(box(0.7, 0.14, 0.7), 0x9a9ca8, { p: [0, 1.38, 0] }),
      part(cone(0.62, 0.42, 4), 0x8d8f9c, { p: [0, 2.1, 0], r: [0, Math.PI / 4, 0] }),
    ]),
    glow: join([part(box(0.46, 0.46, 0.46), 0xffe2a0, { p: [0, 1.68, 0] })]),
  };
}

// 蘑菇：一大一小
function mushroom(): PropShape {
  const one = (x: number, z: number, size: number) => [
    part(tube(0.09, 0.12, 0.42, 6), 0xfdf6ea, { p: [x, 0.21 * size, z], s: size }),
    part(blob(0.34, 0), 0xd9453a, { p: [x, 0.46 * size, z], s: [size, size * 0.62, size] }),
    part(blob(0.07, 0), 0xfdf6ea, { p: [x + 0.14 * size, 0.6 * size, z + 0.1 * size], s: size }),
    part(blob(0.06, 0), 0xfdf6ea, { p: [x - 0.12 * size, 0.58 * size, z - 0.12 * size], s: size }),
  ];
  return { lit: join([...one(0, 0, 1.5), ...one(0.6, 0.3, 0.9)]) };
}

// 一卷干草
function hay(): PropShape {
  return {
    lit: join([
      part(tube(1.05, 1.05, 1.5, 10), 0xe2bf62, { p: [0, 1.02, 0], r: [0, 0, Math.PI / 2] }),
      part(tube(0.72, 0.72, 1.54, 10), 0xf0d68a, { p: [0, 1.02, 0], r: [0, 0, Math.PI / 2] }),
    ]),
  };
}

// 三个南瓜
function pumpkin(): PropShape {
  const one = (x: number, z: number, size: number) => [
    part(blob(0.5, 1), 0xe8822e, { p: [x, 0.36 * size, z], s: [size, size * 0.74, size] }),
    part(tube(0.05, 0.07, 0.2, 5), 0x5a7a3a, { p: [x, 0.78 * size, z], s: size }),
  ];
  return { lit: join([...one(0, 0, 1.1), ...one(0.95, 0.35, 0.75), ...one(-0.5, 0.8, 0.6)]) };
}

// 插在雪地里的小旗
function flag(cloth: number): PropShape {
  return {
    lit: join([
      part(tube(0.035, 0.045, 2.3, 5), 0xf2eef6, { p: [0, 1.15, 0] }),
      part(cone(0.34, 0.9, 3), cloth, {
        p: [0.45, 1.95, 0],
        r: [0, 0, -Math.PI / 2],
        s: [1, 1, 0.12],
      }),
    ]),
  };
}

// 风筝：一片菱形，拖一串小尾巴
function kite(a: number, b: number): PropShape {
  const parts = [
    part(new THREE.OctahedronGeometry(1, 0), a, { r: [0.5, 0, 0.3], s: [1.1, 1.5, 0.06] }),
  ];
  for (let i = 0; i < 5; i += 1) {
    parts.push(
      part(box(0.3, 0.16, 0.04), i % 2 ? a : b, {
        p: [-0.5 - i * 0.42, -1.5 - i * 0.6, 0.6 + i * 0.25],
        r: [0, 0, 0.5],
      }),
    );
  }
  return { lit: join(parts) };
}

// 会发光的蘑菇：一大两小
function shroomGlow(): PropShape {
  const stems: THREE.BufferGeometry[] = [];
  const caps: THREE.BufferGeometry[] = [];
  for (const [x, z, size] of [
    [0, 0, 1.5],
    [0.55, 0.3, 0.9],
    [-0.4, 0.35, 0.7],
  ]) {
    stems.push(part(tube(0.08, 0.12, 0.5, 6), 0xbfc8e6, { p: [x, 0.25 * size, z], s: size }));
    caps.push(
      part(blob(0.34, 0), 0x6fe8d0, { p: [x, 0.54 * size, z], s: [size, size * 0.55, size] }),
    );
  }
  return { lit: join(stems), glow: join(caps) };
}

// 浮在水面上的几片莲叶，中间开一朵花
function lotus(): PropShape {
  const parts = [
    part(tube(0.95, 0.95, 0.05, 8), 0x4f9a62, { p: [0, 0.02, 0] }),
    part(tube(0.7, 0.7, 0.05, 8), 0x62ab70, { p: [1.4, 0.02, 0.6] }),
    part(tube(0.55, 0.55, 0.05, 7), 0x4f9a62, { p: [-0.9, 0.02, 1.2] }),
  ];
  for (let k = 0; k < 6; k += 1) {
    const angle = (k / 6) * Math.PI * 2;
    parts.push(
      part(cone(0.16, 0.5, 4), k % 2 ? 0xf7a8c8 : 0xfbd0de, {
        p: [Math.cos(angle) * 0.16, 0.26, Math.sin(angle) * 0.16],
        r: [Math.sin(angle) * 0.5, 0, -Math.cos(angle) * 0.5],
      }),
    );
  }
  parts.push(part(blob(0.1, 0), 0xfde27a, { p: [0, 0.32, 0] }));
  return { lit: join(parts) };
}

// 挺出水面的一朵荷花：一根细茎顶着花，旁边两片立起来的荷叶
function lotusBloom(): PropShape {
  const parts = [
    part(tube(0.04, 0.05, 1.3, 5), 0x4f9a62, { p: [0, 0.65, 0] }),
    part(tube(0.04, 0.05, 0.9, 5), 0x4f9a62, { p: [0.7, 0.45, 0.3], r: [0, 0, -0.15] }),
    part(tube(0.8, 0.1, 0.12, 8), 0x62ab70, { p: [0.78, 0.92, 0.3], r: [0.2, 0, -0.25] }),
    part(tube(0.04, 0.05, 0.6, 5), 0x4f9a62, { p: [-0.6, 0.3, -0.4], r: [0, 0, 0.2] }),
    part(tube(0.62, 0.1, 0.1, 8), 0x4f9a62, { p: [-0.68, 0.62, -0.4], r: [-0.15, 0, 0.3] }),
    part(blob(0.12, 0), 0xfde27a, { p: [0, 1.36, 0] }),
  ];
  for (let ring = 0; ring < 2; ring += 1) {
    for (let k = 0; k < 6; k += 1) {
      const angle = (k / 6) * Math.PI * 2 + ring * 0.5;
      const lean = 0.45 + ring * 0.45;
      parts.push(
        part(cone(0.17, 0.6, 4), ring ? 0xf7a8c8 : 0xfbd0de, {
          p: [
            Math.cos(angle) * 0.2 * (1 + ring),
            1.42 - ring * 0.08,
            Math.sin(angle) * 0.2 * (1 + ring),
          ],
          r: [Math.sin(angle) * lean, 0, -Math.cos(angle) * lean],
        }),
      );
    }
  }
  return { lit: join(parts) };
}

// 水边的一丛芦苇，几根顶上带着褐色的蒲棒
function reeds(): PropShape {
  const random = mulberry32(517);
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 9; i += 1) {
    const x = (random() - 0.5) * 1.8;
    const z = (random() - 0.5) * 1.8;
    const tall = 1.4 + random() * 1.4;
    const tilt = (random() - 0.5) * 0.3;
    parts.push(
      part(cone(0.07, tall, 4), i % 2 ? 0x6fa860 : 0x8cbc6e, {
        p: [x, tall / 2, z],
        r: [tilt, 0, tilt],
      }),
    );
    if (i % 3 === 0)
      parts.push(
        part(tube(0.09, 0.09, 0.42, 6), 0x7a4a2a, { p: [x + tilt * 0.3, tall * 0.92, z] }),
      );
  }
  return { lit: join(parts) };
}

// 成群飞的东西不走普通景物那一套：每只单独算位置，翅膀单独扇
export type FlockKind = 'birds' | 'gulls' | 'eagles' | 'bats';
const BIRDS: Record<
  FlockKind,
  {
    body: number;
    head: number;
    wing: number;
    tip: number;
    beak: number;
    tail: number;
    span: number;
    chord: number;
  }
> = {
  gulls: {
    body: 0xfdfaf2,
    head: 0xfdfaf2,
    wing: 0xdfe4ea,
    tip: 0x3a3d52,
    beak: 0xf2a23a,
    tail: 0xfdfaf2,
    span: 1,
    chord: 0.46,
  },
  birds: {
    body: 0x3a3d52,
    head: 0x3a3d52,
    wing: 0x4a4d64,
    tip: 0x2b2d3a,
    beak: 0xf2c14e,
    tail: 0x2b2d3a,
    span: 0.8,
    chord: 0.42,
  },
  eagles: {
    body: 0x5a4030,
    head: 0xfdf6ea,
    wing: 0x6b4c38,
    tip: 0x3a2a20,
    beak: 0xf2c14e,
    tail: 0xfdf6ea,
    span: 1.5,
    chord: 0.74,
  },
  bats: {
    body: 0x2a2440,
    head: 0x2a2440,
    wing: 0x3d3560,
    tip: 0x2a2440,
    beak: 0x2a2440,
    tail: 0x2a2440,
    span: 0.8,
    chord: 0.72,
  },
};

// 一只鸟：身子朝 -z；翅膀单独一块（这是右翅，根在原点、往 +x 伸，分三截往后掠），左翅是它的镜像
export function buildBird(kind: FlockKind): {
  body: THREE.BufferGeometry;
  wing: THREE.BufferGeometry;
} {
  const look = BIRDS[kind];
  const body = [
    gem(0.5, look.body, { s: [0.34, 0.3, 1.2] }),
    part(blob(0.17, 0), look.head, { p: [0, 0.07, -0.56] }),
    part(cone(0.06, 0.24, 4), look.beak, { p: [0, 0.05, -0.8], r: [-Math.PI / 2, 0, 0] }),
    gem(0.5, look.tail, { p: [0, 0.02, 0.66], s: [0.42, 0.05, 0.5] }),
  ];
  // 蝙蝠多两只尖耳朵
  if (kind === 'bats')
    for (const side of [-1, 1])
      body.push(part(cone(0.06, 0.18, 3), look.body, { p: [side * 0.09, 0.22, -0.54] }));
  const span = look.span;
  const wing = [
    gem(0.5, look.wing, { p: [0.45 * span, 0, 0.02], s: [0.95 * span, 0.05, look.chord] }),
    gem(0.5, look.wing, {
      p: [1.05 * span, 0, 0.1],
      r: [0, -0.3, 0],
      s: [0.9 * span, 0.045, look.chord * 0.8],
    }),
    gem(0.5, look.tip, {
      p: [1.5 * span, 0, 0.24],
      r: [0, -0.5, 0],
      s: [0.5 * span, 0.04, look.chord * 0.5],
    }),
  ];
  return { body: join(body), wing: join(wing) };
}

// 水面上漂着的一盏河灯：木头小托盘上一只暖色的纸灯笼
function lanternFloat(): PropShape {
  return {
    lit: join([part(box(0.9, 0.12, 0.9), 0x6a4a32, { p: [0, 0.06, 0] })]),
    glow: join([
      part(tube(0.3, 0.26, 0.6, 6), 0xffc46a, { p: [0, 0.45, 0] }),
      part(cone(0.32, 0.22, 6), 0xff8a4a, { p: [0, 0.86, 0] }),
    ]),
  };
}

const BUILDERS: Record<PropKind, () => PropShape> = {
  lanternFloat,
  flowerPink: () => flowers(0xf58fb2, 0xfde3ec),
  flowerYellow: () => flowers(0xf7cf4a, 0xfff3c2),
  flowerBlue: () => flowers(0x7fa8f2, 0xdfe9ff),
  sailboat,
  parasol,
  surfboard,
  sailboatLit,
  stoneLantern,
  mushroom,
  hay,
  pumpkin,
  flagRed: () => flag(0xe5604a),
  flagBlue: () => flag(0x4f8fe0),
  kite: () => kite(0xe5604a, 0xf2c14e),
  shroomGlow: () => shroomGlow(),
  lotusBloom: () => lotusBloom(),
  reeds: () => reeds(),
  lotus: () => lotus(),
};

export function buildProp(kind: PropKind): PropShape {
  return BUILDERS[kind]();
}

// 一圈花瓣（或者一把扇骨）立在竖着的平面里：鱼和纪念品都是绕竖轴转的，转起来像一枚硬币。
// angles 是每一瓣朝哪个方向（弧度）
function petals(
  angles: number[],
  hex: number,
  length: number,
  width: number,
): THREE.BufferGeometry[] {
  return angles.map((angle) =>
    part(new THREE.OctahedronGeometry(0.5, 0), hex, {
      p: [Math.cos(angle) * length * 0.5, Math.sin(angle) * length * 0.5, 0],
      r: [0, 0, angle],
      s: [length, width, 0.16],
    }),
  );
}

const around = (count: number, turn = 0) =>
  Array.from({ length: count }, (_, i) => (i / count) * Math.PI * 2 + turn);
const fan = (count: number, from: number, to: number) =>
  Array.from({ length: count }, (_, i) => from + ((to - from) * i) / (count - 1));
const disc = (radius: number, hex: number) => part(blob(radius, 0), hex, { s: [1, 1, 0.5] });
const gem = (
  radius: number,
  hex: number,
  place: {
    p?: [number, number, number];
    r?: [number, number, number];
    s?: [number, number, number] | number;
  } = {},
) => part(new THREE.OctahedronGeometry(radius, 0), hex, place);

const TOKENS: Record<TokenKind, () => THREE.BufferGeometry[]> = {
  shell: () => [
    ...petals(fan(5, 0.5, Math.PI - 0.5), 0xffd9c2, 0.6, 0.3),
    ...petals(fan(4, 0.76, Math.PI - 0.76), 0xff9f8a, 0.52, 0.14),
    part(blob(0.16, 0), 0xfff2e0, { p: [0, -0.02, 0] }),
  ],
  sunflower: () => [...petals(around(10), 0xf7c93a, 0.46, 0.2), disc(0.2, 0x7a4a24)],
  blossom: () => [...petals(around(5, Math.PI / 2), 0xf9a8c4, 0.42, 0.34), disc(0.11, 0xfde27a)],
  pinecone: () => [
    part(cone(0.3, 0.36, 6), 0x8a5d40, { p: [0, -0.2, 0] }),
    part(cone(0.26, 0.34, 6), 0x9a6b4a, { p: [0, 0, 0] }),
    part(cone(0.2, 0.32, 6), 0xa9785c, { p: [0, 0.2, 0] }),
    part(cone(0.12, 0.26, 6), 0xb98a66, { p: [0, 0.38, 0] }),
  ],
  maple: () => [
    ...petals(fan(5, 0.2, Math.PI - 0.2), 0xe5632e, 0.54, 0.26),
    part(box(0.05, 0.34, 0.05), 0x9a4a24, { p: [0, -0.18, 0] }),
    disc(0.14, 0xf2933a),
  ],
  turquoise: () => [
    gem(0.4, 0x3fd0c0, { s: [0.9, 1.2, 0.9] }),
    part(new THREE.TorusGeometry(0.42, 0.05, 4, 12), 0xffd84a, { r: [Math.PI / 2, 0, 0] }),
  ],
  coconut: () => [
    part(blob(0.36, 1), 0x9a6b4a),
    part(blob(0.06, 0), 0x3a2a20, { p: [0.1, 0.2, 0.26] }),
    part(blob(0.06, 0), 0x3a2a20, { p: [-0.1, 0.2, 0.26] }),
    part(blob(0.06, 0), 0x3a2a20, { p: [0, 0.06, 0.33] }),
    ...petals(fan(3, 0.6, Math.PI - 0.6), 0x4fae5a, 0.4, 0.14).map((leaf) =>
      leaf.translate(0, 0.3, 0),
    ),
  ],
  starfish: () => [...petals(around(5, Math.PI / 2), 0xff8a5c, 0.52, 0.22), disc(0.17, 0xffb07c)],
  note: () => [
    part(blob(0.2, 0), 0xff6fb5, { p: [-0.12, -0.3, 0], s: [1.25, 0.9, 0.6] }),
    part(box(0.07, 0.72, 0.07), 0xff6fb5, { p: [0.1, 0.04, 0] }),
    part(box(0.3, 0.14, 0.07), 0x8ee6ff, { p: [0.24, 0.33, 0], r: [0, 0, -0.35] }),
  ],
  snowflake: () => [
    ...petals(around(6), 0xdff4ff, 0.52, 0.1),
    ...petals(around(6, Math.PI / 6), 0xffffff, 0.3, 0.08),
    disc(0.09, 0xffffff),
  ],
  icegem: () => [
    gem(0.4, 0xa8e4ff, { s: [0.7, 1.4, 0.7] }),
    gem(0.22, 0xe6f8ff, { p: [0.3, -0.26, 0], r: [0, 0, -0.5], s: [0.7, 1.3, 0.7] }),
    gem(0.2, 0xcfeeff, { p: [-0.28, -0.3, 0], r: [0, 0, 0.5], s: [0.7, 1.2, 0.7] }),
  ],
  balloon: () => [
    part(blob(0.34, 1), 0xff6f61, { p: [0, 0.16, 0], s: [1, 1.2, 1] }),
    part(cone(0.07, 0.1, 4), 0xff6f61, { p: [0, -0.28, 0] }),
    part(box(0.03, 0.34, 0.03), 0xfdf6ea, { p: [0, -0.5, 0] }),
  ],
  feather: () => [
    gem(0.5, 0xa9744a, { p: [0.04, 0.1, 0], r: [0, 0, -0.3], s: [0.42, 1.4, 0.14] }),
    gem(0.5, 0xfdf6ea, { p: [-0.1, 0.5, 0], r: [0, 0, -0.3], s: [0.26, 0.5, 0.14] }),
    part(box(0.04, 0.5, 0.04), 0xfdf6ea, { p: [0.22, -0.5, 0], r: [0, 0, -0.3] }),
  ],
  lotus: () => [
    ...petals(around(8, Math.PI / 8), 0xf7a8c8, 0.46, 0.2),
    ...petals(around(8), 0xfbd0de, 0.3, 0.16),
    disc(0.12, 0xfde27a),
  ],
  cloud: () => [
    part(blob(0.3, 1), 0xffffff, { p: [0, 0.06, 0] }),
    part(blob(0.22, 1), 0xeef6ff, { p: [-0.3, -0.03, 0] }),
    part(blob(0.24, 1), 0xeef6ff, { p: [0.3, -0.03, 0] }),
    part(blob(0.18, 1), 0xdcecff, { p: [0.12, 0.26, 0] }),
  ],
  crystal: () => [
    gem(0.4, 0xb48cff, { s: [0.62, 1.5, 0.62] }),
    gem(0.26, 0xd0b4ff, { p: [0.3, -0.24, 0], r: [0, 0, -0.55], s: [0.6, 1.3, 0.6] }),
    gem(0.24, 0x9a78f0, { p: [-0.28, -0.28, 0], r: [0, 0, 0.5], s: [0.6, 1.2, 0.6] }),
  ],
};

// 场景自己的纪念品：每种只有巴掌大，自己发光，远远就看得见
export function buildToken(kind: TokenKind): THREE.BufferGeometry {
  return join(TOKENS[kind]());
}

// 辣椒：弯弯的一根红的，顶上一截绿蒂。吃了一小段时间里冲刺条不掉
export function buildChili(): THREE.BufferGeometry {
  return join([
    part(tube(0.17, 0.2, 0.3, 6), 0xff4a3a, { p: [0, 0.22, 0] }),
    part(tube(0.2, 0.15, 0.32, 6), 0xff4a3a, { p: [0.03, -0.06, 0], r: [0, 0, 0.18] }),
    part(tube(0.15, 0.08, 0.3, 6), 0xf23a2e, { p: [0.12, -0.32, 0], r: [0, 0, 0.5] }),
    part(cone(0.08, 0.24, 6), 0xe0322a, { p: [0.27, -0.52, 0], r: [0, 0, 0.85 + Math.PI] }),
    part(tube(0.05, 0.1, 0.2, 5), 0x4fae5a, { p: [-0.03, 0.46, 0], r: [0, 0, 0.3] }),
    part(new THREE.TorusGeometry(0.17, 0.04, 4, 8), 0x62c26a, {
      p: [0, 0.37, 0],
      r: [Math.PI / 2, 0, 0],
    }),
  ]);
}

// 磁铁：一块红色的马蹄铁，两只脚尖是银白色的，中间夹着两道小闪光
export function buildMagnet(): THREE.BufferGeometry {
  return join([
    part(new THREE.TorusGeometry(0.34, 0.12, 6, 12, Math.PI), 0xe5604a, { p: [0, 0.12, 0] }),
    part(box(0.24, 0.32, 0.24), 0xe5604a, { p: [-0.34, -0.04, 0] }),
    part(box(0.24, 0.32, 0.24), 0xe5604a, { p: [0.34, -0.04, 0] }),
    part(box(0.25, 0.16, 0.25), 0xeef2fa, { p: [-0.34, -0.28, 0] }),
    part(box(0.25, 0.16, 0.25), 0xeef2fa, { p: [0.34, -0.28, 0] }),
    part(box(0.05, 0.22, 0.05), 0xffe27a, { p: [-0.12, -0.42, 0], r: [0, 0, 0.5] }),
    part(box(0.05, 0.22, 0.05), 0xffe27a, { p: [0.12, -0.42, 0], r: [0, 0, -0.5] }),
  ]);
}

// 火箭（超级加速，用户要的「持续时间短」的那种）：白色的身子、红色的尖头、三片青色的尾翼，屁股后面一团黄火
export function buildRocket(): THREE.BufferGeometry {
  const parts = [
    part(tube(0.17, 0.17, 0.62, 8), 0xf6f8ff, { p: [0, 0.05, 0] }),
    part(cone(0.17, 0.32, 8), 0xe5604a, { p: [0, 0.52, 0] }),
    part(tube(0.18, 0.18, 0.06, 8), 0x4fc3ff, { p: [0, 0.2, 0] }),
    part(cone(0.13, 0.34, 6), 0xffc24a, { p: [0, -0.42, 0], r: [Math.PI, 0, 0] }),
  ];
  for (let k = 0; k < 3; k += 1) {
    const angle = (k / 3) * Math.PI * 2;
    parts.push(
      part(box(0.04, 0.3, 0.22), 0x4fc3ff, {
        p: [Math.cos(angle) * 0.2, -0.18, Math.sin(angle) * 0.2],
        r: [0, -angle, 0],
      }),
    );
  }
  // 斜着摆，像正往前上方飞
  return join(parts.map((geometry) => geometry.rotateZ(-0.5)));
}

// 小鱼：头朝 +x，后面一片尾巴。每个场景的鱼样子不一样（用户要求）：普通的、圆滚滚的、细长的、又高又扁的
export function buildFish(
  body: number,
  fin: number,
  form: FishForm = 'plain',
): THREE.BufferGeometry {
  const eye = (x: number, y: number, z: number) => [
    part(blob(0.05, 0), 0x2b2d33, { p: [x, y, z] }),
    part(blob(0.05, 0), 0x2b2d33, { p: [x, y, -z] }),
  ];
  const tail = (x: number, size = 1) =>
    part(cone(0.24 * size, 0.36 * size, 3), fin, {
      p: [x, 0, 0],
      r: [0, 0, -Math.PI / 2],
      s: [1, 1, 0.3],
    });
  if (form === 'round') {
    // 圆滚滚的：一个球，背上一片小鳍，两边各一片小胸鳍
    return join([
      part(blob(0.36, 1), body, { s: [1.2, 1.1, 0.8] }),
      tail(-0.54, 0.9),
      part(cone(0.14, 0.24, 3), fin, { p: [-0.04, 0.42, 0], s: [1, 1, 0.3] }),
      part(cone(0.1, 0.2, 3), fin, { p: [0.06, -0.12, 0.3], r: [1.2, 0, 0], s: [1, 1, 0.3] }),
      part(cone(0.1, 0.2, 3), fin, { p: [0.06, -0.12, -0.3], r: [-1.2, 0, 0], s: [1, 1, 0.3] }),
      ...eye(0.3, 0.1, 0.2),
    ]);
  }
  if (form === 'long') {
    // 细长的：身子拉得很长，背上腹下各一片小鳍
    return join([
      part(new THREE.OctahedronGeometry(0.34, 0), body, { s: [2.4, 0.66, 0.46] }),
      tail(-0.9, 0.85),
      part(cone(0.1, 0.2, 3), fin, { p: [-0.1, 0.24, 0], s: [1, 1, 0.3] }),
      part(cone(0.08, 0.16, 3), fin, { p: [-0.2, -0.22, 0], r: [0, 0, Math.PI], s: [1, 1, 0.3] }),
      ...eye(0.5, 0.05, 0.1),
    ]);
  }
  if (form === 'tall') {
    // 又高又扁的：身子是立着的菱形，背鳍和腹鳍都拖得很长
    return join([
      part(new THREE.OctahedronGeometry(0.34, 0), body, { s: [1.3, 1.4, 0.4] }),
      tail(-0.56, 0.9),
      part(cone(0.14, 0.5, 3), fin, { p: [-0.12, 0.52, 0], r: [0, 0, 0.5], s: [1, 1, 0.3] }),
      part(cone(0.14, 0.5, 3), fin, {
        p: [-0.12, -0.52, 0],
        r: [0, 0, Math.PI - 0.5],
        s: [1, 1, 0.3],
      }),
      ...eye(0.24, 0.08, 0.1),
    ]);
  }
  return join([
    part(new THREE.OctahedronGeometry(0.34, 0), body, { s: [1.7, 1, 0.5] }),
    tail(-0.68),
    ...eye(0.3, 0.07, 0.11),
  ]);
}

// 半空中的奖励圈：一个金色的大环套一个细白环，迎着来路立着
export function buildRing(): THREE.BufferGeometry {
  return join([
    part(new THREE.TorusGeometry(1.5, 0.11, 6, 22), 0xffd84a),
    part(new THREE.TorusGeometry(1.22, 0.04, 4, 22), 0xfff6d0),
  ]);
}

// 能量罐：一颗发蓝光的菱形，腰上一圈白
export function buildBolt(): THREE.BufferGeometry {
  return join([
    part(new THREE.OctahedronGeometry(0.36, 0), 0x4fc3ff, { s: [0.72, 1.3, 0.72] }),
    part(new THREE.TorusGeometry(0.34, 0.045, 4, 10), 0xf2fbff, { r: [Math.PI / 2, 0, 0] }),
  ]);
}

// 加速带：贴在路面上的一块深色底板，上面三道朝前的箭头
export function buildPad(length: number, width: number): THREE.BufferGeometry {
  const half = width / 2;
  const position: number[] = [];
  const color: number[] = [];
  // 四个角按 左后、右后、右前、左前 给，面才朝上
  const quad = (points: number[][], hex: number, y: number) => {
    const [a, b, c, d] = points;
    for (const [x, z] of [a, b, c, a, c, d]) position.push(x, y, z);
    tint.setHex(hex);
    for (let i = 0; i < 6; i += 1) color.push(tint.r, tint.g, tint.b);
  };
  quad(
    [
      [-half, 0],
      [half, 0],
      [half, -length],
      [-half, -length],
    ],
    0x1d5f7a,
    0.03,
  );
  const arm = half * 0.82;
  const count = 3;
  for (let k = 0; k < count; k += 1) {
    const z = -(0.9 + k * ((length - 1.4) / count)) - 1.2;
    const hex = k % 2 === 0 ? 0x7fe9ff : 0xf2fbff;
    quad(
      [
        [-arm, z + 1.9],
        [0, z + 0.7],
        [0, z],
        [-arm, z + 1.2],
      ],
      hex,
      0.05,
    );
    quad(
      [
        [0, z + 0.7],
        [arm, z + 1.9],
        [arm, z + 1.2],
        [0, z],
      ],
      hex,
      0.05,
    );
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  geometry.computeVertexNormals();
  return geometry;
}

// 弹簧垫：深色的框，四角四根弹簧，上面一块黄色的蹦床面，中间一个粉色的圆
export function buildSpring(length: number, width: number): THREE.BufferGeometry {
  const z = -length / 2;
  const parts = [
    part(box(width, 0.1, length), 0x2b2d3a, { p: [0, 0.05, z] }),
    part(box(width - 0.3, 0.07, length - 0.3), 0xf2c14e, { p: [0, 0.34, z] }),
    part(tube(0.85, 0.85, 0.03, 14), 0xff6fa0, { p: [0, 0.39, z] }),
    part(tube(0.42, 0.42, 0.03, 14), 0xfdf6ea, { p: [0, 0.41, z] }),
  ];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      parts.push(
        part(tube(0.11, 0.11, 0.26, 6), 0xd9dcf0, {
          p: [sx * (width / 2 - 0.22), 0.21, z + sz * (length / 2 - 0.22)],
        }),
      );
    }
  }
  return join(parts);
}

// 路障：两只脚撑着一块红白相间的横板，板上两盏小灯
export function buildObstacle(width: number): {
  lit: THREE.BufferGeometry;
  glow: THREE.BufferGeometry;
} {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    parts.push(
      part(box(0.1, 1.05, 0.1), 0x4a4c5c, {
        p: [side * (width / 2 - 0.3), 0.52, 0.22],
        r: [0.38, 0, 0],
      }),
    );
    parts.push(
      part(box(0.1, 1.05, 0.1), 0x4a4c5c, {
        p: [side * (width / 2 - 0.3), 0.52, -0.22],
        r: [-0.38, 0, 0],
      }),
    );
  }
  const stripes = 8;
  for (let i = 0; i < stripes; i += 1) {
    const x = -width / 2 + (i + 0.5) * (width / stripes);
    parts.push(
      part(box(width / stripes, 0.34, 0.08), i % 2 ? 0xfdf6ea : 0xe5604a, { p: [x, 0.92, 0] }),
    );
    parts.push(
      part(box(width / stripes, 0.2, 0.08), i % 2 ? 0xe5604a : 0xfdf6ea, { p: [x, 0.45, 0] }),
    );
  }
  const lamps = [-1, 1].map((side) =>
    part(blob(0.11, 0), 0xffc24a, { p: [side * (width / 2 - 0.3), 1.2, 0] }),
  );
  return { lit: join(parts), glow: join(lamps) };
}

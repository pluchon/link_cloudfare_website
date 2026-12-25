import { mulberry32 } from '@shared/utils/prng';
import * as THREE from 'three';
import { AZIMUTH_LABELS, STAR_NODES, type StarNodeSpec } from './nodes';
import galaxyDiscFragment from './shaders/galaxyDisc.frag.glsl?raw';
import galaxyDiscVertex from './shaders/galaxyDisc.vert.glsl?raw';
import gridFragment from './shaders/grid.frag.glsl?raw';
import gridVertex from './shaders/grid.vert.glsl?raw';
import stalkFragment from './shaders/stalk.frag.glsl?raw';
import stalkVertex from './shaders/stalk.vert.glsl?raw';
import starFragment from './shaders/star.frag.glsl?raw';
import starVertex from './shaders/star.vert.glsl?raw';
import veilFragment from './shaders/veil.frag.glsl?raw';
import veilVertex from './shaders/veil.vert.glsl?raw';

function gaussian(rand: () => number) {
  const u = Math.max(rand(), 1e-6);
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export interface MiniPoint {
  x: number;
  y: number;
  z: number;
  color: string;
}

export interface StarMapHandle {
  group: THREE.Group;
  polarDots: THREE.Vector3[];
  miniPoints: MiniPoint[];
  setOpacity: (opacity: number, time: number, pixelRatio: number) => void;
  dispose: () => void;
}

export function buildStarMap(lite: boolean): StarMapHandle {
  const activeNodes = STAR_NODES;
  const rand = mulberry32(20261117);
  const group = new THREE.Group();
  group.visible = false;

  // 1. 清晰分层的天文水平参考盘
  const gridUniforms = {
    uOpacity: { value: 0 },
    uTime: { value: 0 },
  };
  const gridGeo = new THREE.PlaneGeometry(348, 348, 1, 1);
  gridGeo.rotateX(-Math.PI / 2);
  const gridMat = new THREE.ShaderMaterial({
    vertexShader: gridVertex,
    fragmentShader: gridFragment,
    uniforms: gridUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const gridMesh = new THREE.Mesh(gridGeo, gridMat);
  gridMesh.frustumCulled = false;
  group.add(gridMesh);

  // 斯隆长城主拱脊线参数函数（更高耸绵延的十亿光年巨壁骨架，横贯南北天幕）
  const sloanSpine = (u: number): [number, number, number] => {
    const t = u * 2 - 1;
    const x = t * 154 + Math.sin(t * 2.3) * 20;
    const y = 62 + Math.sin(t * 2.1 + 0.4) * 22 + Math.cos(t * 4.0) * 9;
    const z = -104 - Math.cos(t * 1.45) * 32 + Math.sin(t * 2.8) * 12;
    return [x, y, z];
  };

  // 拉尼亚凯亚四条星际引力流弧线：串联中心基地与四个外围核心星系枢纽（标签 / 画廊 / 关于 / 游戏）
  const laniakeaStream = (branch: number, t: number): [number, number, number] => {
    if (branch === 0) {
      return [
        THREE.MathUtils.lerp(-8, 88, t) + Math.sin(t * 3.8) * 7,
        THREE.MathUtils.lerp(4, 76, t) + Math.sin(t * Math.PI) * 14,
        THREE.MathUtils.lerp(6, -114, t) - Math.sin(t * 2.4) * 9,
      ];
    }
    if (branch === 1) {
      return [
        THREE.MathUtils.lerp(-112, 8, t) + Math.cos(t * 3.2) * 7,
        THREE.MathUtils.lerp(12, 48, t) + Math.sin(t * 3.1) * 9,
        THREE.MathUtils.lerp(42, -84, t) + Math.sin(t * 2.5) * 9,
      ];
    }
    if (branch === 2) {
      return [
        THREE.MathUtils.lerp(10, 112, t) + Math.sin(t * 3.0) * 6,
        THREE.MathUtils.lerp(-4, -68, t) - Math.sin(t * Math.PI) * 10,
        THREE.MathUtils.lerp(-2, 64, t) - Math.sin(t * 2.4) * 8,
      ];
    }
    return [
      THREE.MathUtils.lerp(-8, -114, t) + Math.cos(t * 2.8) * 6,
      THREE.MathUtils.lerp(-2, -44, t) - Math.sin(t * Math.PI) * 6,
      THREE.MathUtils.lerp(2, 58, t) + Math.sin(t * 2.4) * 7,
    ];
  };

  // 2. 体积感三维星际丝状星云带（沿斯隆长城与拉尼亚凯亚脊线布置交错丝巾面，消除离散“碎屑感”）
  interface VeilSeg {
    pos: THREE.Vector3;
    dir: THREE.Vector3;
    len: number;
    wid: number;
    roll: number;
    warm: string;
    cool: string;
    seed: number;
    gain: number;
  }

  const veils: VeilSeg[] = [];
  const sloanVeilCount = lite ? 34 : 68;
  for (let i = 0; i < sloanVeilCount; i++) {
    const u = (i + 0.5) / sloanVeilCount;
    const p0 = new THREE.Vector3(...sloanSpine(Math.max(u - 0.02, 0)));
    const p1 = new THREE.Vector3(...sloanSpine(Math.min(u + 0.02, 1)));
    const dir = p1.clone().sub(p0).normalize();
    const pos = new THREE.Vector3(...sloanSpine(u)).add(
      new THREE.Vector3((rand() - 0.5) * 8, (rand() - 0.5) * 7, (rand() - 0.5) * 7),
    );
    const knotBoost = 0.72 + 0.45 * Math.sin(u * Math.PI * 4.0) ** 2;
    // 玫瑰金-珊瑚氢电离丝带 + 冰青蓝氧电离丝带
    const warmPalette = ['#e8685c', '#f2946e', '#d678b8'];
    const coolPalette = ['#5cb8ff', '#7ce2ff', '#7d92ff'];
    veils.push({
      pos,
      dir,
      len: 26 + rand() * 18,
      wid: 14 + rand() * 11,
      roll: (i * 1.18) % Math.PI,
      warm: warmPalette[i % warmPalette.length],
      cool: coolPalette[i % coolPalette.length],
      seed: i * 0.37,
      gain: (lite ? 0.36 : 0.29) * knotBoost,
    });
  }

  const streamVeilPerBranch = lite ? 8 : 15;
  const streamWarm = ['#7ce8bd', '#e284bc', '#eb986c', '#ff9b78'];
  const streamCool = ['#6cbdff', '#8a9eff', '#5dd6ff', '#8ea0ff'];
  for (let branch = 0; branch < 4; branch++) {
    for (let i = 0; i < streamVeilPerBranch; i++) {
      const t = (i + 0.5) / streamVeilPerBranch;
      const p0 = new THREE.Vector3(...laniakeaStream(branch, Math.max(t - 0.025, 0)));
      const p1 = new THREE.Vector3(...laniakeaStream(branch, Math.min(t + 0.025, 1)));
      const dir = p1.clone().sub(p0).normalize();
      const pos = new THREE.Vector3(...laniakeaStream(branch, t)).add(
        new THREE.Vector3((rand() - 0.5) * 6, (rand() - 0.5) * 5, (rand() - 0.5) * 6),
      );
      veils.push({
        pos,
        dir,
        len: 22 + rand() * 14,
        wid: 11 + rand() * 8,
        roll: ((branch * 2 + i) * 1.15) % Math.PI,
        warm: streamWarm[branch],
        cool: streamCool[branch],
        seed: 40 + branch * 17 + i * 0.41,
        gain: lite ? 0.24 : 0.2,
      });
    }
  }

  // 五座交互中心外围也点亮柔和深空星云晕（令核心星系与纤维丝自然焊接）
  const hubVeils: [StarNodeSpec, string, string][] = [
    [STAR_NODES[0], '#ffb46e', '#6ea4ff'],
    [STAR_NODES[1], '#6ee7b7', '#7dd3fc'],
    [STAR_NODES[2], '#f078b0', '#7ca8ff'],
    [STAR_NODES[3], '#ff9671', '#8b9cf6'],
    [STAR_NODES[4], '#ffd078', '#52dcff'],
  ];
  for (let i = 0; i < hubVeils.length; i++) {
    const [node, warm, cool] = hubVeils[i];
    for (let k = 0; k < 2; k++) {
      veils.push({
        pos: new THREE.Vector3(...node.position),
        dir: new THREE.Vector3(
          Math.cos(i + k * 1.4),
          0.35 * (k - 0.5),
          Math.sin(i + k * 1.4),
        ).normalize(),
        len: 28,
        wid: 22,
        roll: k * 1.35 + i * 0.5,
        warm,
        cool,
        seed: 95 + i * 3 + k,
        gain: 0.22,
      });
    }
  }

  // 天球坐标盘之外（r = 175..265）的遥远背景宇宙网余晖丝带，打破「圆盘边界感」，拉开深空大尺度纵深
  const outerVeilCount = lite ? 8 : 16;
  for (let i = 0; i < outerVeilCount; i++) {
    const ang = (i / outerVeilCount) * Math.PI * 2 + 0.2;
    const rad = 185 + rand() * 82;
    const y = (rand() - 0.5) * 110;
    veils.push({
      pos: new THREE.Vector3(Math.cos(ang) * rad, y, Math.sin(ang) * rad),
      dir: new THREE.Vector3(-Math.sin(ang), (rand() - 0.5) * 0.4, Math.cos(ang)).normalize(),
      len: 48 + rand() * 28,
      wid: 22 + rand() * 14,
      roll: (i * 0.9) % Math.PI,
      warm: i % 2 === 0 ? '#a85a7a' : '#7b68b4',
      cool: i % 2 === 0 ? '#4d78cc' : '#4a98c8',
      seed: 130 + i * 0.83,
      gain: 0.14,
    });
  }

  const veilCount = veils.length;
  const veilGeo = new THREE.PlaneGeometry(1, 1);
  const veilWarmAttr = new Float32Array(veilCount * 3);
  const veilCoolAttr = new Float32Array(veilCount * 3);
  const veilSeedAttr = new Float32Array(veilCount);
  const veilGainAttr = new Float32Array(veilCount);
  const vCol = new THREE.Color();

  for (let i = 0; i < veilCount; i++) {
    const v = veils[i];
    const i3 = i * 3;
    vCol.set(v.warm);
    veilWarmAttr[i3] = vCol.r;
    veilWarmAttr[i3 + 1] = vCol.g;
    veilWarmAttr[i3 + 2] = vCol.b;
    vCol.set(v.cool);
    veilCoolAttr[i3] = vCol.r;
    veilCoolAttr[i3 + 1] = vCol.g;
    veilCoolAttr[i3 + 2] = vCol.b;
    veilSeedAttr[i] = v.seed;
    veilGainAttr[i] = v.gain;
  }
  veilGeo.setAttribute('aVeilWarm', new THREE.InstancedBufferAttribute(veilWarmAttr, 3));
  veilGeo.setAttribute('aVeilCool', new THREE.InstancedBufferAttribute(veilCoolAttr, 3));
  veilGeo.setAttribute('aVeilSeed', new THREE.InstancedBufferAttribute(veilSeedAttr, 1));
  veilGeo.setAttribute('aVeilGain', new THREE.InstancedBufferAttribute(veilGainAttr, 1));

  const veilUniforms = {
    uTime: { value: 0 },
    uOpacity: { value: 0 },
  };
  const veilMat = new THREE.ShaderMaterial({
    vertexShader: veilVertex,
    fragmentShader: veilFragment,
    uniforms: veilUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const veilMesh = new THREE.InstancedMesh(veilGeo, veilMat, veilCount);
  veilMesh.frustumCulled = false;

  const xAxis = new THREE.Vector3(1, 0, 0);
  const qAlign = new THREE.Quaternion();
  const qRoll = new THREE.Quaternion();
  const mTmp = new THREE.Matrix4();
  const sTmp = new THREE.Vector3();

  for (let i = 0; i < veilCount; i++) {
    const v = veils[i];
    qAlign.setFromUnitVectors(xAxis, v.dir);
    qRoll.setFromAxisAngle(v.dir, v.roll);
    qRoll.multiply(qAlign);
    sTmp.set(v.len, v.wid, 1);
    mTmp.compose(v.pos, qRoll, sTmp);
    veilMesh.setMatrixAt(i, mTmp);
  }
  veilMesh.instanceMatrix.needsUpdate = true;
  group.add(veilMesh);

  // 3. 纤细连续的宇宙网骨骼引力丝线（贯穿斯隆长城与拉尼亚凯亚流，与星云带轻柔贴合）
  const tendrilPositions: number[] = [];
  const tendrilColors: number[] = [];
  const tendrilTops: number[] = [];
  const tendrilSteps = 32;

  const pushTendril = (
    sampler: (t: number) => [number, number, number],
    hex: string,
    jitter: number,
    phase: number,
  ) => {
    vCol.set(hex);
    for (let i = 0; i < tendrilSteps; i++) {
      const t0 = i / tendrilSteps;
      const t1 = (i + 1) / tendrilSteps;
      const p0 = sampler(t0);
      const p1 = sampler(t1);
      const j0 = Math.sin(t0 * Math.PI * 5 + phase) * jitter;
      const j1 = Math.sin(t1 * Math.PI * 5 + phase) * jitter;
      const k0 = Math.cos(t0 * Math.PI * 4 + phase * 1.3) * jitter * 0.7;
      const k1 = Math.cos(t1 * Math.PI * 4 + phase * 1.3) * jitter * 0.7;
      tendrilPositions.push(
        p0[0] + j0,
        p0[1] + k0,
        p0[2] - j0 * 0.5,
        p1[0] + j1,
        p1[1] + k1,
        p1[2] - j1 * 0.5,
      );
      tendrilColors.push(vCol.r, vCol.g, vCol.b, vCol.r, vCol.g, vCol.b);
      const fade0 = Math.sin(t0 * Math.PI);
      const fade1 = Math.sin(t1 * Math.PI);
      tendrilTops.push(fade0, fade1);
    }
  };

  pushTendril(sloanSpine, '#f0a69a', 2.4, 0.2);
  pushTendril(sloanSpine, '#88d4ff', 3.2, 2.1);
  pushTendril(sloanSpine, '#a6b8ff', 2.8, 4.0);
  const branchTendrilColors: [string, string][] = [
    ['#6ee7b7', '#9ae2ff'],
    ['#e49ad0', '#96c4ff'],
    ['#7ecaff', '#ffd6a2'],
    ['#ff9d76', '#a8b6ff'],
  ];
  for (let b = 0; b < 4; b++) {
    pushTendril((t) => laniakeaStream(b, t), branchTendrilColors[b][0], 2.1, b * 1.7);
    pushTendril((t) => laniakeaStream(b, t), branchTendrilColors[b][1], 1.8, b * 1.7 + 2.4);
  }

  const tendrilGeo = new THREE.BufferGeometry();
  tendrilGeo.setAttribute('position', new THREE.Float32BufferAttribute(tendrilPositions, 3));
  tendrilGeo.setAttribute('aColor', new THREE.Float32BufferAttribute(tendrilColors, 3));
  tendrilGeo.setAttribute('aTop', new THREE.Float32BufferAttribute(tendrilTops, 1));
  const tendrilUniforms = {
    uOpacity: { value: 0 },
    uTime: { value: 0 },
    uBaseAlpha: { value: 0.14 },
  };
  const tendrilMat = new THREE.ShaderMaterial({
    vertexShader: stalkVertex,
    fragmentShader: stalkFragment,
    uniforms: tendrilUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const tendrilLines = new THREE.LineSegments(tendrilGeo, tendrilMat);
  tendrilLines.frustumCulled = false;
  group.add(tendrilLines);

  // 4. 精选且尺度协调的 3D 程序化星系群（5 核心枢纽 + 12 伴星系）
  interface GalaxyDef {
    pos: [number, number, number];
    size: number;
    euler: [number, number, number];
    core: string;
    arm: string;
    rim: string;
    type: 0 | 1 | 2;
    seed: number;
  }

  const galaxyDefs: GalaxyDef[] = [
    {
      pos: STAR_NODES[0].position,
      size: 4.2,
      euler: [Math.PI * 0.46, 0.12, 0.18],
      core: '#fff4dc',
      arm: '#ffb464',
      rim: '#94c8ff',
      type: 0,
      seed: 0.12,
    },
    {
      pos: STAR_NODES[1].position,
      size: 15.0,
      euler: [Math.PI * 0.32, -0.24, 0.32],
      core: '#ecfff5',
      arm: '#6ee7b7',
      rim: '#93c5fd',
      type: 2,
      seed: 0.31,
    },
    {
      pos: STAR_NODES[2].position,
      size: 14.5,
      euler: [Math.PI * 0.34, 0.3, -0.22],
      core: '#fff2f8',
      arm: '#ff88be',
      rim: '#c2a6ff',
      type: 0,
      seed: 0.47,
    },
    {
      pos: STAR_NODES[3].position,
      size: 13.8,
      euler: [Math.PI * 0.4, -0.28, -0.18],
      core: '#fff2e4',
      arm: '#ff9671',
      rim: '#a5b4fc',
      type: 0,
      seed: 0.65,
    },
    {
      pos: STAR_NODES[4].position,
      size: 14.5,
      euler: [-Math.PI * 0.36, -0.34, 0.25],
      core: '#fff7de',
      arm: '#62e0ff',
      rim: '#ffd086',
      type: 1,
      seed: 0.83,
    },
  ];

  const palettes: [string, string, string][] = [
    ['#fff4dc', '#ffb673', '#96c8ff'],
    ['#eef6ff', '#82beff', '#ffd69e'],
    ['#fff1f8', '#e29eff', '#94c4ff'],
  ];

  const companionUs = [0.12, 0.28, 0.46, 0.62, 0.78, 0.91];
  for (let i = 0; i < companionUs.length; i++) {
    const [sx, sy, sz] = sloanSpine(companionUs[i]);
    const pal = palettes[i % palettes.length];
    galaxyDefs.push({
      pos: [sx + (rand() - 0.5) * 6, sy + (rand() - 0.5) * 5, sz + (rand() - 0.5) * 5],
      size: 6.2 + rand() * 3.8,
      euler: [(rand() - 0.5) * 2.1, (rand() - 0.5) * 2.2, (rand() - 0.5) * 1.6],
      core: pal[0],
      arm: pal[1],
      rim: pal[2],
      type: (i % 3) as 0 | 1 | 2,
      seed: 1.5 + i * 0.85,
    });
  }
  for (let i = 0; i < 6; i++) {
    const branch = i % 4;
    const t = 0.25 + (i / 6) * 0.62;
    const [lx, ly, lz] = laniakeaStream(branch, t);
    const pal = palettes[(i + 1) % palettes.length];
    galaxyDefs.push({
      pos: [lx + (rand() - 0.5) * 5, ly + (rand() - 0.5) * 4, lz + (rand() - 0.5) * 5],
      size: 5.8 + rand() * 3.4,
      euler: [(rand() - 0.5) * 1.8, (rand() - 0.5) * 2.4, (rand() - 0.5) * 1.5],
      core: pal[0],
      arm: pal[1],
      rim: pal[2],
      type: ((i + 1) % 3) as 0 | 1 | 2,
      seed: 9.2 + i * 0.91,
    });
  }

  const instCount = galaxyDefs.length;
  const instGeo = new THREE.PlaneGeometry(1, 1);
  const instCore = new Float32Array(instCount * 3);
  const instArm = new Float32Array(instCount * 3);
  const instRim = new Float32Array(instCount * 3);
  const instType = new Float32Array(instCount);
  const instSeed = new Float32Array(instCount);

  for (let i = 0; i < instCount; i++) {
    const g = galaxyDefs[i];
    const i3 = i * 3;
    vCol.set(g.core);
    instCore[i3] = vCol.r;
    instCore[i3 + 1] = vCol.g;
    instCore[i3 + 2] = vCol.b;
    vCol.set(g.arm);
    instArm[i3] = vCol.r;
    instArm[i3 + 1] = vCol.g;
    instArm[i3 + 2] = vCol.b;
    vCol.set(g.rim);
    instRim[i3] = vCol.r;
    instRim[i3 + 1] = vCol.g;
    instRim[i3 + 2] = vCol.b;
    instType[i] = g.type;
    instSeed[i] = g.seed;
  }

  instGeo.setAttribute('aInstCore', new THREE.InstancedBufferAttribute(instCore, 3));
  instGeo.setAttribute('aInstArm', new THREE.InstancedBufferAttribute(instArm, 3));
  instGeo.setAttribute('aInstRim', new THREE.InstancedBufferAttribute(instRim, 3));
  instGeo.setAttribute('aInstType', new THREE.InstancedBufferAttribute(instType, 1));
  instGeo.setAttribute('aInstSeed', new THREE.InstancedBufferAttribute(instSeed, 1));

  const instUniforms = {
    uTime: { value: 0 },
    uOpacity: { value: 0 },
  };
  const instMat = new THREE.ShaderMaterial({
    vertexShader: galaxyDiscVertex,
    fragmentShader: galaxyDiscFragment,
    uniforms: instUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const galaxyInstanced = new THREE.InstancedMesh(instGeo, instMat, instCount);
  galaxyInstanced.frustumCulled = false;

  const dummyObj = new THREE.Object3D();
  for (let i = 0; i < instCount; i++) {
    const g = galaxyDefs[i];
    dummyObj.position.set(...g.pos);
    dummyObj.rotation.set(...g.euler);
    // Preserve the physical positions; give the five navigable discs more
    // screen coverage than the distant background galaxies on small screens.
    const hub = i < activeNodes.length;
    dummyObj.scale.setScalar(g.size * (hub && lite ? (i === 0 ? 2.2 : 1.45) : 1));
    dummyObj.updateMatrix();
    galaxyInstanced.setMatrixAt(i, dummyObj.matrix);
  }
  galaxyInstanced.instanceMatrix.needsUpdate = true;
  group.add(galaxyInstanced);

  // 5. 纯净钻石星海：嵌于发光星云带内的针尖恒星 + 稀疏十字星芒（彻底无“碎屑感”）
  const total = lite ? 900 : 1800;
  const positions = new Float32Array(total * 3);
  const colors = new Float32Array(total * 3);
  const sizes = new Float32Array(total);
  const flares = new Float32Array(total);
  const seeds = new Float32Array(total);
  const miniPoints: MiniPoint[] = [];

  const cTmp = new THREE.Color();
  const bootesCenter = new THREE.Vector3(-84, -22, 72);

  let idx = 0;
  const pushStar = (
    x: number,
    y: number,
    z: number,
    rCol: number,
    gCol: number,
    bCol: number,
    size: number,
    flare: number,
    keepMini = false,
  ) => {
    if (idx >= total) return;
    const i3 = idx * 3;
    positions[i3] = x;
    positions[i3 + 1] = y;
    positions[i3 + 2] = z;
    colors[i3] = rCol;
    colors[i3 + 1] = gCol;
    colors[i3 + 2] = bCol;
    sizes[idx] = size;
    flares[idx] = flare;
    seeds[idx] = rand();
    if (keepMini && miniPoints.length < 130) {
      cTmp.setRGB(Math.min(rCol, 1), Math.min(gCol, 1), Math.min(bCol, 1));
      miniPoints.push({ x, y, z, color: `#${cTmp.getHexString()}` });
    }
    idx++;
  };

  // A. 斯隆长城丝带上的细碎钻石恒星群（46%）
  const sloanCount = Math.floor(total * 0.46);
  for (let i = 0; i < sloanCount; i++) {
    const u = rand();
    const [sx, sy, sz] = sloanSpine(u);
    const spread = 2.6 + rand() * 5.2;
    const gx = sx + gaussian(rand) * spread;
    const gy = sy + gaussian(rand) * (spread * 0.65);
    const gz = sz + gaussian(rand) * (spread * 0.62);
    const flare = rand() < 0.08 ? 1 : 0;
    const szScale = flare ? 4.4 + rand() * 3.8 : 1.5 + rand() * 2.2;
    const warm = rand();
    if (warm < 0.36) {
      pushStar(gx, gy, gz, 1.0, 0.85, 0.68, szScale, flare, i % 7 === 0);
    } else if (warm < 0.74) {
      pushStar(gx, gy, gz, 0.76, 0.9, 1.0, szScale, flare, i % 7 === 0);
    } else {
      pushStar(gx, gy, gz, 0.98, 0.97, 1.0, szScale, flare, i % 7 === 0);
    }
  }

  // B. 拉尼亚凯亚星流中的星点（34%）
  const streamCount = Math.floor(total * 0.34);
  for (let i = 0; i < streamCount; i++) {
    const branch = i % 4;
    const t = rand();
    const [lx, ly, lz] = laniakeaStream(branch, t);
    const spread = 2.6 + Math.sin(t * Math.PI) * 3.0;
    const x = lx + gaussian(rand) * spread;
    const y = ly + gaussian(rand) * (spread * 0.72);
    const z = lz + gaussian(rand) * spread;
    const flare = rand() < 0.09 ? 1 : 0;
    const szScale = flare ? 4.2 + rand() * 3.6 : 1.4 + rand() * 2.1;
    const tint = rand();
    if (tint < 0.4) {
      pushStar(x, y, z, 0.76, 0.89, 1.0, szScale, flare, i % 10 === 0);
    } else if (tint < 0.74) {
      pushStar(x, y, z, 1.0, 0.89, 0.74, szScale, flare, i % 10 === 0);
    } else {
      pushStar(x, y, z, 0.96, 0.97, 1.0, szScale, flare, false);
    }
  }

  // C. 深空缀星背景（20%，避开牧夫座巨洞留出幽深对照）
  while (idx < total) {
    const rad = 42 + rand() ** 0.78 * 120;
    const th = rand() * Math.PI * 2;
    const ph = (rand() - 0.5) * 0.98;
    const x = Math.cos(ph) * Math.cos(th) * rad;
    const y = Math.sin(ph) * rad * 0.75;
    const z = Math.cos(ph) * Math.sin(th) * rad;

    const dx = x - bootesCenter.x;
    const dy = y - bootesCenter.y;
    const dz = z - bootesCenter.z;
    if (dx * dx + dy * dy + dz * dz < 44 * 44 && rand() < 0.98) continue;

    const flare = rand() < 0.12 ? 1 : 0;
    const szScale = flare ? 4.4 + rand() * 4.2 : 1.5 + rand() * 2.1;
    const tint = rand();
    if (tint < 0.36) {
      pushStar(x, y, z, 0.78, 0.9, 1.0, szScale, flare, false);
    } else if (tint < 0.72) {
      pushStar(x, y, z, 1.0, 0.88, 0.74, szScale, flare, false);
    } else {
      pushStar(x, y, z, 0.98, 0.98, 1.0, szScale, flare, false);
    }
  }

  const cloudGeo = new THREE.BufferGeometry();
  cloudGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  cloudGeo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  cloudGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  cloudGeo.setAttribute('aFlare', new THREE.BufferAttribute(flares, 1));
  cloudGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));

  const cloudUniforms = {
    uOpacity: { value: 0 },
    uPixelRatio: { value: 1 },
    uTime: { value: 0 },
  };
  const cloudMat = new THREE.ShaderMaterial({
    vertexShader: starVertex,
    fragmentShader: starFragment,
    uniforms: cloudUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const cloudPoints = new THREE.Points(cloudGeo, cloudMat);
  cloudPoints.frustumCulled = false;
  group.add(cloudPoints);

  // 6. 垂直投影引线（3 核心枢纽 + 14 根远空星标垂线）
  const mainStalkPos: number[] = [];
  const mainStalkTop: number[] = [];
  const mainStalkCol: number[] = [];
  const bgStalkPos: number[] = [];
  const bgStalkTop: number[] = [];
  const bgStalkCol: number[] = [];
  const ringPosList: [number, number, number, string][] = [];

  const tmpCol = new THREE.Color();
  for (const node of activeNodes) {
    const [x, y, z] = node.position;
    tmpCol.set(node.color);
    if (Math.abs(y) > 0.2) {
      mainStalkPos.push(x, y, z, x, 0, z);
      mainStalkTop.push(1, 0);
      mainStalkCol.push(tmpCol.r, tmpCol.g, tmpCol.b, tmpCol.r, tmpCol.g, tmpCol.b);
    }
    ringPosList.push([x, 0, z, node.color]);
  }

  const pillarCount = lite ? 8 : 14;
  const pillarPositions = new Float32Array(pillarCount * 3);
  const pillarColors = new Float32Array(pillarCount * 3);
  const pillarSizes = new Float32Array(pillarCount);
  const pillarFlares = new Float32Array(pillarCount);
  const pillarSeeds = new Float32Array(pillarCount);

  for (let i = 0; i < pillarCount; i++) {
    let x: number;
    let y: number;
    let z: number;
    if (i < pillarCount * 0.45) {
      const [sx, sy, sz] = sloanSpine(0.1 + (i / (pillarCount * 0.45)) * 0.8);
      x = sx + (rand() - 0.5) * 5;
      y = sy + (rand() - 0.5) * 5;
      z = sz + (rand() - 0.5) * 5;
    } else {
      const branch = i % 4;
      const t = 0.28 + ((i - Math.floor(pillarCount * 0.45)) / (pillarCount * 0.55)) * 0.62;
      const [lx, ly, lz] = laniakeaStream(branch, t);
      x = lx;
      y = ly + (i % 2 === 0 ? 16 : -14);
      z = lz;
    }

    const warm = rand();
    const hex = warm < 0.35 ? '#ffd49e' : warm < 0.72 ? '#a8d0ff' : '#ffffff';
    tmpCol.set(hex);

    bgStalkPos.push(x, y, z, x, 0, z);
    bgStalkTop.push(1, 0);
    bgStalkCol.push(tmpCol.r, tmpCol.g, tmpCol.b, tmpCol.r, tmpCol.g, tmpCol.b);
    ringPosList.push([x, 0, z, hex]);

    const p3 = i * 3;
    pillarPositions[p3] = x;
    pillarPositions[p3 + 1] = y;
    pillarPositions[p3 + 2] = z;
    pillarColors[p3] = tmpCol.r;
    pillarColors[p3 + 1] = tmpCol.g;
    pillarColors[p3 + 2] = tmpCol.b;
    pillarSizes[i] = 5.5 + rand() * 3.5;
    pillarFlares[i] = 1;
    pillarSeeds[i] = rand();
  }

  const pillarGeo = new THREE.BufferGeometry();
  pillarGeo.setAttribute('position', new THREE.BufferAttribute(pillarPositions, 3));
  pillarGeo.setAttribute('aColor', new THREE.BufferAttribute(pillarColors, 3));
  pillarGeo.setAttribute('aSize', new THREE.BufferAttribute(pillarSizes, 1));
  pillarGeo.setAttribute('aFlare', new THREE.BufferAttribute(pillarFlares, 1));
  pillarGeo.setAttribute('aSeed', new THREE.BufferAttribute(pillarSeeds, 1));
  const pillarPoints = new THREE.Points(pillarGeo, cloudMat);
  pillarPoints.frustumCulled = false;
  group.add(pillarPoints);

  const makeStalkMesh = (
    posArr: number[],
    topArr: number[],
    colArr: number[],
    baseAlpha: number,
  ) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
    geo.setAttribute('aTop', new THREE.Float32BufferAttribute(topArr, 1));
    geo.setAttribute('aColor', new THREE.Float32BufferAttribute(colArr, 3));
    const uniforms = {
      uOpacity: { value: 0 },
      uTime: { value: 0 },
      uBaseAlpha: { value: baseAlpha },
    };
    const mat = new THREE.ShaderMaterial({
      vertexShader: stalkVertex,
      fragmentShader: stalkFragment,
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const lines = new THREE.LineSegments(geo, mat);
    lines.frustumCulled = false;
    return { geo, mat, uniforms, lines };
  };

  const mainStalk = makeStalkMesh(mainStalkPos, mainStalkTop, mainStalkCol, 0.62);
  const bgStalk = makeStalkMesh(bgStalkPos, bgStalkTop, bgStalkCol, 0.22);
  group.add(mainStalk.lines);
  group.add(bgStalk.lines);

  // 7. 基准面落点标尺环
  const ringGeo = new THREE.RingGeometry(0.65, 0.95, 28);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMats: { mat: THREE.MeshBasicMaterial; isMain: boolean }[] = [];
  ringPosList.forEach(([x, , z, color], i) => {
    const isMain = i < activeNodes.length;
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(ringGeo, mat);
    mesh.position.set(x, 0.06, z);
    if (!isMain) mesh.scale.setScalar(0.55);
    ringMats.push({ mat, isMain });
    group.add(mesh);
  });

  const polarDots = AZIMUTH_LABELS.map((item) => item.position);

  const setOpacity = (opacity: number, time: number, pixelRatio: number) => {
    const clamped = THREE.MathUtils.clamp(opacity, 0, 1);
    group.visible = clamped > 0.002;
    if (!group.visible) return;
    gridUniforms.uOpacity.value = clamped;
    gridUniforms.uTime.value = time;
    veilUniforms.uTime.value = time;
    veilUniforms.uOpacity.value = clamped;
    tendrilUniforms.uOpacity.value = clamped;
    tendrilUniforms.uTime.value = time;
    cloudUniforms.uOpacity.value = clamped;
    cloudUniforms.uTime.value = time;
    cloudUniforms.uPixelRatio.value = pixelRatio;
    mainStalk.uniforms.uOpacity.value = clamped;
    mainStalk.uniforms.uTime.value = time;
    bgStalk.uniforms.uOpacity.value = clamped;
    bgStalk.uniforms.uTime.value = time;
    instUniforms.uTime.value = time;
    instUniforms.uOpacity.value = clamped;
    for (const r of ringMats) r.mat.opacity = clamped * (r.isMain ? 0.58 : 0.24);
  };

  const dispose = () => {
    gridGeo.dispose();
    gridMat.dispose();
    veilGeo.dispose();
    veilMat.dispose();
    tendrilGeo.dispose();
    tendrilMat.dispose();
    instGeo.dispose();
    instMat.dispose();
    cloudGeo.dispose();
    pillarGeo.dispose();
    cloudMat.dispose();
    mainStalk.geo.dispose();
    mainStalk.mat.dispose();
    bgStalk.geo.dispose();
    bgStalk.mat.dispose();
    ringGeo.dispose();
    for (const r of ringMats) r.mat.dispose();
  };

  return { group, polarDots, miniPoints, setOpacity, dispose };
}

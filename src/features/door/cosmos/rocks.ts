import { requireContext2D } from '@shared/utils/dom';
import * as THREE from 'three';
import { warpBeta, warpCenter, warpGlsl, warpImage, warpScale } from './warp';

// 外围的小天体：空间站轨道外面一圈稀疏的小行星带，再远一点两颗岩质小行星（其中一颗带一颗小卫星）。
// 都是低面数几何体 + 平直着色，小行星用 InstancedMesh，三种外形各一次绘制，几十块石头也只多三次绘制调用

// 光源在中心：吸积盘就是这片空间里唯一的灯。场景里那盏平行光是给空间站和探测器勾边用的，
// 方向固定，照到黑洞另一侧的石头时正好是背光面，看上去全是黑剪影。所以石头和行星用自己的小着色器，
// 按「指向黑洞中心」算漫反射，背面留一点冷色环境光与吸积盘暖色边缘散射
const rockVertex = /* glsl */ `
  ${warpGlsl}
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec3 vColor;
  varying vec2 vUv;
  uniform vec3 uColor;
  void main() {
    mat4 m = modelMatrix;
    #ifdef USE_INSTANCING
    m = m * instanceMatrix;
    #endif
    vec4 world = m * vec4(position, 1.0);
    vWorld = world.xyz;
    vNormal = normalize(mat3(m) * normal);
    #ifdef USE_INSTANCING_COLOR
    vColor = instanceColor;
    #else
    vColor = uColor;
    #endif
    vUv = uv;
    // vWorld 留真实位置算光照，画面上的位置走引力透镜和光行差
    gl_Position = warpClip(projectionMatrix * viewMatrix * vec4(spaceWarp(world.xyz), 1.0));
  }
`;

const rockFragment = /* glsl */ `
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec3 vColor;
  varying vec2 vUv;
  varying vec3 vWarpTint;
  uniform sampler2D uMap;
  uniform float uUseMap;
  uniform float uFlat;
  uniform vec3 uRim;
  uniform float uWarpImage;
  void main() {
    // 石头按面算法线（棱角分明），行星用平滑法线。次像是翻转的，屏幕导数算出来的法线要反一下
    vec3 faceN = normalize(cross(dFdx(vWorld), dFdy(vWorld))) * (uWarpImage > 0.5 ? -1.0 : 1.0);
    vec3 n = normalize(mix(vNormal, faceN, uFlat));
    vec3 toLight = normalize(-vWorld);
    vec3 viewDir = normalize(cameraPosition - vWorld);
    float ndl = max(dot(n, toLight), 0.0);
    float ndv = max(dot(n, viewDir), 0.0);
    // 月表/小行星风化层 Lommel-Seeliger 散射近似：晨昏线过渡更立体，向光边缘更扎实
    float regolith = ndl / max(ndl + ndv * 0.65, 0.18);
    float diffuse = mix(ndl, regolith * 0.85, 0.45);
    // 边缘菲涅尔：受吸积盘暖光与行星稀薄大气散射勾边
    float fresnel = pow(1.0 - ndv, 3.2) * (0.25 + 0.75 * smoothstep(-0.2, 0.5, dot(n, toLight)));
    vec3 base = vColor;
    if (uUseMap > 0.5) base *= texture2D(uMap, vUv).rgb;
    vec3 col = base * (vec3(0.038, 0.048, 0.072) + diffuse * vec3(1.12, 0.84, 0.60)) + uRim * fresnel;
    gl_FragColor = vec4(col * vWarpTint, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function rockMaterial(options: {
  color?: number;
  map?: THREE.Texture;
  flat: boolean;
  rim?: number;
}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: rockVertex,
    fragmentShader: rockFragment,
    uniforms: {
      uColor: { value: new THREE.Color(options.color ?? 0xffffff) },
      uMap: { value: options.map ?? null },
      uUseMap: { value: options.map ? 1 : 0 },
      uFlat: { value: options.flat ? 1 : 0 },
      uRim: { value: new THREE.Color(options.rim ?? 0x3a2818) },
      uWarpBeta: warpBeta,
      uWarpImage: warpImage,
    },
  });
}

// 和探测器、空间站同一套时间尺度：13 Rs 一圈 60 秒，周期按 a^1.5 放大
const period = (a: number) => 60 * (a / 13) ** 1.5;

// 确定性的伪随机：每次打开页面石头摆的位置都一样，不会这次密那次疏
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// 一块石头的外形：二十面体细分一次，每个顶点沿法向随机推拉，三种外形各带不同长宽比，避免像规整圆球
function rockGeometry(seed: number): THREE.BufferGeometry {
  const geometry = new THREE.IcosahedronGeometry(1, 1);
  const pos = geometry.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const scales: readonly [number, number, number][] = [
    [1.34, 0.82, 0.78],
    [1.1, 1.04, 0.84],
    [1.46, 0.6, 0.92],
  ];
  const [sx, sy, sz] = scales[(seed - 1) % scales.length];
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const h = Math.sin(v.x * 12.9898 + v.y * 78.233 + v.z * 37.719 + seed * 3.1) * 43758.5453;
    const bump = 0.66 + 0.54 * (h - Math.floor(h));
    v.multiplyScalar(bump);
    v.x *= sx;
    v.y *= sy;
    v.z *= sz;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

// 岩质行星的表面：纬度层理带、地质深浅斑块、带辐射纹与背阴壁的环形坑
function planetTexture(
  base: string,
  dark: string,
  light: string,
  seed: number,
): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = requireContext2D(canvas);
  const rand = rng(seed);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);

  // 柔和纬度层理与古盆地色带
  for (let i = 0; i < 18; i++) {
    const y = rand() * h;
    const bandH = 6 + rand() * 24;
    ctx.fillStyle = rand() < 0.5 ? dark : light;
    ctx.globalAlpha = 0.08 + rand() * 0.1;
    ctx.fillRect(0, y, w, bandH);
  }

  // 玄武岩平原与高地斑块
  for (let i = 0; i < 36; i++) {
    ctx.fillStyle = rand() < 0.52 ? dark : light;
    ctx.globalAlpha = 0.16 + rand() * 0.18;
    ctx.beginPath();
    ctx.ellipse(
      rand() * w,
      rand() * h,
      16 + rand() * 72,
      6 + rand() * 26,
      rand() * Math.PI,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }

  // 环形山：外环溅射毯 + 坑底暗影 + 向光壁亮脊 + 中央峰
  for (let i = 0; i < 58; i++) {
    const x = rand() * w;
    const y = 20 + rand() * (h - 40);
    const r = 2 + rand() ** 2.1 * 16;
    ctx.globalAlpha = 0.2;
    ctx.strokeStyle = light;
    ctx.lineWidth = Math.max(1, r * 0.35);
    ctx.beginPath();
    ctx.arc(x, y, r * 1.18, 0, Math.PI * 2);
    ctx.stroke();

    ctx.globalAlpha = 0.52;
    ctx.fillStyle = dark;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = light;
    ctx.lineWidth = Math.max(1, r * 0.24);
    ctx.beginPath();
    ctx.arc(x - r * 0.12, y - r * 0.12, r, Math.PI * 0.85, Math.PI * 1.88);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  return texture;
}

interface Planet {
  mesh: THREE.Mesh;
  radius: number;
  a: number;
  theta0: number;
  tilt: THREE.Quaternion;
  spin: number;
  moon?: { mesh: THREE.Mesh; r: number; speed: number };
}

// 1. 柔和半透行星尘环光带（单一 RingGeometry Draw Call，纯丝绒星云色带替代粗糙灰斑点云）
const beltRingVertex = /* glsl */ `
  ${warpGlsl}
  varying float vRingR;
  varying float vRingAng;
  void main() {
    vRingR = length(position.xz);
    vRingAng = atan(position.z, position.x);
    vec4 world = modelMatrix * vec4(position, 1.0);
    vec3 warped = spaceWarp(world.xyz);
    gl_Position = warpClip(projectionMatrix * viewMatrix * vec4(warped, 1.0));
  }
`;

const beltRingFragment = /* glsl */ `
  precision highp float;
  uniform float uWarpImage;
  varying float vRingR;
  varying float vRingAng;
  varying vec3 vWarpTint;
  varying float vWarpCull;
  void main() {
    if (uWarpImage > 0.5 || vWarpCull > 0.5) discard;
    // 严格落在空间站轨道（45 Rs）外侧的稀疏尘环，内外缘柔滑羽化融入深空
    float env = smoothstep(60.0, 72.0, vRingR) * (1.0 - smoothstep(88.0, 110.0, vRingR));
    if (env <= 0.002) discard;
    float band = 0.78 + 0.22 * sin(vRingR * 0.28 + 0.4) * cos(vRingR * 0.12);
    float az = 0.88 + 0.12 * sin(vRingAng * 2.0 + 0.8);
    float warmMix = 1.0 - smoothstep(70.0, 96.0, vRingR);
    vec3 col = mix(vec3(0.40, 0.52, 0.74), vec3(0.76, 0.54, 0.36), warmMix) * vWarpTint;
    float alpha = env * band * az * mix(0.022, 0.044, warmMix);
    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// 2. 远距微岩碎石闪光（1 次 Draw Call，克制极细的星光照耀微粒，绝不画大号圆斑点）
const beltPebbleVertex = /* glsl */ `
  ${warpGlsl}
  attribute float aOrbitR;
  attribute float aOrbitA;
  attribute float aOrbitY;
  attribute float aSize;
  attribute float aWarm;
  uniform float uTime;
  uniform float uPixelRatio;
  varying float vWarm;
  varying float vAlpha;
  varying float vLit;
  void main() {
    float period = 60.0 * pow(aOrbitR / 13.0, 1.5);
    float th = aOrbitA + (uTime / period) * 6.2831853;
    float cx = cos(th) * aOrbitR;
    float cz = sin(th) * aOrbitR;
    float tiltC = 0.99939;
    float tiltS = 0.03490;
    vec3 localPos = vec3(cx, aOrbitY * tiltC - cz * tiltS, aOrbitY * tiltS + cz * tiltC);
    vec4 world = modelMatrix * vec4(localPos, 1.0);
    vec3 warped = spaceWarp(world.xyz);
    vec4 mv = viewMatrix * vec4(warped, 1.0);
    gl_Position = warpClip(projectionMatrix * mv);
    float dist = max(-mv.z, 1.0);
    vWarm = aWarm;
    // 吸积盘相位照度变化，避免整圈亮度呆板一致
    vec3 toCenter = normalize(-world.xyz);
    vec3 toCam = normalize(cameraPosition - world.xyz);
    vLit = 0.38 + 0.62 * max(0.0, dot(toCenter, toCam) * 0.5 + 0.5);
    vAlpha = clamp(smoothstep(4.0, 22.0, dist) * (0.24 + 0.34 * vLit), 0.0, 0.58);
    gl_PointSize = clamp((aSize * 54.0 * uPixelRatio) / dist, 1.0, 2.65);
  }
`;

const beltPebbleFragment = /* glsl */ `
  precision highp float;
  varying float vWarm;
  varying float vAlpha;
  varying float vLit;
  varying vec3 vWarpTint;
  varying float vWarpCull;
  void main() {
    if (vWarpCull > 0.5) discard;
    vec2 lp = (gl_PointCoord - 0.5) * 2.0;
    // 轻微不规则微岩核衰减，避免硬圆点贴纸感
    float d = length(lp * vec2(1.0, 1.18));
    if (d > 1.0) discard;
    float core = (1.0 - smoothstep(0.18, 0.92, d));
    vec3 warmCol = vec3(0.76, 0.60, 0.44);
    vec3 coolCol = vec3(0.50, 0.61, 0.76);
    vec3 col = mix(coolCol, warmCol, vWarm) * (0.68 + 0.32 * vLit) * vWarpTint;
    float alpha = core * vAlpha;
    if (alpha <= 0.01) discard;
    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface Rocks {
  group: THREE.Group;
  // 每帧：按时间摆好位置，正好横跨在黑洞背后的藏起来（否则会被透镜撕开，三角形横穿阴影）
  update(
    simTime: number,
    hidden: (p: THREE.Vector3, radius: number) => boolean,
    pixelRatio?: number,
  ): void;
  dispose(): void;
}

// startDir：开场时空间站在哪个方向。两颗行星的初始位置按它摆，保证一开始从甲板望出去，
// 它们分别落在黑洞左右两侧的画面里，而不是正好躲在黑洞背后
export function buildRocks(lite: boolean, startDir: THREE.Vector3): Rocks {
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const rand = rng(20261030);

  // ---- 外围小行星带：严格位于空间站轨道（45 Rs）外侧 66–98 Rs，留出清晰轨道间距避免穿模 ----
  const beltTilt = new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(1, 0, 0),
    THREE.MathUtils.degToRad(2),
  );
  const material = rockMaterial({ flat: true, rim: 0x453020 });
  disposables.push(material);

  type Rock = {
    r: number;
    theta: number;
    y: number;
    size: number;
    axis: THREE.Vector3;
    spin: number;
    mesh: THREE.InstancedMesh;
    index: number;
  };
  const rocks: Rock[] = [];
  const meshes: THREE.InstancedMesh[] = [];
  // 疏朗自然的立体棱角陨石群（桌面每种 16 块共 48 块 / 手机每种 8 块共 24 块）
  const perShape = lite ? 8 : 16;
  const color = new THREE.Color();
  for (let shape = 0; shape < 3; shape++) {
    const geometry = rockGeometry(shape + 1);
    disposables.push(geometry);
    const mesh = new THREE.InstancedMesh(geometry, material, perShape);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    for (let i = 0; i < perShape; i++) {
      const hero = rand() < 0.1;
      const big = !hero && rand() < 0.2;
      const size = hero
        ? 0.95 + rand() * 0.38
        : big
          ? 0.56 + rand() * 0.32
          : 0.22 + rand() ** 1.6 * 0.3;
      const r = 66 + rand() * 32;
      rocks.push({
        r,
        theta: rand() * Math.PI * 2,
        y: (rand() + rand() - 1) * 2.6,
        size,
        axis: new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize(),
        spin: 0.03 + rand() * 0.14,
        mesh,
        index: i,
      });
      if (rand() < 0.54) {
        color.setHSL(0.075 + rand() * 0.04, 0.12 + rand() * 0.1, 0.24 + rand() * 0.14);
      } else {
        color.setHSL(0.58 + rand() * 0.05, 0.1 + rand() * 0.09, 0.25 + rand() * 0.13);
      }
      mesh.setColorAt(i, color);
    }
    meshes.push(mesh);
    group.add(mesh);
  }

  // ---- 轻盈半透外围尘环（60–110 Rs，1 次 Draw Call） ----
  const beltRingGeo = new THREE.RingGeometry(60, 110, lite ? 48 : 80, 4);
  beltRingGeo.rotateX(-Math.PI / 2);
  const beltRingMat = new THREE.ShaderMaterial({
    vertexShader: beltRingVertex,
    fragmentShader: beltRingFragment,
    uniforms: {
      uWarpBeta: warpBeta,
      uWarpImage: warpImage,
      uWarpCenter: warpCenter,
      uWarpScale: warpScale,
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const beltRing = new THREE.Mesh(beltRingGeo, beltRingMat);
  beltRing.quaternion.copy(beltTilt);
  beltRing.frustumCulled = false;
  group.add(beltRing);
  disposables.push(beltRingGeo, beltRingMat);

  // ---- 稀疏微岩碎石点（严格在空间站外侧 66–102 Rs，桌面 96 颗 / 手机 48 颗，避免圆点堆砌） ----
  const pebbleCount = lite ? 48 : 96;
  const dPos = new Float32Array(pebbleCount * 3);
  const dR = new Float32Array(pebbleCount);
  const dA = new Float32Array(pebbleCount);
  const dY = new Float32Array(pebbleCount);
  const dSize = new Float32Array(pebbleCount);
  const dWarm = new Float32Array(pebbleCount);
  for (let i = 0; i < pebbleCount; i++) {
    const bandR = 66 + rand() * 36;
    dR[i] = bandR;
    dA[i] = rand() * Math.PI * 2;
    dY[i] = (rand() + rand() - 1) * (1.8 + (bandR - 66) * 0.05);
    const tier = rand();
    dSize[i] = tier < 0.18 ? 1.55 + rand() * 0.55 : 0.72 + rand() * 0.7;
    dWarm[i] = rand() < (bandR < 82 ? 0.58 : 0.36) ? 1.0 : 0.0;
  }
  const beltPebbleGeo = new THREE.BufferGeometry();
  beltPebbleGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
  beltPebbleGeo.setAttribute('aOrbitR', new THREE.BufferAttribute(dR, 1));
  beltPebbleGeo.setAttribute('aOrbitA', new THREE.BufferAttribute(dA, 1));
  beltPebbleGeo.setAttribute('aOrbitY', new THREE.BufferAttribute(dY, 1));
  beltPebbleGeo.setAttribute('aSize', new THREE.BufferAttribute(dSize, 1));
  beltPebbleGeo.setAttribute('aWarm', new THREE.BufferAttribute(dWarm, 1));
  const beltPebbleUniforms = {
    uTime: { value: 0 },
    uPixelRatio: { value: 1 },
    uWarpBeta: warpBeta,
    uWarpImage: warpImage,
    uWarpCenter: warpCenter,
    uWarpScale: warpScale,
  };
  const beltPebbleMat = new THREE.ShaderMaterial({
    vertexShader: beltPebbleVertex,
    fragmentShader: beltPebbleFragment,
    uniforms: beltPebbleUniforms,
    transparent: true,
    depthWrite: false,
  });
  const beltPebbles = new THREE.Points(beltPebbleGeo, beltPebbleMat);
  beltPebbles.frustumCulled = false;
  group.add(beltPebbles);
  disposables.push(beltPebbleGeo, beltPebbleMat);

  // ---- 两颗岩质行星 ----
  // 甲板望向黑洞的方向是 -startDir；两颗行星分别往两侧偏开一点
  const away = Math.atan2(-startDir.z, -startDir.x);
  const planets: Planet[] = [];
  const makePlanet = (radius: number, texture: THREE.CanvasTexture, rim: number) => {
    const geometry = new THREE.SphereGeometry(radius, lite ? 24 : 40, lite ? 16 : 28);
    const mat = rockMaterial({ map: texture, flat: false, rim });
    disposables.push(geometry, mat, texture);
    return new THREE.Mesh(geometry, mat);
  };

  const rustyRadius = 1.9;
  const rusty = makePlanet(
    rustyRadius,
    planetTexture('#8c5a43', '#4a2c22', '#c08a68', 7),
    0x8f5636,
  );
  const moonGeometry = new THREE.SphereGeometry(0.42, 18, 12);
  const moonMaterial = rockMaterial({ color: 0x9a948c, flat: true, rim: 0x52463a });
  disposables.push(moonGeometry, moonMaterial);
  const moon = new THREE.Mesh(moonGeometry, moonMaterial);
  rusty.frustumCulled = false;
  moon.frustumCulled = false;
  planets.push({
    mesh: rusty,
    radius: rustyRadius,
    a: 114,
    theta0: away + 0.62,
    tilt: new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(1, 0, 0),
      THREE.MathUtils.degToRad(6),
    ),
    spin: 0.05,
    moon: { mesh: moon, r: 4.2, speed: 0.22 },
  });

  const icyRadius = 1.25;
  const icy = makePlanet(icyRadius, planetTexture('#6f7f96', '#3d4658', '#b6c4d6', 19), 0x6282ad);
  icy.frustumCulled = false;
  planets.push({
    mesh: icy,
    radius: icyRadius,
    a: 144,
    theta0: away - 0.5,
    tilt: new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 0, 1),
      THREE.MathUtils.degToRad(-9),
    ),
    spin: -0.03,
  });

  for (const planet of planets) {
    group.add(planet.mesh);
    if (planet.moon) group.add(planet.moon.mesh);
  }

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();

  function update(
    simTime: number,
    _hidden: (p: THREE.Vector3, radius: number) => boolean,
    pixelRatio = 1,
  ) {
    beltPebbleUniforms.uTime.value = simTime;
    beltPebbleUniforms.uPixelRatio.value = pixelRatio;
    for (const rock of rocks) {
      const theta = rock.theta + (simTime / period(rock.r)) * Math.PI * 2;
      p.set(Math.cos(theta) * rock.r, rock.y, Math.sin(theta) * rock.r).applyQuaternion(beltTilt);
      q.setFromAxisAngle(rock.axis, simTime * rock.spin);
      s.setScalar(rock.size);
      rock.mesh.setMatrixAt(rock.index, m.compose(p, q, s));
    }
    for (const mesh of meshes) mesh.instanceMatrix.needsUpdate = true;

    for (const planet of planets) {
      const theta = planet.theta0 + (simTime / period(planet.a)) * Math.PI * 2;
      planet.mesh.position
        .set(Math.cos(theta) * planet.a, 0, Math.sin(theta) * planet.a)
        .applyQuaternion(planet.tilt);
      planet.mesh.rotation.y = simTime * planet.spin;
      planet.mesh.visible = true;
      if (planet.moon) {
        const phi = simTime * planet.moon.speed;
        planet.moon.mesh.position
          .set(
            Math.cos(phi) * planet.moon.r,
            Math.sin(phi) * planet.moon.r * 0.25,
            Math.sin(phi) * planet.moon.r,
          )
          .add(planet.mesh.position);
        planet.moon.mesh.visible = true;
      }
    }
  }

  return {
    group,
    update,
    dispose() {
      for (const item of disposables) item.dispose();
    },
  };
}

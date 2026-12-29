import corefrag from '@features/door/shaders/core.frag.glsl?raw';
import corevert from '@features/door/shaders/core.vert.glsl?raw';
import { AZIMUTH_LABELS, DOOR_STAR_NODES, type StarNodeSpec } from '@shared/cosmos/nodes';
import { prefetchTargetAssets } from '@shared/transition/portal-loader';
import { RenderScale } from '@shared/utils/render-scale';
import { supportsWebGL2 } from '@shared/utils/webgl';
import * as THREE from 'three';
import {
  asymmetricCruise,
  BASE_MIN_DIST,
  bezier,
  camDistToU,
  clamp01,
  computeMiniMapShrink,
  computeScaleRig,
  DISK_N,
  DISK_U,
  DISK_V,
  DIVE_MS,
  DOCK_MS,
  EYE_LOCAL,
  FOLD_MS,
  FREE_DISTANCE,
  FREE_PHI,
  formatScaleDistance,
  GALAXY_FLY_MS,
  IMAGE_LAYER,
  LEAVE_MS,
  MAP_ENTER_MS,
  MAP_LEAVE_MS,
  MAP_MAX_DIST,
  MAP_OVERVIEW_POS,
  ORIGIN,
  PROBE_BEACONS,
  PROBE_ORBITS,
  RETURN_MS,
  STATION_ORBIT,
  smooth,
  smoother,
  U_FREE,
  U_MAP_REF,
  U_STARMAP_UI,
  UNDOCK_MS,
} from './constants';

export { supportsWebGL2 };

import { renderMiniMap } from '@features/door/mini-map';
import { buildRocks } from '@shared/cosmos/rocks';
import { dustFragment, dustVertex, holeFragment, holeVertex } from '@shared/cosmos/shaders';
import { buildStarMap } from '@shared/cosmos/starmap';
import { buildStation } from '@shared/cosmos/station';
import {
  lensPoint,
  warpBeta,
  warpCenter,
  warpImage,
  warpMaterial,
  warpObject,
  warpScale,
} from '@shared/cosmos/warp';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { type LoaderUI, travel } from './loader';
import { buildProbe, orbitFrame, orbitPath, orbitPosition } from './orbits';

// 屏幕上的一组标注：引线、端点圈、文字
interface Tag {
  line: SVGPolylineElement;
  dot: SVGCircleElement;
  label: HTMLElement;
}

export interface ProbeSpec {
  key: string;
  // 分类名，加载画面上用
  label: string;
  href: string;
  tag: Tag;
  // 停靠后展开的终端屏幕
  terminal: HTMLElement;
}

export interface StarMapUI {
  miniBtn: HTMLButtonElement;
  miniCanvas: HTMLCanvasElement;
  layer: HTMLElement;
  nodeTags: { id: string; tag: Tag }[];
  azimuthLabels: HTMLElement[];
  scaleRoot: HTMLElement;
  scaleTrack: HTMLElement;
  scaleThumb: HTMLElement;
  scalePill?: HTMLElement;
  barCode: HTMLElement;
  barTitle: HTMLElement;
  barMeta: HTMLElement;
}

interface DoorOptions {
  canvas: HTMLCanvasElement;
  // 穿过黑洞之后去哪
  target: string;
  // 盖在画面上的那层：开场从黑里亮起、俯冲最后白光一闪
  veil: HTMLElement;
  // 标题文案：离开甲板就淡出，回到甲板再出现
  copy: HTMLElement;
  // 黑洞上的引线
  hole: Tag;
  // 空间站的标注，只在自由视角下显示
  base: Tag;
  // 五个分类各一个探测器，顺序和 PROBE_ORBITS 对应
  probes: ProbeSpec[];
  // 深空星图交互 UI（左上角入口、全屏星图标注、尺度尺、档案栏）
  starmap?: StarMapUI;
  // 穿过视界之后的加载画面
  loader: LoaderUI;
  // 开场加载进度汇报（floor 与 cap 均在 [0, 0.95] 区间，就绪后再走 done）
  onProgress?: (floor: number, cap: number) => void;
  // 着色器编译完、首轮完整画面合成提交后调用（开场加载画面据此走完 100% 并收起）
  onReady?: () => void;
  // 四周的读数和刻度带
  hud: {
    distance: HTMLElement;
    heading: HTMLElement;
    view: HTMLElement;
    headingTape: HTMLElement;
    pitchTape: HTMLElement;
    guide: HTMLElement;
  };
}

export interface DoorController {
  dispose(): void;
  travelTo(href: string, title: string): void;
}

type Mode =
  | 'deck'
  | 'leaving'
  | 'free'
  | 'returning'
  | 'docking'
  | 'docked'
  | 'undocking'
  | 'warping'
  | 'diving'
  | 'flyingGalaxy'
  | 'galaxy'
  | 'leavingGalaxy';

export function mountDoor(options: DoorOptions): DoorController {
  const { canvas, target, veil, copy, hud } = options;

  // 手机和小屏：步数、星点层、粒子、速度线都往下压，横向光晕也不画
  const lite = matchMedia('(pointer: coarse)').matches || innerWidth < 768;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // 黑洞是逐像素光线步进，开销跟像素数成正比。开场直接落在目标清晰度附近，避免开场连续多轮升档 resize
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  const maxRatio = Math.min(devicePixelRatio, lite ? 0.95 : 1.35);
  let ratio = Math.min(maxRatio, lite ? 0.9 : 1.15);
  let pendingRatio: number | null = null;
  renderer.setPixelRatio(ratio);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.enabled = false;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.02, 4000);
  scene.add(camera);

  // ---- 黑洞与深空：全屏四边形，先画，后面的东西都盖在它上面 ----
  const diskN = DISK_N.clone();
  const diskU = DISK_U.clone();
  const diskV = DISK_V.clone();
  const holeCenter = new THREE.Vector3();
  let holeScale = 1;
  let holeAlpha = 1;
  let holeTheme = 0;
  let dustAlpha = 1;
  let mapOpacity = 0;
  let cosmosMix = 0;

  const holeUniforms = {
    uCamPos: { value: new THREE.Vector3() },
    uInvProj: { value: new THREE.Matrix4() },
    uCamWorld: { value: new THREE.Matrix4() },
    uTime: { value: 0 },
    uHover: { value: 0 },
    uDive: { value: 0 },
    uBeta: { value: 0 },
    uDiskN: { value: diskN },
    uDiskU: { value: diskU },
    uDiskV: { value: diskV },
    uHoleNdc: { value: new THREE.Vector2() },
    uStreak: { value: 0 },
    uAspect: { value: 1 },
    uProjZ: { value: new THREE.Vector2() },
    uHoleCenter: { value: holeCenter },
    uHoleScale: { value: 1 },
    uHoleAlpha: { value: 1 },
    uHoleTheme: { value: 0 },
    uCosmosMix: { value: 0 },
    uNucleusGlow: { value: 0 },
  };
  const mainDefines: Record<string, number | string> = { STEPS: lite ? 60 : 96 };
  if (lite) mainDefines.LITE = '';
  const mainHoleMat = new THREE.ShaderMaterial({
    vertexShader: holeVertex,
    fragmentShader: holeFragment,
    uniforms: holeUniforms,
    defines: mainDefines,
    // 深度由片元着色器按光线算出来写入，所以不做比较、只写
    depthFunc: THREE.AlwaysDepth,
  });
  const hole = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mainHoleMat);
  hole.frustumCulled = false;
  hole.renderOrder = -1;
  scene.add(hole);

  // ---- Stratum 0 基地局域锚点组（空间站、轨道、探测器、小行星带随连续尺度平滑缩放） ----
  const baseRig = new THREE.Group();
  scene.add(baseRig);

  // ---- 空间站 ----
  const station = buildStation();
  baseRig.add(station);
  const stationFrame = orbitFrame(STATION_ORBIT);
  const stationUp = new THREE.Vector3(0, 1, 0).applyQuaternion(stationFrame);
  station.up.copy(stationUp);
  warpObject(station, true);
  const stationBeacon = station.userData.beacon as THREE.MeshBasicMaterial;
  const holo = station.userData.holo as THREE.Object3D;
  const deckLight = new THREE.PointLight(0xffd2a0, 0.6, 4, 2);
  deckLight.position.set(0, 0.25, 0);
  station.add(deckLight);
  deckLight.layers.enable(IMAGE_LAYER);

  // 光从黑洞吸积盘中心向四周辐射：无衰减中心点光源让任意公转方位的探测器和空间站都严格受吸积盘方向照明，
  // 极轴上方再补一盏微弱冷色喷流散射光勾出暗部金属轮廓
  const skyLight = new THREE.HemisphereLight(0x4e6088, 0x05070d, 0.38);
  skyLight.layers.enable(IMAGE_LAYER);
  scene.add(skyLight);
  const diskLight = new THREE.PointLight(0xffc894, 2.55, 0, 0);
  diskLight.position.set(0, 0, 0);
  diskLight.layers.enable(IMAGE_LAYER);
  scene.add(diskLight);
  const coronaLight = new THREE.PointLight(0x88b4ff, 0.52, 0, 0);
  coronaLight.position.set(0, 4.5, 0);
  coronaLight.layers.enable(IMAGE_LAYER);
  scene.add(coronaLight);

  // ---- 轨迹线：甲板上看很淡，离开甲板才清楚；空间站自己的虚线轨道只在自由视角显示 ----
  const trackMaterial = new THREE.LineBasicMaterial({
    color: 0xe9e6f0,
    transparent: true,
    opacity: 0.06,
    depthWrite: false,
  });
  warpMaterial(trackMaterial);
  for (const orbit of PROBE_ORBITS)
    baseRig.add(new THREE.LineLoop(orbitPath(orbit), trackMaterial));
  const stationTrackMaterial = new THREE.LineDashedMaterial({
    color: 0xe9e6f0,
    transparent: true,
    opacity: 0,
    dashSize: 1.2,
    gapSize: 1.2,
    depthWrite: false,
  });
  warpMaterial(stationTrackMaterial);
  const stationTrack = new THREE.LineLoop(orbitPath(STATION_ORBIT), stationTrackMaterial);
  stationTrack.computeLineDistances();
  baseRig.add(stationTrack);

  // ---- 探测器 ----
  const probes = options.probes.map((spec, i) => {
    const tint = new THREE.Color(PROBE_BEACONS[i]);
    const { group, beacon } = buildProbe(PROBE_BEACONS[i]);
    warpObject(group, false);
    baseRig.add(group);
    return {
      ...spec,
      orbit: PROBE_ORBITS[i],
      frame: orbitFrame(PROBE_ORBITS[i]),
      group,
      beacon,
      tint,
      phase: i * 1.3,
    };
  });
  type Probe = (typeof probes)[number];

  // ---- 粒子：数量收着，只在盘外圈淡淡地转，俯冲时才亮起来 ----
  const count = lite ? 1800 : 4000;
  const radius = new Float32Array(count);
  const angle = new Float32Array(count);
  const lift = new Float32Array(count);
  const seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const thin = i % 6 !== 0;
    radius[i] = 3 + Math.random() ** 1.3 * (thin ? 9 : 14);
    angle[i] = Math.random() * Math.PI * 2;
    lift[i] = (Math.random() - 0.5) * (thin ? radius[i] * 0.05 : radius[i] * 0.6);
    seed[i] = Math.random();
  }
  const dustGeometry = new THREE.BufferGeometry();
  // three.js 需要 position 才能算包围盒；真实位置在顶点着色器里算，这里给零
  dustGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  dustGeometry.setAttribute('aRadius', new THREE.BufferAttribute(radius, 1));
  dustGeometry.setAttribute('aAngle', new THREE.BufferAttribute(angle, 1));
  dustGeometry.setAttribute('aLift', new THREE.BufferAttribute(lift, 1));
  dustGeometry.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const dustUniforms = {
    uTime: { value: 0 },
    uDive: { value: 0 },
    uSize: { value: 22 },
    uPixelRatio: { value: ratio },
    uDiskN: { value: diskN },
    uDiskU: { value: diskU },
    uDiskV: { value: diskV },
    uWarpBeta: warpBeta,
    uWarpCenter: warpCenter,
    uWarpScale: warpScale,
    uDustAlpha: { value: 1 },
    uHoleTheme: { value: 0 },
  };
  const dust = new THREE.Points(
    dustGeometry,
    new THREE.ShaderMaterial({
      vertexShader: dustVertex,
      fragmentShader: dustFragment,
      uniforms: dustUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  dust.frustumCulled = false;
  scene.add(dust);

  // ---- Stratum 0 -> 1 过渡锚点：利落柔和的暖金星点核心（替代旧银心雾团与旋涡星系盘） ----
  const baseCoreGeo = new THREE.BufferGeometry();
  baseCoreGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3));
  const baseCoreUniforms = {
    uOpacity: { value: 0 },
    uSize: { value: 18 },
  };
  const baseCoreMat = new THREE.ShaderMaterial({
    uniforms: baseCoreUniforms,
    vertexShader: corevert,
    fragmentShader: corefrag,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const baseCore = new THREE.Points(baseCoreGeo, baseCoreMat);
  baseCore.visible = false;
  baseCore.frustumCulled = false;
  scene.add(baseCore);

  // ---- Stratum 1: 深空星图与斯隆长城（锚定在 ORIGIN） ----
  const starMap = buildStarMap(lite);
  scene.add(starMap.group);

  // ---- 速度线：挂在相机上，只在俯冲和跃迁时出现，从前方迎面掠过 ----
  const streakCount = lite ? 140 : 360;
  const streakSeed = new Float32Array(streakCount * 3);
  for (let i = 0; i < streakCount; i++) {
    const a = Math.random() * Math.PI * 2;
    // 内圈留空，速度线不压在正前方
    const r = 1.6 + Math.random() ** 0.7 * 5;
    streakSeed[i * 3] = Math.cos(a) * r;
    streakSeed[i * 3 + 1] = Math.sin(a) * r;
    streakSeed[i * 3 + 2] = -Math.random() * 60;
  }
  const streakPositions = new Float32Array(streakCount * 6);
  const streakGeometry = new THREE.BufferGeometry();
  streakGeometry.setAttribute('position', new THREE.BufferAttribute(streakPositions, 3));
  const streakMaterial = new THREE.LineBasicMaterial({
    color: 0xc8dcff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const streaks = new THREE.LineSegments(streakGeometry, streakMaterial);
  streaks.frustumCulled = false;
  camera.add(streaks);

  // 速度线：每条线在相机坐标里从远处迎面飞来，越快拉得越长
  function updateStreaks(beta: number, dt: number) {
    if (beta <= 0.001 && streakMaterial.opacity === 0) return;
    const speed = 20 + beta * 260;
    const len = 0.5 + beta * 9;
    for (let i = 0; i < streakCount; i++) {
      let z = streakSeed[i * 3 + 2] + speed * dt;
      if (z > -0.5) z -= 60;
      streakSeed[i * 3 + 2] = z;
      const x = streakSeed[i * 3];
      const y = streakSeed[i * 3 + 1];
      const base = i * 6;
      streakPositions[base] = x;
      streakPositions[base + 1] = y;
      streakPositions[base + 2] = z;
      streakPositions[base + 3] = x;
      streakPositions[base + 4] = y;
      streakPositions[base + 5] = z - len;
    }
    streakGeometry.attributes.position.needsUpdate = true;
    streakMaterial.opacity = Math.min(beta * 0.6, 0.45);
  }

  // ---- 视角：OrbitControls 负责拖动；甲板上是绕眼前一点转，相当于原地转头 ----
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.enableZoom = false;
  controls.rotateSpeed = 0.45;
  controls.minPolarAngle = 0.01;
  controls.maxPolarAngle = Math.PI - 0.01;

  let simTime = 0;
  const stationPos = new THREE.Vector3();
  const eye = new THREE.Vector3();
  const stationQuat = new THREE.Quaternion();
  const lastQuat = new THREE.Quaternion();
  const offsetTmp = new THREE.Vector3();
  const sideTmp = new THREE.Vector3();
  const crossTmp = new THREE.Vector3();
  const changeDirTmp = new THREE.Vector3();
  const ndcTmp = new THREE.Vector2();

  function placeStation() {
    orbitPosition(STATION_ORBIT, stationFrame, simTime, stationPos);
    station.position.copy(stationPos);
    station.lookAt(ORIGIN);
    station.updateMatrixWorld();
    eye.copy(EYE_LOCAL).applyMatrix4(station.matrixWorld);
  }
  function updateProbes() {
    for (const p of probes) {
      orbitPosition(p.orbit, p.frame, simTime, p.group.position);
      // 天线（局部 -z）始终对准空间站，像真的探测器对着地球通讯
      p.group.lookAt(offsetTmp.copy(p.group.position).multiplyScalar(2).sub(stationPos));
      p.beacon.color
        .copy(p.tint)
        .multiplyScalar(0.4 + 0.6 * Math.max(0, Math.sin(simTime * 3 + p.phase)));
    }
  }
  placeStation();
  updateProbes();
  lastQuat.copy(station.quaternion);

  // ---- 外围的小行星带和两颗岩质行星：按开场时空间站的方向摆，从甲板一眼就能看见 ----
  const rocks = buildRocks(lite, stationPos.clone().normalize());
  baseRig.add(rocks.group);
  for (const root of [station, rocks.group, ...probes.map((p) => p.group)]) {
    root.traverse((object) => object.layers.enable(IMAGE_LAYER));
  }

  // 甲板上的默认朝向：正对黑洞
  const deckLook = (out = new THREE.Vector3()) =>
    out.copy(eye).add(offsetTmp.copy(ORIGIN).sub(eye).setLength(0.05));
  camera.position.copy(eye);
  controls.target.copy(deckLook());
  controls.update();

  let mode: Mode = 'deck';
  let modeAt = performance.now();
  let leavePhi = Math.PI / 2;
  let docked: Probe | null = null;
  let activeGalaxy: StarNodeSpec | null = null;
  let savedMapCam: { pos: THREE.Vector3; target: THREE.Vector3; scaleU: number } | null = null;
  let selectedStar: StarNodeSpec | null = null;
  let mapFocus: {
    fromTarget: THREE.Vector3;
    toTarget: THREE.Vector3;
    fromPos: THREE.Vector3;
    toPos: THREE.Vector3;
    startAt: number;
  } | null = null;
  let scaleFly: {
    fromU: number;
    toU: number;
    fromTarget: THREE.Vector3;
    toTarget: THREE.Vector3;
    fromDir: THREE.Vector3;
    toDir: THREE.Vector3 | null;
    startAt: number;
    duration: number;
  } | null = null;
  const from = {
    pos: new THREE.Vector3(),
    target: new THREE.Vector3(),
    fov: 41,
    holeAlpha: 1,
    holeScale: 1,
    mapOpacity: 0,
    scaleU: camDistToU(STATION_ORBIT.a),
  };
  let scaleU = camDistToU(STATION_ORBIT.a);
  let lastUiMode: 'free' | 'starmap' = 'free';
  const offset = new THREE.Vector3();
  const spherical = new THREE.Spherical();
  const sm = options.starmap;
  const holeTextEl =
    options.hole.label.querySelector<HTMLElement>('[data-tag-text]') ?? options.hole.label;
  const baseHoleText = holeTextEl.textContent ?? '';
  const starNodeMap = new Map(DOOR_STAR_NODES.map((n) => [n.id, n]));
  const starPosVec = new Map(DOOR_STAR_NODES.map((n) => [n.id, new THREE.Vector3(...n.position)]));
  const diskTiltQuat = new THREE.Quaternion();
  const diskTiltEuler = new THREE.Euler();

  function setDiskTilt(rx = 0, rz = 0) {
    diskTiltQuat.setFromEuler(diskTiltEuler.set(rx, 0, rz));
    diskN.copy(DISK_N).applyQuaternion(diskTiltQuat).normalize();
    diskU.copy(DISK_U).applyQuaternion(diskTiltQuat).normalize();
    diskV.copy(DISK_V).applyQuaternion(diskTiltQuat).normalize();
  }

  const galQuat = new THREE.Quaternion();
  const galEuler = new THREE.Euler();
  const galVec = new THREE.Vector3();

  function galaxyViewPos(node: StarNodeSpec, out = new THREE.Vector3()) {
    const sc = node.holeScale ?? 1.85;
    const [rx, rz] = node.diskTilt ?? [0, 0];
    galQuat.setFromEuler(galEuler.set(rx, 0, rz));
    // 卡冈图雅贴盘超近巨物构图：仅贴近外吸积盘上方 0.38 Rs，黑洞巨影与光弧扑面压满天幕
    const dist = (camera.aspect < 1 ? 6.8 : 4.55) * sc;
    galVec.set(0.42 * sc, 0.38 * sc, dist).applyQuaternion(galQuat);
    return out.set(...node.position).add(galVec);
  }

  function galaxyViewTarget(node: StarNodeSpec, out = new THREE.Vector3()) {
    const sc = node.holeScale ?? 1.85;
    const [rx, rz] = node.diskTilt ?? [0, 0];
    galQuat.setFromEuler(galEuler.set(rx, 0, rz));
    // 视线略右偏上仰，让庞大黑洞占满左侧主视野并向右上铺开吸积盘纵深
    const offsetX = (camera.aspect < 1 ? 0.52 : 1.28) * sc;
    galVec.set(offsetX, 0.24 * sc, 0).applyQuaternion(galQuat);
    return out.set(...node.position).add(galVec);
  }

  function baseFov() {
    // 竖屏放宽视野；基地取 41° 增强甲板与轨道透视宏阔感，随 cosmosMix 平滑过渡至 42°，星系黑洞近景取 58° 放大巨物压迫感
    if (camera.aspect < 1) {
      if (mode === 'galaxy' || mode === 'flyingGalaxy') return 64;
      return 62;
    }
    if (mode === 'galaxy' || mode === 'flyingGalaxy') return 58;
    return THREE.MathUtils.lerp(41, 42, cosmosMix);
  }

  // 标注文字的宽度：只在启动和窗口变化时量。每帧读 offsetWidth 会逼浏览器每帧重排，开场那点卡顿有一部分就是它
  const labelWidth = new Map<HTMLElement, number>();
  const allTags = [
    options.hole,
    options.base,
    ...probes.map((p) => p.tag),
    ...(sm ? sm.nodeTags.map((n) => n.tag) : []),
  ];
  function measureLabels() {
    for (const tag of allTags) labelWidth.set(tag.label, tag.label.offsetWidth);
  }

  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    if (mode !== 'diving' && mode !== 'warping') {
      camera.fov = baseFov();
    }
    camera.updateProjectionMatrix();
    holeUniforms.uAspect.value = camera.aspect;
    measureLabels();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  document.fonts?.ready.then(measureLabels);

  // OrbitControls 开着阻尼时，松手后还会按余量继续转。切换模式前把余量一次结清，
  // 不然飞回甲板后它接着转，视角就歪了
  function settleControls() {
    controls.enableDamping = false;
    controls.update();
    controls.enableDamping = true;
  }

  const viewNames: Record<Mode, string> = {
    deck: '视角 · 甲板',
    leaving: '离开甲板',
    free: '视角 · 自由',
    returning: '返回甲板',
    docking: '对接中',
    undocking: '断开对接',
    docked: '已对接',
    warping: '跃迁',
    diving: '穿越视界',
    flyingGalaxy: '星际跃迁',
    galaxy: '星系奇点',
    leavingGalaxy: '返回星图',
  };

  function selectStarNode(node: StarNodeSpec | null) {
    selectedStar = node;
    if (!sm) return;
    if (mode === 'galaxy' && activeGalaxy) {
      sm.barCode.textContent = activeGalaxy.code;
      sm.barTitle.textContent = activeGalaxy.targetLabel ?? activeGalaxy.name;
      sm.barMeta.textContent = activeGalaxy.scaleLabel;
      return;
    }
    // 斯隆长城界面仅保留唯一主标题与非重复尺度副注，避免「斯隆长城」四字重复出现
    sm.barCode.textContent = 'DEEP SPACE · 1.37 GLY';
    sm.barTitle.textContent = '斯隆长城';
    sm.barMeta.textContent = 'Z = 0.073 · 大尺度纤维网';
  }

  function syncFreeUiMode(force = false) {
    if (!sm || mode !== 'free') return;
    const uiMode: 'free' | 'starmap' = scaleU >= U_STARMAP_UI ? 'starmap' : 'free';
    if (!force && uiMode === lastUiMode) return;
    lastUiMode = uiMode;
    sm.miniBtn.dataset.mode = uiMode;
    sm.layer.dataset.mode = uiMode;
    hud.guide.dataset.mode = uiMode;
    sm.scaleRoot.dataset.mode = 'free';
    if (uiMode === 'starmap') {
      selectStarNode(selectedStar);
    }
  }

  function setMode(next: Mode) {
    mode = next;
    modeAt = performance.now();
    from.pos.copy(camera.position);
    from.target.copy(controls.target);
    from.fov = camera.fov;
    from.holeAlpha = holeAlpha;
    from.holeScale = holeScale;
    from.mapOpacity = mapOpacity;
    from.scaleU = scaleU;
    leavePhi = spherical.setFromVector3(offset.copy(camera.position).sub(controls.target)).phi;
    document.documentElement.dataset.doorMode = next;
    hud.view.textContent = viewNames[next];
    hud.guide.dataset.mode = next;
    if (sm) {
      delete sm.miniBtn.dataset.compact;
      sm.miniBtn.dataset.mode = next;
      sm.layer.dataset.mode = next;
      sm.scaleRoot.dataset.mode = next;
      if (next === 'free') {
        syncFreeUiMode(true);
      } else if (next === 'galaxy' && activeGalaxy) {
        selectStarNode(activeGalaxy);
      }
    }
  }

  // 甲板上一拖动，就开始慢慢退出空间站。只认拖动期间和松手后 0.4 秒：
  // 开着阻尼，快速一甩的转动大半发生在松手之后；但时间不能放太长，
  // 不然回到甲板时残留的 change 会把人又送出去
  const startDir = new THREE.Vector3();
  let armed = false;
  let disarm = 0;
  controls.addEventListener('start', () => {
    armed = true;
    mapFocus = null;
    scaleFly = null;
    scaleDampingActive = false;
    targetScaleU = null;
    dragScaleU = null;
    clearTimeout(disarm);
    camera.getWorldDirection(startDir);
  });
  controls.addEventListener('end', () => {
    disarm = window.setTimeout(() => (armed = false), 400);
  });
  controls.addEventListener('change', () => {
    if (mode !== 'deck' || !armed) return;
    camera.getWorldDirection(changeDirTmp);
    if (changeDirTmp.angleTo(startDir) > 0.06) setMode('leaving');
  });

  // 视线到当前激活黑洞中心的最近距离（直线近似）小于阴影半径，就算点中了黑洞
  const ray = new THREE.Raycaster();
  function overHole(x: number, y: number): boolean {
    if (holeAlpha < 0.5) return false;
    ray.setFromCamera(ndcTmp.set(x, y), camera);
    const o = offsetTmp.copy(ray.ray.origin).sub(holeCenter);
    const d = ray.ray.direction;
    if (o.dot(d) > 0) return false;
    return crossTmp.crossVectors(o, d).length() < 3.4 * holeScale;
  }

  // 屏幕上离指针最近、20px 以内的探测器
  function probeAt(clientX: number, clientY: number): Probe | null {
    if ((mode !== 'deck' && mode !== 'free' && mode !== 'leaving') || scaleU > 0.15) return null;
    const rect = canvas.getBoundingClientRect();
    let best: Probe | null = null;
    let bestD = 20;
    for (const p of probes) {
      if (!p.group.visible) continue;
      const v = lensPoint(p.group.position, camera.position, offsetTmp).project(camera);
      if (v.z > 1) continue;
      const sx = rect.left + (v.x * 0.5 + 0.5) * rect.width;
      const sy = rect.top + (-v.y * 0.5 + 0.5) * rect.height;
      const d = Math.hypot(sx - clientX, sy - clientY);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  // 深空星图模式：屏幕上离指针最近、28px 以内的星系/地标节点
  function starNodeAt(clientX: number, clientY: number): StarNodeSpec | null {
    if (mode !== 'free' || scaleU < U_STARMAP_UI) return null;
    const rect = canvas.getBoundingClientRect();
    const smScale = starMap.group.scale.x;
    let best: StarNodeSpec | null = null;
    let bestD = 28;
    for (const node of DOOR_STAR_NODES) {
      const pos = starPosVec.get(node.id);
      if (!pos) continue;
      const v = offsetTmp.copy(pos).multiplyScalar(smScale).project(camera);
      if (v.z > 1) continue;
      const sx = rect.left + (v.x * 0.5 + 0.5) * rect.width;
      const sy = rect.top + (-v.y * 0.5 + 0.5) * rect.height;
      const d = Math.hypot(sx - clientX, sy - clientY);
      if (d < bestD) {
        bestD = d;
        best = node;
      }
    }
    return best;
  }

  function toNdc(e: PointerEvent | MouseEvent) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * 2 - 1,
      y: -((e.clientY - rect.top) / rect.height) * 2 + 1,
    };
  }

  // 镜头被脚本接管、用户不能拖的模式
  function scripted() {
    return mode !== 'deck' && mode !== 'free' && mode !== 'leaving' && mode !== 'galaxy';
  }

  // 俯冲进黑洞：基地黑洞去首页，探测器去对应分类，画廊/游戏星系中心黑洞去画廊或游戏大厅
  const diveTo = { href: target, title: '正在穿越视界 · 前往基地' };
  function startDive(href: string, title: string) {
    diveTo.href = href;
    diveTo.title = title;
    prefetchTargetAssets(href);
    if (still) {
      travel(href, title, options.loader);
      return;
    }
    settleControls();
    controls.enabled = false;
    canvas.style.cursor = '';
    veil.style.transition = '';
    setMode('diving');
  }

  function dive() {
    if (mode === 'diving' || mode === 'warping') return;
    closeTerminal();
    if (mode === 'galaxy' && activeGalaxy?.href) {
      const diveTitle =
        activeGalaxy.id === 'base'
          ? '正在穿越视界 · 前往基地'
          : `正在穿越视界 · 前往「${activeGalaxy.targetLabel ?? activeGalaxy.name}」`;
      startDive(activeGalaxy.href, diveTitle);
      return;
    }
    if (mode === 'flyingGalaxy' || holeAlpha < 0.5) return;
    startDive(target, '正在穿越视界 · 前往基地');
  }

  // ---- 统一连续尺度飞行（斯隆长城全览 <-> 基地黑洞 <-> 外围星系黑洞） ----
  const galaxyGoalPos = new THREE.Vector3();
  const galaxyGoalTarget = new THREE.Vector3();

  function flyScaleTo(
    toU: number,
    toTarget = ORIGIN,
    toDir: THREE.Vector3 | null = null,
    duration = MAP_ENTER_MS,
  ) {
    if (!sm || mode === 'diving' || mode === 'warping') return;
    closeTerminal();
    docked = null;
    activeGalaxy = null;
    mapFocus = null;
    holeCenter.copy(ORIGIN);
    holeTheme = 0;
    setDiskTilt(0, 0);
    holeTextEl.textContent = baseHoleText;
    labelWidth.set(options.hole.label, options.hole.label.offsetWidth);
    const curDir = offsetTmp.copy(camera.position).sub(controls.target);
    if (curDir.lengthSq() < 1e-4) curDir.copy(MAP_OVERVIEW_POS);
    curDir.normalize();
    if (mode !== 'free') {
      const fromDeck = mode === 'deck';
      settleControls();
      controls.enableZoom = false;
      controls.minDistance = BASE_MIN_DIST;
      controls.maxDistance = MAP_MAX_DIST;
      controls.enabled = true;
      setMode('free');
      if (fromDeck) sm.miniBtn.dataset.compact = '1';
      else delete sm.miniBtn.dataset.compact;
    }
    if (still) {
      scaleFly = null;
      scaleU = clamp01(toU);
      const rig = computeScaleRig(scaleU);
      const dir = toDir ? toDir.clone().normalize() : curDir.clone();
      controls.target.copy(toTarget);
      camera.position.copy(toTarget).addScaledVector(dir, rig.camDist);
      controls.update();
      return;
    }
    scaleFly = {
      fromU: scaleU,
      toU: clamp01(toU),
      fromTarget: controls.target.clone(),
      toTarget: toTarget.clone(),
      fromDir: curDir.clone(),
      toDir: toDir ? toDir.clone().normalize() : null,
      startAt: performance.now(),
      duration,
    };
  }

  function openStarMap() {
    if (!sm || mode === 'diving' || mode === 'warping') return;
    const overviewDir = MAP_OVERVIEW_POS.clone().normalize();
    flyScaleTo(U_MAP_REF, ORIGIN, overviewDir, MAP_ENTER_MS);
  }

  function closeStarMap(targetDist = FREE_DISTANCE) {
    if (mode !== 'free') return;
    flyScaleTo(camDistToU(targetDist), ORIGIN, null, MAP_LEAVE_MS);
  }

  function focusStarLandmark(node: StarNodeSpec) {
    selectStarNode(node);
    const smScale = starMap.group.scale.x;
    const targetPos = new THREE.Vector3(...node.position).multiplyScalar(smScale);
    const dir = offsetTmp.copy(camera.position).sub(controls.target);
    const dist = THREE.MathUtils.clamp(dir.length(), 85 * smScale, 220 * smScale);
    if (dir.lengthSq() < 1e-4) dir.set(0.2, 0.4, 1);
    dir.normalize();
    mapFocus = {
      fromTarget: controls.target.clone(),
      toTarget: targetPos,
      fromPos: camera.position.clone(),
      toPos: targetPos.clone().addScaledVector(dir, dist),
      startAt: performance.now(),
    };
  }

  function flyToGalaxy(node: StarNodeSpec) {
    if (!node.href) return;
    if (mode === 'free') {
      savedMapCam = {
        pos: camera.position.clone(),
        target: controls.target.clone(),
        scaleU,
      };
    } else if (!savedMapCam) {
      savedMapCam = {
        pos: MAP_OVERVIEW_POS.clone(),
        target: ORIGIN.clone(),
        scaleU: U_MAP_REF,
      };
    }
    activeGalaxy = node;
    selectedStar = node;
    mapFocus = null;
    scaleFly = null;
    holeCenter.set(...node.position);
    holeScale = node.holeScale ?? 1.85;
    holeTheme = node.holeTheme ?? 0;
    const [rx, rz] = node.diskTilt ?? [0, 0];
    setDiskTilt(rx, rz);
    holeTextEl.textContent = `进入${node.targetLabel ?? node.name}`;
    labelWidth.set(options.hole.label, options.hole.label.offsetWidth);
    settleControls();
    controls.enabled = false;
    canvas.style.cursor = '';
    if (still) {
      galaxyViewPos(node, camera.position);
      galaxyViewTarget(node, controls.target);
      holeAlpha = 1;
      dustAlpha = 1;
      mapOpacity = 0;
      setMode('galaxy');
      camera.fov = baseFov();
      camera.updateProjectionMatrix();
      controls.enableZoom = true;
      controls.enablePan = false;
      controls.minDistance = 2.9 * holeScale;
      controls.maxDistance = 36 * holeScale;
      controls.enabled = true;
      controls.update();
      return;
    }
    setMode('flyingGalaxy');
  }

  function returnToStarMap() {
    if (mode !== 'galaxy' && mode !== 'flyingGalaxy') return;
    const goalPos = savedMapCam?.pos ?? MAP_OVERVIEW_POS;
    const goalTarget = savedMapCam?.target ?? ORIGIN;
    const goalU = savedMapCam?.scaleU ?? U_MAP_REF;
    if (still) {
      activeGalaxy = null;
      holeCenter.copy(ORIGIN);
      holeTheme = 0;
      setDiskTilt(0, 0);
      scaleU = goalU;
      savedMapCam = null;
      camera.position.copy(goalPos);
      controls.target.copy(goalTarget);
      controls.enableZoom = false;
      controls.enablePan = scaleU >= U_STARMAP_UI;
      controls.minDistance = BASE_MIN_DIST;
      controls.maxDistance = MAP_MAX_DIST;
      controls.enabled = true;
      setMode('free');
      applyLiveScale(scaleU);
      controls.update();
      return;
    }
    settleControls();
    controls.enabled = false;
    canvas.style.cursor = '';
    setMode('leavingGalaxy');
  }

  function handleStarNodeClick(node: StarNodeSpec) {
    if (mode !== 'free' || scaleU < U_STARMAP_UI) return;
    if (node.id === 'base') {
      closeStarMap();
    } else if (node.kind === 'hub') {
      flyToGalaxy(node);
    } else {
      focusStarLandmark(node);
    }
  }

  // ---- 探测器对接：切向掠近后与探测器伴飞同行，终端屏幕从旁边展开 ----
  // 停靠基准位：探测器外侧约 5.4、上方约 0.92、偏右约 1.55，使探测器处于左侧前景，右边留给终端面板
  const dockPos = new THREE.Vector3();
  const dockLook = new THREE.Vector3();
  let dockPhase = 0;
  let dockBlend = 0;
  let dockPointerX = 0;
  let dockPointerY = 0;
  let dockLookX = 0;
  let dockLookY = 0;
  function placeDock(p: Probe, followWeight = 0) {
    const pLen = p.group.position.length();
    const out = offsetTmp.copy(p.group.position).normalize();
    sideTmp.crossVectors(DISK_N, out).normalize();

    const narrow = camera.aspect < 1;
    const baseOut = narrow ? 5.8 : 5.4;
    const baseUp = narrow ? 1.15 : 0.92;
    const baseSide = narrow ? 0.25 : 1.55;

    // 缓慢柔和的零重力伴飞漂移 + 鼠标微视差，保持探测器稳居左侧且呈现真实空间跟随纵深
    const driftOut =
      (Math.sin(dockPhase * 0.43) * 0.36 + Math.cos(dockPhase * 0.19) * 0.16) * followWeight;
    const driftUp = (Math.sin(dockPhase * 0.61 + 1.1) * 0.24 - dockLookY * 0.32) * followWeight;
    const driftSide = (Math.cos(dockPhase * 0.37 + 0.5) * 0.52 + dockLookX * 0.58) * followWeight;

    dockPos
      .copy(p.group.position)
      .addScaledVector(out, baseOut + driftOut)
      .addScaledVector(DISK_N, baseUp + driftUp)
      .addScaledVector(sideTmp, baseSide + driftSide);

    // 各轨道半径（13~37 Rs）统一景深构图，避免外轨探测器偏出左边缘
    const lookIn = Math.min(pLen * 0.5, 10.5);
    dockLook
      .copy(p.group.position)
      .addScaledVector(out, -lookIn)
      .addScaledVector(DISK_N, (narrow ? -0.35 : 0.08) - dockLookY * 0.18 * followWeight)
      .addScaledVector(sideTmp, dockLookX * 0.22 * followWeight);
  }

  function dock(p: Probe) {
    if (scripted() && mode !== 'docked') return;
    if (still) {
      location.assign(p.href);
      return;
    }
    closeTerminal();
    docked = p;
    dockPhase = 0;
    dockBlend = 0;
    dockPointerX = 0;
    dockPointerY = 0;
    dockLookX = 0;
    dockLookY = 0;
    scaleDampingActive = false;
    targetScaleU = null;
    dragScaleU = null;
    settleControls();
    controls.enabled = false;
    canvas.style.cursor = '';
    setMode('docking');
  }

  function openTerminal(p: Probe) {
    p.terminal.hidden = false;
    // 等一帧让 hidden 生效，过渡才会从起始状态开始
    requestAnimationFrame(() => (p.terminal.dataset.state = 'open'));
  }

  function closeTerminal() {
    for (const p of probes) {
      if (p.terminal.hidden) continue;
      p.terminal.dataset.state = '';
      window.setTimeout(() => {
        if (!p.terminal.dataset.state) p.terminal.hidden = true;
      }, 450);
    }
  }

  // 点屏幕：先把屏幕收起来（有动画），收完再转向黑洞俯冲，穿过视界后加载这个分类
  function warp(p: Probe) {
    if (mode !== 'docked') return;
    dockPointerX = 0;
    dockPointerY = 0;
    closeTerminal();
    if (still) {
      travel(p.href, `正在前往「${p.label}」`, options.loader);
      return;
    }
    setMode('warping');
  }

  // 对接时在面板以外的地方拖动：收起屏幕，镜头沿曲线退回自由视角（保留当前方位，抬到默认俯瞰角度）
  const undockTo = new THREE.Vector3();
  function undock() {
    if (mode !== 'docked') return;
    closeTerminal();
    spherical.setFromVector3(camera.position);
    spherical.radius = FREE_DISTANCE;
    spherical.phi = FREE_PHI;
    undockTo.setFromSpherical(spherical);
    setMode('undocking');
  }

  function goBack() {
    if (mode === 'galaxy' || mode === 'flyingGalaxy') {
      returnToStarMap();
      return;
    }
    if (mode === 'free' && scaleU > U_FREE + 0.08) {
      closeStarMap();
      return;
    }
    if (
      mode === 'free' ||
      mode === 'leaving' ||
      mode === 'docked' ||
      mode === 'docking' ||
      mode === 'undocking'
    ) {
      closeTerminal();
      scaleFly = null;
      settleControls();
      controls.enabled = false;
      setMode('returning');
    }
  }

  let hovering = false;
  let down: { x: number; y: number } | null = null;
  const activeTouches = new Map<number, { x: number; y: number }>();
  let pinchDist0 = 0;
  let pinchU0 = 0;

  const touchPairDist = () => {
    const pts = Array.from(activeTouches.values());
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  };

  const onDown = (e: PointerEvent) => {
    if (e.pointerType === 'touch') {
      activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activeTouches.size === 2 && mode === 'free') {
        pinchDist0 = touchPairDist();
        pinchU0 = targetScaleU ?? scaleU;
        scaleFly = null;
        mapFocus = null;
        down = null;
        return;
      }
    }
    down = { x: e.clientX, y: e.clientY };
  };
  const onLeave = () => {
    hovering = false;
    dockPointerX = 0;
    dockPointerY = 0;
  };
  const onMove = (e: PointerEvent) => {
    if (e.pointerType === 'touch' && activeTouches.has(e.pointerId)) {
      activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activeTouches.size === 2 && mode === 'free' && pinchDist0 > 10) {
        const d = touchPairDist();
        if (d > 10) {
          // 双指张开放大（减小 u 靠近黑洞），捏合缩小（增大 u 退向深空）
          const du = -Math.log(d / pinchDist0) * 0.24;
          targetScaleU = clamp01(pinchU0 + du);
          scaleDampingActive = true;
        }
        return;
      }
    }
    if (down && mode === 'docked' && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) {
      undock();
      return;
    }
    if (!down && mode === 'docked' && e.pointerType === 'mouse') {
      const rect = canvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        dockPointerX = THREE.MathUtils.clamp(((e.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
        dockPointerY = THREE.MathUtils.clamp(((e.clientY - rect.top) / rect.height) * 2 - 1, -1, 1);
      }
      return;
    }
    if (e.pointerType !== 'mouse' || scripted()) {
      hovering = false;
      return;
    }
    if (mode === 'free' && scaleU >= U_STARMAP_UI) {
      hovering = false;
      const onStar = !!starNodeAt(e.clientX, e.clientY);
      canvas.style.cursor = onStar ? 'pointer' : down ? 'grabbing' : 'grab';
      return;
    }
    const n = toNdc(e);
    hovering = overHole(n.x, n.y);
    const onProbe = !!probeAt(e.clientX, e.clientY);
    canvas.style.cursor = hovering || onProbe ? 'pointer' : down ? 'grabbing' : 'grab';
  };
  const onUp = (e: PointerEvent) => {
    if (e.pointerType === 'touch') {
      activeTouches.delete(e.pointerId);
      if (activeTouches.size < 2) pinchDist0 = 0;
    }
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    down = null;
    if (moved >= 6 || scripted()) return;
    if (mode === 'free' && scaleU >= U_STARMAP_UI) {
      const node = starNodeAt(e.clientX, e.clientY);
      if (node) handleStarNodeClick(node);
      return;
    }
    const p = probeAt(e.clientX, e.clientY);
    if (p) {
      dock(p);
      return;
    }
    const n = toNdc(e);
    if (overHole(n.x, n.y)) dive();
  };
  const onHoleLabel = (e: MouseEvent) => {
    e.preventDefault();
    dive();
  };
  const handlers = probes.map((p) => {
    const onLabel = (e: MouseEvent) => {
      e.preventDefault();
      dock(p);
    };
    const onScreen = (e: MouseEvent) => {
      e.preventDefault();
      warp(p);
    };
    p.tag.label.addEventListener('click', onLabel);
    p.terminal.addEventListener('click', onScreen);
    return { onLabel, onScreen };
  });

  // 统一连续对数尺度滑尺：顶部 6 Rs (人马座 A*) -> 100 AU -> 1 ly -> 50 kly -> 10 Mly -> 1.4 Gly (斯隆长城)
  // 桌面端 1.35x 杠杆；触屏端 1:1 精准跟手 + 靠近滑块免跳变抓取 + 独立事件隔离
  const DRAG_LEVER_MOUSE = 1.35;
  const DRAG_LEVER_TOUCH = 1.0;
  let draggingScale = false;
  let activeScalePointerId: number | null = null;
  let activeScaleIsTouch = false;
  let dragScaleU: number | null = null;
  let targetScaleU: number | null = null;
  let scaleDampingActive = false;
  let scaleAnchorU = 0;
  let scaleDownY = 0;
  let scaleMoved = false;

  const applyLiveScale = (u: number) => {
    if (!sm) return;
    const clampedU = clamp01(u);
    dragScaleU = clampedU;
    scaleU = clampedU;
    mapFocus = null;
    scaleFly = null;

    if (mode === 'deck' || mode === 'returning' || mode === 'leaving') {
      offset.copy(eye).normalize();
      controls.target.copy(ORIGIN);
    } else {
      offset.copy(camera.position).sub(controls.target);
      if (offset.lengthSq() < 1e-4) offset.copy(MAP_OVERVIEW_POS);
      offset.normalize();
    }

    if (mode !== 'free') {
      controls.target.copy(ORIGIN);
      controls.enableZoom = false;
      controls.minDistance = BASE_MIN_DIST;
      controls.maxDistance = MAP_MAX_DIST;
      controls.enabled = true;
      setMode('free');
    }

    const rig = computeScaleRig(clampedU);
    activeGalaxy = null;
    holeCenter.copy(ORIGIN);
    holeTheme = 0;
    setDiskTilt(0, 0);
    holeScale = rig.baseScale;
    holeAlpha = rig.holeAlpha;
    dustAlpha = rig.holeAlpha;
    mapOpacity = rig.mapOpacity;
    cosmosMix = rig.cosmosMix;

    if (clampedU < 0.78 && controls.target.lengthSq() > 1e-5) {
      controls.target.lerp(ORIGIN, smooth(clamp01((0.78 - clampedU) / 0.12)));
    }
    controls.enablePan = clampedU >= U_STARMAP_UI;
    camera.position.copy(controls.target).addScaledVector(offset, rig.camDist);
    camera.fov = baseFov();
    camera.updateProjectionMatrix();
    syncFreeUiMode();
  };

  const scalable = () => mode === 'leaving' || mode === 'free';

  const onScaleDown = (e: PointerEvent) => {
    if (!sm || !scalable() || activeScalePointerId !== null) return;
    e.preventDefault();
    e.stopPropagation();
    draggingScale = true;
    activeScalePointerId = e.pointerId;
    activeScaleIsTouch = e.pointerType === 'touch';
    scaleDownY = e.clientY;
    scaleMoved = false;
    scaleFly = null;
    sm.scaleRoot.dataset.dragging = 'true';
    try {
      sm.scaleRoot.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    const rect = sm.scaleTrack.getBoundingClientRect();
    const clickU = clamp01((e.clientY - rect.top) / Math.max(rect.height, 1));
    const thumbY = rect.top + clamp01(scaleU) * rect.height;
    const grabSlop = activeScaleIsTouch ? 36 : 16;
    if (Math.abs(e.clientY - thumbY) <= grabSlop) {
      // 手指/光标抓在当前游标附近：原地锚定零跳变，直接 1:1 顺滑拖走
      scaleAnchorU = scaleU;
      targetScaleU = scaleU;
    } else {
      scaleAnchorU = clickU;
      targetScaleU = clickU;
    }
    scaleDampingActive = true;
  };

  const onScaleMove = (e: PointerEvent) => {
    if (!draggingScale || e.pointerId !== activeScalePointerId || !scalable() || !sm) return;
    e.preventDefault();
    e.stopPropagation();
    const moveThreshold = activeScaleIsTouch ? 3 : 5;
    if (!scaleMoved && Math.abs(e.clientY - scaleDownY) > moveThreshold) {
      scaleMoved = true;
    }
    if (scaleMoved) {
      const trackH = Math.max(sm.scaleTrack.getBoundingClientRect().height, 1);
      const lever = activeScaleIsTouch ? DRAG_LEVER_TOUCH : DRAG_LEVER_MOUSE;
      const deltaU = ((e.clientY - scaleDownY) / trackH) * lever;
      targetScaleU = clamp01(scaleAnchorU + deltaU);
      scaleDampingActive = true;
    }
  };

  const onScaleUp = (e: PointerEvent) => {
    if (!draggingScale || e.pointerId !== activeScalePointerId) return;
    e.stopPropagation();
    draggingScale = false;
    activeScalePointerId = null;
    delete sm?.scaleRoot.dataset.dragging;
    try {
      sm?.scaleRoot.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  };
  const onTouchCancel = (e: PointerEvent) => {
    if (e.pointerType === 'touch') {
      activeTouches.delete(e.pointerId);
      if (activeTouches.size < 2) pinchDist0 = 0;
    }
  };

  const onWheel = (e: WheelEvent) => {
    if (mode !== 'free') return;
    e.preventDefault();
    if (draggingScale) return;
    scaleFly = null;
    mapFocus = null;
    const baseU = targetScaleU ?? scaleU;
    const modeMul =
      e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? Math.max(canvas.clientHeight, 400) : 1;
    const dy = e.deltaY * modeMul;
    const step = Math.sign(dy) * Math.min(Math.abs(dy), 180) * 0.00016;
    targetScaleU = clamp01(baseU + step);
    scaleDampingActive = true;
  };

  const onMiniClick = () => {
    if (mode === 'galaxy' || mode === 'flyingGalaxy') returnToStarMap();
    else openStarMap();
  };
  const starTagHandlers = (sm?.nodeTags ?? []).map((item) => {
    const fn = (e: MouseEvent) => {
      e.preventDefault();
      const node = starNodeMap.get(item.id);
      if (node) handleStarNodeClick(node);
    };
    item.tag.label.addEventListener('click', fn);
    return { el: item.tag.label, fn };
  });
  if (sm) {
    sm.miniBtn.addEventListener('click', onMiniClick);
    sm.scaleRoot.addEventListener('pointerdown', onScaleDown);
    sm.scaleRoot.addEventListener('pointermove', onScaleMove);
    sm.scaleRoot.addEventListener('pointerup', onScaleUp);
    sm.scaleRoot.addEventListener('pointercancel', onScaleUp);
  }

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      goBack();
    } else if (e.key === 'Enter' && document.activeElement === canvas) {
      dive();
    }
  };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onTouchCancel);
  canvas.addEventListener('pointerleave', onLeave);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('dblclick', goBack);
  options.hole.label.addEventListener('click', onHoleLabel);
  window.addEventListener('keydown', onKey);

  // ---- 屏幕标注 ----
  const projected = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();
  const rim = new THREE.Vector3();

  function show(tag: Tag, on: boolean) {
    const v = on ? '1' : '0';
    if (tag.label.style.opacity === v) return;
    tag.line.style.opacity = v;
    tag.dot.style.opacity = v;
    tag.label.style.opacity = v;
    tag.label.style.pointerEvents = on ? '' : 'none';
  }

  // 直接将世界坐标投影到屏幕（不经过引力透镜偏移，给星图和黑洞中心用）
  function projectWorld(p: THREE.Vector3) {
    projected.copy(p).project(camera);
    camera.getWorldDirection(forward);
    if (forward.dot(offset.copy(p).sub(camera.position)) <= 0) return null;
    if (Math.abs(projected.x) > 0.96 || Math.abs(projected.y) > 0.96) return null;
    return {
      x: (projected.x * 0.5 + 0.5) * canvas.clientWidth,
      y: (-projected.y * 0.5 + 0.5) * canvas.clientHeight,
    };
  }

  // 把一个世界坐标点投到屏幕上；在镜头后面或出了画面就返回 null
  function toScreen(point: THREE.Vector3) {
    // 标注要贴着画面上的像，不是物体的真实位置
    const p = lensPoint(point, camera.position, lensedTmp);
    return projectWorld(p);
  }

  // 引线：从端点斜着出去一段，再水平拉到文字下面。右边放不下翻到左边；
  // 两边都放不下（窄屏）就竖直往上引
  const tagPosTmp = new THREE.Vector3();
  let holeLabelTop = Number.NEGATIVE_INFINITY;
  function drawTag(tag: Tag, ax: number, ay: number, rise: number) {
    const w = canvas.clientWidth;
    const labelW = labelWidth.get(tag.label) ?? 120;
    const run = labelW + 8;
    const margin = 16;
    const right = w - (sm && mode === 'free' && w < 600 ? 52 : margin);
    let points: string;
    let lx: number;
    let ly: number;
    if (ax + rise + run < right || ax - rise - run > margin) {
      const sx = ax + rise + run < right ? 1 : -1;
      const bx = ax + sx * rise;
      const by = ay - rise;
      const ex = bx + sx * run;
      points = `${ax},${ay} ${bx},${by} ${ex},${by}`;
      lx = sx > 0 ? bx + 4 : ex + 4;
      ly = by - 26;
    } else {
      const by = ay - rise - 10;
      points = `${ax},${ay} ${ax},${by}`;
      lx = ax - labelW / 2;
      ly = by - 28;
    }
    lx = Math.max(margin, Math.min(lx, right - labelW));
    if (tag === options.hole) holeLabelTop = ly;
    else if (w < 600 && Math.abs(ly - holeLabelTop) < 28) {
      ly = holeLabelTop - 30;
      points = `${ax},${ay} ${ax},${ly + 24} ${lx + labelW / 2},${ly + 24}`;
    }
    tag.line.setAttribute('points', points);
    tag.dot.setAttribute('cx', String(ax));
    tag.dot.setAttribute('cy', String(ay));
    tag.label.style.transform = `translate(${lx}px, ${ly}px)`;
  }

  // 黑洞的引线从阴影右上方的边缘引出，返回黑洞是否在画面里
  function placeHoleTag(on: boolean): boolean {
    if (holeAlpha < 0.45) {
      show(options.hole, false);
      return false;
    }
    const s = projectWorld(holeCenter);
    holeUniforms.uHoleNdc.value.set(projected.x, projected.y);
    if (!s) {
      show(options.hole, false);
      return false;
    }
    if (on) {
      right.setFromMatrixColumn(camera.matrixWorld, 0);
      rim
        .copy(holeCenter)
        .addScaledVector(right, 2.9 * holeScale)
        .project(camera);
      const radiusPx = Math.abs((rim.x * 0.5 + 0.5) * canvas.clientWidth - s.x);
      if (mode === 'galaxy') {
        if (activeGalaxy?.id === 'base') {
          const dotX = THREE.MathUtils.clamp(s.x - radiusPx * 0.36, 64, canvas.clientWidth - 260);
          const dotY = THREE.MathUtils.clamp(
            s.y + radiusPx * 0.44,
            canvas.clientHeight * 0.46,
            canvas.clientHeight - 175,
          );
          drawTag(options.hole, dotX, dotY, 22);
        } else {
          const dotX = THREE.MathUtils.clamp(s.x + radiusPx * 0.16, 56, canvas.clientWidth * 0.3);
          const dotY = THREE.MathUtils.clamp(s.y - radiusPx * 0.08, 200, canvas.clientHeight * 0.5);
          drawTag(options.hole, dotX, dotY, 24);
        }
      } else {
        drawTag(options.hole, s.x + radiusPx * 0.72, Math.max(s.y - radiusPx * 0.72, 110), 46);
      }
    }
    show(options.hole, on);
    return true;
  }

  // 物体是否几乎正对黑洞背后。透镜会把黑洞背后的东西弯到阴影外面，所以不用再藏；
  // 只有物体横跨在视线轴上时不行：它两边的顶点被甩到黑洞两侧，三角形会横穿阴影
  function behindHole(p: THREE.Vector3, radius = 1) {
    offset.copy(camera.position).normalize();
    const along = -p.dot(offset);
    if (along <= 0) return false;
    return Math.sqrt(Math.max(p.lengthSq() - along * along, 0)) < radius * 1.3;
  }

  function placeTag(tag: Tag, p: THREE.Vector3, on: boolean, occludedRadius = 0) {
    const s = on && (occludedRadius <= 0 || !behindHole(p, occludedRadius)) ? toScreen(p) : null;
    if (!s) {
      show(tag, false);
      return;
    }
    drawTag(tag, s.x, s.y, 18);
    show(tag, true);
  }

  // ---- 每帧 ----
  let startAt = performance.now();
  let last = startAt;
  let hover = 0;
  // 自适应分辨率：连续几十帧算平均帧时间，掉帧就降像素比，宽裕了再慢慢升回去
  const quality = new RenderScale();
  let raf = 0;
  const lookNow = new THREE.Vector3();
  const lookDir = new THREE.Vector3();
  const lensedTmp = new THREE.Vector3();
  let shakePhase = 0;
  const c1 = new THREE.Vector3();
  const c2 = new THREE.Vector3();
  const goalPos = new THREE.Vector3();
  const goalLook = new THREE.Vector3();

  // 广义相对论等效原理：自由落体穿过视界局部惯性系平顺滑行；
  // 仅在深入内光子球层（rush > 0.4）后保留极低频（~0.85 Hz）、微幅的参考系拖曳微倾，消除近距高频机械震动带来的眩晕
  function shakeCamera(rush: number, beta: number, dt: number) {
    const drag = smooth(clamp01((rush - 0.4) / 0.55));
    if (drag <= 0.001) return;
    const drift = drag * (0.45 + 0.55 * clamp01(beta / 0.82));
    shakePhase += dt * Math.PI * 2 * 0.85;
    camera.rotateX(Math.sin(shakePhase) * drift * 0.0012);
    camera.rotateY(Math.sin(shakePhase * 0.79 + 1.4) * drift * 0.0012);
    camera.rotateZ(Math.sin(shakePhase * 0.63 + 2.7) * drift * 0.002);
  }

  // 第二遍只画几何体，走透镜方程的另一个解（次像）。材质、矩阵、灯光都和第一遍共用，不用维护一份克隆。
  // 次像是翻转的，三角形绕向也反了，这一遍要反过来算正面，否则看到的是物体的背面。
  // 在黑洞前面的物体没有次像，直接跳过省绘制调用。手机上不画：次像很小，看不出来
  const gl = renderer.getContext();
  const probesShown = new Array<boolean>(probes.length);
  let lastDistText = '';
  let lastHeadText = '';
  let lastVeilOpacity = '0';
  let lastCopyOpacity = '';
  let lastMiniScale = -1;
  let lastMiniAlpha = -1;
  let lastMiniPointerOff = false;
  let miniAt = -1000;
  function isBehind(p: THREE.Vector3) {
    return p.dot(offset.copy(camera.position)) < 0;
  }
  function renderSecondaryImages(skip: boolean) {
    if (lite || skip) return;
    const stationShown = station.visible;
    station.visible = stationShown && isBehind(stationPos);
    for (let i = 0; i < probes.length; i++) {
      const p = probes[i];
      probesShown[i] = p.group.visible;
      p.group.visible = p.group.visible && isBehind(p.group.position);
    }
    camera.layers.set(IMAGE_LAYER);
    warpImage.value = 1;
    renderer.autoClear = false;
    renderer.state.setFlipSided(false);
    gl.frontFace(gl.CW);
    renderer.render(scene, camera);
    gl.frontFace(gl.CCW);
    renderer.autoClear = true;
    warpImage.value = 0;
    camera.layers.set(0);
    station.visible = stationShown;
    for (let i = 0; i < probes.length; i++) probes[i].group.visible = probesShown[i];
  }

  function frame() {
    if (disposed || navigating) {
      raf = 0;
      return;
    }
    raf = requestAnimationFrame(frame);
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 0.05);
    const frameMs = now - last;
    last = now;
    const t = now - modeAt;

    if (!still) {
      simTime += dt;
      holeUniforms.uTime.value += dt;
      dustUniforms.uTime.value += dt;
      holo.rotation.y += dt * 0.25;
      holo.rotation.x = Math.sin(simTime * 0.35) * 0.1;
    }
    // 桅杆顶上的航标灯：短促地闪一下，大部分时间是暗的
    const blink = 0.25 + 0.75 * Math.max(0, Math.sin(simTime * 2.2)) ** 8;
    stationBeacon.color.setRGB(blink, blink * 0.14, blink * 0.1);

    let beta = 0;
    let diveRush = 0;

    placeStation();
    if (mode !== 'galaxy' && mode !== 'flyingGalaxy' && scaleU < 0.24) updateProbes();
    stationQuat.copy(station.quaternion);

    if (mode === 'deck') {
      // 站在跟着空间站一起转的参考系里：视线方向跟着空间站的朝向转，人跟着甲板走
      offset.copy(controls.target).sub(camera.position);
      offset.applyQuaternion(lastQuat.invert()).applyQuaternion(stationQuat);
      camera.position.copy(eye);
      controls.target.copy(eye).add(offset);
      scaleU = camDistToU(camera.position.length());
      holeScale = 1;
      holeAlpha += (1 - holeAlpha) * Math.min(dt * 6, 1);
      dustAlpha = holeAlpha;
      mapOpacity += (0 - mapOpacity) * Math.min(dt * 6, 1);
      cosmosMix = mapOpacity;
    } else if (mode === 'free') {
      if (scaleFly) {
        const fk = still ? 1 : clamp01((now - scaleFly.startAt) / scaleFly.duration);
        const fe = asymmetricCruise(fk);
        scaleU = THREE.MathUtils.lerp(scaleFly.fromU, scaleFly.toU, fe);
        controls.target.lerpVectors(scaleFly.fromTarget, scaleFly.toTarget, fe);
        if (scaleFly.toDir) {
          offset.copy(scaleFly.fromDir).lerp(scaleFly.toDir, fe).normalize();
        } else {
          offset.copy(camera.position).sub(controls.target);
          if (offset.lengthSq() < 1e-4) offset.copy(scaleFly.fromDir);
          offset.normalize();
        }
        const rig = computeScaleRig(scaleU);
        camera.position.copy(controls.target).addScaledVector(offset, rig.camDist);
        if (fk >= 1) {
          scaleFly = null;
          if (sm) delete sm.miniBtn.dataset.compact;
          controls.update();
        }
      } else if (mapFocus) {
        const fk = clamp01((now - mapFocus.startAt) / 850);
        const fe = smoother(fk);
        controls.target.lerpVectors(mapFocus.fromTarget, mapFocus.toTarget, fe);
        camera.position.lerpVectors(mapFocus.fromPos, mapFocus.toPos, fe);
        scaleU = camDistToU(camera.position.distanceTo(controls.target));
        if (fk >= 1) mapFocus = null;
      } else if (dragScaleU === null && !scaleDampingActive) {
        scaleU = camDistToU(camera.position.distanceTo(controls.target));
      }

      if (scaleU < 0.78 && controls.target.lengthSq() > 1e-5 && !scaleFly && !mapFocus) {
        controls.target.lerp(ORIGIN, Math.min(dt * 8, 1) * smooth(clamp01((0.78 - scaleU) / 0.14)));
      }
      controls.enablePan = scaleU >= U_STARMAP_UI && !scaleFly && !scaleDampingActive;

      const rig = computeScaleRig(scaleU);
      holeCenter.copy(ORIGIN);
      holeScale = rig.baseScale;
      holeAlpha = rig.holeAlpha;
      dustAlpha = rig.holeAlpha;
      mapOpacity = rig.mapOpacity;
      cosmosMix = rig.cosmosMix;
      const targetFov = baseFov();
      if (Math.abs(camera.fov - targetFov) > 0.02) {
        camera.fov = targetFov;
        camera.updateProjectionMatrix();
      }
      syncFreeUiMode();
    } else if (mode === 'leaving') {
      // 减少动态效果时一步到位
      const k = still ? 1 : smooth(clamp01(t / LEAVE_MS));
      goalLook.lerpVectors(from.target, ORIGIN, k);
      offset.copy(camera.position).sub(controls.target);
      spherical.setFromVector3(offset);
      spherical.radius = THREE.MathUtils.lerp(0.05, FREE_DISTANCE, k);
      // 俯仰按时间插值、不按帧累加：页面在后台被降帧时也要走到俯瞰角度；水平方向留给拖动
      spherical.phi = THREE.MathUtils.lerp(leavePhi, FREE_PHI, k);
      controls.target.copy(goalLook);
      camera.position.copy(goalLook).add(offset.setFromSpherical(spherical));
      scaleU = camDistToU(camera.position.distanceTo(goalLook));
      if (k >= 1) {
        controls.enableZoom = false;
        controls.enablePan = false;
        controls.minDistance = BASE_MIN_DIST;
        controls.maxDistance = MAP_MAX_DIST;
        setMode('free');
      }
    } else if (mode === 'returning') {
      // 整段飞回去都看得到：先抬升、绕到空间站后上方，再降落到甲板上。终点跟着空间站走，每帧重新算
      const k = still ? 1 : clamp01(t / RETURN_MS);
      const e = smooth(k);
      const back = offsetTmp.copy(eye).normalize();
      c1.copy(from.pos).addScaledVector(stationUp, from.pos.distanceTo(eye) * 0.25);
      c2.copy(eye).addScaledVector(back, 14).addScaledVector(stationUp, 7);
      bezier(from.pos, c1, c2, eye, e, camera.position);
      // 视线：前半程看着黑洞，最后一段转成甲板上的默认朝向。插值的是视线方向、不是注视点：
      // 注视点从远处收到眼前 0.05 的话，镜头离终点只差几厘米时方向会被这点残差带着甩一下，落地前视角就抽一下
      goalLook.lerpVectors(from.target, ORIGIN, smooth(clamp01(k / 0.5)));
      lookNow.copy(goalLook).sub(camera.position).normalize();
      lookDir.copy(ORIGIN).sub(eye).normalize();
      lookNow.lerp(lookDir, smooth(clamp01((k - 0.75) / 0.25))).normalize();
      controls.target.copy(camera.position).addScaledVector(lookNow, 0.05);
      if (k >= 1) {
        camera.position.copy(eye);
        controls.target.copy(deckLook());
        controls.enableZoom = false;
        controls.enablePan = false;
        // 自由视角把最近距离设成了 6，甲板上视线目标只在眼前 0.05：不还原的话第一次 update 会把镜头往后弹出 6，
        // 下一帧又被拉回眼睛的位置，落地那一下就是闪一下、卡一下
        controls.minDistance = 0;
        controls.maxDistance = Infinity;
        controls.enabled = true;
        setMode('deck');
      }
    } else if (mode === 'undocking') {
      const k = still ? 1 : clamp01(t / UNDOCK_MS);
      const e = smooth(k);
      // 先往外退一段，再升到俯瞰位置
      c1.copy(from.pos).addScaledVector(offsetTmp.copy(from.pos).normalize(), 10);
      c2.copy(undockTo).addScaledVector(DISK_N, 12);
      bezier(from.pos, c1, c2, undockTo, e, camera.position);
      controls.target.lerpVectors(from.target, ORIGIN, smooth(clamp01(k / 0.8)));
      if (k >= 1) {
        camera.position.copy(undockTo);
        controls.target.copy(ORIGIN);
        controls.enableZoom = false;
        controls.enablePan = false;
        controls.minDistance = BASE_MIN_DIST;
        controls.maxDistance = MAP_MAX_DIST;
        controls.enabled = true;
        controls.update();
        setMode('free');
      }
    } else if ((mode === 'docking' || mode === 'docked' || mode === 'warping') && docked) {
      if (mode === 'docking') {
        placeDock(docked, 0);
        const k = clamp01(t / DOCK_MS);
        const e = smoother(k);
        const out = offsetTmp.copy(docked.group.position).normalize();
        const tangent = sideTmp.crossVectors(DISK_N, out).normalize();
        c1.copy(from.pos)
          .lerp(dockPos, 0.34)
          .addScaledVector(DISK_N, Math.min(from.pos.distanceTo(dockPos) * 0.14, 7));
        c2.copy(dockPos)
          .addScaledVector(out, 4.0)
          .addScaledVector(DISK_N, 1.3)
          .addScaledVector(tangent, -3.2);
        bezier(from.pos, c1, c2, dockPos, e, camera.position);
        controls.target.lerpVectors(from.target, dockLook, smoother(clamp01(k / 0.85)));
        if (k >= 1) {
          camera.position.copy(dockPos);
          controls.target.copy(dockLook);
          dockPhase = 0;
          dockBlend = 0;
          setMode('docked');
          openTerminal(docked);
        }
      } else {
        // 停靠后沿开普勒轨道伴飞跟随：柔缓引入微幅零重力相对漂移与悬停视差，跃迁收屏时平稳归正
        dockPhase += dt;
        dockBlend = Math.min(1, dockBlend + dt * 0.65);
        const pd = 1 - Math.exp(-5 * dt);
        dockLookX += (dockPointerX - dockLookX) * pd;
        dockLookY += (dockPointerY - dockLookY) * pd;
        placeDock(docked, smooth(dockBlend));
        camera.position.copy(dockPos);
        controls.target.copy(dockLook);
        if (mode === 'warping' && t >= FOLD_MS)
          startDive(docked.href, `正在穿越视界 · 前往「${docked.label}」`);
      }
    } else if (mode === 'flyingGalaxy' && activeGalaxy) {
      // 符合天体物理尺度的四阶段跨尺度航行：
      // 1) 星系际锁星慢加速接近宿主星系（此时看不见黑洞）
      // 2) 穿入星系旋臂，星云核球辉光迎面点亮
      // 3) 核球光晕退散，中心超大质量黑洞与吸积盘解析显现
      // 4) 引力势阱内平滑制动，悬停于贴盘面近景
      const k = clamp01(t / GALAXY_FLY_MS);
      const posEase = asymmetricCruise(k);
      const aimEase = smoother(clamp01(k / 0.45));
      const targetScale = activeGalaxy.holeScale ?? 1.85;
      const targetFov = camera.aspect < 1 ? 66 : 58;
      const warpPulse = Math.sin(Math.PI * k) ** 1.6 * 2.4;
      galaxyViewPos(activeGalaxy, galaxyGoalPos);
      galaxyViewTarget(activeGalaxy, galaxyGoalTarget);
      camera.position.lerpVectors(from.pos, galaxyGoalPos, posEase);
      controls.target.lerpVectors(from.target, galaxyGoalTarget, aimEase);
      camera.fov = THREE.MathUtils.lerp(from.fov, targetFov, smoother(k)) + warpPulse;
      camera.updateProjectionMatrix();

      mapOpacity = from.mapOpacity * (1 - smoother(clamp01((k - 0.16) / 0.42)));
      cosmosMix = 1 - smooth(clamp01((k - 0.22) / 0.42));
      holeAlpha = smooth(clamp01((k - 0.56) / 0.3));
      holeScale = THREE.MathUtils.lerp(
        targetScale * 0.34,
        targetScale,
        smoother(clamp01((k - 0.54) / 0.4)),
      );
      dustAlpha = smooth(clamp01((k - 0.4) / 0.44));
      beta = 0.1 * Math.sin(clamp01((k - 0.22) / 0.5) * Math.PI) ** 1.5;

      if (k >= 1) {
        holeScale = targetScale;
        cosmosMix = 0;
        beta = 0;
        camera.fov = targetFov;
        camera.updateProjectionMatrix();
        camera.position.copy(galaxyGoalPos);
        controls.target.copy(galaxyGoalTarget);
        mapOpacity = 0;
        holeAlpha = 1;
        dustAlpha = 1;
        controls.enableZoom = true;
        controls.enablePan = false;
        controls.minDistance = 2.9 * holeScale;
        controls.maxDistance = 36 * holeScale;
        controls.enabled = true;
        controls.update();
        setMode('galaxy');
      }
    } else if (mode === 'galaxy') {
      holeAlpha = 1;
      dustAlpha = 1;
      mapOpacity = 0;
      cosmosMix = 0;
    } else if (mode === 'leavingGalaxy') {
      const k = clamp01(t / 1850);
      const posEase = asymmetricCruise(k);
      const aimEase = smoother(clamp01(k / 0.72));
      const goalPos = savedMapCam?.pos ?? MAP_OVERVIEW_POS;
      const goalTarget = savedMapCam?.target ?? ORIGIN;
      const goalU = savedMapCam?.scaleU ?? U_MAP_REF;
      const targetRig = computeScaleRig(goalU);
      const targetFov = camera.aspect < 1 ? 62 : 42;

      camera.position.lerpVectors(from.pos, goalPos, posEase);
      controls.target.lerpVectors(from.target, goalTarget, aimEase);
      camera.fov = THREE.MathUtils.lerp(from.fov, targetFov, smoother(k));
      camera.updateProjectionMatrix();

      holeAlpha = from.holeAlpha * (1 - smooth(clamp01(k / 0.48)));
      dustAlpha = from.holeAlpha * (1 - smooth(clamp01(k / 0.42)));
      holeScale = THREE.MathUtils.lerp(
        from.holeScale,
        from.holeScale * 0.28,
        smoother(clamp01(k / 0.52)),
      );
      mapOpacity = THREE.MathUtils.lerp(
        from.mapOpacity,
        targetRig.mapOpacity,
        smooth(clamp01((k - 0.22) / 0.56)),
      );
      cosmosMix = smooth(clamp01((k - 0.18) / 0.54));
      beta = 0.06 * Math.sin(clamp01((k - 0.12) / 0.55) * Math.PI) ** 1.5;

      if (k >= 1) {
        activeGalaxy = null;
        holeCenter.copy(ORIGIN);
        holeTheme = 0;
        setDiskTilt(0, 0);
        scaleU = goalU;
        savedMapCam = null;
        beta = 0;
        camera.fov = targetFov;
        camera.updateProjectionMatrix();
        camera.position.copy(goalPos);
        controls.target.copy(goalTarget);
        controls.enableZoom = false;
        controls.enablePan = scaleU >= U_STARMAP_UI;
        controls.minDistance = BASE_MIN_DIST;
        controls.maxDistance = MAP_MAX_DIST;
        controls.enabled = true;
        setMode('free');
        applyLiveScale(scaleU);
        controls.update();
      }
    } else if (mode === 'diving') {
      // 先平滑转正对准当前黑洞中心，再沿测地线加速冲进视界；后半段速度接近光速，星空往前方收拢成隧道
      const k = clamp01(t / DIVE_MS);
      const turn = smoother(clamp01(k / 0.36));
      const rush = clamp01((k - 0.15) / 0.8);
      diveRush = rush;
      const e = rush ** 2.2;
      goalPos
        .copy(from.pos)
        .sub(holeCenter)
        .setLength(1.05 * holeScale)
        .add(holeCenter);
      camera.position.lerpVectors(from.pos, goalPos, e);
      lookNow.lerpVectors(from.target, holeCenter, turn);
      controls.target.copy(lookNow);
      camera.fov = THREE.MathUtils.lerp(from.fov, 88, smooth(rush));
      camera.updateProjectionMatrix();
      // 速度在中段最快、接近视界时收下来：光行差会把正前方的东西压小，
      // 一直全速的话冲到最后黑洞只剩画面中间一个点，胀满全屏的那一下就没了
      beta = 0.82 * Math.sin(Math.PI * clamp01((rush - 0.08) / 0.86)) ** 1.3;
      holeUniforms.uDive.value = rush;
      dustUniforms.uDive.value = rush;
      mapOpacity = from.mapOpacity * (1 - smooth(clamp01(k / 0.35)));
      // 最后越过视界：一黑，接着是加载画面
      veil.style.background = '#000';
      const diveVeil = String(smooth(clamp01((k - 0.88) / 0.12)));
      lastVeilOpacity = diveVeil;
      veil.style.opacity = diveVeil;
      const r = Math.max(
        camera.position.distanceTo(holeCenter) / Math.max(holeScale, 1e-4),
        1.0001,
      );
      hud.distance.textContent = `距视界 ${(r - 1).toFixed(2)} Rs · 时间流速 ×${Math.sqrt(1 - 1 / r).toFixed(2)}`;
      if (k >= 1) {
        // 场景不用再画了，把显卡和主线程都让给加载
        cancelAnimationFrame(raf);
        travel(diveTo.href, diveTo.title, options.loader);
        return;
      }
    }

    // 滑尺长按拖动的流体阻尼惯性（拖动期间精准跟手，松手后保留一小段丝滑尾迹）
    if (scaleDampingActive && targetScaleU !== null) {
      const damp = draggingScale ? (activeScaleIsTouch ? 12.0 : 9.5) : 5.4;
      scaleU += (targetScaleU - scaleU) * Math.min(dt * damp, 1);
      applyLiveScale(scaleU);
      if (!draggingScale && Math.abs(targetScaleU - scaleU) < 0.0008) {
        scaleU = targetScaleU;
        applyLiveScale(scaleU);
        scaleDampingActive = false;
        targetScaleU = null;
        dragScaleU = null;
        if (mode === 'free') controls.update();
      }
    }

    const freeRig = mode === 'free' ? computeScaleRig(scaleU) : null;

    // 基地局域物体（Stratum 0）：随连续尺度平滑缩入银心核球并淡出；在外围星系特写时全程隐藏
    const inCosmos =
      mode === 'galaxy' ||
      mode === 'flyingGalaxy' ||
      mode === 'leavingGalaxy' ||
      (mode === 'diving' && activeGalaxy !== null) ||
      (freeRig !== null && freeRig.basePropsAlpha <= 0.005);

    if (!inCosmos) {
      baseRig.scale.setScalar(freeRig ? freeRig.baseScale : 1);
      baseRig.visible = true;
      station.visible = mode !== 'diving' || !behindHole(stationPos, 2.0);
      for (const p of probes) p.group.visible = true;
      rocks.group.visible = true;
      rocks.update(simTime, behindHole);
    } else {
      baseRig.visible = false;
      station.visible = false;
      for (const p of probes) p.group.visible = false;
      rocks.group.visible = false;
    }

    // Stratum 0 -> 1 暖金星点核心与斯隆长城连续缩放（外围星系飞入/返回期间随星图平滑同步显隐）
    const coreOpacity =
      mode === 'free'
        ? (freeRig?.baseCoreOpacity ?? 0)
        : mode === 'flyingGalaxy' || mode === 'leavingGalaxy'
          ? mapOpacity
          : 0;
    baseCore.visible = coreOpacity > 0.004;
    if (baseCore.visible) {
      baseCoreUniforms.uOpacity.value = coreOpacity;
      baseCoreUniforms.uSize.value = 18 * ratio;
    }
    starMap.group.scale.setScalar(freeRig ? freeRig.starmapScale : 1);

    skyLight.intensity = 0.38;
    diskLight.intensity = 2.55;
    diskLight.color.setHex(0xffc894);
    coronaLight.intensity = 0.52;

    holeUniforms.uBeta.value = beta;
    warpBeta.value = beta;
    warpCenter.value.copy(holeCenter);
    warpScale.value = holeScale;
    holeUniforms.uHoleScale.value = holeScale;
    holeUniforms.uHoleAlpha.value = holeAlpha;
    holeUniforms.uHoleTheme.value = holeTheme;
    holeUniforms.uCosmosMix.value =
      mode === 'flyingGalaxy' || mode === 'leavingGalaxy' || mode === 'free' || mapOpacity > 0.005
        ? cosmosMix
        : mapOpacity;
    holeUniforms.uNucleusGlow.value = 0;
    dustUniforms.uDustAlpha.value = dustAlpha;
    dustUniforms.uHoleTheme.value = holeTheme;
    dustUniforms.uSize.value = holeScale > 1.25 ? 14 : 18;
    dust.visible = dustAlpha > 0.005;
    starMap.setOpacity(mapOpacity, simTime, ratio);
    updateStreaks(beta, dt);

    if (scripted() || scaleDampingActive || scaleFly !== null) {
      camera.lookAt(controls.target);
    } else {
      controls.update();
    }
    if (mode === 'diving') shakeCamera(diveRush, beta, dt);
    camera.updateMatrixWorld();
    lastQuat.copy(stationQuat);

    // 平时保持完全透明（开场由加载层直接渐隐揭开），转场与深空入场阶段由对应状态控制遮幕
    const ownsVeil = mode === 'diving';
    if (!ownsVeil && lastVeilOpacity !== '0') {
      lastVeilOpacity = '0';
      veil.style.opacity = '0';
    }

    // 标题只在甲板上显示，按时间算
    const onDeck =
      mode === 'deck'
        ? 1
        : mode === 'returning'
          ? clamp01((t - RETURN_MS * 0.75) / (RETURN_MS * 0.25))
          : mode === 'leaving'
            ? 1 - clamp01(t / 800)
            : 0;
    const co = String(onDeck);
    if (co !== lastCopyOpacity) {
      lastCopyOpacity = co;
      copy.style.opacity = co;
    }

    // 轨迹线：甲板上很淡，离开甲板就清楚一些；随 Stratum 0 淡出而收起
    const away = (mode === 'free' && scaleU < 0.14) || mode === 'leaving' ? 1 : 0;
    const nearProbe = mode === 'docked' || mode === 'docking' || mode === 'warping';
    const baseFade = inCosmos || mode === 'diving' ? 0 : freeRig ? freeRig.basePropsAlpha : 1;
    const trackGoal = (away ? 0.18 : nearProbe ? 0.11 : 0.06) * baseFade;
    if (inCosmos) {
      trackMaterial.opacity = 0;
      stationTrackMaterial.opacity = 0;
    } else {
      const rate = Math.min(dt * 4, 1);
      trackMaterial.opacity += (trackGoal - trackMaterial.opacity) * rate;
      stationTrackMaterial.opacity += (away * 0.2 * baseFade - stationTrackMaterial.opacity) * rate;
    }

    hover += ((hovering && !scripted() ? 1 : 0) - hover) * Math.min(dt * 6, 1);
    holeUniforms.uHover.value = hover;
    holeUniforms.uCamPos.value.copy(camera.position);
    holeUniforms.uInvProj.value.copy(camera.projectionMatrixInverse);
    holeUniforms.uProjZ.value.set(
      camera.projectionMatrix.elements[10],
      camera.projectionMatrix.elements[14],
    );
    holeUniforms.uCamWorld.value.copy(camera.matrixWorld);

    // 标注：基地（甲板/自由）、星系核心巨型黑洞、深空星图各管各的标注
    const baseTagsOn = mode === 'deck' || mode === 'leaving' || (mode === 'free' && scaleU < 0.15);
    const galaxyTagsOn = mode === 'galaxy';
    holeLabelTop = Number.NEGATIVE_INFINITY;
    const holeOn = placeHoleTag(baseTagsOn || galaxyTagsOn);
    // 横向光晕只属于侧视：越接近俯视越淡，正上方往下看时它就是一道莫名其妙的横线
    const edgeOn =
      1 - Math.abs(offset.copy(camera.position).sub(holeCenter).normalize().dot(diskN));
    holeUniforms.uStreak.value = holeOn ? edgeOn * edgeOn : 0;

    const baseScaleNow = baseRig.scale.x;
    for (const p of probes)
      placeTag(
        p.tag,
        tagPosTmp.copy(p.group.position).multiplyScalar(baseScaleNow),
        baseTagsOn,
        1.8 * baseScaleNow,
      );
    placeTag(options.base, tagPosTmp.copy(stationPos).multiplyScalar(baseScaleNow), away === 1, 0);

    // 深空星图节点标注 + 极坐标方位刻度 + 右侧缩放尺游标
    if (sm) {
      const mapTagsOn = mode === 'free' && scaleU >= U_STARMAP_UI;
      const smScale = starMap.group.scale.x;
      for (const item of sm.nodeTags) {
        const pos = starPosVec.get(item.id);
        const s =
          mapTagsOn && pos ? projectWorld(offsetTmp.copy(pos).multiplyScalar(smScale)) : null;
        if (!s) {
          show(item.tag, false);
        } else {
          drawTag(item.tag, s.x, s.y, starNodeMap.get(item.id)?.kind === 'hub' ? 22 : 14);
          show(item.tag, true);
        }
      }
      for (let i = 0; i < sm.azimuthLabels.length; i++) {
        const el = sm.azimuthLabels[i];
        const s = mapTagsOn
          ? projectWorld(offsetTmp.copy(AZIMUTH_LABELS[i].position).multiplyScalar(smScale))
          : null;
        if (!s) {
          el.style.opacity = '0';
        } else {
          el.style.opacity = '0.58';
          el.style.transform = `translate(${s.x}px, ${s.y}px) translate(-50%, -50%)`;
        }
      }
      const thumbPct = `${(clamp01(scaleU) * 100).toFixed(2)}%`;
      sm.scaleThumb.style.top = thumbPct;
      if (sm.scalePill) {
        sm.scalePill.style.top = thumbPct;
        const pillText = formatScaleDistance(scaleU);
        if (sm.scalePill.textContent !== pillText) sm.scalePill.textContent = pillText;
      }

      // 右上角斯隆长城微缩窗：随基地尺度拉远向右上角等比例收拢，在斯隆长城交界处自然消失
      const miniShrink = mode === 'free' ? computeMiniMapShrink(scaleU) : { scale: 1, opacity: 1 };
      if (Math.abs(miniShrink.scale - lastMiniScale) > 0.001) {
        lastMiniScale = miniShrink.scale;
        sm.miniBtn.style.setProperty('--mini-scale', miniShrink.scale.toFixed(4));
      }
      if (Math.abs(miniShrink.opacity - lastMiniAlpha) > 0.001) {
        lastMiniAlpha = miniShrink.opacity;
        sm.miniBtn.style.setProperty('--mini-alpha', miniShrink.opacity.toFixed(4));
      }
      const miniPointerOff = mode === 'free' && miniShrink.opacity < 0.08;
      if (miniPointerOff !== lastMiniPointerOff) {
        lastMiniPointerOff = miniPointerOff;
        sm.miniBtn.style.pointerEvents = miniPointerOff ? 'none' : '';
      }
    }

    // 读数：离视界多远（或连续深空对数尺度）、朝哪个方向、俯仰多少
    camera.getWorldDirection(forward);
    const heading = (THREE.MathUtils.radToDeg(Math.atan2(forward.x, -forward.z)) + 360) % 360;
    const pitch = THREE.MathUtils.radToDeg(Math.asin(forward.y));
    if (mode !== 'diving') {
      let distText: string;
      if (mode === 'free' && scaleU >= U_STARMAP_UI) {
        distText = `观测尺度 ${formatScaleDistance(scaleU)}`;
      } else if (mode === 'free' && scaleU > U_FREE + 0.015) {
        distText = `星系尺度 ${formatScaleDistance(scaleU)}`;
      } else if (mode === 'flyingGalaxy') {
        const k = clamp01(t / GALAXY_FLY_MS);
        const label = activeGalaxy?.targetLabel ?? '星系';
        if (k < 0.3) {
          const mpc = THREE.MathUtils.lerp(62, 3.2, clamp01(k / 0.3));
          distText = `飞向「${label}」 · ${mpc.toFixed(1)} Mpc`;
        } else if (k < 0.58) {
          const kly = THREE.MathUtils.lerp(95, 2.4, clamp01((k - 0.3) / 0.28));
          distText = `穿入星系旋臂 · ${kly.toFixed(1)} kly`;
        } else if (k < 0.82) {
          const pc = THREE.MathUtils.lerp(80, 0.8, clamp01((k - 0.58) / 0.24));
          distText = `逼近星系核球 · ${pc.toFixed(1)} pc`;
        } else {
          const rs = Math.max(
            camera.position.distanceTo(holeCenter) / Math.max(holeScale, 1e-4) - 1,
            0.1,
          );
          distText = `引力制动 · 视界 ${rs.toFixed(1)} Rs`;
        }
      } else if (mode === 'galaxy') {
        const rs = Math.max(
          camera.position.distanceTo(holeCenter) / Math.max(holeScale, 1e-4) - 1,
          0.1,
        );
        distText = `距「${activeGalaxy?.targetLabel ?? '星系'}」视界 ${rs.toFixed(1)} Rs`;
      } else {
        distText = `距视界 ${(camera.position.length() - 1).toFixed(1)} Rs`;
      }
      if (distText !== lastDistText) {
        lastDistText = distText;
        hud.distance.textContent = distText;
      }
    }
    const headText = `方位 ${heading.toFixed(0).padStart(3, '0')}° · 俯仰 ${pitch >= 0 ? '+' : ''}${pitch.toFixed(0)}°`;
    if (headText !== lastHeadText) {
      lastHeadText = headText;
      hud.heading.textContent = headText;
      hud.headingTape.style.backgroundPositionX = `${-Math.round(heading * 4)}px`;
      hud.pitchTape.style.backgroundPositionY = `${Math.round(pitch * 4)}px`;
    }

    // 右上角微缩斯隆长城全景图（桌面 50ms / 移动端 80ms 节流，不可见时跳过重绘）
    const miniVisible =
      mode === 'deck' ||
      mode === 'leaving' ||
      mode === 'returning' ||
      mode === 'galaxy' ||
      (mode === 'free' && lastMiniAlpha > 0.01);
    if (sm && miniVisible && now - miniAt >= (lite ? 80 : 50)) {
      miniAt = now;
      const pinId =
        mode === 'galaxy' || mode === 'flyingGalaxy' ? (activeGalaxy?.id ?? null) : null;
      renderMiniMap(sm.miniCanvas, starMap.miniPoints, simTime, pinId, undefined, DOOR_STAR_NODES);
    }

    // 若自适应分辨率待生效，必须在 render 之前调整画布尺寸；否则 setSize 在 render 之后会清空刚画好的缓冲导致黑闪
    if (pendingRatio !== null) {
      ratio = pendingRatio;
      pendingRatio = null;
      renderer.setPixelRatio(ratio);
      renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
      dustUniforms.uPixelRatio.value = ratio;
    }

    renderer.render(scene, camera);
    renderSecondaryImages(inCosmos);

    pendingRatio = quality.sample(
      inCosmos ? 'map' : 'local',
      frameMs,
      ratio,
      lite ? 0.62 : 0.65,
      maxRatio,
      Boolean(down || draggingScale),
    );
  }

  const onVisible = () => {
    if (document.visibilityState !== 'visible') return;
    quality.reset();
    last = performance.now();
    if (!disposed && !navigating && !raf) {
      raf = requestAnimationFrame(frame);
    }
  };
  document.addEventListener('visibilitychange', onVisible);

  // 开场：所有景物与星图已提前挂载，等待所有着色器异步编译与字体就绪，完成首轮完整渲染合成后再交棒收起加载画面
  veil.style.opacity = '0';
  copy.style.opacity = '1';
  lastCopyOpacity = '1';
  setMode('deck');
  let disposed = false;
  let navigating = false;
  let readyRaf1 = 0;
  let readyRaf2 = 0;
  const snapTags = (noTransition: boolean) => {
    const val = noTransition ? 'none' : '';
    for (const tag of allTags) {
      tag.line.style.transition = val;
      tag.dot.style.transition = val;
      tag.label.style.transition = val;
    }
  };
  const begin = () => {
    if (disposed) return;
    options.onProgress?.(0.88, 0.95);
    measureLabels();
    startAt = performance.now();
    last = startAt;
    modeAt = startAt;
    snapTags(true);
    frame();
    readyRaf1 = requestAnimationFrame(() => {
      if (disposed) return;
      snapTags(false);
      readyRaf2 = requestAnimationFrame(() => {
        if (disposed) return;
        options.onReady?.();
      });
    });
  };
  options.onProgress?.(0.68, 0.86);
  const fontsReady = document.fonts ? document.fonts.ready.catch(() => {}) : Promise.resolve();
  const precompileAll = async () => {
    await renderer.compileAsync(scene, camera);
  };
  Promise.all([precompileAll(), fontsReady]).then(begin, begin);

  return {
    travelTo(href, title) {
      if (disposed || navigating) return;
      navigating = true;
      cancelAnimationFrame(raf);
      raf = 0;
      travel(href, title, options.loader);
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(readyRaf1);
      cancelAnimationFrame(readyRaf2);
      cancelAnimationFrame(raf);
      observer.disconnect();
      controls.dispose();
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onTouchCancel);
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('dblclick', goBack);
      options.hole.label.removeEventListener('click', onHoleLabel);
      probes.forEach((p, i) => {
        p.tag.label.removeEventListener('click', handlers[i].onLabel);
        p.terminal.removeEventListener('click', handlers[i].onScreen);
      });
      if (sm) {
        sm.miniBtn.removeEventListener('click', onMiniClick);
        sm.scaleRoot.removeEventListener('pointerdown', onScaleDown);
        sm.scaleRoot.removeEventListener('pointermove', onScaleMove);
        sm.scaleRoot.removeEventListener('pointerup', onScaleUp);
        sm.scaleRoot.removeEventListener('pointercancel', onScaleUp);
        for (const h of starTagHandlers) h.el.removeEventListener('click', h.fn);
      }
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', onVisible);
      // Rocks and the star map own their own resources.
      baseRig.remove(rocks.group);
      const resources = new Set<THREE.Material | THREE.BufferGeometry | THREE.Texture>();
      baseRig.traverse((object) => {
        if (
          !(
            object instanceof THREE.Mesh ||
            object instanceof THREE.Line ||
            object instanceof THREE.Points
          )
        )
          return;
        resources.add(object.geometry);
        for (const mat of Array.isArray(object.material) ? object.material : [object.material]) {
          resources.add(mat);
          if (mat.map) resources.add(mat.map);
        }
      });
      for (const resource of resources) resource.dispose();
      dustGeometry.dispose();
      dust.material.dispose();
      streakGeometry.dispose();
      streakMaterial.dispose();
      mainHoleMat.dispose();
      hole.geometry.dispose();
      baseCoreGeo.dispose();
      baseCoreMat.dispose();
      starMap.dispose();
      rocks.dispose();
      renderer.dispose();
    },
  };
}

import { cappedDpr, FrameFence } from '@shared/utils/frame-budget';
import { canPrefetch } from '@shared/utils/network';
import { RenderScale } from '@shared/utils/render-scale';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildBookshelfBooks } from './books';
import {
  type CameraPreset,
  type CameraTransition,
  computeDragLook,
  computeTransitionDuration,
  computeYawPitchFromTo,
  DEFAULT_FOV,
  DESK_BOOK_PRESET,
  EYE_POS,
  easeInOutCubic,
  fitShelf,
  HOTSPOT_PRESETS,
  MAX_FOV,
  MAX_PITCH,
  MIN_FOV,
  MIN_PITCH,
  OVERVIEW_PITCH,
  overviewYaw,
  SCOPE_EYEPIECE_PRESET,
  wrapAngleRad,
} from './camera';
import { createDayCycle, type RoomPhase } from './day-cycle';
import { makeWoodGrain } from './finishes';
import { createAtmosphere, evaluateShadowRefresh, type LampOverride, lampLevel } from './lighting';
import { createRoomLightmaps } from './lightmap';
import { visibleMaps } from './lightmap-cache';
import { loadRoomAssets } from './load-assets';
import { createModelParts } from './model-parts';
import curtainVertex from './shaders/curtain.glsl?raw';
import shaftFrag from './shaders/shaft.frag.glsl';
import shaftVert from './shaders/shaft.vert.glsl';
import skylightFrag from './shaders/skylight.frag.glsl';
import windowSkyVert from './shaders/window-sky.vert.glsl';
import { createRoomCulling } from './static-culling';
import {
  createCorkBoardTexture,
  createFloorRoughnessMap,
  createFloorTextures,
  createGalleryFrameTexture,
  createMandalaRugTexture,
  createMonitorTexture,
  createPlasterTexture,
  createRugTexture,
  createShelfPlateTexture,
  createStarChartTexture,
  createTvScreenController,
  type UpdatableTexture,
} from './textures';
import { getRoomTheme, readDomTheme } from './themes';
import type {
  FocusTarget,
  HotspotId,
  HoverPayload,
  RoomBook,
  RoomPayload,
  RoomThemeConfig,
} from './types';

export interface HotspotMeta {
  id: HotspotId;
  label: string;
  href?: string;
  target: [number, number, number];
  fov?: number;
}

export const STUDY_HOTSPOTS: Record<HotspotId, HotspotMeta> = Object.fromEntries(
  (Object.keys(HOTSPOT_PRESETS) as HotspotId[]).map((id) => [
    id,
    {
      id,
      label: HOTSPOT_PRESETS[id].label,
      href: HOTSPOT_PRESETS[id].href,
      target: HOTSPOT_PRESETS[id].preset.target,
      fov: HOTSPOT_PRESETS[id].preset.fov,
    },
  ]),
) as Record<HotspotId, HotspotMeta>;

export interface StandaloneStudyRoomOptions {
  initialPhase: RoomPhase;
  container: HTMLElement;
  canvas: HTMLCanvasElement;
  payload: RoomPayload;
  onProgress?: (ratio: number, stageText: string) => void;
  onFirstFrame?: () => void;
  onFocusChange?: (target: FocusTarget, meta: HotspotMeta | null) => void;
  onHover?: (info: HoverPayload | null, clientX: number, clientY: number) => void;
  onBookOpening?: (book: RoomBook) => void;
  onBookOpened?: (book: RoomBook) => void;
  onBookClosed?: () => void;
  onEnterScope?: () => void;
  onExitScope?: () => void;
  onNavigate?: (href: string) => void;
  onError?: (err: unknown, category: 'graphics' | 'assets') => void;
}

export interface StandaloneStudyRoomController {
  setPhase(phase: RoomPhase): void;
  focus(target: FocusTarget): void;
  closeBook(): void;
  exitScope(): void;
  diveIntoScope(onDone?: () => void): void;
  dispose(): void;
}

function createGlowHaloTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255, 244, 214, 1.0)');
    grad.addColorStop(0.28, 'rgba(255, 206, 132, 0.52)');
    grad.addColorStop(0.65, 'rgba(255, 174, 88, 0.14)');
    grad.addColorStop(1, 'rgba(255, 160, 70, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createStandaloneStudyRoom(
  options: StandaloneStudyRoomOptions,
): StandaloneStudyRoomController {
  const {
    container,
    canvas,
    payload,
    onProgress,
    onFirstFrame,
    onFocusChange,
    onHover,
    onBookOpening,
    onBookOpened,
    onBookClosed,
    onEnterScope,
    onExitScope,
    onError,
  } = options;

  let reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const onReducedChange = () => {
    reducedMotion = reducedQuery.matches;
  };
  reducedQuery.addEventListener('change', onReducedChange);

  const domTheme = readDomTheme();
  // Surface albedo stays fixed while the lights change.
  let activeTheme = getRoomTheme(domTheme.palette);
  let requestedPhase = options.initialPhase;
  const cycle = createDayCycle(requestedPhase);
  const atmosphere = createAtmosphere();
  let lampOverride: LampOverride = 'auto';

  const isMobile = window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 768;
  canvas.style.touchAction = 'none';

  // ---- 前置网络与解码管线：与主线程 PMREM / Canvas / 书本初始化并行执行 ----
  let disposed = false;
  const {
    disposableTextures,
    maps,
    glbPromise,
    aoPromise,
    initialLmPromises,
    goboPromise,
    plasterWebpPromise,
    oakWebpPromise,
    curtainWebpPromise,
  } = loadRoomAssets(requestedPhase, isMobile, () => disposed, onProgress);
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'default',
    alpha: false,
  });
  const fence = new FrameFence(renderer.getContext());
  let baseMaxDpr = 1;
  let activeDpr = 1;
  let stopped = false;
  let compileTimeout = 0;
  let presentingFirst = false;
  const stopRendering = () => {
    if (stopped || disposed) return;
    stopped = true;
    clearTimeout(compileTimeout);
    fence.clear();
    onError?.(new Error('WebGL unavailable'), 'graphics');
  };
  canvas.addEventListener('webglcontextlost', stopRendering);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(activeTheme.bg);

  const initW = Math.max(1, container.clientWidth);
  const initH = Math.max(1, container.clientHeight);
  const computeOverviewFov = (aspect: number) =>
    aspect < 0.85 ? Math.min(72, DEFAULT_FOV + (0.85 - aspect) * 32) : DEFAULT_FOV;
  const getOverviewFov = () => computeOverviewFov(camera.aspect || 1);
  const getMaxFov = () => Math.max(MAX_FOV, getOverviewFov() + 6);

  const initFov = computeOverviewFov(initW / initH);
  const camera = new THREE.PerspectiveCamera(initFov, initW / initH, 0.08, 45);
  camera.position.copy(EYE_POS);
  camera.rotation.order = 'YXZ';

  let yaw = overviewYaw(camera.aspect);
  let pitch = OVERVIEW_PITCH;
  let targetFov = initFov;
  let currentFocus: FocusTarget = 'overview';
  const applyCameraPose = () => {
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
  };
  applyCameraPose();

  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = new RoomEnvironment();
  const envTarget = pmrem.fromScene(environment, 0.06);
  environment.dispose();
  const envTex = envTarget.texture;
  scene.environment = envTex;
  const hemiLight = new THREE.HemisphereLight();
  scene.add(hemiLight);

  const windowSunDirLight = new THREE.DirectionalLight('#fff2d6', 0.65);
  windowSunDirLight.position.set(-1.65, 3.2, -4.4);
  windowSunDirLight.target.position.set(-0.6, 0.7, 0.6);
  windowSunDirLight.castShadow = true;
  const sunShadowRes = isMobile ? 1024 : 2048;
  windowSunDirLight.shadow.mapSize.set(sunShadowRes, sunShadowRes);
  windowSunDirLight.shadow.camera.left = -5.45;
  windowSunDirLight.shadow.camera.right = 5.45;
  windowSunDirLight.shadow.camera.top = 5.45;
  windowSunDirLight.shadow.camera.bottom = -5.45;
  windowSunDirLight.shadow.camera.near = 0.5;
  windowSunDirLight.shadow.camera.far = 15.0;
  windowSunDirLight.shadow.bias = -0.0003;
  windowSunDirLight.shadow.normalBias = 0.005;
  windowSunDirLight.shadow.radius = 1.6;
  scene.add(windowSunDirLight, windowSunDirLight.target);

  const windowSpotLight = new THREE.SpotLight('#fff2d6', 7.5, 13, Math.PI / 3.1, 0.16, 1.25);
  windowSpotLight.position.set(-1.65, 2.35, -3.42);
  windowSpotLight.target.position.set(-1.65, 0.45, -0.2);
  // The projected window is the strongest floor light. Its rays must also
  // stop at the desk, seat and wheels, even when the sun map is up to date.
  windowSpotLight.castShadow = true;
  const windowShadowRes = isMobile ? 512 : 1024;
  windowSpotLight.shadow.mapSize.set(windowShadowRes, windowShadowRes);
  windowSpotLight.shadow.camera.near = 0.25;
  windowSpotLight.shadow.bias = -0.00025;
  windowSpotLight.shadow.normalBias = 0.004;
  windowSpotLight.shadow.radius = 1.8;
  scene.add(windowSpotLight, windowSpotLight.target);

  const deskLampLight = new THREE.SpotLight('#ffba66', 0, 3.4, Math.PI / 2.2, 0.72, 1.6);
  deskLampLight.position.set(-2.5, 0.99, -2.78);
  deskLampLight.target.position.set(-2.32, 0.72, -2.76);
  // Keep the shader's shadow count stable as the curtains turn the lamps on.
  deskLampLight.castShadow = true;
  const deskShadowRes = isMobile ? 512 : 1024;
  deskLampLight.shadow.mapSize.set(deskShadowRes, deskShadowRes);
  deskLampLight.shadow.camera.near = 0.1;
  deskLampLight.shadow.camera.far = 3.4;
  deskLampLight.shadow.bias = -0.0004;
  deskLampLight.shadow.normalBias = 0.009;
  deskLampLight.shadow.radius = 2.2;
  scene.add(deskLampLight, deskLampLight.target);

  const deskLampFillLight = new THREE.PointLight('#ffba66', 0, 2.2, 2.0);
  deskLampFillLight.position.set(-2.5, 1.06, -2.78);
  scene.add(deskLampFillLight);

  const floorLampLight = new THREE.SpotLight('#ffb45c', 0, 4.6, Math.PI / 2.1, 0.75, 1.6);
  floorLampLight.position.set(1.8, 1.72, 0.08);
  floorLampLight.target.position.set(1.25, 0.45, 0.25);
  floorLampLight.castShadow = !isMobile;
  const floorShadowRes = isMobile ? 256 : 512;
  floorLampLight.shadow.mapSize.set(floorShadowRes, floorShadowRes);
  floorLampLight.shadow.camera.near = 0.2;
  floorLampLight.shadow.camera.far = 4.6;
  floorLampLight.shadow.bias = -0.0005;
  floorLampLight.shadow.normalBias = 0.009;
  floorLampLight.shadow.radius = 2.2;
  scene.add(floorLampLight, floorLampLight.target);

  const daylightTint = new THREE.Color(0xffeed4);
  const shelfBounceLight = new THREE.PointLight('#ffbc6e', 0, 3.2, 2.0);
  shelfBounceLight.position.set(-2.35, 1.55, -0.9);
  scene.add(shelfBounceLight);

  const sconceDormerLight = new THREE.PointLight('#ffb868', 0, 2.8, 2.0);
  sconceDormerLight.position.set(3.05, 2.08, -0.16);
  scene.add(sconceDormerLight);

  const sconceDoorLight = new THREE.PointLight('#ffb868', 0, 2.8, 2.0);
  sconceDoorLight.position.set(0.0, 2.08, 3.05);
  scene.add(sconceDoorLight);

  // The indirect pass omits the pool of light around the lantern. No cube shadows.
  const lanternLight = new THREE.PointLight('#ffae52', 0, 2.6, 2.0);
  lanternLight.position.set(2.84, 0.72, 2.32);
  lanternLight.castShadow = false;
  scene.add(lanternLight);

  const haloTex = createGlowHaloTexture();
  const deskHaloMat = new THREE.SpriteMaterial({
    map: haloTex,
    color: '#ffcf88',
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const deskHalo = new THREE.Sprite(deskHaloMat);
  deskHalo.position.set(-2.5, 1.03, -2.78);
  deskHalo.scale.set(0.68, 0.68, 1);
  scene.add(deskHalo);

  const floorHaloMat = new THREE.SpriteMaterial({
    map: haloTex,
    color: '#ffc67a',
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const floorHalo = new THREE.Sprite(floorHaloMat);
  floorHalo.position.set(1.8, 1.78, 0.08);
  floorHalo.scale.set(0.95, 0.95, 1);
  scene.add(floorHalo);

  // 3 lightweight volumetric arched-window light shafts
  const shaftUniforms = {
    uColor: { value: new THREE.Color('#ffeed0') },
    uOpacity: { value: 0.22 },
  };
  const shaftMat = new THREE.ShaderMaterial({
    vertexShader: shaftVert,
    fragmentShader: shaftFrag,
    uniforms: shaftUniforms,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const shaftGeo = new THREE.PlaneGeometry(1.75, 4.4);
  const shaftGroup = new THREE.Group();
  shaftGroup.visible = false;
  shaftGroup.position.set(-1.65, 2.6, -3.48);
  const shaftSpecs: Array<{ x: number; y: number; rotY: number; scaleX: number }> = [
    { x: -0.42, y: 0.08, rotY: -0.16, scaleX: 0.76 },
    { x: 0.0, y: 0.18, rotY: 0.0, scaleX: 0.96 },
    { x: 0.42, y: 0.06, rotY: 0.16, scaleX: 0.76 },
  ];
  for (const spec of shaftSpecs) {
    const plane = new THREE.Mesh(shaftGeo, shaftMat);
    // Tuck feathered top smoothly inside the stone window arch with zero sharp line across glass
    plane.position.set(spec.x, spec.y - 1.55, 1.55);
    plane.rotation.set(-0.62, spec.rotY, 0);
    plane.scale.set(spec.scaleX, 1, 1);
    plane.renderOrder = 3;
    shaftGroup.add(plane);
  }
  scene.add(shaftGroup);

  const uDayWeights = { value: new THREE.Vector3() };
  const uSunDirection = { value: new THREE.Vector3() };
  const lightmaps = createRoomLightmaps(uDayWeights, maps.loaded);

  // Subtle pale translucent gray standing-point dot on the floor
  const floorDotGeo = new THREE.CircleGeometry(0.11, 32);
  floorDotGeo.rotateX(-Math.PI / 2);
  const floorDotMat = new THREE.MeshBasicMaterial({
    color: 0xb8bcc4,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
  });
  const floorDot = new THREE.Mesh(floorDotGeo, floorDotMat);
  floorDot.position.set(EYE_POS.x, 0.004, EYE_POS.z);
  floorDot.renderOrder = 2;
  scene.add(floorDot);

  const extraGeos: THREE.BufferGeometry[] = [];
  const extraMats: THREE.Material[] = [];

  disposableTextures.push(haloTex);
  extraGeos.push(shaftGeo, floorDotGeo);
  extraMats.push(deskHaloMat, floorHaloMat, shaftMat, floorDotMat);

  const updatables: UpdatableTexture[] = [];
  // 仅创建 256×256 粗糙度贴图；oak/plaster 彩色 Canvas 仅在 .webp 加载失败时按需回退
  const floorRoughnessMap = createFloorRoughnessMap();
  const woodGrain = makeWoodGrain();
  disposableTextures.push(floorRoughnessMap, woodGrain);
  let fallbackFloorMap: UpdatableTexture | null = null;
  let fallbackPlasterTex: UpdatableTexture | null = null;
  const getFallbackFloorMap = (): THREE.CanvasTexture => {
    if (!fallbackFloorMap) {
      const created = createFloorTextures(activeTheme);
      created.roughnessMap.dispose();
      fallbackFloorMap = created.map;
      disposableTextures.push(fallbackFloorMap.texture);
    }
    return fallbackFloorMap.texture;
  };
  const getFallbackPlasterTex = (): THREE.CanvasTexture => {
    if (!fallbackPlasterTex) {
      fallbackPlasterTex = createPlasterTexture(activeTheme);
      disposableTextures.push(fallbackPlasterTex.texture);
    }
    return fallbackPlasterTex.texture;
  };

  const rugTex = createRugTexture(activeTheme);
  disposableTextures.push(rugTex.texture);

  const mandalaRugTex = createMandalaRugTexture(activeTheme);
  disposableTextures.push(mandalaRugTex.texture);

  const starChartTex = createStarChartTexture(activeTheme);
  updatables.push(starChartTex);
  disposableTextures.push(starChartTex.texture);

  const tvScreen = createTvScreenController(payload, activeTheme);
  disposableTextures.push(tvScreen.texture);

  const monitorTex = createMonitorTexture(payload, activeTheme);
  updatables.push(monitorTex);
  disposableTextures.push(monitorTex.texture);

  const corkTex = createCorkBoardTexture(payload, activeTheme);
  updatables.push(corkTex);
  disposableTextures.push(corkTex.texture);

  const galleryTex = [0, 1, 2].map((idx) => {
    const tex = createGalleryFrameTexture(payload.gallery[idx], idx, activeTheme);
    updatables.push(tex);
    disposableTextures.push(tex.texture);
    return tex;
  });

  const plateTex = payload.branches.slice(0, 5).map((branch, idx) => {
    const tex = createShelfPlateTexture(`0${idx + 1}`, branch.label, branch.total, activeTheme);
    updatables.push(tex);
    disposableTextures.push(tex.texture);
    return tex;
  });

  // 1:1 真实数量与封面主色精装书（书柜深处阴影已由 Cycles AO/光照图烘焙，关闭单本投影省去 ~100 次阴影绘制）
  const books = buildBookshelfBooks(payload.branches);
  books.group.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (m.isMesh && m.material && !Array.isArray(m.material)) {
      m.castShadow = false;
      m.receiveShadow = true;
      const std = m.material as THREE.MeshStandardMaterial;
      if (std.isMeshStandardMaterial) {
        std.envMap = envTex;
        std.envMapIntensity = 0.1;
      }
    }
  });
  scene.add(books.group);

  const parts = createModelParts(canvas, camera);
  let curtainClosed = 0;
  let wantsClosed = false;
  let curtainTarget = 0;
  let curtainVel = 0;
  let curtainSway = 0;
  let curtainSwayVel = 0;
  let curtainPhase = 0;
  const uCurtainVel = { value: 0 };
  const uCurtainSway = { value: 0 };
  const uCurtainScaleX = { value: 1 };
  const uCurtainClosed = { value: 0 };
  const uCurtainPhase = { value: 0 };

  const edgeMats = new Map<HotspotId, THREE.LineBasicMaterial>();
  const edgeLinesByHotspot = new Map<HotspotId, THREE.LineSegments[]>();
  const hotspotEdgeAlpha = new Map<HotspotId, number>();

  const getEdgeMaterial = (id: HotspotId): THREE.LineBasicMaterial => {
    let m = edgeMats.get(id);
    if (!m) {
      m = new THREE.LineBasicMaterial({
        color: activeTheme.accent,
        transparent: true,
        opacity: 0,
        depthTest: true,
        depthWrite: false,
      });
      edgeMats.set(id, m);
      extraMats.push(m);
    }
    return m;
  };

  // 按需延迟生成 EdgesGeometry：指针初次 Hover 到该交互热区时才构建并缓存
  const ensureHotspotEdges = (id: HotspotId) => {
    if (edgeLinesByHotspot.has(id)) return;
    const meshes = parts.hotspotMeshesById.get(id);
    if (!meshes || meshes.length === 0) return;
    const mat = getEdgeMaterial(id);
    const lines: THREE.LineSegments[] = [];
    for (const mesh of meshes) {
      const edgesGeo = new THREE.EdgesGeometry(mesh.geometry, 30);
      extraGeos.push(edgesGeo);
      const edgeLine = new THREE.LineSegments(edgesGeo, mat);
      edgeLine.raycast = () => {};
      edgeLine.visible = false;
      edgeLine.renderOrder = 3;
      mesh.add(edgeLine);
      lines.push(edgeLine);
    }
    edgeLinesByHotspot.set(id, lines);
  };

  const namedMats = new Map<string, THREE.MeshStandardMaterial[]>();
  const bakedMats = new Set<THREE.MeshStandardMaterial>();
  const lampShadeMats = new Set<THREE.MeshStandardMaterial>();
  let glbRoot: THREE.Object3D | null = null;
  let updateCulling: ReturnType<typeof createRoomCulling> | undefined;
  let glbReady = false;
  let modalOpen = false;
  let enteringScope = false;
  let inScope = false;
  let firstFrameSent = false;

  const uScopePan = { value: new THREE.Vector2(0, 0) };
  const uScopeActive = { value: 0.0 };
  const scopePanTarget = new THREE.Vector2(0, 0);
  let scopeActiveTarget = 0.0;
  let scopeBaseYaw = 0;
  let scopeBasePitch = 0;

  let transition: CameraTransition | null = null;
  let onTransitionDone: (() => void) | null = null;
  let rafId = 0;
  let lastFrameTime = performance.now();
  let lastTvUpdate = 0;

  const scheduleFrame = () => {
    if (disposed || stopped || document.hidden || rafId) return;
    rafId = requestAnimationFrame(tick);
  };

  let lastShadowSunX = Number.NaN;
  let lastShadowSunY = Number.NaN;
  let lastShadowUpdateAt = 0;
  // The lamp positions and shadow casters are static. Only the sun and window move.
  for (const light of [deskLampLight, floorLampLight]) {
    light.shadow.autoUpdate = false;
    light.shadow.needsUpdate = light.castShadow;
  }
  const shadowLights = [windowSunDirLight, windowSpotLight, deskLampLight, floorLampLight]
    .filter((light) => light.castShadow)
    .map((light) => ({
      prevCast: true,
      nextCast: true,
      get hasMap() {
        return Boolean(light.shadow.map);
      },
    }));

  const updateLightingState = (forceShadow = false) => {
    const { day, sunset, night } = cycle.weights;
    uDayWeights.value.set(day, sunset, night);
    const atmo = atmosphere(cycle.weights, curtainClosed);
    const curtainWindowPass = 1 - curtainClosed;

    renderer.toneMappingExposure = atmo.exposure;
    scene.environmentIntensity = atmo.envIntensity;
    hemiLight.intensity = atmo.hemiIntensity;
    hemiLight.color.copy(atmo.hemiSky);
    hemiLight.groundColor.copy(atmo.hemiGround);

    const direction = uSunDirection.value.set(atmo.sunDirX, atmo.sunDirY, -1);
    windowSunDirLight.color.copy(atmo.sunColor);
    windowSunDirLight.intensity = atmo.sunIntensity * curtainWindowPass;
    windowSunDirLight.target.position.set(-0.8, 1, 0);
    windowSunDirLight.position
      .copy(windowSunDirLight.target.position)
      .addScaledVector(direction, 7);
    windowSunDirLight.target.updateMatrixWorld();

    shaftUniforms.uColor.value.copy(atmo.sunColor);
    shaftUniforms.uOpacity.value = atmo.shaftOpacity * curtainWindowPass;
    shaftGroup.rotation.y = -Math.atan(atmo.sunDirX);

    windowSpotLight.intensity = atmo.goboIntensity * curtainWindowPass;
    windowSpotLight.color.copy(atmo.sunColor);
    windowSpotLight.target.position.copy(windowSpotLight.position).addScaledVector(direction, -3);
    windowSpotLight.target.updateMatrixWorld();

    const lampNorm = lampLevel(cycle.weights, curtainClosed, lampOverride);
    deskLampLight.intensity = lampNorm * 6.8;
    deskLampFillLight.intensity = lampNorm * 1.4;
    floorLampLight.intensity = lampNorm * 7.6;
    // The dynamic book spines have no baked lightmap. Reuse the existing bounce
    // light for diffuse daylight, leaving the night lamp and curtain in control.
    const daylight = atmo.dayFactor * curtainWindowPass;
    shelfBounceLight.color.set('#ffbc6e').lerp(daylightTint, daylight);
    shelfBounceLight.intensity = lampNorm * 1.6 + daylight * 0.82;
    sconceDormerLight.intensity = lampNorm * 1.55;
    sconceDoorLight.intensity = lampNorm * 1.55;
    lanternLight.intensity = lampNorm * 1.45;

    deskHaloMat.opacity = lampNorm * 0.72;
    floorHaloMat.opacity = lampNorm * 0.65;

    for (const shadeMat of lampShadeMats) {
      shadeMat.emissiveIntensity = lampNorm * 2.2;
    }

    const glowList = namedMats.get('Mat_WarmGlow');
    if (glowList) {
      for (const m of glowList) {
        m.emissiveIntensity = 0.25 + lampNorm * 1.95;
      }
    }

    for (const bm of bakedMats) {
      bm.lightMapIntensity = atmo.lightMapIntensity * 1.18;
      bm.aoMapIntensity = bm.name === 'Mat_Floor' ? 1.35 : 0.85;
    }

    // Only re-render shadow maps when sun angle shifts meaningfully or forced (never 60Hz during curtain swing)
    const sunMoved =
      Number.isNaN(lastShadowSunX) ||
      Math.abs(atmo.sunDirX - lastShadowSunX) > 0.012 ||
      Math.abs(atmo.sunDirY - lastShadowSunY) > 0.012;
    const nowMs = performance.now();
    // The final animation frame forces a refresh even after throttled frames.
    const shadowDecision = evaluateShadowRefresh({
      forceShadow,
      sunMoved,
      elapsedMs: nowMs - lastShadowUpdateAt,
      throttleMs: isMobile ? 66 : 33,
      lights: shadowLights,
    });
    if (shadowDecision.refreshNow) {
      lastShadowSunX = atmo.sunDirX;
      lastShadowSunY = atmo.sunDirY;
      lastShadowUpdateAt = nowMs;
      renderer.shadowMap.needsUpdate = true;
    }
  };

  const applyThemeToMaterials = (theme: RoomThemeConfig) => {
    scene.background = new THREE.Color(theme.bg);
    deskLampLight.color.set(theme.lampColor);
    deskLampFillLight.color.set(theme.lampColor);
    floorLampLight.color.set(theme.lampColor);
    shelfBounceLight.color.set(theme.lampColor);
    sconceDormerLight.color.set(theme.lampColor);
    sconceDoorLight.color.set(theme.lampColor);
    lanternLight.color.set(theme.lampColor);

    const setColor = (name: string, hex: string) => {
      const list = namedMats.get(name);
      if (!list) return;
      for (const m of list) m.color.set(hex);
    };

    setColor('Mat_WoodLight', theme.woodLight);
    setColor('Mat_WoodMid', theme.woodMid);
    setColor('Mat_WoodDark', theme.woodDark);
    setColor('Mat_Brass', theme.metalBrass);
    setColor('Mat_Steel', theme.metalSteel);
    setColor('Mat_Ceramic', theme.ceramic);
    setColor('Mat_PinkAccent', theme.pinkAccent);
    setColor('Mat_Plant', theme.plantLeaf);

    const glowList = namedMats.get('Mat_WarmGlow');
    if (glowList) {
      for (const m of glowList) {
        m.color.set(theme.emissiveWarm);
        m.emissive.set(theme.emissiveWarm);
      }
    }

    for (const mat of edgeMats.values()) {
      mat.color.set(theme.accent);
    }

    updateLightingState();
  };

  let lightIntent = 0;
  async function prepareLighting() {
    const intent = ++lightIntent;
    const keys = visibleMaps(requestedPhase, wantsClosed);
    const missing = keys.filter((key) => !maps.loaded[key]);
    if (missing.length) await Promise.all(missing.map(maps.request));
    if (disposed || stopped || intent !== lightIntent) return;
    lightmaps.bind();
    // Reopening after a phase change may need an open-window map for the first time.
    curtainTarget = wantsClosed ? 1 : 0;
    cycle.retarget(requestedPhase);
    scheduleFrame();
  }

  const syncTheme = () => {
    const next = readDomTheme();
    if (next.palette === activeTheme.palette) return;
    activeTheme = getRoomTheme(next.palette);
    for (const u of updatables) u.update(activeTheme);
    tvScreen.tick(0, activeTheme, true);
    applyThemeToMaterials(activeTheme);
    scheduleFrame();
  };
  const domObserver = new MutationObserver(syncTheme);
  domObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-palette'],
  });

  const loadAssets = async () => {
    try {
      const [gltf, aoTex, initialLms, goboTex, plasterWebp, oakWebp, curtainWebp] =
        await Promise.all([
          glbPromise,
          aoPromise,
          Promise.all(initialLmPromises),
          goboPromise,
          plasterWebpPromise,
          oakWebpPromise,
          curtainWebpPromise,
        ]);

      if (disposed || stopped) {
        [aoTex, ...initialLms, goboTex, plasterWebp, oakWebp, curtainWebp].forEach((t) => {
          t?.dispose();
        });
        gltf.scene.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const m = obj as THREE.Mesh;
            m.geometry.dispose();
            const mats = Array.isArray(m.material) ? m.material : [m.material];
            mats.forEach((mm) => {
              const std = mm as THREE.MeshStandardMaterial;
              std.map?.dispose();
              std.emissiveMap?.dispose();
              std.aoMap?.dispose();
              std.lightMap?.dispose();
              mm.dispose();
            });
          }
        });
        return;
      }

      onProgress?.(0.76, '解码当前时段光照贴图');

      if (goboTex) {
        goboTex.flipY = true;
        goboTex.channel = 0;
        goboTex.wrapS = THREE.ClampToEdgeWrapping;
        goboTex.wrapT = THREE.ClampToEdgeWrapping;
        windowSpotLight.map = goboTex;
      }

      // Keep the shader usable if the first texture fails. The next intent retries.
      const fallbackLm =
        initialLms.find((tex) => tex !== null) ??
        new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
      if (fallbackLm instanceof THREE.DataTexture) {
        fallbackLm.channel = 1;
        fallbackLm.needsUpdate = true;
        disposableTextures.push(fallbackLm);
      }
      lightmaps.bind(fallbackLm);
      const sky = { uDayWeights, uSunDirection, uScopePan };
      const windowSkyMat = new THREE.ShaderMaterial({
        vertexShader: windowSkyVert,
        fragmentShader: skylightFrag,
        uniforms: { ...sky, uScopeActive: { value: 0 } },
      });
      const skylightMat = new THREE.ShaderMaterial({
        vertexShader: windowSkyVert,
        fragmentShader: skylightFrag,
        uniforms: { ...sky, uScopeActive },
      });
      extraMats.push(windowSkyMat, skylightMat);

      glbRoot = gltf.scene;
      if (isMobile) updateCulling = createRoomCulling(glbRoot);
      glbRoot.traverse((obj) => {
        if (!(obj as THREE.Mesh).isMesh) return;
        const mesh = obj as THREE.Mesh;
        const hasUv1 = Boolean(mesh.geometry.attributes.uv1);

        if (mesh.name === 'Mesh_WindowGlass') {
          mesh.material = windowSkyMat;
          parts.register(mesh, gltf.scene);
          return;
        }
        if (mesh.name === 'Mesh_SkylightGlass') {
          mesh.material = skylightMat;
          parts.register(mesh, gltf.scene);
          return;
        }

        const origMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const nextMats = origMats.map((raw) => {
          const mat = raw as THREE.MeshStandardMaterial;
          if (!mat.isMeshStandardMaterial) return raw;
          const name = mat.name || '';

          if (name === 'Mat_ScreenCRT' || name === 'Mat_ScreenMonitor') {
            const screenMat = new THREE.MeshBasicMaterial({
              map: name === 'Mat_ScreenCRT' ? tvScreen.texture : monitorTex.texture,
              color: name === 'Mat_ScreenMonitor' ? 0xe8eaee : 0xffffff,
              toneMapped: false,
            });
            extraMats.push(screenMat);
            mat.map?.dispose();
            mat.emissiveMap?.dispose();
            mat.aoMap?.dispose();
            mat.lightMap?.dispose();
            mat.dispose();
            return screenMat;
          }

          const list = namedMats.get(name) ?? [];
          list.push(mat);
          namedMats.set(name, list);

          mat.envMap = envTex;
          if (name === 'Mat_Brass' || name === 'Mat_Steel') {
            mat.envMapIntensity = 0.28;
          } else {
            mat.envMapIntensity = 0.09;
          }

          if (
            mesh.name === 'Mesh_LampShade' ||
            mesh.name === 'FL_Shade' ||
            name === 'Mat_LampShade'
          ) {
            lampShadeMats.add(mat);
            mat.emissive.set('#ffcf87');
          }

          if (name.startsWith('Mat_Wood')) {
            mat.map = woodGrain;
            mat.roughness = 0.72;
          } else if (name === 'Mat_Floor') {
            mat.color.set('#ffffff');
            mat.map = oakWebp ?? getFallbackFloorMap();
            const rep = oakWebp ? 3.0 : 1.6;
            floorRoughnessMap.repeat.set(rep, rep);
            mat.roughnessMap = floorRoughnessMap;
            mat.bumpMap = floorRoughnessMap;
            mat.bumpScale = 0.004;
            mat.roughness = 1.0;
          } else if (name === 'Mat_WallInner') {
            mat.color.set('#ffffff');
            const wallTex = plasterWebp ?? getFallbackPlasterTex();
            mat.map = wallTex;
            mat.bumpMap = wallTex;
            mat.bumpScale = 0.00075;
            mat.roughness = 0.86;
          } else if (name === 'Mat_Curtain') {
            if (curtainWebp) {
              mat.color.set('#ffffff');
              mat.map = curtainWebp;
            }
            if (!hasUv1) {
              mat.onBeforeCompile = (shader) => {
                shader.uniforms.uCurtainVel = uCurtainVel;
                shader.uniforms.uCurtainSway = uCurtainSway;
                shader.uniforms.uCurtainScaleX = uCurtainScaleX;
                shader.uniforms.uCurtainClosed = uCurtainClosed;
                shader.uniforms.uCurtainPhase = uCurtainPhase;
                shader.vertexShader =
                  'uniform float uCurtainVel;\nuniform float uCurtainSway;\nuniform float uCurtainScaleX;\nuniform float uCurtainClosed;\nuniform float uCurtainPhase;\n' +
                  shader.vertexShader.replace('#include <begin_vertex>', curtainVertex);
              };
              mat.customProgramCacheKey = () => 'study-curtain-cloth-v1';
            }
          } else if (name === 'Mat_Rug') {
            mat.color.set('#ffffff');
            mat.map = rugTex.texture;
            mat.bumpMap = rugTex.texture;
            mat.bumpScale = 0.005;
            mat.roughness = 0.94;
          } else if (name === 'Mat_MandalaRug') {
            mat.color.set('#ffffff');
            mat.map = mandalaRugTex.texture;
            mat.bumpMap = mandalaRugTex.texture;
            mat.bumpScale = 0.004;
            mat.roughness = 0.94;
          } else if (name === 'Mat_StarChart') {
            mat.color.set('#ffffff');
            mat.map = starChartTex.texture;
            mat.roughness = 0.72;
          } else if (name === 'Mat_FaceCork') {
            mat.color.set('#ffffff');
            mat.map = corkTex.texture;
          } else if (name.startsWith('Mat_Art')) {
            const idx = Number(name.replace('Mat_Art', ''));
            if (galleryTex[idx]) {
              mat.color.set('#ffffff');
              mat.map = galleryTex[idx].texture;
            }
          } else if (name.startsWith('Mat_Plate')) {
            const idx = Number(name.replace('Mat_Plate', ''));
            if (plateTex[idx]) {
              mat.color.set('#ffffff');
              mat.map = plateTex[idx].texture;
            }
          }

          if (hasUv1 && name !== 'Mat_Glass' && name !== 'Mat_WarmGlow') {
            if (aoTex) {
              mat.aoMap = aoTex;
              mat.aoMapIntensity = 0.88;
            }
            lightmaps.attach(mat, fallbackLm);
            bakedMats.add(mat);
          }

          mat.needsUpdate = true;
          return mat;
        });
        mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];

        parts.register(mesh, gltf.scene);
      });

      applyThemeToMaterials(activeTheme);
      updateLightingState(true);
      scene.add(glbRoot);

      onProgress?.(0.86, '编译三维着色器管线');

      // A timeout must not trigger another draw while compilation is still pending.
      compileTimeout = window.setTimeout(stopRendering, 6000);
      try {
        await renderer.compileAsync(glbRoot, camera, scene);
        if (stopped || disposed) return;
        await renderer.compileAsync(books.group, camera, scene);
      } catch {
        stopRendering();
        return;
      } finally {
        clearTimeout(compileTimeout);
      }

      if (!disposed && !stopped) {
        onProgress?.(0.95, '准备首帧画面');
        glbReady = true;
        shaftGroup.visible = true;
        scheduleFrame();
      }
    } catch (err) {
      if (!disposed && !stopped) onError?.(err, 'assets');
    }
  };

  // ---- 射线拾取 & 交互 ----
  let pointerDown = false;
  let movedPx = 0;
  let lastX = 0;
  let lastY = 0;
  let hoveredFurniture: HotspotId | null = null;
  let hoveredBookId: string | null = null;

  const clearHover = () => {
    onHover?.(null, 0, 0);
    if (!hoveredBookId && !hoveredFurniture) return;
    hoveredBookId = null;
    hoveredFurniture = null;
    books.setHovered(null);
    scheduleFrame();
  };

  const glideToPose = (
    endPos: THREE.Vector3,
    goalYaw: number,
    goalPitch: number,
    goalFov = getOverviewFov(),
    overrideDuration?: number,
    allowNarrowFov = false,
    onDone?: () => void,
  ) => {
    const maxFov = getMaxFov();
    const clampedFov = allowNarrowFov
      ? THREE.MathUtils.clamp(goalFov, 10, maxFov)
      : THREE.MathUtils.clamp(goalFov, MIN_FOV, maxFov);
    const deltaYaw = wrapAngleRad(goalYaw - yaw);
    const deltaPitch = goalPitch - pitch;
    const posDist = camera.position.distanceTo(endPos);
    const duration =
      overrideDuration ?? computeTransitionDuration(deltaYaw, deltaPitch, posDist, reducedMotion);
    onTransitionDone = onDone ?? null;
    transition = {
      startPos: camera.position.clone(),
      endPos: endPos.clone(),
      startYaw: yaw,
      deltaYaw,
      startPitch: pitch,
      deltaPitch,
      startFov: camera.fov,
      deltaFov: clampedFov - camera.fov,
      startTime: performance.now(),
      duration,
    };
    targetFov = clampedFov;
    scheduleFrame();
  };

  const glideToPreset = (preset: CameraPreset, overrideDuration?: number, onDone?: () => void) => {
    const endPos = new THREE.Vector3(...preset.pos);
    const pose = computeYawPitchFromTo(endPos, new THREE.Vector3(...preset.target));
    glideToPose(endPos, pose.yaw, pose.pitch, preset.fov, overrideDuration, false, onDone);
  };

  const enterScope = () => {
    if (enteringScope || inScope) return;
    enteringScope = true;
    inScope = false;
    clearHover();
    currentFocus = 'scope-door';
    onFocusChange?.('scope-door', STUDY_HOTSPOTS['scope-door']);
    // Stage 1: turn smoothly toward the dormer window along the telescope sightline
    // Stage 2: slowly zoom & glide right up into the dormer pane, then reveal the eyepiece
    const approachPreset: CameraPreset = {
      pos: [1.1, 1.88, 2.05],
      target: [2.875, 4.38, 1.65],
      fov: 52,
    };
    glideToPreset(approachPreset, reducedMotion ? 110 : 780, () => {
      if (!enteringScope) return;
      glideToPreset(SCOPE_EYEPIECE_PRESET, reducedMotion ? 140 : 1350, () => {
        enteringScope = false;
        inScope = true;
        scopeBaseYaw = yaw;
        scopeBasePitch = pitch;
        scopePanTarget.set(0, 0);
        scopeActiveTarget = 1.0;
        onEnterScope?.();
        scheduleFrame();
      });
    });
  };

  const exitScope = () => {
    if (!inScope && !enteringScope) return;
    enteringScope = false;
    inScope = false;
    scopeActiveTarget = 0.0;
    scopePanTarget.set(0, 0);
    onExitScope?.();
    currentFocus = 'overview';
    onFocusChange?.('overview', null);
    const retreatPreset: CameraPreset = {
      pos: [1.1, 1.88, 2.05],
      target: [2.875, 4.38, 1.65],
      fov: 52,
    };
    glideToPreset(retreatPreset, reducedMotion ? 100 : 920, () => {
      if (inScope || enteringScope) return;
      glideToPose(
        EYE_POS,
        overviewYaw(camera.aspect),
        OVERVIEW_PITCH,
        getOverviewFov(),
        reducedMotion ? 100 : 700,
      );
    });
  };

  const diveIntoScope = (onDone?: () => void) => {
    enteringScope = false;
    inScope = true;
    scopeActiveTarget = 1.0;
    clearHover();
    const endPos = new THREE.Vector3(2.76, 4.44, 1.65);
    const pose = computeYawPitchFromTo(endPos, new THREE.Vector3(2.875, 4.44, 1.65));
    glideToPose(endPos, pose.yaw, pose.pitch, 16, reducedMotion ? 160 : 700, true, onDone);
  };

  let autoFrameShelf = false;
  const focusTarget = (target: FocusTarget) => {
    clearHover();
    if (books.getActiveBook()) {
      books.closeBook(reducedMotion);
      onBookClosed?.();
    }
    if ((inScope || enteringScope) && target !== 'scope-door') {
      enteringScope = false;
      inScope = false;
      scopeActiveTarget = 0.0;
      scopePanTarget.set(0, 0);
      onExitScope?.();
    }
    if (target === 'overview') {
      currentFocus = 'overview';
      onFocusChange?.('overview', null);
      glideToPose(EYE_POS, overviewYaw(camera.aspect), OVERVIEW_PITCH, getOverviewFov());
      return;
    }
    if (target === 'scope-door') {
      enterScope();
      return;
    }

    const entry = HOTSPOT_PRESETS[target];
    if (!entry) return;
    currentFocus = target;
    onFocusChange?.(target, STUDY_HOTSPOTS[target]);
    const presetForViewport =
      camera.aspect < 0.85
        ? {
            ...entry.preset,
            fov: Math.min(getMaxFov(), entry.preset.fov + (0.85 - camera.aspect) * 18),
          }
        : entry.preset;
    const bounds = books.shelfFrames.get(target);
    autoFrameShelf = Boolean(bounds);
    glideToPreset(bounds ? fitShelf(entry.preset, bounds, camera.aspect) : presetForViewport);
  };

  const activePointers = new Map<number, { x: number; y: number }>();
  let pinchDist0 = 0;
  let pinchFov0 = initFov;
  let pinchConsumed = false;

  const getPinchDistance = () => {
    const pts = Array.from(activePointers.values());
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  };

  const onPointerDown = (e: PointerEvent) => {
    if (enteringScope || modalOpen) return;
    transition = null;
    onTransitionDone = null;
    autoFrameShelf = false;
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    if (activePointers.size >= 2) {
      pointerDown = false;
      pinchConsumed = true;
      if (!inScope) {
        pinchDist0 = getPinchDistance();
        pinchFov0 = camera.fov;
      }
      clearHover();
      return;
    }

    pinchConsumed = false;
    pointerDown = true;
    movedPx = 0;
    lastX = e.clientX;
    lastY = e.clientY;
  };

  const onPointerMove = (e: PointerEvent) => {
    if (activePointers.has(e.pointerId)) {
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activePointers.size >= 2) {
        if (!inScope && pinchDist0 > 12) {
          const d = getPinchDistance();
          if (d > 12) {
            const nextFov = THREE.MathUtils.clamp(
              pinchFov0 * (pinchDist0 / d),
              MIN_FOV,
              getMaxFov(),
            );
            camera.fov = nextFov;
            targetFov = nextFov;
            camera.updateProjectionMatrix();
            scheduleFrame();
          }
        }
        return;
      }
    }

    if (pointerDown) {
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      movedPx += Math.hypot(dx, dy);
      lastX = e.clientX;
      lastY = e.clientY;

      const touchMul = e.pointerType === 'touch' ? 1.28 : 1.0;

      if (inScope) {
        const panSens = 0.00085 * (e.pointerType === 'touch' ? 1.35 : 1.0);
        scopePanTarget.x -= dx * panSens;
        scopePanTarget.y += dy * panSens;
        const len = scopePanTarget.length();
        if (len > 0.36) scopePanTarget.multiplyScalar(0.36 / len);
        canvas.style.cursor = 'grabbing';
        scheduleFrame();
        return;
      }

      const nextLook = computeDragLook(yaw, pitch, dx * touchMul, dy * touchMul, camera.fov);
      yaw = nextLook.yaw;
      pitch = nextLook.pitch;
      applyCameraPose();
      clearHover();
      canvas.style.cursor = 'grabbing';
      scheduleFrame();
      return;
    }

    if (e.pointerType !== 'mouse' || modalOpen || enteringScope) return;
    if (inScope) {
      canvas.style.cursor = 'grab';
      return;
    }
    const hit = parts.pickAt(books, e.clientX, e.clientY);
    if (hit.isCurtain) {
      if (canPrefetch()) {
        for (const key of visibleMaps(requestedPhase, !wantsClosed)) void maps.request(key);
      }
      hoveredBookId = null;
      hoveredFurniture = null;
      books.setHovered(null);
      canvas.style.cursor = 'pointer';
      onHover?.(
        { kind: 'furniture', label: wantsClosed ? '拉开窗帘' : '拉合窗帘' },
        e.clientX,
        e.clientY,
      );
      scheduleFrame();
      return;
    }
    if (hit.bookId) {
      hoveredBookId = hit.bookId;
      hoveredFurniture = null;
      books.setHovered(hit.bookId);
      const b = books.getBookById(hit.bookId);
      canvas.style.cursor = 'pointer';
      if (b) onHover?.({ kind: 'book', label: b.title, color: b.coverColor }, e.clientX, e.clientY);
      scheduleFrame();
      return;
    }
    if (hoveredBookId !== null) {
      hoveredBookId = null;
      books.setHovered(null);
      scheduleFrame();
    }
    if (hit.furnitureId) {
      hoveredFurniture = hit.furnitureId;
      ensureHotspotEdges(hit.furnitureId);
      const meta = STUDY_HOTSPOTS[hit.furnitureId];
      canvas.style.cursor = 'pointer';
      onHover?.(
        {
          kind: hit.furnitureId === 'scope-door' ? 'skylight' : 'furniture',
          label: meta.label,
        },
        e.clientX,
        e.clientY,
      );
      scheduleFrame();
      return;
    }
    if (hoveredFurniture !== null) {
      hoveredFurniture = null;
      scheduleFrame();
    }
    canvas.style.cursor = 'grab';
    onHover?.(null, e.clientX, e.clientY);
  };

  const onPointerUp = (e: PointerEvent) => {
    activePointers.delete(e.pointerId);
    try {
      canvas.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    if (activePointers.size < 2) {
      pinchDist0 = 0;
    }
    if (activePointers.size === 1) {
      const remaining = Array.from(activePointers.values())[0];
      lastX = remaining.x;
      lastY = remaining.y;
      pointerDown = true;
      return;
    }
    const wasDragging = pointerDown;
    pointerDown = false;
    if (activeDpr < baseMaxDpr || pendingDpr !== null) scheduleFrame();
    const wasPinch = pinchConsumed;
    pinchConsumed = false;
    if (e.type === 'pointercancel') return;
    const tapSlop = e.pointerType === 'touch' ? 12 : 6;
    if (!wasDragging || wasPinch || movedPx >= tapSlop || modalOpen || inScope || enteringScope)
      return;

    const hit = parts.pickAt(books, e.clientX, e.clientY);
    if (hit.isCurtain) {
      clearHover();
      wantsClosed = !wantsClosed;
      if (wantsClosed) curtainTarget = 1;
      void prepareLighting();
      scheduleFrame();
      return;
    }
    if (hit.bookId) {
      const book = books.getBookById(hit.bookId);
      if (!book) return;
      clearHover();
      onBookOpening?.(book);
      glideToPreset(DESK_BOOK_PRESET, reducedMotion ? 140 : 920);
      books.openBook(hit.bookId, reducedMotion, (arrived) => {
        modalOpen = true;
        onBookOpened?.(arrived);
      });
      scheduleFrame();
      return;
    }

    if (hit.furnitureId) {
      clearHover();
      if (hit.furnitureId === 'lamp-toggle') {
        lampOverride = lampOverride === 'on' ? 'off' : lampOverride === 'off' ? 'auto' : 'on';
        updateLightingState();
        scheduleFrame();
        return;
      }
      if (hit.furnitureId === 'scope-door') {
        enterScope();
        return;
      }
      focusTarget(hit.furnitureId);
    }
  };

  const onWheel = (e: WheelEvent) => {
    autoFrameShelf = false;
    if (modalOpen || inScope || enteringScope) return;
    e.preventDefault();
    const nextFov = THREE.MathUtils.clamp(targetFov + e.deltaY * 0.03, MIN_FOV, getMaxFov());
    if (Math.abs(nextFov - targetFov) < 0.05) return;
    onTransitionDone = null;
    transition = {
      startPos: camera.position.clone(),
      endPos: camera.position.clone(),
      startYaw: yaw,
      deltaYaw: 0,
      startPitch: pitch,
      deltaPitch: 0,
      startFov: camera.fov,
      deltaFov: nextFov - camera.fov,
      startTime: performance.now(),
      duration: 160,
    };
    targetFov = nextFov;
    scheduleFrame();
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('pointerleave', clearHover);
  canvas.addEventListener('wheel', onWheel, { passive: false });

  const handleResize = () => {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    const narrow = window.matchMedia('(pointer: coarse)').matches || w < 768;
    baseMaxDpr = cappedDpr(
      w,
      h,
      Math.min(window.devicePixelRatio || 1, narrow ? 1.25 : 1.6),
      narrow ? 620000 : 2073600,
    );
    pendingDpr = baseMaxDpr;
    quality.reset();
    const oldAspect = camera.aspect;
    camera.aspect = w / h;
    const bounds = books.shelfFrames.get(currentFocus);
    if (
      autoFrameShelf &&
      bounds &&
      currentFocus !== 'overview' &&
      !books.getActiveBook() &&
      Math.abs(oldAspect - camera.aspect) > 0.001
    ) {
      glideToPreset(
        fitShelf(HOTSPOT_PRESETS[currentFocus].preset, bounds, camera.aspect),
        reducedMotion ? 16 : 180,
      );
    }
    if (
      currentFocus === 'overview' &&
      !transition &&
      !inScope &&
      !enteringScope &&
      activePointers.size < 2
    ) {
      if (Math.abs(yaw - overviewYaw(oldAspect)) < 0.0001) {
        yaw = overviewYaw(camera.aspect);
        applyCameraPose();
      }
      const ovFov = getOverviewFov();
      camera.fov = ovFov;
      targetFov = ovFov;
    }
    camera.updateProjectionMatrix();
    scheduleFrame();
  };
  const resizeObserver = new ResizeObserver(handleResize);
  resizeObserver.observe(container);

  const quality = new RenderScale();
  let pendingDpr: number | null = null;

  function tick(now: number) {
    rafId = 0;
    if (disposed || stopped || !glbReady || document.hidden) return;
    const status = fence.poll(performance.now());
    if (status === 'failed') return stopRendering();
    if (status === 'pending') return scheduleFrame();
    if (presentingFirst) {
      presentingFirst = false;
      firstFrameSent = true;
      onFirstFrame?.();
    }

    const frameElapsed = now - lastFrameTime;
    const dt = Math.min(frameElapsed / 1000, 0.05);
    lastFrameTime = now;
    let needsMore = false;

    if (transition) {
      const p = Math.min(1, (now - transition.startTime) / Math.max(transition.duration, 1));
      const eased = easeInOutCubic(p);
      camera.position.lerpVectors(transition.startPos, transition.endPos, eased);
      yaw = wrapAngleRad(transition.startYaw + transition.deltaYaw * eased);
      pitch = THREE.MathUtils.clamp(
        transition.startPitch + transition.deltaPitch * eased,
        MIN_PITCH,
        MAX_PITCH,
      );
      const nextFov = transition.startFov + transition.deltaFov * eased;
      if (Math.abs(nextFov - camera.fov) > 0.01) {
        camera.fov = nextFov;
        camera.updateProjectionMatrix();
      }
      applyCameraPose();
      if (p < 1) {
        needsMore = true;
      } else {
        transition = null;
        const cb = onTransitionDone;
        onTransitionDone = null;
        cb?.();
      }
    }

    if (Math.abs(scopeActiveTarget - uScopeActive.value) > 0.004) {
      uScopeActive.value += (scopeActiveTarget - uScopeActive.value) * Math.min(dt * 7, 1);
      if (Math.abs(scopeActiveTarget - uScopeActive.value) <= 0.004) {
        uScopeActive.value = scopeActiveTarget;
      }
      needsMore = true;
    }

    if (uScopePan.value.distanceToSquared(scopePanTarget) > 1e-6) {
      uScopePan.value.lerp(scopePanTarget, Math.min(dt * 10, 1));
      if (uScopePan.value.distanceToSquared(scopePanTarget) <= 1e-6) {
        uScopePan.value.copy(scopePanTarget);
      }
      if (inScope && !transition) {
        yaw = wrapAngleRad(scopeBaseYaw - uScopePan.value.x * 0.14);
        pitch = THREE.MathUtils.clamp(
          scopeBasePitch + uScopePan.value.y * 0.14,
          MIN_PITCH,
          MAX_PITCH,
        );
        applyCameraPose();
      }
      needsMore = true;
    }

    const curtainMoving =
      Math.abs(curtainTarget - curtainClosed) > 0.0015 ||
      Math.abs(curtainVel) > 0.002 ||
      Math.abs(curtainSway) > 0.002 ||
      Math.abs(curtainSwayVel) > 0.002;
    if (curtainMoving) {
      if (reducedMotion) {
        curtainClosed = curtainTarget;
        curtainVel = 0;
        curtainSway = 0;
        curtainSwayVel = 0;
      } else {
        const accel = (curtainTarget - curtainClosed) * 24.0 - curtainVel * 6.8;
        curtainVel += accel * dt;
        curtainClosed = THREE.MathUtils.clamp(curtainClosed + curtainVel * dt, 0, 1);
        const swayAccel = -curtainSway * 16.0 - curtainSwayVel * 3.6 - accel * 0.24;
        curtainSwayVel += swayAccel * dt;
        curtainSway += curtainSwayVel * dt;
        curtainPhase += dt * (4.5 + Math.abs(curtainVel) * 6.0);
        if (Math.abs(curtainTarget - curtainClosed) <= 0.0015 && Math.abs(curtainVel) <= 0.002) {
          curtainClosed = curtainTarget;
          curtainVel = 0;
        }
        if (Math.abs(curtainSway) <= 0.002 && Math.abs(curtainSwayVel) <= 0.002) {
          curtainSway = 0;
          curtainSwayVel = 0;
        }
      }
      const sx = 1.0 + curtainClosed * 2.05;
      parts.scaleCurtains(sx);
      uCurtainVel.value = curtainVel;
      uCurtainSway.value = curtainSway;
      uCurtainScaleX.value = sx;
      uCurtainClosed.value = curtainClosed;
      uCurtainPhase.value = curtainPhase;
    }

    const lightingChanged = cycle.advance(dt, reducedMotion);
    if (lightingChanged || curtainMoving) {
      updateLightingState(lightingChanged && !cycle.moving);
      needsMore = true;
    }

    if (lightmaps.updateCurtain(curtainClosed, dt, reducedMotion)) needsMore = true;

    for (const [id, mat] of edgeMats) {
      const goal = !modalOpen && id === hoveredFurniture ? 0.88 : 0;
      const cur = hotspotEdgeAlpha.get(id) ?? 0;
      const next = cur + (goal - cur) * Math.min(dt * 14, 1);
      hotspotEdgeAlpha.set(id, next);
      mat.opacity = next;
      const show = next > 0.015;
      const lines = edgeLinesByHotspot.get(id);
      if (lines) {
        for (const l of lines) l.visible = show;
      }
      if (Math.abs(goal - next) > 0.015) needsMore = true;
    }

    if (books.tick(dt, now)) needsMore = true;

    if (!pointerDown && !transition && now - lastTvUpdate > (isMobile ? 1000 : 450)) {
      lastTvUpdate = now;
      tvScreen.tick(now / 1000, activeTheme, reducedMotion, isMobile);
    }

    if (pendingDpr !== null) {
      activeDpr = pendingDpr;
      pendingDpr = null;
      renderer.setDrawingBufferSize(
        Math.max(1, container.clientWidth),
        Math.max(1, container.clientHeight),
        activeDpr,
      );
    }

    updateCulling?.(camera);
    renderer.render(scene, camera);
    if (!fence.submit(performance.now())) return stopRendering();

    if (pointerDown || needsMore || activeDpr < baseMaxDpr) {
      const moving = Boolean(pointerDown || transition || curtainMoving || cycle.moving);
      pendingDpr = quality.sample('room', frameElapsed, activeDpr, 0.85, baseMaxDpr, moving);
      // Idle frames are sparse; restore once the motion settles, without starting a render loop.
      if (!needsMore && !moving && activeDpr < baseMaxDpr) pendingDpr = baseMaxDpr;
      if (pendingDpr !== null && !needsMore && !modalOpen && !document.hidden) scheduleFrame();
    }

    if (!firstFrameSent && glbReady) {
      presentingFirst = true;
      scheduleFrame();
    }

    if (needsMore && !modalOpen && !document.hidden) {
      scheduleFrame();
    }
  }

  document.addEventListener('visibilitychange', scheduleFrame);
  handleResize();
  void loadAssets();

  return {
    setPhase(phase) {
      if (phase === requestedPhase) return;
      requestedPhase = phase;
      void prepareLighting();
    },
    focus(target) {
      modalOpen = false;
      focusTarget(target);
    },
    closeBook() {
      modalOpen = false;
      if (books.getActiveBook()) focusTarget('overview');
      else scheduleFrame();
    },
    exitScope() {
      exitScope();
    },
    diveIntoScope(onDone) {
      diveIntoScope(onDone);
    },
    dispose() {
      disposed = true;
      clearTimeout(compileTimeout);
      fence.clear();
      canvas.removeEventListener('webglcontextlost', stopRendering);
      document.removeEventListener('visibilitychange', scheduleFrame);
      if (rafId) cancelAnimationFrame(rafId);
      domObserver.disconnect();
      resizeObserver.disconnect();
      reducedQuery.removeEventListener('change', onReducedChange);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('pointerleave', clearHover);
      canvas.removeEventListener('wheel', onWheel);
      books.dispose();
      for (const g of extraGeos) g.dispose();
      for (const m of extraMats) m.dispose();
      for (const t of disposableTextures) t.dispose();
      if (glbRoot) {
        glbRoot.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const m = obj as THREE.Mesh;
            m.geometry.dispose();
            const mats = Array.isArray(m.material) ? m.material : [m.material];
            for (const mm of mats) mm.dispose();
          }
        });
      }
      windowSunDirLight.shadow.dispose();
      windowSpotLight.shadow.dispose();
      deskLampLight.shadow.dispose();
      floorLampLight.shadow.dispose();
      envTarget.dispose();
      pmrem.dispose();
      renderer.dispose();
    },
  };
}

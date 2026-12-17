import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  getAtmosphereState,
  getLampIntensity,
  getLightmapBlend,
  getWindowGoboSweep,
  isNightHour,
  type LampOverride,
  type LightmapKey,
  normalizeHour,
} from '../features/study-room/lighting';
import shaftFrag from '../features/study-room/shaders/shaft.frag.glsl';
import shaftVert from '../features/study-room/shaders/shaft.vert.glsl';
import skylightFrag from '../features/study-room/shaders/skylight.frag.glsl';
import windowSkyFrag from '../features/study-room/shaders/window-sky.frag.glsl';
import windowSkyVert from '../features/study-room/shaders/window-sky.vert.glsl';
import roomAssets from './assets.json';
import { buildBookshelfBooks } from './books';
import {
  type CameraPreset,
  type CameraTransition,
  computeDragLook,
  computeTransitionDuration,
  computeYawPitchFromTo,
  DEFAULT_FOV,
  DESK_BOOK_PRESET,
  easeInOutCubic,
  EYE_POS,
  HOTSPOT_PRESETS,
  MAX_FOV,
  MAX_PITCH,
  MIN_FOV,
  MIN_PITCH,
  OVERVIEW_PITCH,
  OVERVIEW_YAW,
  SCOPE_EYEPIECE_PRESET,
  wrapAngleRad,
} from './camera';
import {
  createCalendarTexture,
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
  createWallClockDialTexture,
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
  container: HTMLElement;
  canvas: HTMLCanvasElement;
  payload: RoomPayload;
  initialHour: number;
  onProgress?: (ratio: number, stageText: string) => void;
  onFirstFrame?: () => void;
  onFocusChange?: (target: FocusTarget, meta: HotspotMeta | null) => void;
  onHover?: (info: HoverPayload | null, clientX: number, clientY: number) => void;
  onBookOpening?: (book: RoomBook) => void;
  onBookOpened?: (book: RoomBook) => void;
  onBookClosed?: () => void;
  onOpenTimeDial?: () => void;
  onEnterScope?: () => void;
  onExitScope?: () => void;
  onNavigate?: (href: string) => void;
  onError?: (err: unknown) => void;
}

export interface StandaloneStudyRoomController {
  focus(target: FocusTarget): void;
  closeBook(): void;
  exitScope(): void;
  diveIntoScope(onDone?: () => void): void;
  setHour(hour: number): void;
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

function resolveHotspotId(obj: THREE.Object3D, stopAt: THREE.Object3D | null): HotspotId | null {
  let curr: THREE.Object3D | null = obj;
  while (curr && curr !== stopAt) {
    const n = curr.name || '';
    if (n.startsWith('Hotspot_Shelf_Project') || n === 'Plate_Shelf_0') return 'shelf-project';
    if (n.startsWith('Hotspot_Shelf_Tool') || n === 'Plate_Shelf_1') return 'shelf-tool';
    if (n.startsWith('Hotspot_Shelf_Explore') || n === 'Plate_Shelf_2') return 'shelf-explore';
    if (n.startsWith('Hotspot_Shelf_Daily') || n === 'Plate_Shelf_3') return 'shelf-daily';
    if (n.startsWith('Hotspot_Shelf_Xiaomeng') || n === 'Plate_Shelf_4') return 'shelf-xiaomeng';
    if (n.startsWith('Hotspot_TV_Game') || n.startsWith('Hotspot_Arcade') || n.startsWith('Screen_CRT')) {
      return 'tv-game';
    }
    if (
      n.startsWith('Hotspot_Cal_Notice') ||
      n.startsWith('Hotspot_Calendar_Notice') ||
      n.startsWith('Face_Calendar')
    ) {
      return 'calendar-notice';
    }
    if (
      n.startsWith('Hotspot_Gallery_Wall') ||
      n.startsWith('Hotspot_Gallery') ||
      n.startsWith('Art_Gallery_') ||
      n.startsWith('Mesh_GalleryFrame_')
    ) {
      return 'gallery-wall';
    }
    if (n.startsWith('Hotspot_Board_Tags') || n.startsWith('Hotspot_Ledger_Tags') || n.startsWith('Face_Cork')) {
      return 'board-tags';
    }
    if (n.startsWith('Hotspot_Desk_About') || n.startsWith('Screen_Monitor')) return 'desk-about';
    if (
      n.startsWith('Hotspot_Scope') ||
      n.startsWith('Hotspot_Telescope') ||
      n.startsWith('Scope_ObjLens') ||
      n === 'Mesh_SkylightGlass'
    ) {
      return 'scope-door';
    }
    if (n.startsWith('Hotspot_Clock') || n.startsWith('Wall_Clock_')) return 'clock-time';
    if (n.startsWith('Hotspot_Lamp')) return 'lamp-toggle';
    curr = curr.parent;
  }
  return null;
}

export function createStandaloneStudyRoom(
  options: StandaloneStudyRoomOptions,
): StandaloneStudyRoomController {
  const {
    container,
    canvas,
    payload,
    initialHour,
    onProgress,
    onFirstFrame,
    onFocusChange,
    onHover,
    onBookOpening,
    onBookOpened,
    onBookClosed,
    onOpenTimeDial,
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

  let hour = normalizeHour(initialHour);
  let lampOverride: LampOverride = 'auto';
  const domTheme = readDomTheme();
  let activeTheme: RoomThemeConfig = getRoomTheme(
    domTheme.palette,
    isNightHour(hour) ? 'dark' : 'light',
  );

  const OSS_ROOM_PREFIX = 'https://zlhimage.oss-cn-guangzhou.aliyuncs.com/personal_website_other/room/';
  const resolveRoomAssetUrl = (url: string | undefined): string | undefined => {
    if (!url) return url;
    // In local `astro dev`, serve room GLB/lightmaps from local Blender output so LAN phone previews never hit OSS Referer/CORS rules
    if (import.meta.env.DEV && url.startsWith(OSS_ROOM_PREFIX)) {
      return `/__room_dev/${url.slice(OSS_ROOM_PREFIX.length)}`;
    }
    return url;
  };

  const isMobile =
    window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 768;
  canvas.style.touchAction = 'none';

  // ---- 前置网络与解码管线：与主线程 PMREM / Canvas / 书本初始化并行执行 ----
  let disposed = false;
  const disposableTextures: THREE.Texture[] = [];
  const manifest = roomAssets as Record<string, string>;
  const texLoader = new THREE.TextureLoader();
  texLoader.setCrossOrigin('anonymous');

  const loadTex = (rawUrl: string | undefined, srgb: boolean): Promise<THREE.Texture | null> => {
    const url = resolveRoomAssetUrl(rawUrl);
    if (!url) return Promise.resolve(null);
    return new Promise((resolve) => {
      texLoader.load(
        url,
        (tex) => {
          if (disposed) {
            tex.dispose();
            resolve(null);
            return;
          }
          tex.flipY = false;
          tex.channel = 1;
          tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          tex.needsUpdate = true;
          disposableTextures.push(tex);
          resolve(tex);
        },
        undefined,
        () => resolve(null),
      );
    });
  };

  const loadLocalColorTex = (
    url: string,
    repeatX: number,
    repeatY: number,
  ): Promise<THREE.Texture | null> =>
    new Promise((resolve) => {
      texLoader.load(
        url,
        (tex) => {
          if (disposed) {
            tex.dispose();
            resolve(null);
            return;
          }
          tex.flipY = true;
          tex.channel = 0;
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.wrapS = THREE.RepeatWrapping;
          tex.wrapT = THREE.RepeatWrapping;
          tex.repeat.set(repeatX, repeatY);
          tex.anisotropy = isMobile ? 2 : 4;
          tex.needsUpdate = true;
          disposableTextures.push(tex);
          resolve(tex);
        },
        undefined,
        () => resolve(null),
      );
    });

  const LIGHTMAP_MANIFEST_KEYS: Record<LightmapKey, string> = {
    dawn: 'room_dawn_lm',
    noon: 'room_noon_lm',
    dusk: 'room_dusk_lm',
    night: 'room_night_lm',
  };

  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath('/room/draco/');
  dracoLoader.preload();
  const gltfLoader = new GLTFLoader();
  gltfLoader.setDRACOLoader(dracoLoader);
  gltfLoader.setCrossOrigin('anonymous');

  const initialBlend = getLightmapBlend(hour);
  const initialLmKeys = Array.from(new Set<LightmapKey>([initialBlend.primary, initialBlend.secondary]));
  const glbUrl = resolveRoomAssetUrl(manifest.study_room || manifest.study_room_v2);

  onProgress?.(0.1, '建立资源通道 · 预热 Draco 解码器');

  const glbPromise = glbUrl
    ? gltfLoader.loadAsync(glbUrl, (evt) => {
        if (disposed) return;
        if (evt.lengthComputable && evt.total > 0) {
          const pct = Math.min(1, evt.loaded / evt.total);
          onProgress?.(0.28 + pct * 0.42, '加载 3D 书房几何结构');
        } else {
          onProgress?.(0.45, '加载 3D 书房几何结构');
        }
      })
    : null;
  const aoPromise = loadTex(manifest.room_ao, false);
  const initialLmPromises = initialLmKeys.map((k) =>
    loadTex(manifest[LIGHTMAP_MANIFEST_KEYS[k]], true).then((tex) => [k, tex] as const),
  );
  const goboPromise = loadTex(manifest.window_gobo, false);
  const plasterWebpPromise = loadLocalColorTex('/room/tex/plaster.webp', 2.5, 2.5);
  const oakWebpPromise = loadLocalColorTex('/room/tex/oak.webp', 3.0, 3.0);
  const curtainWebpPromise = loadLocalColorTex('/room/tex/curtain.webp', 2.0, 2.0);
  const stoneWebpPromise = loadLocalColorTex('/room/tex/stone.webp', 2.0, 2.0);

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
    alpha: false,
  });
  const baseMaxDpr = Math.min(window.devicePixelRatio || 1, isMobile ? 1.25 : 2);
  let activeDpr = baseMaxDpr;
  renderer.setPixelRatio(activeDpr);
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

  let yaw = OVERVIEW_YAW;
  let pitch = OVERVIEW_PITCH;
  let targetFov = initFov;
  let currentFocus: FocusTarget = 'overview';
  const applyCameraPose = () => {
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
  };
  applyCameraPose();

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.06).texture;
  scene.environment = envTex;
  scene.environmentIntensity = isNightHour(hour) ? 0.02 : 0.12;

  const hemiLight = new THREE.HemisphereLight(
    activeTheme.hemiSkyColor,
    activeTheme.hemiGroundColor,
    0.35,
  );
  scene.add(hemiLight);

  const windowSunDirLight = new THREE.DirectionalLight('#fff2d6', 0.65);
  windowSunDirLight.position.set(-1.65, 3.2, -4.4);
  windowSunDirLight.target.position.set(-0.6, 0.7, 0.6);
  windowSunDirLight.castShadow = true;
  const sunShadowRes = isMobile ? 1024 : 2048;
  windowSunDirLight.shadow.mapSize.set(sunShadowRes, sunShadowRes);
  windowSunDirLight.shadow.camera.left = -3.8;
  windowSunDirLight.shadow.camera.right = 3.8;
  windowSunDirLight.shadow.camera.top = 3.8;
  windowSunDirLight.shadow.camera.bottom = -3.8;
  windowSunDirLight.shadow.camera.near = 0.5;
  windowSunDirLight.shadow.camera.far = 12.0;
  windowSunDirLight.shadow.bias = -0.0003;
  windowSunDirLight.shadow.normalBias = 0.025;
  windowSunDirLight.shadow.radius = 3;
  scene.add(windowSunDirLight, windowSunDirLight.target);

  const windowSpotLight = new THREE.SpotLight('#fff2d6', 7.5, 13, Math.PI / 3.1, 0.16, 1.25);
  windowSpotLight.position.set(-1.65, 2.35, -3.42);
  windowSpotLight.target.position.set(-1.65, 0.45, -0.2);
  scene.add(windowSpotLight, windowSpotLight.target);

  const deskLampLight = new THREE.SpotLight('#ffba66', 0, 3.4, Math.PI / 2.2, 0.72, 1.6);
  deskLampLight.position.set(-2.5, 0.99, -2.78);
  deskLampLight.target.position.set(-2.32, 0.72, -2.76);
  deskLampLight.castShadow = false;
  const deskShadowRes = isMobile ? 512 : 1024;
  deskLampLight.shadow.mapSize.set(deskShadowRes, deskShadowRes);
  deskLampLight.shadow.camera.near = 0.1;
  deskLampLight.shadow.camera.far = 3.4;
  deskLampLight.shadow.bias = -0.0004;
  deskLampLight.shadow.normalBias = 0.03;
  deskLampLight.shadow.radius = 4;
  scene.add(deskLampLight, deskLampLight.target);

  const deskLampFillLight = new THREE.PointLight('#ffba66', 0, 2.2, 2.0);
  deskLampFillLight.position.set(-2.5, 1.06, -2.78);
  scene.add(deskLampFillLight);

  const floorLampLight = new THREE.SpotLight('#ffb45c', 0, 4.6, Math.PI / 2.1, 0.75, 1.6);
  floorLampLight.position.set(1.8, 1.72, 0.08);
  floorLampLight.target.position.set(1.25, 0.45, 0.25);
  floorLampLight.castShadow = false;
  const floorShadowRes = isMobile ? 256 : 512;
  floorLampLight.shadow.mapSize.set(floorShadowRes, floorShadowRes);
  floorLampLight.shadow.camera.near = 0.2;
  floorLampLight.shadow.camera.far = 4.6;
  floorLampLight.shadow.bias = -0.0005;
  floorLampLight.shadow.normalBias = 0.03;
  floorLampLight.shadow.radius = 4;
  scene.add(floorLampLight, floorLampLight.target);

  const shelfBounceLight = new THREE.PointLight('#ffbc6e', 0, 3.2, 2.0);
  shelfBounceLight.position.set(-2.35, 1.55, -0.9);
  scene.add(shelfBounceLight);

  const sconceEastLight = new THREE.PointLight('#ffb868', 0, 2.8, 2.0);
  sconceEastLight.position.set(3.05, 2.08, -0.16);
  scene.add(sconceEastLight);

  const sconceSouthLight = new THREE.PointLight('#ffb868', 0, 2.8, 2.0);
  sconceSouthLight.position.set(0.0, 2.08, 3.05);
  scene.add(sconceSouthLight);

  // Corner floor lantern warm glow is already baked in room_night_lm; disabling PointLight cubemap castShadow saves 6 shadow passes per update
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
  shaftGroup.position.set(-1.65, 2.60, -3.48);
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

  const uHour = { value: hour };
  const uLightmapA: { value: THREE.Texture | null } = { value: null };
  const uLightmapB: { value: THREE.Texture | null } = { value: null };
  const uCurtainClosedLm: { value: THREE.Texture | null } = { value: null };
  const uLightmapMix = { value: 0 };
  const uCurtainCloseMix = { value: 0 };
  const uCurtainDim = { value: 1.0 };
  const lightmaps: Partial<Record<LightmapKey, THREE.Texture>> = {};
  let hasCurtainClosedLm = false;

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
  disposableTextures.push(floorRoughnessMap);
  let fallbackFloorMap: UpdatableTexture | null = null;
  let fallbackPlasterTex: UpdatableTexture | null = null;
  const getFallbackFloorMap = (): THREE.CanvasTexture => {
    if (!fallbackFloorMap) {
      const created = createFloorTextures(activeTheme);
      created.roughnessMap.dispose();
      fallbackFloorMap = created.map;
      updatables.push(fallbackFloorMap);
      disposableTextures.push(fallbackFloorMap.texture);
    }
    return fallbackFloorMap.texture;
  };
  const getFallbackPlasterTex = (): THREE.CanvasTexture => {
    if (!fallbackPlasterTex) {
      fallbackPlasterTex = createPlasterTexture(activeTheme);
      updatables.push(fallbackPlasterTex);
      disposableTextures.push(fallbackPlasterTex.texture);
    }
    return fallbackPlasterTex.texture;
  };

  const rugTex = createRugTexture(activeTheme);
  updatables.push(rugTex);
  disposableTextures.push(rugTex.texture);

  const mandalaRugTex = createMandalaRugTexture(activeTheme);
  updatables.push(mandalaRugTex);
  disposableTextures.push(mandalaRugTex.texture);

  const starChartTex = createStarChartTexture(activeTheme);
  updatables.push(starChartTex);
  disposableTextures.push(starChartTex.texture);

  const wallClockDialTex = createWallClockDialTexture(activeTheme);
  updatables.push(wallClockDialTex);
  disposableTextures.push(wallClockDialTex.texture);

  const tvScreen = createTvScreenController(payload, activeTheme);
  disposableTextures.push(tvScreen.texture);

  const monitorTex = createMonitorTexture(payload, activeTheme);
  updatables.push(monitorTex);
  disposableTextures.push(monitorTex.texture);

  const calendarTex = createCalendarTexture(payload, activeTheme);
  updatables.push(calendarTex);
  disposableTextures.push(calendarTex.texture);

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

  const hotspotPickMeshes: THREE.Object3D[] = [];
  const curtainPickMeshes: THREE.Object3D[] = [];
  const opaqueRoomMeshes: THREE.Object3D[] = [];
  let curtainLeft: THREE.Object3D | null = null;
  let curtainRight: THREE.Object3D | null = null;
  let curtainClosed = 0;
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

  let wallClockHourHand: THREE.Object3D | null = null;
  let wallClockMinuteHand: THREE.Object3D | null = null;
  let wallClockSecondHand: THREE.Object3D | null = null;
  const clockInitWallMs = Date.now();
  const updateWallClockHands = () => {
    const elapsedHours = (Date.now() - clockInitWallMs) / 3_600_000;
    const liveHour = normalizeHour(hour + elapsedHours);
    const totalMinutes = liveHour * 60;
    const totalSeconds = (totalMinutes * 60) % 60;
    const mins = totalMinutes % 60;
    const hrs12 = liveHour % 12;
    // Looking at +X wall from inside the room: +rotation.x tilts +Y toward +Z (left), so clockwise is negative rotation.x
    if (wallClockSecondHand) wallClockSecondHand.rotation.x = -(totalSeconds / 60) * Math.PI * 2;
    if (wallClockMinuteHand) wallClockMinuteHand.rotation.x = -(mins / 60) * Math.PI * 2;
    if (wallClockHourHand) wallClockHourHand.rotation.x = -(hrs12 / 12) * Math.PI * 2;
  };
  const edgeMats = new Map<HotspotId, THREE.LineBasicMaterial>();
  const edgeLinesByHotspot = new Map<HotspotId, THREE.LineSegments[]>();
  const hotspotMeshesById = new Map<HotspotId, THREE.Mesh[]>();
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
    const meshes = hotspotMeshesById.get(id);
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
  const bakedMats: THREE.MeshStandardMaterial[] = [];
  const lampShadeMats: THREE.MeshStandardMaterial[] = [];
  let glbRoot: THREE.Object3D | null = null;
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
  let bookAnimActive = false;
  let rafId = 0;
  let lastFrameTime = performance.now();
  let lastTvUpdate = 0;

  const scheduleFrame = () => {
    if (disposed || rafId) return;
    rafId = requestAnimationFrame(tick);
  };

  let lastShadowSunX = Number.NaN;
  let lastShadowSunY = Number.NaN;
  let lastShadowUpdateAt = 0;
  let shadowPending = true;

  const updateLightingState = (forceShadow = false) => {
    const blend = getLightmapBlend(hour);
    const texA = lightmaps[blend.primary] ?? lightmaps.noon ?? lightmaps.night ?? null;
    const texB = lightmaps[blend.secondary] ?? texA;
    uLightmapA.value = texA;
    uLightmapB.value = texB;
    uLightmapMix.value = blend.mix;

    const atmo = getAtmosphereState(hour);
    const curtainWindowPass = 1.0 - curtainClosed * 0.9;
    uCurtainCloseMix.value = hasCurtainClosedLm ? curtainClosed * atmo.dayFactor : 0;
    uCurtainDim.value = hasCurtainClosedLm
      ? 1.0 - curtainClosed * 0.12 * atmo.dayFactor
      : 1.0 - curtainClosed * 0.42 * atmo.dayFactor;

    renderer.toneMappingExposure = atmo.exposure;
    scene.environmentIntensity = atmo.envIntensity;
    hemiLight.intensity = atmo.hemiIntensity;
    hemiLight.color.set(atmo.hemiSkyHex);
    hemiLight.groundColor.set(atmo.hemiGroundHex);

    windowSunDirLight.color.set(atmo.sunColorHex);
    windowSunDirLight.intensity = atmo.sunIntensity * curtainWindowPass;
    windowSunDirLight.position.set(atmo.sunDirX, atmo.sunDirY, -4.4);
    windowSunDirLight.target.position.set(-1.65 - (atmo.sunDirX + 1.65) * 0.85, 0.55, 0.45);
    windowSunDirLight.target.updateMatrixWorld();

    shaftUniforms.uColor.value.set(atmo.shaftColorHex);
    shaftUniforms.uOpacity.value = atmo.shaftOpacity * curtainWindowPass;
    shaftGroup.rotation.y = (atmo.sunDirX + 1.65) * 0.24;

    const gobo = getWindowGoboSweep(hour);
    windowSpotLight.intensity = gobo.intensity * curtainWindowPass;
    windowSpotLight.color.set(gobo.colorHex);
    windowSpotLight.target.position.set(gobo.targetX, gobo.targetY, gobo.targetZ);
    windowSpotLight.target.updateMatrixWorld();

    const lampPower = getLampIntensity(hour, lampOverride);
    const baseLampNorm = Math.min(1, lampPower / 2.4);
    const lampNorm =
      lampOverride === 'auto'
        ? Math.max(baseLampNorm, curtainClosed * 0.38)
        : baseLampNorm;
    deskLampLight.intensity = lampNorm * 6.8;
    deskLampFillLight.intensity = lampNorm * 1.4;
    floorLampLight.intensity = lampNorm * 7.6;
    shelfBounceLight.intensity = lampNorm * 1.6;
    sconceEastLight.intensity = lampNorm * 1.75;
    sconceSouthLight.intensity = lampNorm * 1.75;
    lanternLight.intensity = lampNorm * 1.45;

    // 动态开关光源阴影 Pass，光照关闭时不触发无效深度图渲染
    deskLampLight.castShadow = deskLampLight.intensity > 0.05;
    floorLampLight.castShadow = !isMobile && floorLampLight.intensity > 0.05;
    windowSunDirLight.castShadow = windowSunDirLight.intensity > 0.05;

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
      bm.lightMapIntensity = atmo.lightMapIntensity;
      bm.aoMapIntensity = 0.85;
    }

    // Only re-render shadow maps when sun angle shifts meaningfully or forced (never 60Hz during curtain swing)
    const sunMoved =
      Number.isNaN(lastShadowSunX) ||
      Math.abs(atmo.sunDirX - lastShadowSunX) > 0.045 ||
      Math.abs(atmo.sunDirY - lastShadowSunY) > 0.045;
    if (forceShadow || sunMoved) {
      const nowMs = performance.now();
      if (forceShadow || nowMs - lastShadowUpdateAt >= 90) {
        lastShadowSunX = atmo.sunDirX;
        lastShadowSunY = atmo.sunDirY;
        lastShadowUpdateAt = nowMs;
        shadowPending = false;
        renderer.shadowMap.needsUpdate = true;
      } else {
        shadowPending = true;
      }
    }
  };

  const applyThemeToMaterials = (theme: RoomThemeConfig) => {
    scene.background = new THREE.Color(theme.bg);
    deskLampLight.color.set(theme.lampColor);
    deskLampFillLight.color.set(theme.lampColor);
    floorLampLight.color.set(theme.lampColor);
    shelfBounceLight.color.set(theme.lampColor);
    sconceEastLight.color.set(theme.lampColor);
    sconceSouthLight.color.set(theme.lampColor);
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

  const syncTheme = () => {
    const next = readDomTheme();
    const mode = isNightHour(hour) ? 'dark' : 'light';
    const cfg = getRoomTheme(next.palette, mode);
    activeTheme = cfg;
    for (const u of updatables) u.update(cfg);
    tvScreen.tick(0, cfg, true);
    applyThemeToMaterials(cfg);
    scheduleFrame();
  };

  const domObserver = new MutationObserver(syncTheme);
  domObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-palette', 'data-theme'],
  });

  let remainingLightmapsStarted = false;
  const loadRemainingLightmaps = () => {
    if (remainingLightmapsStarted || disposed) return;
    remainingLightmapsStarted = true;
    const allKeys: LightmapKey[] = ['dawn', 'noon', 'dusk', 'night'];
    const missingKeys = allKeys.filter((k) => !lightmaps[k]);
    const tasks: Promise<void>[] = missingKeys.map((k) =>
      loadTex(manifest[LIGHTMAP_MANIFEST_KEYS[k]], true).then((tex) => {
        if (disposed || !tex) return;
        lightmaps[k] = tex;
        updateLightingState();
        scheduleFrame();
      }),
    );
    if (!hasCurtainClosedLm) {
      tasks.push(
        loadTex(manifest.room_noon_closed_lm, true).then((tex) => {
          if (disposed || !tex) return;
          hasCurtainClosedLm = true;
          uCurtainClosedLm.value = tex;
          updateLightingState();
          scheduleFrame();
        }),
      );
    }
    void Promise.all(tasks);
  };

  const scheduleRemainingLightmaps = () => {
    if (remainingLightmapsStarted || disposed) return;
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    };
    if (typeof w.requestIdleCallback === 'function') {
      w.requestIdleCallback(() => loadRemainingLightmaps(), { timeout: 2200 });
    } else {
      window.setTimeout(() => loadRemainingLightmaps(), 320);
    }
  };

  const loadAssets = async () => {
    if (!glbPromise) {
      onError?.(new Error('Missing study_room URL in assets.json'));
      return;
    }

    try {
      const [
        gltf,
        aoTex,
        initialLms,
        goboTex,
        plasterWebp,
        oakWebp,
        curtainWebp,
        stoneWebp,
      ] = await Promise.all([
        glbPromise,
        aoPromise,
        Promise.all(initialLmPromises),
        goboPromise,
        plasterWebpPromise,
        oakWebpPromise,
        curtainWebpPromise,
        stoneWebpPromise,
      ]);

      if (disposed) {
        [
          aoTex,
          ...initialLms.map(([, t]) => t),
          goboTex,
          plasterWebp,
          oakWebp,
          curtainWebp,
          stoneWebp,
        ].forEach((t) => t?.dispose());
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

      for (const [k, tex] of initialLms) {
        if (tex) lightmaps[k] = tex;
      }

      if (goboTex) {
        goboTex.flipY = true;
        goboTex.channel = 0;
        goboTex.wrapS = THREE.ClampToEdgeWrapping;
        goboTex.wrapT = THREE.ClampToEdgeWrapping;
        windowSpotLight.map = goboTex;
      }

      const fallbackLm =
        lightmaps[initialBlend.primary] ??
        lightmaps[initialBlend.secondary] ??
        lightmaps.noon ??
        lightmaps.dawn ??
        lightmaps.dusk ??
        lightmaps.night ??
        null;
      uLightmapA.value = fallbackLm;
      uLightmapB.value = fallbackLm;
      uCurtainClosedLm.value = fallbackLm;

      const windowSkyMat = new THREE.ShaderMaterial({
        vertexShader: windowSkyVert,
        fragmentShader: windowSkyFrag,
        uniforms: { uHour },
      });
      const skylightMat = new THREE.ShaderMaterial({
        vertexShader: windowSkyVert,
        fragmentShader: skylightFrag,
        uniforms: { uHour, uScopePan, uScopeActive },
      });
      extraMats.push(windowSkyMat, skylightMat);

      glbRoot = gltf.scene;
      glbRoot.traverse((obj) => {
        if (!(obj as THREE.Mesh).isMesh) return;
        const mesh = obj as THREE.Mesh;
        const hasUv1 = Boolean(mesh.geometry.attributes.uv1);

        if (mesh.name === 'Mesh_WindowGlass') {
          mesh.material = windowSkyMat;
          opaqueRoomMeshes.push(mesh);
          return;
        }
        if (mesh.name === 'Mesh_SkylightGlass') {
          mesh.material = skylightMat;
          mesh.userData.hotspotId = 'scope-door' satisfies HotspotId;
          hotspotPickMeshes.push(mesh);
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

          if (mesh.name === 'Mesh_LampShade' || mesh.name === 'FL_Shade' || name === 'Mat_LampShade') {
            lampShadeMats.push(mat);
            mat.emissive.set('#ffcf87');
          }

          if (name === 'Mat_Floor') {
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
            mat.bumpScale = plasterWebp ? 0.002 : 0.003;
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
                  shader.vertexShader.replace(
                    '#include <begin_vertex>',
                    `#include <begin_vertex>
                    float drop = clamp(-position.y / 2.22, 0.0, 1.0);
                    float lead = clamp(abs(position.x) / 0.42, 0.0, 1.0);
                    float dir = position.x >= 0.0 ? 1.0 : -1.0;
                    transformed.x += -dir * (uCurtainVel * 0.095 + uCurtainSway * 0.055) * pow(drop, 1.35) * lead / max(uCurtainScaleX, 1.0);
                    float motionAmp = clamp(abs(uCurtainVel) * 0.45 + abs(uCurtainSway) * 0.65, 0.0, 1.0);
                    transformed.z *= mix(1.0, 0.68, uCurtainClosed * 0.85);
                    transformed.z += sin(lead * 9.5 - drop * 4.2 + uCurtainPhase) * 0.028 * motionAmp * sin(drop * 3.14159) * (0.25 + 0.75 * lead);`,
                  );
              };
              mat.customProgramCacheKey = () => 'study-curtain-cloth-v1';
            }
          } else if (name === 'Mat_WallClockDial') {
            mat.color.set('#ffffff');
            mat.map = wallClockDialTex.texture;
            mat.roughness = 0.78;
          } else if ((name === 'Mat_Stone' || name === 'Mat_ArchStone' || name === 'Mat_WallStone') && stoneWebp) {
            mat.color.set('#ffffff');
            mat.map = stoneWebp;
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
          } else if (name === 'Mat_FaceCalendar') {
            mat.color.set('#ffffff');
            mat.map = calendarTex.texture;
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
            if (fallbackLm) {
              mat.lightMap = fallbackLm;
              mat.lightMapIntensity = 1.15;
              mat.onBeforeCompile = (shader) => {
                shader.uniforms.uLightmapA = uLightmapA;
                shader.uniforms.uLightmapB = uLightmapB;
                shader.uniforms.uCurtainClosedLm = uCurtainClosedLm;
                shader.uniforms.uLightmapMix = uLightmapMix;
                shader.uniforms.uCurtainCloseMix = uCurtainCloseMix;
                shader.uniforms.uCurtainDim = uCurtainDim;
                shader.fragmentShader =
                  'uniform sampler2D uLightmapA;\nuniform sampler2D uLightmapB;\nuniform sampler2D uCurtainClosedLm;\nuniform float uLightmapMix;\nuniform float uCurtainCloseMix;\nuniform float uCurtainDim;\n' +
                  shader.fragmentShader.replace(
                    '#include <lights_fragment_maps>',
                    THREE.ShaderChunk.lights_fragment_maps.replace(
                      'vec4 lightMapTexel = texture2D( lightMap, vLightMapUv );',
                      `vec3 lmOpen = mix(
                        texture2D( uLightmapA, vLightMapUv ).rgb,
                        texture2D( uLightmapB, vLightMapUv ).rgb,
                        uLightmapMix
                      );
                      vec3 lmClosed = texture2D( uCurtainClosedLm, vLightMapUv ).rgb;
                      vec3 lmRgb = mix(lmOpen, lmClosed, uCurtainCloseMix);
                      vec4 lightMapTexel = vec4(lmRgb * uCurtainDim, 1.0);`,
                    ),
                  );
              };
              mat.customProgramCacheKey = () => 'study-dual-lightmap-v4';
            }
            bakedMats.push(mat);
          }

          mat.needsUpdate = true;
          return mat;
        });
        mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];

        const firstMatName = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material)?.name || '';
        const isGlassOrGlow =
          firstMatName === 'Mat_Glass' ||
          firstMatName === 'Mat_WarmGlow' ||
          firstMatName === 'Mat_LampShade';
        const isCurtainOrShade =
          mesh.name === 'Curtain_Left' ||
          mesh.name === 'Curtain_Right' ||
          mesh.parent?.name === 'Curtain_Left' ||
          mesh.parent?.name === 'Curtain_Right' ||
          mesh.name === 'Mesh_LampShade' ||
          mesh.name === 'FL_Shade';
        const isSurfaceOnly =
          mesh.name.startsWith('Arch_Room') ||
          firstMatName === 'Mat_Floor' ||
          firstMatName === 'Mat_Rug' ||
          firstMatName === 'Mat_MandalaRug';
        mesh.receiveShadow = !isGlassOrGlow;
        mesh.castShadow = !isGlassOrGlow && !isSurfaceOnly && !isCurtainOrShade;

        if (mesh.name === 'Wall_Clock_HourHand') {
          mesh.geometry.computeBoundingBox();
          const box = mesh.geometry.boundingBox;
          if (box && Math.abs(box.min.y + box.max.y) < 0.01) mesh.geometry.translate(0, 0.034, 0);
          wallClockHourHand = mesh;
          mesh.userData.hotspotId = 'clock-time' satisfies HotspotId;
          hotspotPickMeshes.push(mesh);
          return;
        }
        if (mesh.name === 'Wall_Clock_MinuteHand') {
          mesh.geometry.computeBoundingBox();
          const box = mesh.geometry.boundingBox;
          if (box && Math.abs(box.min.y + box.max.y) < 0.01) mesh.geometry.translate(0, 0.050, 0);
          wallClockMinuteHand = mesh;
          mesh.userData.hotspotId = 'clock-time' satisfies HotspotId;
          hotspotPickMeshes.push(mesh);
          return;
        }
        if (mesh.name === 'Wall_Clock_SecondHand') {
          mesh.geometry.computeBoundingBox();
          const box = mesh.geometry.boundingBox;
          if (box && Math.abs(box.min.y + box.max.y) < 0.01) mesh.geometry.translate(0, 0.054, 0);
          wallClockSecondHand = mesh;
          mesh.userData.hotspotId = 'clock-time' satisfies HotspotId;
          hotspotPickMeshes.push(mesh);
          return;
        }

        if (mesh.name === 'Curtain_Left' || mesh.parent?.name === 'Curtain_Left') {
          curtainLeft = mesh.name === 'Curtain_Left' ? mesh : mesh.parent;
          mesh.userData.isCurtain = true;
          curtainPickMeshes.push(mesh);
          return;
        }
        if (mesh.name === 'Curtain_Right' || mesh.parent?.name === 'Curtain_Right') {
          curtainRight = mesh.name === 'Curtain_Right' ? mesh : mesh.parent;
          mesh.userData.isCurtain = true;
          curtainPickMeshes.push(mesh);
          return;
        }

        const hotspotId = resolveHotspotId(mesh, glbRoot);
        if (hotspotId) {
          mesh.userData.hotspotId = hotspotId;
          hotspotPickMeshes.push(mesh);
          const list = hotspotMeshesById.get(hotspotId) ?? [];
          list.push(mesh);
          hotspotMeshesById.set(hotspotId, list);
        } else if (mesh.name.startsWith('Arch_Room') || mesh.name.startsWith('Arch_Bookcase')) {
          opaqueRoomMeshes.push(mesh);
        }
      });

      applyThemeToMaterials(activeTheme);
      updateWallClockHands();
      updateLightingState(true);
      scene.add(glbRoot);

      onProgress?.(0.86, '编译三维着色器管线');

      // Guard compileAsync with a 3s timeout so quirky mobile WebGL drivers never stall entry
      await Promise.race([
        Promise.all([
          renderer.compileAsync(glbRoot, camera, scene),
          renderer.compileAsync(books.group, camera, scene),
        ]).catch(() => {}),
        new Promise<void>((resolve) => window.setTimeout(resolve, 3000)),
      ]);

      if (!disposed) {
        onProgress?.(0.95, '准备首帧画面');
        glbReady = true;
        shaftGroup.visible = true;
        scheduleFrame();
      }
    } catch (err) {
      onError?.(err);
    }
  };

  // ---- 射线拾取 & 交互 ----
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  let pointerDown = false;
  let movedPx = 0;
  let lastX = 0;
  let lastY = 0;
  let hoveredFurniture: HotspotId | null = null;
  let hoveredBookId: string | null = null;

  const pickAt = (
    clientX: number,
    clientY: number,
  ): { bookId?: string; furnitureId?: HotspotId; isCurtain?: boolean } => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return {};
    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);

    const targets: THREE.Object3D[] = [
      ...(books.getActiveBook() ? [] : books.hitMeshes),
      ...curtainPickMeshes,
      ...hotspotPickMeshes,
      ...opaqueRoomMeshes,
    ];
    const hits = raycaster.intersectObjects(targets, false);
    if (hits.length > 0) {
      const first = hits[0].object;
      if (first.userData.isCurtain) return { isCurtain: true };
      const bookId = first.userData.bookId as string | undefined;
      if (bookId && !books.getActiveBook()) return { bookId };
      const furnitureId = first.userData.hotspotId as HotspotId | undefined;
      if (furnitureId) return { furnitureId };
    }
    return {};
  };

  const clearHover = () => {
    if (!hoveredBookId && !hoveredFurniture) return;
    hoveredBookId = null;
    hoveredFurniture = null;
    books.setHovered(null);
    onHover?.(null, 0, 0);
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
      overrideDuration ??
      computeTransitionDuration(deltaYaw, deltaPitch, posDist, reducedMotion);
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

  const glideToPreset = (
    preset: CameraPreset,
    overrideDuration?: number,
    onDone?: () => void,
  ) => {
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
      pos: [1.10, 1.88, 2.05],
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
      pos: [1.10, 1.88, 2.05],
      target: [2.875, 4.38, 1.65],
      fov: 52,
    };
    glideToPreset(retreatPreset, reducedMotion ? 100 : 920, () => {
      if (inScope || enteringScope) return;
      glideToPose(
        EYE_POS,
        OVERVIEW_YAW,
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
    glideToPose(
      endPos,
      pose.yaw,
      pose.pitch,
      16,
      reducedMotion ? 160 : 700,
      true,
      onDone,
    );
  };

  const focusTarget = (target: FocusTarget) => {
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
      glideToPose(EYE_POS, OVERVIEW_YAW, OVERVIEW_PITCH, getOverviewFov());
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
        ? { ...entry.preset, fov: Math.min(getMaxFov(), entry.preset.fov + (0.85 - camera.aspect) * 18) }
        : entry.preset;
    glideToPreset(presetForViewport);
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
    const hit = pickAt(e.clientX, e.clientY);
    if (hit.isCurtain) {
      hoveredBookId = null;
      hoveredFurniture = null;
      books.setHovered(null);
      canvas.style.cursor = 'pointer';
      onHover?.(
        { kind: 'furniture', label: curtainTarget > 0.5 ? '拉开窗帘' : '拉合窗帘' },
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
    const wasPinch = pinchConsumed;
    pinchConsumed = false;
    const tapSlop = e.pointerType === 'touch' ? 12 : 6;
    if (!wasDragging || wasPinch || movedPx >= tapSlop || modalOpen || inScope || enteringScope) return;

    const hit = pickAt(e.clientX, e.clientY);
    if (hit.isCurtain) {
      clearHover();
      curtainTarget = curtainTarget > 0.5 ? 0 : 1;
      loadRemainingLightmaps();
      updateLightingState();
      scheduleFrame();
      return;
    }
    if (hit.bookId) {
      const book = books.getBookById(hit.bookId);
      if (!book) return;
      clearHover();
      onBookOpening?.(book);
      glideToPreset(DESK_BOOK_PRESET, reducedMotion ? 140 : 920);
      bookAnimActive = true;
      books.openBook(hit.bookId, reducedMotion, (arrived) => {
        bookAnimActive = false;
        modalOpen = true;
        onBookOpened?.(arrived);
      });
      scheduleFrame();
      return;
    }

    if (hit.furnitureId) {
      clearHover();
      if (hit.furnitureId === 'clock-time') {
        onOpenTimeDial?.();
        return;
      }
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
    const cap = Math.min(window.devicePixelRatio || 1, narrow ? 1.25 : 2);
    activeDpr = Math.min(activeDpr, cap);
    renderer.setPixelRatio(activeDpr);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    if (currentFocus === 'overview' && !transition && !inScope && !enteringScope && activePointers.size < 2) {
      const ovFov = getOverviewFov();
      camera.fov = ovFov;
      targetFov = ovFov;
    }
    camera.updateProjectionMatrix();
    scheduleFrame();
  };
  const resizeObserver = new ResizeObserver(handleResize);
  resizeObserver.observe(container);

  let perfFrames = 0;
  let perfSpent = 0;
  let perfLongFrame = false;
  let pendingDpr: number | null = null;

  function tick(now: number) {
    rafId = 0;
    if (disposed) return;

    const frameElapsed = now - lastFrameTime;
    const dt = Math.min(frameElapsed / 1000, 0.05);
    lastFrameTime = now;
    let needsMore = false;

    if (shadowPending && now - lastShadowUpdateAt >= 90) {
      const atmo = getAtmosphereState(hour);
      lastShadowSunX = atmo.sunDirX;
      lastShadowSunY = atmo.sunDirY;
      lastShadowUpdateAt = now;
      shadowPending = false;
      renderer.shadowMap.needsUpdate = true;
    }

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
      if (curtainLeft) curtainLeft.scale.x = sx;
      if (curtainRight) curtainRight.scale.x = sx;
      uCurtainVel.value = curtainVel;
      uCurtainSway.value = curtainSway;
      uCurtainScaleX.value = sx;
      uCurtainClosed.value = curtainClosed;
      uCurtainPhase.value = curtainPhase;
      updateLightingState();
      needsMore = true;
    }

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

    books.tick(dt, now);
    if (bookAnimActive || hoveredBookId !== null) {
      needsMore = true;
    }

    if (now - lastTvUpdate > (isMobile ? 420 : 240)) {
      lastTvUpdate = now;
      tvScreen.tick(now / 1000, activeTheme, reducedMotion);
    }

    if (pendingDpr !== null) {
      activeDpr = pendingDpr;
      pendingDpr = null;
      renderer.setPixelRatio(activeDpr);
      renderer.setSize(container.clientWidth, container.clientHeight, false);
    }

    renderer.render(scene, camera);

    // Lightweight adaptive DPR during active motion on mobile (queued before next render to prevent buffer clear flash)
    if (isMobile && (pointerDown || transition || curtainMoving)) {
      if (frameElapsed > 100) perfLongFrame = true;
      perfSpent += frameElapsed;
      if (++perfFrames >= 24) {
        const avg = perfSpent / perfFrames;
        if (!perfLongFrame && avg > 24 && activeDpr > 0.85) {
          pendingDpr = Math.max(0.85, activeDpr - 0.12);
        }
        perfFrames = 0;
        perfSpent = 0;
        perfLongFrame = false;
      }
    } else {
      perfFrames = 0;
      perfSpent = 0;
      perfLongFrame = false;
    }

    if (!firstFrameSent && glbReady) {
      firstFrameSent = true;
      onFirstFrame?.();
      scheduleRemainingLightmaps();
    }

    if (needsMore && !modalOpen && !document.hidden) {
      scheduleFrame();
    }
  }

  const wallClockTimer = window.setInterval(() => {
    if (disposed || document.hidden || modalOpen) return;
    updateWallClockHands();
    scheduleFrame();
  }, 1000);

  handleResize();
  void loadAssets();

  return {
    focus(target) {
      modalOpen = false;
      focusTarget(target);
    },
    closeBook() {
      modalOpen = false;
      if (books.getActiveBook()) {
        bookAnimActive = true;
        books.closeBook(reducedMotion, () => {
          bookAnimActive = false;
        });
        focusTarget('overview');
      } else {
        scheduleFrame();
      }
    },
    exitScope() {
      exitScope();
    },
    diveIntoScope(onDone) {
      diveIntoScope(onDone);
    },
    setHour(nextRaw) {
      loadRemainingLightmaps();
      const next = normalizeHour(nextRaw);
      if (Math.abs(next - hour) < 1e-4) return;
      const prevNight = isNightHour(hour);
      const nextNight = isNightHour(next);
      hour = next;
      uHour.value = next;
      if (prevNight !== nextNight) {
        const dom = readDomTheme();
        activeTheme = getRoomTheme(dom.palette, nextNight ? 'dark' : 'light');
        for (const u of updatables) u.update(activeTheme);
        applyThemeToMaterials(activeTheme);
      }
      updateWallClockHands();
      updateLightingState();
      scheduleFrame();
    },
    dispose() {
      disposed = true;
      window.clearInterval(wallClockTimer);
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
            mats.forEach((mm) => mm.dispose());
          }
        });
      }
      dracoLoader.dispose();
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
    },
  };
}

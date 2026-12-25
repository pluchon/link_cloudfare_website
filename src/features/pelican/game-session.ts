import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { createPelicanGltfLoader, pelicanAssetUrl } from './assets';
import { createSound, type Sound } from './audio/sound';
import { AutoChaseCamera } from './camera/chase-camera';
import { DESKTOP_QUALITY_TIERS, MOBILE_QUALITY_TIERS } from './core/quality';
import {
  loadCharacter,
  loadRecord,
  type SavedRecord,
  saveCharacter,
  saveRecord,
} from './core/storage';
import { CLIMATE_PROFILES } from './earth-v2/climate-profiles';
import { type PropInstancesData, parsePropInstances } from './earth-v2/instances';
import { IslandWorld } from './earth-v2/island-world';
import { SplineGraph } from './earth-v2/spline-graph';
import { parseRouteSplines, type ZoneSlug } from './earth-v2/spline-schema';
import {
  ENTRANCE_SECONDS,
  ENTRANCES,
  type EntranceKind,
  entrancePose,
  pickOne,
} from './gameplay/stunts';
import { PelicanRiderPhysics, RIDER_EFFECT_SECONDS, type RiderEvent } from './rider/rider-physics';
import { CHARACTERS, type CharacterKind, PelicanRiderRig } from './rider/rider-rig';
import ATMOSPHERE_FRAGMENT from './shaders/atmosphere.frag.glsl?raw';
import ATMOSPHERE_VERTEX from './shaders/atmosphere.vert.glsl?raw';
import { LaunchStage, type LaunchUpdateInput } from './stages/launch-stage';
import { StageDirector } from './stages/stage-director';
import { applyHudTheme, EFFECT_ICONS, hexCss, TOKEN_ICONS } from './ui/hud';
import { RushOverlay } from './ui/rush-overlay';
import { attachSpecularBorder } from './ui/specular-border';
import { scopeLike, ToastStack } from './ui/toasts';

type SessionState = 'loading' | 'ready' | 'playing' | 'paused' | 'finished';

const FIXED_TICK = 1 / 120;
const COMBO_WINDOW_SEC = 2.8;
const SHAKE_SECONDS = 0.28;
const SPEED_FULL = 34;
const SWIPE_DISTANCE = 40;
const LONG_PRESS_MS = 450;
const AUDIO_PRELOAD_TIMEOUT_MS = 9000;
const LOADER_PAUSE_99_MS = 480;
const LOADER_BONUS_SCORE = 100;
const RESTART_FADE_MS = 190;

const ATMOSPHERE_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uSun: { value: new THREE.Vector2(0.5, 0.8) },
    uRays: { value: 0 },
    uRayColor: { value: new THREE.Color(1, 1, 1) },
    uShade: { value: new THREE.Color(1, 1, 1) },
    uLight: { value: new THREE.Color(1, 1, 1) },
    uVignette: { value: 0.3 },
    uSaturation: { value: 1.06 },
    uAspect: { value: 16 / 9 },
  },
  vertexShader: ATMOSPHERE_VERTEX,
  fragmentShader: ATMOSPHERE_FRAGMENT,
};

interface TimerSlot {
  readonly row: HTMLElement;
  readonly icon: SVGElement;
  readonly name: HTMLElement;
  readonly bar: HTMLElement;
  readonly num: HTMLElement;
}

export function mountPelican(root: HTMLElement): () => void {
  const stage = root.querySelector<HTMLElement>('[data-stage]');
  const canvas = root.querySelector<HTMLCanvasElement>('[data-canvas]');
  const rushCanvas = root.querySelector<HTMLCanvasElement>('[data-rush]');
  const zoneNameEl = root.querySelector<HTMLElement>('[data-zone-name]');
  const scoreEl = root.querySelector<HTMLElement>('[data-score]');
  const muteBtn = root.querySelector<HTMLButtonElement>('[data-mute]');
  const pauseBtn = root.querySelector<HTMLButtonElement>('[data-pause]');
  const comboEl = root.querySelector<HTMLElement>('[data-combo]');
  const comboScoreEl = root.querySelector<HTMLElement>('[data-combo-score]');
  const bannerBox = root.querySelector<HTMLElement>('[data-banner]');
  const toastsBox = root.querySelector<HTMLElement>('[data-toasts]');
  const boostBoxEl = root.querySelector<HTMLElement>('[data-boost-box]');
  const boostLabelEl = root.querySelector<HTMLElement>('[data-boost-label]');
  const boostBarEl = root.querySelector<HTMLElement>('[data-boost]');
  const boostNumEl = root.querySelector<HTMLElement>('[data-boost-num]');
  const flameBoxEl = root.querySelector<HTMLElement>('[data-flames]');
  const speedBarEl = root.querySelector<HTMLElement>('[data-speed]');
  const speedNumEl = root.querySelector<HTMLElement>('[data-speed-num]');
  const timersBoxEl = root.querySelector<HTMLElement>('[data-timers]');
  const stickEl = root.querySelector<HTMLElement>('[data-stick]');
  const knobEl = root.querySelector<HTMLElement>('[data-knob]');
  const boostBtn = root.querySelector<HTMLButtonElement>('[data-boost-btn]');
  const overlayEl = root.querySelector<HTMLElement>('[data-overlay]');
  const overlayTitleEl = root.querySelector<HTMLElement>('[data-overlay-title]');
  const overlayTextEl = root.querySelector<HTMLElement>('[data-overlay-text]');
  const overlayStatsEl = root.querySelector<HTMLElement>('[data-overlay-stats]');
  const statScoreEl = root.querySelector<HTMLElement>('[data-stat-score]');
  const statTimeEl = root.querySelector<HTMLElement>('[data-stat-time]');
  const picksEl = root.querySelector<HTMLElement>('[data-picks]');
  const loaderEl = root.querySelector<HTMLElement>('[data-loader]');
  const loaderLabelEl = root.querySelector<HTMLElement>('[data-loader-label]');
  const loaderPctEl = root.querySelector<HTMLElement>('[data-loader-pct]');
  const loaderBarEl = root.querySelector<HTMLElement>('[data-loader-bar]');
  const fadeEl = root.querySelector<HTMLElement>('[data-fade]');
  const overlayBtn = root.querySelector<HTMLButtonElement>('[data-overlay-btn]');
  const recordEl = root.querySelector<HTMLElement>('[data-record]');

  if (!stage || !canvas) {
    return () => {};
  }

  const flames = flameBoxEl ? Array.from(flameBoxEl.querySelectorAll<HTMLElement>('u')) : [];

  const timerSlots: TimerSlot[] = [];
  if (timersBoxEl) {
    for (const row of Array.from(timersBoxEl.querySelectorAll<HTMLElement>('[data-timer]'))) {
      const icon = row.querySelector<SVGElement>('[data-timer-icon]');
      const name = row.querySelector<HTMLElement>('[data-timer-name]');
      const bar = row.querySelector<HTMLElement>('[data-timer-bar]');
      const num = row.querySelector<HTMLElement>('[data-timer-num]');
      if (icon && name && bar && num) {
        timerSlots.push({ row, icon, name, bar, num });
      }
    }
  }

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isMobileTouch = window.matchMedia('(hover: none) and (pointer: coarse)').matches;
  const qualityTiers = isMobileTouch ? MOBILE_QUALITY_TIERS : DESKTOP_QUALITY_TIERS;
  const toasts = toastsBox
    ? new ToastStack(toastsBox, bannerBox, (active) => {
        if (active) stage.dataset.hasBanner = '1';
        else delete stage.dataset.hasBanner;
      })
    : null;
  const rush = rushCanvas ? new RushOverlay(rushCanvas) : null;
  const sound: Sound = createSound();
  sound.preload();

  // Three.js renderer + scene + camera; skip multi-pass HalfFloat composer on mobile touch to keep 60fps & save VRAM
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(64, 16 / 9, 0.25, 2400);
  let composer: EffectComposer | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  let atmospherePass: ShaderPass | null = null;
  if (qualityTiers[0]?.bloom) {
    // Use HDR HalfFloatType render targets on WebGL2 so bloom & sky gradients stay silky smooth
    const composerTarget = renderer.capabilities.isWebGL2
      ? new THREE.WebGLRenderTarget(1, 1, {
          type: THREE.HalfFloatType,
          minFilter: THREE.LinearFilter,
          magFilter: THREE.LinearFilter,
        })
      : undefined;
    composer = new EffectComposer(renderer, composerTarget);
    const renderPass = new RenderPass(scene, camera);
    bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.18, 0.38, 1.06);
    if (renderer.capabilities.isWebGL2) {
      for (const rt of [
        ...bloomPass.renderTargetsHorizontal,
        ...bloomPass.renderTargetsVertical,
        bloomPass.renderTargetBright,
      ]) {
        rt.texture.type = THREE.HalfFloatType;
      }
    }
    atmospherePass = new ShaderPass(ATMOSPHERE_SHADER);
    const outputPass = new OutputPass();
    composer.addPass(renderPass);
    composer.addPass(bloomPass);
    composer.addPass(atmospherePass);
    composer.addPass(outputPass);
  }

  const sunScreenPos = new THREE.Vector3();

  let qualityIndex = 0;
  let pendingWidth = Math.max(1, stage.clientWidth);
  let pendingHeight = Math.max(1, stage.clientHeight);
  let sizeDirty = true;
  let slowFrameTime = 0;

  let disposed = false;
  let ready = false;
  let restarting = false;
  let state: SessionState = 'loading';
  let loaderGoal = 0.08;
  let loaderShown = 0;
  let loaderSettled = false;
  let loaderHolding99 = false;
  let loaderFinished = false;
  let loaderLastPct = -1;
  let loaderBonusPending = 0;
  const activeTimers: number[] = [];
  let activeCharacter: CharacterKind = loadCharacter();
  const record: SavedRecord = loadRecord();

  let graph: SplineGraph | null = null;
  let world: IslandWorld | null = null;
  let physics: PelicanRiderPhysics | null = null;
  let activeIsland: 1 | 2 = 1;
  let seaBridgeGroup: THREE.Group | null = null;
  let island1RouteCache: SplineGraph | null = null;
  let island1InstancesCache: PropInstancesData | null = null;
  let island2PreloadPromise: Promise<void> | null = null;
  let island2Preloaded: {
    readonly graph2: SplineGraph;
    readonly instances2: PropInstancesData | null;
    readonly terrainScene2: THREE.Group | null;
  } | null = null;
  let island2Swapping = false;

  const chaseCamera = new AutoChaseCamera();
  const riderRig = new PelicanRiderRig(activeCharacter);
  scene.add(riderRig.group);

  const disposeObjectTree = (objRoot: THREE.Object3D): void => {
    objRoot.traverse((node) => {
      if (node instanceof THREE.Mesh) {
        node.geometry.dispose();
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        for (const m of mats) m.dispose();
      }
    });
  };

  const disposeSeaBridge = (): void => {
    if (!seaBridgeGroup) return;
    disposeObjectTree(seaBridgeGroup);
    seaBridgeGroup.removeFromParent();
    seaBridgeGroup = null;
  };

  const loadSeaBridgeOnce = async (): Promise<void> => {
    if (seaBridgeGroup || disposed) return;
    const bundle = createPelicanGltfLoader();
    try {
      const gltf = await bundle.loader.loadAsync(pelicanAssetUrl('sea_bridge.glb'));
      if (disposed || seaBridgeGroup) {
        disposeObjectTree(gltf.scene);
        return;
      }
      gltf.scene.traverse((node) => {
        if (node instanceof THREE.Mesh) {
          node.castShadow = true;
          node.receiveShadow = true;
          const hasVCol = Boolean(node.geometry.getAttribute('color'));
          const mats = Array.isArray(node.material) ? node.material : [node.material];
          for (const m of mats) {
            if (m instanceof THREE.MeshStandardMaterial) {
              m.vertexColors = hasVCol;
              m.roughness = Math.max(m.roughness, 0.7);
              m.metalness = Math.min(m.metalness, 0.14);
            }
          }
        }
      });
      seaBridgeGroup = gltf.scene;
      scene.add(seaBridgeGroup);
    } catch {
      // Optional standalone bridge fallback
    } finally {
      bundle.dispose();
    }
  };

  const startIsland2Preload = (): void => {
    if (activeIsland !== 1 || island2Preloaded || island2PreloadPromise || disposed) return;
    island2PreloadPromise = (async () => {
      const bundle = createPelicanGltfLoader();
      try {
        const [routeRes, instRes, terrainGltf] = await Promise.all([
          fetch(pelicanAssetUrl('island2_route.json')),
          fetch(pelicanAssetUrl('island2_instances.json')).catch(() => null),
          bundle.loader.loadAsync(pelicanAssetUrl('island2_terrain.glb')).catch(() => null),
        ]);
        if (!routeRes.ok || disposed) {
          if (terrainGltf) disposeObjectTree(terrainGltf.scene);
          return;
        }
        const graph2 = new SplineGraph(parseRouteSplines(await routeRes.json()));
        let instances2: PropInstancesData | null = null;
        if (instRes?.ok) {
          try {
            instances2 = parsePropInstances(await instRes.json());
          } catch {
            instances2 = null;
          }
        }
        if (disposed) {
          if (terrainGltf) disposeObjectTree(terrainGltf.scene);
          return;
        }
        island2Preloaded = {
          graph2,
          instances2,
          terrainScene2: terrainGltf?.scene ?? null,
        };
      } catch {
        // Retry allowed if network hiccuped
      } finally {
        bundle.dispose();
        island2PreloadPromise = null;
      }
    })();
  };

  const setWhiteoutOverlay = (alpha: number): void => {
    if (!fadeEl) return;
    if (alpha > 0.004) {
      fadeEl.style.background = '#f8fbff';
      fadeEl.style.opacity = alpha.toFixed(3);
      fadeEl.style.pointerEvents = 'none';
    } else {
      fadeEl.style.background = '';
      fadeEl.style.opacity = '';
      fadeEl.style.pointerEvents = '';
    }
  };

  const stageDirector = new StageDirector<LaunchUpdateInput>({
    onUnregisteredTarget: (from, missingTarget) => {
      if (from === 'launch' && missingTarget === 'space') {
        sound.setCaveMuffle(0);
        sound.setExtraWind(0);
        persistBestRecord();
        sound.play('finish');
        finishElapsed = 99;
        finishCardShown = true;
        setState('finished');
        if (statScoreEl) statScoreEl.textContent = String(score);
        if (statTimeEl) statTimeEl.textContent = formatClock(runElapsed);
        setOverlay(
          true,
          '冲破云海 · 地球篇达成',
          '再飞一程',
          '已穿越 600 米高空云海，宇宙篇即将启航',
          true,
        );
        // Smoothly release whiteout to reveal the crisp Earth-Chapter completion card
        scheduleTimer(() => setWhiteoutOverlay(0), 140);
      }
    },
  });

  stageDirector.registerFactory(
    'launch',
    () =>
      new LaunchStage({
        scene,
        camera,
        riderRig,
        reducedMotion,
        onSetWhiteout: setWhiteoutOverlay,
        onSetCloudMuffle: (amt) => sound.setCaveMuffle(amt),
        onPlayIgnition: () => {
          sound.setScene('离岛跨海发射区');
          sound.play('super');
          rush?.triggerFlash();
          if (zoneNameEl) zoneNameEl.textContent = '离岛跨海发射区 · 升空';
        },
        onPeakWhiteoutDisposeIsland: () => {
          world?.dispose();
          world = null;
          disposeSeaBridge();
        },
        onUpdateWorldBackdrop: (rPos, cPos, dt, el) => {
          if (!world || !graph) return;
          world.update(
            graph.mainLength,
            rPos,
            0,
            physics?.worldYaw ?? 0,
            42,
            cPos,
            dt,
            simTime + el,
            false,
            false,
          );
        },
      }),
  );

  // Gameplay counters
  let fishCount = 0;
  let ringCount = 0;
  let score = 0;
  const collectedTokens = new Set<ZoneSlug>();
  let comboCount = 0;
  let comboTimer = 0;
  let comboPoints = 0;
  let comboPunch = 0;
  let comboFade = 0;
  let shakeTimer = 0;
  let lastZoneSlug: ZoneSlug = 'beach';
  let lastStartSlug: ZoneSlug | undefined;
  let lastDisplayedZoneLabel = '';

  function resolveSubSceneLabel(slug: ZoneSlug, zoneFrac: number, fallback: string): string {
    if (slug === 'desert') return zoneFrac < 0.38 ? '沙漠原野' : '红岩峡谷';
    if (slug === 'flower') return zoneFrac < 0.42 ? '田野土路' : '花田风车';
    if (slug === 'dawn') return zoneFrac < 0.42 ? '冰湖雪原' : '雪山黎明';
    if (slug === 'cloudbridge') return zoneFrac < 0.24 ? '断崖隧道' : '云海断桥';
    if (slug === 'neon') return zoneFrac < 0.45 ? '赛博港湾' : '霓虹都市';
    return fallback;
  }
  let runElapsed = 0;
  let finishElapsed = 0;
  let finishCardShown = false;
  let bridgeHintActive = false;

  // Entrance stunt state on character switch
  let activeEntrance: EntranceKind | null = null;
  let entranceElapsed = 0;
  let entranceLastBack = 0;
  let entranceWasAirborne = false;

  // Input state
  const keys = { left: false, right: false, dash: false, turbo: false };
  let spaceStarted = false;
  let readyPress: { id: number; x: number; y: number; at: number } | null = null;
  let touchPointerId: number | null = null;
  let boostPointerId: number | null = null;
  let touchOriginX = 0;
  let touchOriginY = 0;
  let touchSteer = 0;
  let touchDashHeld = false;
  let touchTurboHeld = false;

  const resetTouchStick = (): void => {
    if (touchPointerId !== null && stage.hasPointerCapture(touchPointerId)) {
      try {
        stage.releasePointerCapture(touchPointerId);
      } catch {
        // Ignore already-released pointer
      }
    }
    touchPointerId = null;
    touchSteer = 0;
    touchDashHeld = false;
    if (stickEl) {
      delete stickEl.dataset.held;
      delete stickEl.dataset.dash;
    }
    if (knobEl) knobEl.style.transform = 'translate(0px, 0px)';
  };

  const resetTouchBoost = (): void => {
    if (boostPointerId !== null && boostBtn?.hasPointerCapture(boostPointerId)) {
      try {
        boostBtn.releasePointerCapture(boostPointerId);
      } catch {
        // Ignore already-released pointer
      }
    }
    boostPointerId = null;
    touchTurboHeld = false;
    if (boostBtn) delete boostBtn.dataset.held;
  };

  const resetAllTouchControls = (): void => {
    readyPress = null;
    resetTouchStick();
    resetTouchBoost();
  };

  // Frame loop state
  let rafId = 0;
  let lastFrameMs = 0;
  let physicsAccum = 0;
  let simTime = 0;
  let readyClock = 0;
  let lastHudTintZone = '';

  const applyQuality = (tierIdx: number): void => {
    const tier = qualityTiers[tierIdx] ?? qualityTiers[qualityTiers.length - 1];
    if (!tier) return;
    qualityIndex = tierIdx;
    const dpr = Math.min(window.devicePixelRatio || 1, tier.ratio);
    renderer.setPixelRatio(dpr);
    renderer.shadowMap.enabled = tier.shadows;
    world?.setShadows(tier.shadows);
    sizeDirty = true;
  };

  const syncRendererSize = (): void => {
    if (!sizeDirty) return;
    sizeDirty = false;
    const tier = qualityTiers[qualityIndex] ?? qualityTiers[0];
    const dpr = Math.min(window.devicePixelRatio || 1, tier.ratio);
    renderer.setPixelRatio(dpr);
    renderer.setSize(pendingWidth, pendingHeight, false);
    if (composer && tier.bloom) {
      composer.setPixelRatio(dpr);
      composer.setSize(pendingWidth, pendingHeight);
      bloomPass?.resolution.set(
        Math.max(1, Math.round(pendingWidth * 0.5)),
        Math.max(1, Math.round(pendingHeight * 0.5)),
      );
    }
    camera.aspect = pendingWidth / Math.max(1, pendingHeight);
    camera.updateProjectionMatrix();
    const aspectUniform = atmospherePass?.uniforms.uAspect;
    if (aspectUniform) aspectUniform.value = camera.aspect;
    rush?.resize(pendingWidth, pendingHeight);
  };

  const updateRecordFooter = (): void => {
    if (!recordEl) return;
    recordEl.textContent = record.score > 0 ? `历史最高 ${record.score} 分` : '暂无纪录';
  };

  const persistBestRecord = (): void => {
    let changed = false;
    if (score > record.score) {
      record.score = score;
      changed = true;
    }
    if (fishCount > record.fish) {
      record.fish = fishCount;
      changed = true;
    }
    if (ringCount > record.rings) {
      record.rings = ringCount;
      changed = true;
    }
    if (collectedTokens.size > record.tokens) {
      record.tokens = collectedTokens.size;
      changed = true;
    }
    if (changed) {
      saveRecord(record);
      updateRecordFooter();
    }
  };

  const syncScoreHud = (): void => {
    if (scoreEl) scoreEl.textContent = String(score);
  };

  const paintCombo = (dt: number): void => {
    if (state === 'playing' && comboTimer > 0) {
      comboTimer = Math.max(0, comboTimer - dt);
      if (comboTimer <= 0) {
        comboCount = 0;
        comboPoints = 0;
      }
    }
    comboPunch = Math.max(0, comboPunch - dt * 3.2);
    const visible = comboCount >= 1 && state === 'playing';
    if (toastsBox) {
      if (visible) toastsBox.dataset.underCombo = '1';
      else delete toastsBox.dataset.underCombo;
    }
    comboFade += ((visible ? 1 : 0) - comboFade) * Math.min(1, dt * (visible ? 16 : 3.5));
    if (visible) {
      if (comboScoreEl) comboScoreEl.textContent = String(comboPoints);
    }
    if (!comboEl) return;
    if (comboFade < 0.01) {
      comboEl.style.opacity = '0';
      return;
    }
    const punch = reducedMotion ? 0 : comboPunch;
    const grow = 1 + 0.48 * punch * punch;
    const jx = Math.sin(simTime * 71) * 4 * punch;
    const jy = Math.cos(simTime * 53) * 2 * punch;
    const turn = Math.sin(simTime * 43) * 2.5 * punch;
    comboEl.style.opacity = comboFade.toFixed(3);
    comboEl.style.transform = `translate(calc(-50% + ${jx.toFixed(1)}px), ${jy.toFixed(1)}px) scale(${grow.toFixed(3)}) rotate(${turn.toFixed(2)}deg)`;
  };

  const paintStatusAndTimers = (): void => {
    if (!physics) return;

    const boostShare =
      physics.blast > 0
        ? Math.min(1, physics.blast / RIDER_EFFECT_SECONDS.blast)
        : physics.boostEnergy;

    if (boostBarEl) {
      boostBarEl.style.transform = `scaleX(${boostShare.toFixed(3)})`;
    }
    if (boostNumEl) {
      const note = String(Math.round(physics.boostEnergy * 100));
      if (boostNumEl.textContent !== note) boostNumEl.textContent = note;
    }
    if (speedBarEl) {
      speedBarEl.style.transform = `scaleX(${Math.min(1, physics.v / SPEED_FULL).toFixed(3)})`;
    }
    if (speedNumEl) {
      const kmh = String(Math.round(physics.v * 3.6));
      if (speedNumEl.textContent !== kmh) speedNumEl.textContent = kmh;
    }

    if (boostBoxEl) {
      boostBoxEl.toggleAttribute('data-active', physics.rushing);
      const burn =
        physics.blast > 0
          ? '6'
          : physics.surge > 0
            ? '5'
            : physics.overdrive
              ? '4'
              : physics.turbo
                ? '2'
                : physics.fever > 0
                  ? '3'
                  : physics.dashing
                    ? '1'
                    : '';
      if ((boostBoxEl.dataset.burn ?? '') !== burn) {
        if (burn) boostBoxEl.dataset.burn = burn;
        else delete boostBoxEl.dataset.burn;
      }
      const level = physics.boostEnergy < 0.25 ? 'low' : physics.boostEnergy < 0.6 ? 'mid' : 'high';
      if (boostBoxEl.dataset.level !== level) {
        boostBoxEl.dataset.level = level;
      }
      if (boostLabelEl) {
        const label =
          burn === '6'
            ? '火箭'
            : burn === '5'
              ? '助推'
              : burn === '4'
                ? '极速'
                : burn === '2'
                  ? '猛冲'
                  : burn === '3'
                    ? '辣椒'
                    : burn === '1'
                      ? '冲刺'
                      : '正常';
        if (boostLabelEl.textContent !== label) {
          boostLabelEl.textContent = label;
        }
      }

      if (burn && flameBoxEl && flames.length > 0) {
        flameBoxEl.style.width = `${(boostShare * 100).toFixed(1)}%`;
        const tall =
          burn === '6'
            ? 1.28
            : burn === '5'
              ? 1.2
              : burn === '4'
                ? 1.12
                : burn === '1'
                  ? 0.55
                  : 0.96;
        for (let i = 0; i < flames.length; i += 1) {
          const flame = flames[i];
          if (!flame) continue;
          const lead = 0.4 + 0.6 * (i / Math.max(1, flames.length - 1));
          const flick = reducedMotion
            ? 0.8
            : 0.62 +
              0.24 * Math.sin(simTime * 23 + i * 2.4) +
              0.14 * Math.sin(simTime * 37 + i * 5.1);
          flame.style.transform = `scaleY(${(tall * lead * flick).toFixed(3)})`;
        }
      }
    }

    // Bottom-right collapsible 4-tick power-up timers (ITEMS)
    if (!timersBoxEl) return;
    const activeEffects =
      state === 'ready' || state === 'loading'
        ? []
        : [
            {
              key: 'blast',
              name: '火箭',
              color: '#3fc8f0',
              icon: EFFECT_ICONS.rocket,
              left: physics.blast,
              total: RIDER_EFFECT_SECONDS.blast,
            },
            {
              key: 'fever',
              name: '辣椒',
              color: '#f6c12e',
              icon: EFFECT_ICONS.chili,
              left: physics.fever,
              total: RIDER_EFFECT_SECONDS.fever,
            },
            {
              key: 'magnet',
              name: '磁铁',
              color: '#e5604a',
              icon: EFFECT_ICONS.magnet,
              left: physics.magnet,
              total: RIDER_EFFECT_SECONDS.magnet,
            },
            {
              key: 'surge',
              name: '加速',
              color: '#8f6fe0',
              icon: EFFECT_ICONS.surge,
              left: physics.surge,
              total: RIDER_EFFECT_SECONDS.surge,
            },
          ]
            .filter((item) => item.left > 0)
            .sort((a, b) => a.left - b.left)
            .slice(0, 3);

    const anyLive = activeEffects.length > 0;
    if (timersBoxEl.hasAttribute('data-on') !== anyLive) {
      timersBoxEl.toggleAttribute('data-on', anyLive);
    }

    for (let k = 0; k < timerSlots.length; k += 1) {
      const slot = timerSlots[k];
      if (!slot) continue;
      const effect = activeEffects[k];
      const on = Boolean(effect);
      if (slot.row.hasAttribute('data-on') !== on) {
        slot.row.toggleAttribute('data-on', on);
      }
      if (!effect) continue;

      if (slot.row.dataset.key !== effect.key) {
        slot.row.dataset.key = effect.key;
        slot.icon.innerHTML = effect.icon;
        slot.name.textContent = effect.name;
        slot.row.style.setProperty('--meter', effect.color);
      }
      const share = Math.min(1, effect.left / effect.total);
      slot.bar.style.transform = `scaleX(${share.toFixed(3)})`;
      const secText = effect.left.toFixed(1);
      if (slot.num.textContent !== secText) {
        slot.num.textContent = secText;
      }
      const level = share < 0.25 ? 'low' : share < 0.5 ? 'mid' : '';
      if ((slot.row.dataset.left ?? '') !== level) {
        if (level) slot.row.dataset.left = level;
        else delete slot.row.dataset.left;
      }
    }
  };

  const syncMuteButton = (): void => {
    if (muteBtn) {
      muteBtn.setAttribute('aria-pressed', String(!sound.muted));
    }
  };

  const syncPauseButton = (): void => {
    if (pauseBtn) {
      pauseBtn.setAttribute('aria-pressed', String(state === 'paused'));
    }
  };

  const scheduleTimer = (fn: () => void, ms: number): void => {
    const id = window.setTimeout(() => {
      const idx = activeTimers.indexOf(id);
      if (idx >= 0) activeTimers.splice(idx, 1);
      if (!disposed) fn();
    }, ms);
    activeTimers.push(id);
  };

  const setOverlay = (
    open: boolean,
    heading = '',
    buttonLabel = '',
    noteText = '',
    showStats = false,
  ): void => {
    if (!overlayEl) return;
    if (!open) {
      delete overlayEl.dataset.open;
      overlayEl.hidden = true;
      return;
    }
    if (overlayTitleEl) overlayTitleEl.textContent = heading;
    if (overlayTextEl) overlayTextEl.textContent = noteText;
    if (overlayStatsEl) overlayStatsEl.hidden = !showStats;
    if (overlayBtn) {
      overlayBtn.textContent = buttonLabel;
      overlayBtn.hidden = buttonLabel.length === 0;
      overlayBtn.disabled = !ready;
    }
    overlayEl.hidden = false;
    requestAnimationFrame(() => {
      if (!disposed && !overlayEl.hidden) {
        overlayEl.dataset.open = '1';
      }
    });
  };

  const paintLoader = (ratio: number, pctCap: number, allowHundred: boolean): void => {
    if (loaderBarEl) {
      loaderBarEl.style.transform = `scaleX(${Math.max(0, Math.min(1, ratio)).toFixed(4)})`;
    }
    const pct = allowHundred && ratio >= 0.996 ? 100 : Math.min(Math.round(ratio * 100), pctCap);
    if (pct !== loaderLastPct) {
      loaderLastPct = pct;
      if (loaderPctEl) loaderPctEl.textContent = `${pct}%`;
      if (loaderEl) loaderEl.setAttribute('aria-valuenow', String(pct));
    }
  };

  const setLoadingProgress = (fraction: number, label?: string): void => {
    loaderGoal = Math.max(loaderGoal, Math.min(0.95, Math.max(0, fraction)));
    if (label && loaderLabelEl && !loaderHolding99) {
      loaderLabelEl.textContent = label;
    }
  };

  const completeLoaderWith99Reward = (): void => {
    if (loaderHolding99 || loaderFinished) return;
    loaderHolding99 = true;
    loaderShown = 0.99;
    paintLoader(0.99, 99, false);
    loaderBonusPending = LOADER_BONUS_SCORE;
    if (loaderEl) loaderEl.dataset.reward = '1';
    if (loaderLabelEl) loaderLabelEl.textContent = '准备出发';

    const pauseMs = reducedMotion ? 120 : LOADER_PAUSE_99_MS;
    scheduleTimer(() => {
      if (loaderFinished) return;
      loaderFinished = true;
      loaderShown = 1;
      paintLoader(1, 100, true);
      if (loaderLabelEl) loaderLabelEl.textContent = '准备出发';

      scheduleTimer(
        () => {
          ready = true;
          setState('ready');
          if (loaderEl) loaderEl.dataset.done = '1';
          scheduleTimer(() => {
            if (loaderEl) loaderEl.hidden = true;
          }, 290);
        },
        reducedMotion ? 40 : 120,
      );
    }, pauseMs);
  };

  const setState = (next: SessionState): void => {
    state = next;
    root.dataset.state = next;
    if (next !== 'playing') {
      resetAllTouchControls();
    }
    syncPauseButton();

    if (next === 'loading') {
      setOverlay(false);
    } else if (next === 'ready') {
      const useTouchHint = isMobileTouch || window.matchMedia('(max-width: 40rem)').matches;
      const readyHint = useTouchHint
        ? '点击角色名称可以切换角色，点击任意区域开始游戏'
        : '使用键盘 ← → 切换角色，点击任意区域开始游戏';
      setOverlay(true, '', '', readyHint, false);
    } else if (next === 'playing') {
      setOverlay(false);
    } else if (next === 'paused') {
      setOverlay(true, '暂歇片刻', '', '点击任意区域继续', false);
    } else {
      setOverlay(false);
    }
    paintStatusAndTimers();
  };

  const formatClock = (seconds: number): string => {
    const whole = Math.max(0, Math.floor(seconds));
    const mins = String(Math.floor(whole / 60)).padStart(2, '0');
    const secs = String(whole % 60).padStart(2, '0');
    return `${mins}:${secs}`;
  };

  const placeAtSelectedSpawn = (resetCounters: boolean, snapOrbit: boolean): void => {
    if (!graph || !physics) return;
    let spawn = graph.isMainClosed()
      ? graph.curatedRandomSpawn(lastStartSlug)
      : graph.spawnForZone(graph.getZones()[0]?.slug ?? 'lighthouse');
    let customBranchTarget: { readonly branchId: string; readonly s: number } | null = null;
    if (import.meta.env.DEV) {
      const params = new URLSearchParams(window.location.search);
      const reqBranch = params.get('branch');
      const reqZone = params.get('zone');
      const matchedBranch = reqBranch ? graph.getBranch(reqBranch) : undefined;
      if (matchedBranch) {
        const offsetM = Number(params.get('offset') ?? '0');
        const safeS = Math.max(
          0,
          Math.min(matchedBranch.totalLength, (Number.isFinite(offsetM) ? offsetM : 0) || 12),
        );
        const frame = graph.sample(matchedBranch.id, safeS);
        customBranchTarget = { branchId: matchedBranch.id, s: safeS };
        spawn = {
          zoneIndex: 0,
          slug: frame.zone,
          name: CLIMATE_PROFILES[frame.zone].name,
          branchId: 'main',
          s: matchedBranch.forkS,
          frame,
        };
      } else if (reqZone) {
        const matched = graph.getZones().find((z) => z.slug === reqZone);
        if (matched) {
          const offsetM = Number(params.get('offset') ?? '0');
          const safeOffset = Number.isFinite(offsetM) ? offsetM : 0;
          const targetS = matched.spawnS + safeOffset;
          spawn = {
            zoneIndex: matched.index,
            slug: matched.slug,
            name: matched.name,
            branchId: 'main',
            s: targetS,
            frame: graph.sample('main', targetS),
          };
        }
      }
    }
    physics.reset(customBranchTarget ?? spawn);
    lastZoneSlug = spawn.slug;
    lastStartSlug = spawn.slug;
    bridgeHintActive = false;
    shakeTimer = 0;

    if (resetCounters) {
      fishCount = 0;
      ringCount = 0;
      score = 0;
      collectedTokens.clear();
      comboCount = 0;
      comboTimer = 0;
      comboPoints = 0;
      comboPunch = 0;
      world?.resetCollectibles(false, customBranchTarget ? undefined : spawn.s);
      toasts?.clear();
      syncScoreHud();
    }

    if (zoneNameEl) zoneNameEl.textContent = spawn.name;

    if (state === 'ready' || snapOrbit) {
      const orbitState = chaseCamera.updateReadyOrbit(
        0,
        physics.worldPos,
        physics.frame,
        readyClock,
        reducedMotion,
        true,
      );
      camera.position.set(orbitState.pos[0], orbitState.pos[1], orbitState.pos[2]);
      camera.lookAt(orbitState.target[0], orbitState.target[1], orbitState.target[2]);
      camera.fov = orbitState.fov;
      camera.updateProjectionMatrix();
    }
  };

  const triggerCharacterEntrance = (): void => {
    if (reducedMotion) return;
    activeEntrance = pickOne(ENTRANCES, activeEntrance ?? undefined);
    entranceElapsed = 0;
    entranceLastBack = 0;
    entranceWasAirborne = false;
  };

  const selectCharacter = (kind: CharacterKind): void => {
    activeCharacter = kind;
    saveCharacter(kind);
    riderRig.setCharacter(kind);
    triggerCharacterEntrance();
    if (!picksEl) return;
    const buttons = Array.from(picksEl.querySelectorAll<HTMLButtonElement>('button'));
    for (let i = 0; i < buttons.length; i += 1) {
      const btn = buttons[i];
      const item = CHARACTERS[i];
      if (btn && item) {
        btn.setAttribute('aria-pressed', String(item.kind === kind));
      }
    }
  };

  const stepCharacter = (delta: number): void => {
    const idx = CHARACTERS.findIndex((c) => c.kind === activeCharacter);
    const nextIdx = (idx + delta + CHARACTERS.length) % CHARACTERS.length;
    const nextChar = CHARACTERS[nextIdx];
    if (nextChar) selectCharacter(nextChar.kind);
  };

  const buildCharacterPicker = (): void => {
    if (!picksEl) return;
    picksEl.innerHTML = '';
    for (const item of CHARACTERS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pelican-btn pelican__pick';
      btn.setAttribute('aria-pressed', String(item.kind === activeCharacter));

      const swatch = document.createElement('span');
      swatch.className = 'pelican__pick-swatch';
      for (const hex of item.swatch) {
        const dot = document.createElement('i');
        dot.style.background = hexCss(hex);
        scopeLike(dot, picksEl);
        swatch.append(dot);
      }

      const nameSpan = document.createElement('span');
      nameSpan.textContent = item.name;

      scopeLike(btn, picksEl);
      scopeLike(swatch, picksEl);
      scopeLike(nameSpan, picksEl);
      btn.append(swatch, nameSpan);

      btn.addEventListener('click', (event) => {
        event.stopPropagation();
        selectCharacter(item.kind);
      });

      picksEl.append(btn);
    }
  };

  const handleRiderEvent = (ev: RiderEvent): void => {
    if (state !== 'playing') return;
    if (ev === 'takeoff') {
      sound.play('jump');
    } else if (ev === 'spring') {
      sound.play('spring');
    } else if (ev === 'land') {
      sound.play('land');
    } else if (ev === 'pad' || ev === 'dash') {
      sound.play('pad');
    } else if (ev === 'turbo') {
      sound.play('super', 0.55);
    } else if (ev === 'overdrive') {
      sound.play('super', 0.78);
      rush?.triggerFlash();
      toasts?.show('超加速启动！', EFFECT_ICONS.bolt);
    } else if (ev === 'blast') {
      sound.play('super');
      rush?.triggerFlash();
    } else if (ev === 'rail_bounce') {
      sound.play('bump', 0.44);
    } else if (ev === 'rescue') {
      sound.play('fall');
    }
  };

  const snapGameplayCamera = (): void => {
    if (!physics || !world) return;
    const snapped = chaseCamera.snap({
      riderPos: physics.worldPos,
      frame: physics.frame,
      lateralX: physics.x,
      speed: physics.v,
      lean: physics.lean,
      boosting: false,
      blasting: false,
      surface: physics.frame.surface,
    });
    camera.position.set(snapped.pos[0], snapped.pos[1], snapped.pos[2]);
    camera.lookAt(snapped.target[0], snapped.target[1], snapped.target[2]);
    camera.fov = snapped.fov;
    camera.updateProjectionMatrix();
    const climate = world.update(
      physics.s,
      physics.worldPos,
      physics.groundY,
      physics.worldYaw,
      0,
      snapped.pos,
      0,
      simTime,
      false,
      physics.frame.surface === 'tunnel',
    );
    lastZoneSlug = climate.slug;
    if (zoneNameEl) zoneNameEl.textContent = CLIMATE_PROFILES[climate.slug].name;
    lastHudTintZone = climate.slug;
    applyHudTheme(root, climate);
  };

  const startRide = (): void => {
    if (!ready || restarting || !graph || !physics) return;
    sound.start();
    if (state === 'finished') {
      // Crisp fade-out -> restore Island 1 if LaunchStage disposed ground VRAM -> spawn & fade-in!
      restarting = true;
      setOverlay(false);
      setWhiteoutOverlay(0);
      if (fadeEl) fadeEl.dataset.on = '1';
      const fadeMs = reducedMotion ? 40 : RESTART_FADE_MS;
      scheduleTimer(() => {
        void (async () => {
          stageDirector.disposeById('launch');
          riderRig.setSpaceTransform(false);
          if ((activeIsland !== 1 || !world) && island1RouteCache) {
            world?.dispose();
            const restoredWorld = new IslandWorld(scene, island1RouteCache, {
              isMobile: isMobileTouch,
            });
            graph = island1RouteCache;
            world = restoredWorld;
            physics = new PelicanRiderPhysics(island1RouteCache, handleRiderEvent);
            activeIsland = 1;
            island2Preloaded = null;
            await Promise.all([
              restoredWorld.loadAssets(island1InstancesCache),
              loadSeaBridgeOnce(),
            ]);
            applyQuality(qualityIndex);
          }
          if (disposed) return;
          placeAtSelectedSpawn(true, false);
          runElapsed = 0;
          finishElapsed = 0;
          finishCardShown = false;
          bridgeHintActive = false;
          activeEntrance = null;
          physicsAccum = 0;
          setState('playing');
          snapGameplayCamera();
          sound.setCaveMuffle(0);
          sound.setExtraWind(0);
          sound.setScene(CLIMATE_PROFILES[lastZoneSlug].name);
          sound.play('bell');
          scheduleTimer(
            () => {
              if (fadeEl) delete fadeEl.dataset.on;
              restarting = false;
            },
            reducedMotion ? 20 : 50,
          );
        })();
      }, fadeMs);
      return;
    }
    if (state === 'ready') {
      fishCount = 0;
      ringCount = 0;
      score = 0;
      collectedTokens.clear();
      comboCount = 0;
      comboTimer = 0;
      comboPoints = 0;
      comboPunch = 0;
      world?.resetCollectibles(false, physics.branchId === 'main' ? physics.s : undefined);
      toasts?.clear();
      if (loaderBonusPending > 0) {
        score += loaderBonusPending;
        toasts?.show(`99% 蓄力奖励 +${loaderBonusPending} 分`, EFFECT_ICONS.bolt);
        loaderBonusPending = 0;
      }
      syncScoreHud();
      runElapsed = 0;
      finishElapsed = 0;
      finishCardShown = false;
      bridgeHintActive = false;
      sound.setScene(CLIMATE_PROFILES[lastZoneSlug].name);
      sound.play('bell');
    } else if (state === 'paused') {
      sound.resume();
    }
    activeEntrance = null;
    setState('playing');
  };

  const togglePause = (): void => {
    if (state === 'playing') {
      sound.pause();
      setState('paused');
    } else if (state === 'paused') {
      sound.resume();
      setState('playing');
    }
  };

  const toggleMute = (): void => {
    sound.setMuted(!sound.muted);
    syncMuteButton();
  };

  // Wire UI listeners
  buildCharacterPicker();
  updateRecordFooter();
  syncMuteButton();
  setState('loading');
  paintLoader(0, 95, false);

  const onOverlayBtnClick = (event: MouseEvent): void => {
    event.stopPropagation();
    startRide();
  };
  overlayBtn?.addEventListener('click', onOverlayBtnClick);

  const onMuteClick = (event: MouseEvent): void => {
    event.stopPropagation();
    toggleMute();
  };
  muteBtn?.addEventListener('click', onMuteClick);

  const onPauseClick = (event: MouseEvent): void => {
    event.stopPropagation();
    if (state === 'ready') startRide();
    else togglePause();
  };
  pauseBtn?.addEventListener('click', onPauseClick);

  const onVisibilityChange = (): void => {
    if (document.hidden && state === 'playing') {
      sound.pause();
      setState('paused');
    }
  };
  document.addEventListener('visibilitychange', onVisibilityChange);

  const onWindowBlur = (): void => {
    keys.left = false;
    keys.right = false;
    keys.dash = false;
    keys.turbo = false;
    spaceStarted = false;
    resetAllTouchControls();
  };
  window.addEventListener('blur', onWindowBlur);

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;

    if (event.code === 'ArrowLeft' || event.code === 'KeyA') {
      keys.left = true;
      if (!event.repeat && state === 'ready') stepCharacter(-1);
      if (state === 'playing') event.preventDefault();
    } else if (event.code === 'ArrowRight' || event.code === 'KeyD') {
      keys.right = true;
      if (!event.repeat && state === 'ready') stepCharacter(1);
      if (state === 'playing') event.preventDefault();
    } else if (
      event.code === 'ArrowUp' ||
      event.code === 'KeyW' ||
      event.code === 'ShiftLeft' ||
      event.code === 'ShiftRight'
    ) {
      keys.dash = true;
      if (state === 'playing') event.preventDefault();
    } else if (event.code === 'Space') {
      if (target?.closest('button, a')) return;
      if (!event.repeat && state !== 'playing') {
        if (ready) {
          startRide();
          spaceStarted = true;
        }
        event.preventDefault();
        return;
      }
      if (!spaceStarted && state === 'playing') {
        keys.turbo = true;
      }
      event.preventDefault();
    } else if (event.code === 'Enter' && state !== 'playing') {
      if (!target?.closest('button, a')) {
        startRide();
        event.preventDefault();
      }
    } else if (event.code === 'KeyP' || event.code === 'Escape') {
      if (!event.repeat && (state === 'playing' || state === 'paused')) {
        togglePause();
        event.preventDefault();
      }
    } else if (event.code === 'KeyM') {
      if (!event.repeat) {
        toggleMute();
        event.preventDefault();
      }
    }
  };

  const onKeyUp = (event: KeyboardEvent): void => {
    if (event.code === 'ArrowLeft' || event.code === 'KeyA') keys.left = false;
    else if (event.code === 'ArrowRight' || event.code === 'KeyD') keys.right = false;
    else if (
      event.code === 'ArrowUp' ||
      event.code === 'KeyW' ||
      event.code === 'ShiftLeft' ||
      event.code === 'ShiftRight'
    ) {
      keys.dash = false;
    } else if (event.code === 'Space') {
      spaceStarted = false;
      keys.turbo = false;
    }
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  // Ready click/swipe + Pause backdrop click + Playing single-finger touch steering
  const onStagePointerDown = (event: PointerEvent): void => {
    const target = event.target as HTMLElement | null;
    if (target?.closest('button, select, label, [data-picks], [data-spawn-select]')) return;

    if (state === 'loading' || restarting) return;

    if (state === 'ready') {
      if (!ready) return;
      readyPress = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        at: performance.now(),
      };
      return;
    }

    if (state === 'paused') {
      sound.resume();
      setState('playing');
      return;
    }

    if (state === 'finished') {
      if (finishCardShown) {
        startRide();
      }
      return;
    }

    if (touchPointerId !== null) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    // 确认进入摇杆控制前，屏蔽右侧 35% 空白区起手（避免右手按偏加速键时抢占摇杆）
    const stageRect = stage.getBoundingClientRect();
    if (
      !target?.closest('[data-stick]') &&
      event.clientX > stageRect.left + stageRect.width * 0.65
    ) {
      return;
    }

    touchPointerId = event.pointerId;
    try {
      stage.setPointerCapture(event.pointerId);
    } catch {
      // Fallback to window listeners
    }
    touchSteer = 0;
    touchDashHeld = false;

    const maxRadius = 34;
    if (stickEl && target?.closest('[data-stick]')) {
      // 固定摇杆模式：落在摇杆及其隐藏扩大热区内时，以摇杆视觉圆心为基准，轻点边缘即可立即转向
      const sRect = stickEl.getBoundingClientRect();
      touchOriginX = sRect.left + sRect.width * 0.5;
      touchOriginY = sRect.top + sRect.height * 0.5;
      stickEl.dataset.held = '1';
      const dx = event.clientX - touchOriginX;
      const dy = event.clientY - touchOriginY;
      touchSteer = Math.max(-1, Math.min(1, dx / maxRadius));
      touchDashHeld = dy / maxRadius < -0.5;
      stickEl.toggleAttribute('data-dash', touchDashHeld);
      if (knobEl) {
        const len = Math.hypot(dx, dy);
        const scale = len > maxRadius ? maxRadius / len : 1;
        knobEl.style.transform = `translate(${(dx * scale).toFixed(1)}px, ${(dy * scale).toFixed(1)}px)`;
      }
    } else {
      // 舞台其余区域拖滑仍可流畅转向，但摇杆始终固定停靠在左下角状态面板正上方，不再乱跳
      touchOriginX = event.clientX;
      touchOriginY = event.clientY;
      if (stickEl) {
        stickEl.dataset.held = '1';
      }
    }
  };

  const onStagePointerMove = (event: PointerEvent): void => {
    if (event.pointerId !== touchPointerId) return;
    const dx = event.clientX - touchOriginX;
    const dy = event.clientY - touchOriginY;
    const maxRadius = 34;
    touchSteer = Math.max(-1, Math.min(1, dx / maxRadius));
    touchDashHeld = dy / maxRadius < -0.5;
    if (stickEl) {
      stickEl.toggleAttribute('data-dash', touchDashHeld);
    }
    if (knobEl) {
      const len = Math.hypot(dx, dy);
      const scale = len > maxRadius ? maxRadius / len : 1;
      knobEl.style.transform = `translate(${(dx * scale).toFixed(1)}px, ${(dy * scale).toFixed(1)}px)`;
    }
  };

  const onStagePointerUp = (event: PointerEvent): void => {
    if (readyPress && event.pointerId === readyPress.id) {
      const dx = event.clientX - readyPress.x;
      const dy = event.clientY - readyPress.y;
      const held = performance.now() - readyPress.at;
      readyPress = null;
      if (state === 'ready' && ready) {
        if (Math.abs(dx) > SWIPE_DISTANCE && Math.abs(dx) > Math.abs(dy) * 1.2) {
          stepCharacter(dx < 0 ? 1 : -1);
        } else if (Math.hypot(dx, dy) <= 14 && held <= LONG_PRESS_MS) {
          startRide();
        }
      }
      return;
    }
    if (event.pointerId !== touchPointerId) return;
    resetTouchStick();
  };

  const onStageContextMenu = (event: Event): void => {
    if (state === 'playing') event.preventDefault();
  };

  stage.addEventListener('pointerdown', onStagePointerDown);
  stage.addEventListener('lostpointercapture', onStagePointerUp);
  stage.addEventListener('contextmenu', onStageContextMenu);
  window.addEventListener('pointermove', onStagePointerMove);
  window.addEventListener('pointerup', onStagePointerUp);
  window.addEventListener('pointercancel', onStagePointerUp);

  const onBoostDown = (event: PointerEvent): void => {
    if (state !== 'playing') return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    if (boostPointerId !== null && boostPointerId !== event.pointerId) return;
    boostPointerId = event.pointerId;
    touchTurboHeld = true;
    if (boostBtn) {
      boostBtn.dataset.held = '1';
      try {
        boostBtn.setPointerCapture(event.pointerId);
      } catch {
        // Fallback to window listeners
      }
    }
  };
  const onBoostUp = (event: PointerEvent): void => {
    if (boostPointerId === null || event.pointerId !== boostPointerId) return;
    resetTouchBoost();
  };
  boostBtn?.addEventListener('pointerdown', onBoostDown);
  boostBtn?.addEventListener('lostpointercapture', onBoostUp);
  window.addEventListener('pointerup', onBoostUp);
  window.addEventListener('pointercancel', onBoostUp);

  const resizeObserver = new ResizeObserver((entries) => {
    const entry = entries[0];
    if (!entry) return;
    const w = Math.max(1, Math.round(entry.contentRect.width));
    const h = Math.max(1, Math.round(entry.contentRect.height));
    if (w !== pendingWidth || h !== pendingHeight) {
      pendingWidth = w;
      pendingHeight = h;
      sizeDirty = true;
    }
  });
  resizeObserver.observe(stage);

  // Async asset bootstrap
  const bootstrap = async (): Promise<void> => {
    try {
      const devIsland2 =
        import.meta.env.DEV && new URLSearchParams(window.location.search).get('island') === '2';
      const routeFile = devIsland2 ? 'island2_route.json' : 'route_splines.json';
      const instFile = devIsland2 ? 'island2_instances.json' : 'instances.json';
      const terrainFile = devIsland2 ? 'island2_terrain.glb' : 'island_terrain.glb';
      activeIsland = devIsland2 ? 2 : 1;

      setLoadingProgress(0.08, '加载环岛路线...');
      const routeRes = await fetch(pelicanAssetUrl(routeFile));
      if (!routeRes.ok) {
        throw new Error(`Failed to fetch ${routeFile} (${routeRes.status})`);
      }
      const routeRaw: unknown = await routeRes.json();
      if (disposed) return;

      const parsedRoute = parseRouteSplines(routeRaw);
      const nextGraph = new SplineGraph(parsedRoute);
      graph = nextGraph;
      if (!devIsland2) {
        island1RouteCache = nextGraph;
      }

      setLoadingProgress(0.24, '加载岛屿植被分布...');
      let parsedInstances: PropInstancesData | null = null;
      try {
        const instRes = await fetch(pelicanAssetUrl(instFile));
        if (instRes.ok) {
          const instRaw: unknown = await instRes.json();
          parsedInstances = parsePropInstances(instRaw);
        }
      } catch {
        // Optional instances manifest fallback
      }
      if (!devIsland2) {
        island1InstancesCache = parsedInstances;
      }
      if (disposed) return;

      setLoadingProgress(
        0.36,
        devIsland2 ? '搭建巍峨雪峰与冰川峡谷岛...' : '搭建十六座风貌岛屿...',
      );
      const nextWorld = new IslandWorld(scene, nextGraph, { isMobile: isMobileTouch });
      world = nextWorld;
      const nextPhysics = new PelicanRiderPhysics(nextGraph, handleRiderEvent);
      physics = nextPhysics;

      let meshPart = 0;
      let audioPart = 0;
      const pushLoadBar = (): void => {
        setLoadingProgress(0.36 + meshPart * 0.44 + audioPart * 0.2, '加载 3D 地形与配乐...');
      };

      const audioTimeout = new Promise<void>((resolve) => {
        window.setTimeout(resolve, AUDIO_PRELOAD_TIMEOUT_MS);
      });
      const audioTask = Promise.race([
        sound.preloadAll((part) => {
          audioPart = part;
          pushLoadBar();
        }),
        audioTimeout,
      ]);

      await Promise.all([
        nextWorld.loadAssets(
          parsedInstances,
          (part) => {
            meshPart = part;
            pushLoadBar();
          },
          { terrainGlb: terrainFile, includeSilhouette: !devIsland2 },
        ),
        loadSeaBridgeOnce(),
        audioTask,
      ]);

      if (disposed) return;

      applyQuality(qualityIndex);
      placeAtSelectedSpawn(true, true);
      loaderGoal = 0.99;
      loaderSettled = true;
    } catch {
      if (disposed) return;
      if (loaderLabelEl) {
        loaderLabelEl.textContent = '环岛数据暂未就绪，请稍后刷新重试';
      }
    }
  };

  void bootstrap();

  const updateAtmosphereUniforms = (activeWorld: IslandWorld): void => {
    if (!atmospherePass) return;
    const mood = activeWorld.mood;
    sunScreenPos.copy(camera.position).addScaledVector(mood.sunDir, 900).project(camera);

    const sunInFront = sunScreenPos.z < 1;
    const uvX = sunScreenPos.x * 0.5 + 0.5;
    const uvY = sunScreenPos.y * 0.5 + 0.5;
    const offscreen = Math.max(Math.abs(sunScreenPos.x) - 1, Math.abs(sunScreenPos.y) - 1, 0);
    const edgeFade = Math.max(0, 1 - offscreen * 2.0);

    const uniforms = atmospherePass.uniforms;
    if (uniforms.uSun?.value instanceof THREE.Vector2) {
      uniforms.uSun.value.set(uvX, uvY);
    }
    if (uniforms.uRays) {
      uniforms.uRays.value = sunInFront ? mood.rays * edgeFade : 0;
    }
    if (uniforms.uRayColor?.value instanceof THREE.Color) {
      uniforms.uRayColor.value.copy(mood.sunColor);
    }
    if (uniforms.uShade?.value instanceof THREE.Color) {
      uniforms.uShade.value.copy(mood.shadeColor);
    }
    if (uniforms.uLight?.value instanceof THREE.Color) {
      uniforms.uLight.value.copy(mood.lightColor);
    }
    if (uniforms.uVignette) {
      uniforms.uVignette.value = mood.vignette;
    }
    if (uniforms.uSaturation) {
      uniforms.uSaturation.value = mood.saturation;
    }
  };

  // Main animation loop (120Hz fixed physics + drop-only adaptive quality ladder)
  const tick = (nowMs: number): void => {
    if (disposed) return;
    rafId = requestAnimationFrame(tick);

    const frameDt =
      lastFrameMs > 0 ? Math.min(0.05, Math.max(0, (nowMs - lastFrameMs) / 1000)) : 1 / 60;
    lastFrameMs = nowMs;

    if (state === 'playing' && qualityIndex < qualityTiers.length - 1) {
      if (frameDt > 0.038) {
        slowFrameTime += frameDt;
        if (slowFrameTime > 1.6) {
          slowFrameTime = 0;
          applyQuality(qualityIndex + 1);
        }
      } else {
        slowFrameTime = Math.max(0, slowFrameTime - frameDt * 0.5);
      }
    }

    const playing = state === 'playing';
    if (state === 'loading' && !loaderFinished && !loaderHolding99) {
      const ceiling = loaderSettled ? 0.99 : Math.min(loaderGoal, 0.95);
      loaderShown += (ceiling - loaderShown) * Math.min(frameDt * (loaderSettled ? 12 : 6), 1);
      if (!loaderSettled) loaderShown = Math.min(loaderShown, 0.95);
      if (loaderSettled && 0.99 - loaderShown < 0.006) {
        completeLoaderWith99Reward();
      } else {
        paintLoader(loaderShown, loaderSettled ? 99 : 95, false);
      }
    }
    if (playing) {
      simTime += frameDt;
      runElapsed += frameDt;
      shakeTimer = Math.max(0, shakeTimer - frameDt);
    } else if (state === 'ready') {
      readyClock += frameDt;
    } else if (state === 'finished') {
      simTime += frameDt;
      finishElapsed += frameDt;
      shakeTimer = Math.max(0, shakeTimer - frameDt);
    }

    if (stageDirector.currentId === 'launch') {
      // Offshore LaunchStage owns rider pose, upward ocean tracking camera, 600m whiteout & peak VRAM disposal
      stageDirector.update(frameDt, { paused: state === 'paused' });
      if (world) {
        updateAtmosphereUniforms(world);
      }
      rush?.draw(frameDt, state === 'playing' ? 'super' : '', 52, reducedMotion);
      paintCombo(frameDt);
    } else if (physics && world && graph) {
      if (playing) {
        const keySteer = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
        const steer = Math.abs(touchSteer) > 0.02 ? touchSteer : keySteer;
        const dash = keys.dash || touchDashHeld;
        const turbo = keys.turbo || touchTurboHeld;

        physicsAccum = Math.min(0.1, physicsAccum + frameDt);
        while (physicsAccum >= FIXED_TICK) {
          physics.step(FIXED_TICK, { steer, dash, turbo });
          physicsAccum -= FIXED_TICK;
        }

        // Silent background preload of Island 2 + live Specular-bordered bridge fork callout
        const bridgeBranch = activeIsland === 1 ? graph.getBranch('sea_bridge_spur') : undefined;
        if (
          activeIsland === 1 &&
          (physics.branchId === 'sea_bridge_spur' ||
            (physics.frame.zone === 'palm' && physics.worldPos[0] > 145))
        ) {
          startIsland2Preload();
        }
        const inBridgeForkWindow =
          activeIsland === 1 &&
          bridgeBranch !== undefined &&
          ((physics.branchId === 'main' &&
            graph.signedDeltaMain(bridgeBranch.forkS, physics.s) >= -64 &&
            graph.signedDeltaMain(bridgeBranch.forkS, physics.s) <= 22) ||
            (physics.branchId === 'sea_bridge_spur' && physics.s < 28));
        if (inBridgeForkWindow && !bridgeHintActive) {
          bridgeHintActive = true;
          toasts?.showPersistent('sea-bridge-guide', '进入大桥，前往发射基地', {
            icon: EFFECT_ICONS.turnRight,
            trailingIcon: EFFECT_ICONS.rocket,
            className: 'pelican__toast--bridge',
            mountEffect: (node) =>
              attachSpecularBorder(node, {
                radius: 4,
                lineColor: '#ff7a45',
                baseColor: '#c6462f',
                intensity: 1.08,
                shineSize: 12,
                shineFade: 38,
                thickness: 1.45,
                glow: 1.0,
                baseSpeed: 0.22,
                cornerBoost: 3.1,
                pad: 18,
              }),
          });
        } else if (!inBridgeForkWindow && bridgeHintActive) {
          bridgeHintActive = false;
          toasts?.dismiss('sea-bridge-guide');
        }

        // Silent Single-Island Midpoint Swap at X = 440m on the 350m Dual-Tower Cross-Sea Bridge:
        // Disposes Island 1 BEFORE mounting Island 2 so at most 1 island EVER coexists in VRAM!
        if (
          activeIsland === 1 &&
          physics.branchId === 'sea_bridge_spur' &&
          physics.worldPos[0] >= 440 &&
          island2Preloaded &&
          !island2Swapping
        ) {
          island2Swapping = true;
          const preloaded = island2Preloaded;
          island2Preloaded = null;
          const prevPhysics = physics;

          world.dispose();
          const nextWorld = new IslandWorld(scene, preloaded.graph2, { isMobile: isMobileTouch });
          const activeTier = qualityTiers[qualityIndex] ?? qualityTiers[0];
          if (activeTier) nextWorld.setShadows(activeTier.shadows);

          const nextPhysics = new PelicanRiderPhysics(preloaded.graph2, handleRiderEvent);
          nextPhysics.adoptHandoffFrom(prevPhysics, 14);

          graph = preloaded.graph2;
          world = nextWorld;
          physics = nextPhysics;
          activeIsland = 2;

          void nextWorld
            .loadAssets(preloaded.instances2, undefined, {
              terrainGlb: 'island2_terrain.glb',
              includeSilhouette: false,
              preloadedTerrainScene: preloaded.terrainScene2,
            })
            .finally(() => {
              island2Swapping = false;
            });
        }

        // Offshore Starlight Launch Ramp Liftoff Handoff -> StageDirector ('launch')!
        if (
          activeIsland === 2 &&
          physics.branchId === 'main' &&
          physics.frame.surface === 'launch' &&
          physics.s >= graph.mainLength - 16
        ) {
          stageDirector.transitionTo('launch', {
            payload: {
              originPos: [...physics.worldPos] as const,
              forwardDir: [...physics.frame.tan] as const,
              rightDir: [...physics.frame.right] as const,
              yaw: physics.worldYaw,
              entrySpeed: Math.max(32, physics.v),
              fishFill: Math.min(1, fishCount / 40),
            },
          });
        }

        // Collect fish, power-ups, wind rings, 16 unique zone tokens, pads, springs & barricades
        const picked = world.collectNear(
          physics.worldPos,
          physics.frame.right,
          physics.frame.tan,
          physics.v,
          physics.magnet > 0,
          frameDt,
        );
        let scoreChanged = false;

        if (picked.fish > 0) {
          fishCount += picked.fish;
          score += picked.fish * 10;
          physics.refillBoost(picked.fish * 0.05);
          riderRig.gulp();
          sound.play('fish');
          scoreChanged = true;
        }
        if (picked.goldFish > 0) {
          fishCount += picked.goldFish;
          score += picked.goldFish * 50;
          physics.refillBoost(picked.goldFish * 0.16);
          riderRig.gulp();
          sound.play('gold');
          scoreChanged = true;
        }
        if (picked.bolts > 0) {
          physics.refillBoost(1);
          score += 30;
          sound.play('bolt');
          toasts?.show('捡到“能量罐”', EFFECT_ICONS.bolt);
          scoreChanged = true;
        }
        if (picked.chilis > 0) {
          physics.igniteFever();
          score += 50;
          sound.play('bolt');
          toasts?.show('捡到“辣椒”', EFFECT_ICONS.chili);
          scoreChanged = true;
        }
        if (picked.rockets > 0) {
          physics.launchRocket();
          score += 60;
          toasts?.show('捡到“火箭”', EFFECT_ICONS.rocket);
          scoreChanged = true;
        }
        if (picked.magnets > 0) {
          physics.activateMagnet();
          score += 40;
          sound.play('bolt');
          toasts?.show('捡到“磁铁”', EFFECT_ICONS.magnet);
          scoreChanged = true;
        }
        if (picked.rings > 0) {
          ringCount += picked.rings;
          comboCount = comboTimer > 0 ? comboCount + picked.rings : picked.rings;
          comboTimer = COMBO_WINDOW_SEC;
          const ringAward = 40 * comboCount;
          comboPoints = comboCount === 1 ? ringAward : comboPoints + ringAward;
          score += ringAward;
          if (comboCount >= 2) {
            comboPunch = 1;
            shakeTimer = Math.max(shakeTimer, 0.12);
          } else {
            comboPunch = Math.max(comboPunch, 0.55);
          }
          physics.boostRing(2.0);
          sound.play('ring');
          scoreChanged = true;
        }
        for (const token of picked.tokens) {
          if (!collectedTokens.has(token.slug)) {
            collectedTokens.add(token.slug);
            score += 120;
            sound.play('ring');
            toasts?.show(`捡到“${token.name}”`, TOKEN_ICONS[token.kind]);
            scoreChanged = true;
          }
        }
        if (picked.padHit) {
          physics.triggerPad();
        }
        if (picked.springHit) {
          physics.triggerSpring();
        }
        if (picked.obstacleSide !== 0) {
          physics.bump(picked.obstacleSide);
          shakeTimer = SHAKE_SECONDS;
          sound.play('bump');
        }

        if (scoreChanged) {
          syncScoreHud();
          persistBestRecord();
        }
      }

      paintCombo(frameDt);
      paintStatusAndTimers();

      // Position rider rig in world space (with entrance stunt on character switch)
      let activePose: ReturnType<typeof entrancePose> | undefined;
      let poseGrounded = physics.grounded;
      if (state === 'ready' && activeEntrance) {
        entranceElapsed += frameDt;
        const u = Math.min(1, entranceElapsed / ENTRANCE_SECONDS);
        activePose = entrancePose(activeEntrance, u);
        physics.spin += Math.max(0, entranceLastBack - activePose.back);
        entranceLastBack = activePose.back;
        if (entranceWasAirborne && !activePose.airborne) {
          physics.squash = 0.82;
        }
        entranceWasAirborne = activePose.airborne;
        poseGrounded = !activePose.airborne;
        if (u >= 1) activeEntrance = null;
      }
      if (state === 'ready') {
        physics.squash *= Math.exp(-frameDt * 7);
      }

      // Subtle high-frequency timber plank & rope micro-tremor on Island 2's 86m Canyon Rope Suspension Bridge!
      const onRopeSuspensionBridge =
        activeIsland === 2 &&
        physics.branchId === 'canyon_rope_bridge' &&
        physics.frame.surface === 'bridge' &&
        physics.grounded;
      const ropeSpeedFactor = onRopeSuspensionBridge
        ? Math.min(1.2, Math.max(0.25, physics.v / 26))
        : 0;
      const ropeTremorY =
        ropeSpeedFactor > 0 && !reducedMotion
          ? Math.sin(simTime * 34) * 0.024 * ropeSpeedFactor
          : 0;
      const ropeTremorRoll =
        ropeSpeedFactor > 0 && !reducedMotion
          ? Math.sin(simTime * 26 + 0.9) * 0.018 * ropeSpeedFactor
          : 0;

      riderRig.group.position.set(
        physics.worldPos[0],
        physics.worldPos[1] + ropeTremorY,
        physics.worldPos[2],
      );
      riderRig.group.rotation.order = 'YXZ';
      const pitchAngle = physics.grounded
        ? physics.frame.pitch
        : Math.atan2(physics.vy, Math.max(physics.v, 1)) * 0.45;
      riderRig.group.rotation.set(pitchAngle, physics.worldYaw, ropeTremorRoll);

      riderRig.update(
        {
          v: playing ? physics.v : 0,
          lean: physics.lean,
          spin: physics.spin,
          squash: physics.squash,
          suspensionOffset: physics.suspensionOffset,
          steer: physics.lastSteer,
          grounded: poseGrounded,
          boosting: physics.rushing,
          turbo: playing && physics.turbo,
          blasting: playing && physics.blast > 0,
          rescue: physics.rescue,
          waterRescue: physics.waterRescue,
          fill: Math.min(1, fishCount / 40),
          celebrating: state === 'finished',
        },
        state === 'paused' ? 0 : frameDt,
        activePose,
      );

      // Sample upcoming curve & apex 18–34m ahead so big turns smoothly pull camera back & show full curve
      let upcomingCurve = physics.frame.curve;
      let aheadPos: readonly [number, number, number] | undefined;
      if (state !== 'ready') {
        const stepMid = graph.stepBranch(physics.branchId, physics.s, 18, 0);
        const frameMid = graph.sample(stepMid.branchId, stepMid.s);
        const stepFar = graph.stepBranch(physics.branchId, physics.s, 34, 0);
        const frameFar = graph.sample(stepFar.branchId, stepFar.s);
        aheadPos = frameMid.pos;
        if (Math.abs(frameMid.curve) > Math.abs(upcomingCurve)) upcomingCurve = frameMid.curve;
        if (Math.abs(frameFar.curve) > Math.abs(upcomingCurve)) upcomingCurve = frameFar.curve;
      }

      // Update camera: front-3/4 hero orbit on Loading/Ready, celebration 360° orbit on Finish, dynamic chase when Playing
      const camState =
        state === 'ready' || state === 'loading'
          ? chaseCamera.updateReadyOrbit(
              frameDt,
              physics.worldPos,
              physics.frame,
              readyClock,
              reducedMotion,
              false,
            )
          : state === 'finished'
            ? chaseCamera.updateFinishOrbit(
                frameDt,
                physics.worldPos,
                physics.frame,
                finishElapsed,
                reducedMotion,
              )
            : chaseCamera.update(
                state === 'paused' ? 0 : frameDt,
                {
                  riderPos: physics.worldPos,
                  frame: physics.frame,
                  lateralX: physics.x,
                  speed: physics.v,
                  lean: physics.lean,
                  boosting: physics.rushing,
                  blasting: physics.blast > 0,
                  surface: physics.frame.surface,
                  upcomingCurve,
                  aheadPos,
                },
                (pivot, desiredEye) => world?.probeSegmentClearance(pivot, desiredEye) ?? null,
              );

      // No screen shake during acceleration/rocket (bump impact only!)
      const shakeAmp = shakeTimer > 0 ? (shakeTimer / SHAKE_SECONDS) * 0.22 : 0;
      const shakeX = shakeAmp > 0 ? Math.sin(simTime * 70) * shakeAmp : 0;
      const shakeY = shakeAmp > 0 ? Math.cos(simTime * 58) * shakeAmp * 0.65 : 0;

      camera.position.set(camState.pos[0] + shakeX, camState.pos[1] + shakeY, camState.pos[2]);
      camera.lookAt(camState.target[0], camState.target[1], camState.target[2]);
      if (Math.abs(camera.fov - camState.fov) > 0.05) {
        camera.fov = camState.fov;
        camera.updateProjectionMatrix();
      }

      // Map active Y-branch arc-length back to equivalent main-loop s for seamless climate lookup
      let climateS = physics.s;
      if (physics.branchId !== 'main') {
        const activeBranch = graph.getBranch(physics.branchId);
        if (activeBranch && activeBranch.totalLength > 0) {
          const branchFrac = Math.max(0, Math.min(1, physics.s / activeBranch.totalLength));
          const mainSpan = graph.signedDeltaMain(activeBranch.forkS, activeBranch.mergeS);
          climateS = graph.wrapS(activeBranch.forkS + branchFrac * mainSpan);
        }
      }

      // Update dynamic 16-zone world climate, shadows, mist, flocks, companions & collectibles
      const climate = world.update(
        climateS,
        physics.worldPos,
        physics.groundY,
        physics.worldYaw,
        playing ? physics.v : 0,
        camState.pos,
        state === 'paused' ? 0 : frameDt,
        playing ? simTime : readyClock,
        state === 'paused',
        physics.frame.surface === 'tunnel',
      );

      // Sync cave lowpass/reverb filter + cross-sea / high-altitude alpine wind audio
      const onCrossSeaBridge =
        (activeIsland === 1 &&
          physics.branchId === 'sea_bridge_spur' &&
          physics.worldPos[0] >= 258) ||
        (activeIsland === 2 && physics.branchId === 'main' && physics.worldPos[0] <= 610);
      const onOffshoreLaunchZone = activeIsland === 2 && climate.slug === 'neon';
      if (playing) {
        sound.setCaveMuffle(world.tunnelBlendLevel);
        const altitudeWind = Math.max(0, Math.min(1, (physics.worldPos[1] - 48) / 56));
        sound.setExtraWind(Math.max(onCrossSeaBridge ? 0.85 : 0, altitudeWind));
      }

      const targetMusicScene = onCrossSeaBridge
        ? '跨海斜拉大桥'
        : onOffshoreLaunchZone
          ? '离岛跨海发射区'
          : CLIMATE_PROFILES[climate.slug].name;

      // Sync top-left zone/sub-scene label & BGM directly with active rendered climate zone / bridge / launchpad
      if (climate.slug !== lastZoneSlug || onCrossSeaBridge || onOffshoreLaunchZone) {
        const changedZone = climate.slug !== lastZoneSlug;
        lastZoneSlug = climate.slug;
        if (playing) {
          sound.setScene(targetMusicScene);
          if (changedZone) sound.play('gate');
        }
      }
      const activeZoneMeta = graph.findZoneBySlug(climate.slug);
      const zSpan = activeZoneMeta ? Math.max(1, activeZoneMeta.endS - activeZoneMeta.startS) : 1;
      const zFrac = activeZoneMeta
        ? Math.max(0, Math.min(1, (climateS - activeZoneMeta.startS) / zSpan))
        : 0.5;
      const displayLabel = onCrossSeaBridge
        ? '跨海斜拉大桥'
        : onOffshoreLaunchZone
          ? '离岛跨海发射区'
          : resolveSubSceneLabel(climate.slug, zFrac, CLIMATE_PROFILES[climate.slug].name);
      if (displayLabel !== lastDisplayedZoneLabel) {
        lastDisplayedZoneLabel = displayLabel;
        if (zoneNameEl) zoneNameEl.textContent = displayLabel;
      }

      if (climate.slug !== lastHudTintZone) {
        lastHudTintZone = climate.slug;
        applyHudTheme(root, climate);
      }

      updateAtmosphereUniforms(world);

      // 4-tier speed lines + edge glow + rocket/overdrive ignition flash
      const rushMode: '' | 'dash' | 'turbo' | 'overdrive' | 'super' = !playing
        ? ''
        : physics.blast > 0
          ? 'super'
          : physics.overdrive
            ? 'overdrive'
            : physics.turbo || physics.fever > 0
              ? 'turbo'
              : physics.rushing
                ? 'dash'
                : '';
      rush?.draw(frameDt, rushMode, physics.v, reducedMotion);
    }

    toasts?.tick(frameDt, state !== 'playing');

    syncRendererSize();
    const tier = qualityTiers[qualityIndex] ?? qualityTiers[0];
    if (composer && tier.bloom) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }
  };

  rafId = requestAnimationFrame(tick);

  return () => {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(rafId);
    for (const id of activeTimers) {
      window.clearTimeout(id);
    }
    activeTimers.length = 0;
    resizeObserver.disconnect();
    overlayBtn?.removeEventListener('click', onOverlayBtnClick);
    muteBtn?.removeEventListener('click', onMuteClick);
    pauseBtn?.removeEventListener('click', onPauseClick);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('blur', onWindowBlur);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    stage.removeEventListener('pointerdown', onStagePointerDown);
    stage.removeEventListener('lostpointercapture', onStagePointerUp);
    stage.removeEventListener('contextmenu', onStageContextMenu);
    window.removeEventListener('pointermove', onStagePointerMove);
    window.removeEventListener('pointerup', onStagePointerUp);
    window.removeEventListener('pointercancel', onStagePointerUp);
    boostBtn?.removeEventListener('pointerdown', onBoostDown);
    boostBtn?.removeEventListener('lostpointercapture', onBoostUp);
    window.removeEventListener('pointerup', onBoostUp);
    window.removeEventListener('pointercancel', onBoostUp);

    sound.dispose();
    toasts?.clear();
    stageDirector.dispose();
    disposeSeaBridge();
    if (island2Preloaded?.terrainScene2) {
      disposeObjectTree(island2Preloaded.terrainScene2);
      island2Preloaded = null;
    }
    world?.dispose();
    riderRig.dispose();
    composer?.dispose();
    renderer.dispose();
    delete root.dataset.mounted;
  };
}

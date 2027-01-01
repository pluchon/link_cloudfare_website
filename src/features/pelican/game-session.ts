import { canPrefetch } from '@shared/utils/network';
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { pelicanAssetUrl } from './assets';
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
import { createIslandTransfer } from './earth-v2/island-transfer';
import { IslandWorld } from './earth-v2/island-world';
import { SplineGraph } from './earth-v2/spline-graph';
import { parseRouteSplines, type ZoneSlug } from './earth-v2/spline-schema';
import { bindRideInput, type SessionState } from './gameplay/input';
import { RideScore } from './gameplay/score';
import {
  ENTRANCE_SECONDS,
  ENTRANCES,
  type EntranceKind,
  entrancePose,
  pickOne,
} from './gameplay/stunts';
import { PelicanRiderPhysics, type RiderEvent } from './rider/rider-physics';
import { CHARACTERS, type CharacterKind, PelicanRiderRig } from './rider/rider-rig';
import ATMOSPHERE_FRAGMENT from './shaders/atmosphere.frag.glsl?raw';
import ATMOSPHERE_VERTEX from './shaders/atmosphere.vert.glsl?raw';
import { LaunchStage, type LaunchUpdateInput } from './stages/launch-stage';
import { StageDirector } from './stages/stage-director';
import { applyHudTheme, EFFECT_ICONS, hexCss, TOKEN_ICONS } from './ui/hud';
import { RushOverlay } from './ui/rush-overlay';
import { attachSpecularBorder } from './ui/specular-border';
import { createRideStatus } from './ui/status';
import { scopeLike, ToastStack } from './ui/toasts';

interface StartingIslandData {
  graph: SplineGraph;
  instances: PropInstancesData | null;
}

const FIXED_TICK = 1 / 120;

const SHAKE_SECONDS = 0.28;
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
  const transfer = createIslandTransfer(scene);
  const devIsland2 =
    import.meta.env.DEV && new URLSearchParams(window.location.search).get('island') === '2';
  const startingIsland = devIsland2 ? 2 : 1;
  let startData: StartingIslandData | null = null;
  const chaseCamera = new AutoChaseCamera();
  const riderRig = new PelicanRiderRig(activeCharacter);
  scene.add(riderRig.group);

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
        if (statScoreEl) statScoreEl.textContent = String(tally.score);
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
          transfer.disposeSeaBridge();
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
  const tally = new RideScore();
  let comboFade = 0;
  let shakeTimer = 0;
  let warmedZone: ZoneSlug | undefined;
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
    if (tally.score > record.score) {
      record.score = tally.score;
      changed = true;
    }
    if (tally.fishCount > record.fish) {
      record.fish = tally.fishCount;
      changed = true;
    }
    if (tally.ringCount > record.rings) {
      record.rings = tally.ringCount;
      changed = true;
    }
    if (tally.collectedTokens.size > record.tokens) {
      record.tokens = tally.collectedTokens.size;
      changed = true;
    }
    if (changed) {
      saveRecord(record);
      updateRecordFooter();
    }
  };

  const syncScoreHud = (): void => {
    if (scoreEl) scoreEl.textContent = String(tally.score);
  };

  const paintCombo = (dt: number): void => {
    tally.tick(dt, state === 'playing');
    const visible = tally.comboCount >= 1 && state === 'playing';
    if (toastsBox) {
      if (visible) toastsBox.dataset.underCombo = '1';
      else delete toastsBox.dataset.underCombo;
    }
    comboFade += ((visible ? 1 : 0) - comboFade) * Math.min(1, dt * (visible ? 16 : 3.5));
    if (visible) {
      if (comboScoreEl) comboScoreEl.textContent = String(tally.comboPoints);
    }
    if (!comboEl) return;
    if (comboFade < 0.01) {
      comboEl.style.opacity = '0';
      return;
    }
    const punch = reducedMotion ? 0 : tally.comboPunch;
    const grow = 1 + 0.48 * punch * punch;
    const jx = Math.sin(simTime * 71) * 4 * punch;
    const jy = Math.cos(simTime * 53) * 2 * punch;
    const turn = Math.sin(simTime * 43) * 2.5 * punch;
    comboEl.style.opacity = comboFade.toFixed(3);
    comboEl.style.transform = `translate(calc(-50% + ${jx.toFixed(1)}px), ${jy.toFixed(1)}px) scale(${grow.toFixed(3)}) rotate(${turn.toFixed(2)}deg)`;
  };

  const paintStatusAndTimers = createRideStatus(root, reducedMotion);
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
      input.resetTouch();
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
    paintStatusAndTimers(physics, simTime, state === 'ready' || state === 'loading');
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
    warmedZone = undefined;
    sound.fetchScenes([CLIMATE_PROFILES[spawn.slug].name]);
    lastStartSlug = spawn.slug;
    bridgeHintActive = false;
    shakeTimer = 0;

    if (resetCounters) {
      tally.reset();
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

  // 升空会释放整个地面场景。重开复用出生岛的路线和植被数据，重新创建 GPU 资源。
  async function loadStartingIsland(data: StartingIslandData, onProgress?: (part: number) => void) {
    world?.dispose();
    graph = data.graph;
    activeIsland = startingIsland;
    world = new IslandWorld(scene, graph, { isMobile: isMobileTouch });
    physics = new PelicanRiderPhysics(graph, handleRiderEvent);
    await Promise.all([
      world.loadAssets(data.instances, onProgress, {
        terrainGlb: devIsland2 ? 'island2_terrain.glb' : 'island_terrain.glb',
      }),
      transfer.loadSeaBridgeOnce(),
    ]);
    if (!disposed) applyQuality(qualityIndex);
  }

  async function restartRide() {
    if (!startData || disposed) return;
    stageDirector.disposeById('launch');
    riderRig.setSpaceTransform(false);
    if (activeIsland !== startingIsland || !world) await loadStartingIsland(startData);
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
  }

  const startRide = (): void => {
    if (!ready || restarting || !graph || !physics) return;
    sound.start();
    if (state === 'finished') {
      restarting = true;
      setOverlay(false);
      setWhiteoutOverlay(0);
      if (fadeEl) fadeEl.dataset.on = '1';
      scheduleTimer(() => void restartRide(), reducedMotion ? 40 : RESTART_FADE_MS);
      return;
    }
    if (state === 'ready') {
      tally.reset();
      world?.resetCollectibles(false, physics.branchId === 'main' ? physics.s : undefined);
      toasts?.clear();
      if (loaderBonusPending > 0) {
        tally.score += loaderBonusPending;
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

  const input = bindRideInput(root, stage, {
    state: () => state,
    ready: () => ready,
    restarting: () => restarting,
    canRestart: () => finishCardShown,
    stepCharacter,
    startRide,
    togglePause,
    toggleMute,
  });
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
      const routeFile = devIsland2 ? 'island2_route.json' : 'route_splines.json';
      const instFile = devIsland2 ? 'island2_instances.json' : 'instances.json';
      setLoadingProgress(0.08, '加载环岛路线...');
      const routeRes = await fetch(pelicanAssetUrl(routeFile));
      if (!routeRes.ok) {
        throw new Error(`Failed to fetch ${routeFile} (${routeRes.status})`);
      }
      const routeRaw: unknown = await routeRes.json();
      if (disposed) return;

      const parsedRoute = parseRouteSplines(routeRaw);
      const nextGraph = new SplineGraph(parsedRoute);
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
      if (disposed) return;
      startData = { graph: nextGraph, instances: parsedInstances };

      setLoadingProgress(
        0.36,
        devIsland2 ? '搭建巍峨雪峰与冰川峡谷岛...' : '搭建十六座风貌岛屿...',
      );
      await loadStartingIsland(startData, (part) =>
        setLoadingProgress(0.36 + part * 0.64, '加载 3D 地形...'),
      );
      if (disposed) return;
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
        const { steer, dash, turbo } = input;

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
          void transfer.prepare();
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

        // 桥中点才移交模型所有权，先卸载旧岛，避免两座岛同时占用显存。
        const preloaded =
          activeIsland === 1 ? transfer.takeAtBridge(physics.branchId, physics.worldPos[0]) : null;
        if (preloaded) {
          const prevPhysics = physics;

          world.dispose();
          const nextWorld = new IslandWorld(scene, preloaded.graph, { isMobile: isMobileTouch });
          const activeTier = qualityTiers[qualityIndex] ?? qualityTiers[0];
          if (activeTier) nextWorld.setShadows(activeTier.shadows);

          const nextPhysics = new PelicanRiderPhysics(preloaded.graph, handleRiderEvent);
          nextPhysics.adoptHandoffFrom(prevPhysics, 14);

          graph = preloaded.graph;
          world = nextWorld;
          physics = nextPhysics;
          activeIsland = 2;

          void nextWorld.loadAssets(preloaded.instances, undefined, {
            terrainGlb: 'island2_terrain.glb',
            includeSilhouette: false,
            preloadedTerrainScene: preloaded.terrain,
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
              fishFill: Math.min(1, tally.fishCount / 40),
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
        const previousScore = tally.score;
        tally.collect(picked);

        if (picked.fish > 0) {
          physics.refillBoost(picked.fish * 0.05);
          riderRig.gulp();
          sound.play('fish');
        }
        if (picked.goldFish > 0) {
          physics.refillBoost(picked.goldFish * 0.16);
          riderRig.gulp();
          sound.play('gold');
        }
        if (picked.bolts > 0) {
          physics.refillBoost(1);
          sound.play('bolt');
          toasts?.show('捡到“能量罐”', EFFECT_ICONS.bolt);
        }
        if (picked.chilis > 0) {
          physics.igniteFever();
          sound.play('bolt');
          toasts?.show('捡到“辣椒”', EFFECT_ICONS.chili);
        }
        if (picked.rockets > 0) {
          physics.launchRocket();
          toasts?.show('捡到“火箭”', EFFECT_ICONS.rocket);
        }
        if (picked.magnets > 0) {
          physics.activateMagnet();
          sound.play('bolt');
          toasts?.show('捡到“磁铁”', EFFECT_ICONS.magnet);
        }
        if (picked.rings > 0) {
          if (tally.comboCount >= 2) shakeTimer = Math.max(shakeTimer, 0.12);
          physics.boostRing(2.0);
          sound.play('ring');
        }
        for (const token of picked.tokens) {
          if (tally.collectToken(token.slug)) {
            sound.play('ring');
            toasts?.show(`捡到“${token.name}”`, TOKEN_ICONS[token.kind]);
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

        if (tally.score !== previousScore) {
          syncScoreHud();
          persistBestRecord();
        }
      }

      paintCombo(frameDt);
      paintStatusAndTimers(physics, simTime, state === 'ready' || state === 'loading');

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
          fill: Math.min(1, tally.fishCount / 40),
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
      if (playing && zFrac > 0.5 && !sound.muted && warmedZone !== climate.slug) {
        warmedZone = climate.slug;
        if (canPrefetch()) {
          const zones = graph.getZones();
          const index = zones.findIndex((zone) => zone.slug === climate.slug);
          const next = zones[index + 1] ?? (graph.isMainClosed() ? zones[0] : undefined);
          if (next) sound.fetchScenes([CLIMATE_PROFILES[next.slug].name]);
        }
      }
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
    input.dispose();
    sound.dispose();
    toasts?.clear();
    stageDirector.dispose();
    transfer.dispose();
    world?.dispose();
    riderRig.dispose();
    composer?.dispose();
    renderer.dispose();
  };
}

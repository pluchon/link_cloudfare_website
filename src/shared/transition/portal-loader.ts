import studyAssets from '@/room/assets.json';

export interface PortalLoaderUI {
  root: HTMLElement;
  fill: HTMLElement;
  label: HTMLElement;
  pct: HTMLElement;
  stage: HTMLElement;
  telemetry: HTMLElement;
  status: HTMLElement;
}

export interface PrefetchProgress {
  loaded: number;
  total: number;
  ratio: number;
  done: boolean;
}

export interface PrefetchHandle {
  promise: Promise<void>;
  getProgress: () => PrefetchProgress;
}

export interface PortalTransitionOptions {
  href: string;
  title: string;
  ui?: PortalLoaderUI;
  minMs?: number;
  timeoutMs?: number;
  pause99Ms?: number;
  onReadyCheck?: () => Promise<void> | void;
  onComplete?: (href: string) => void;
  autoNavigate?: boolean;
}

const MAX_IMAGES = 8;
const DEFAULT_TIMEOUT_MS = 8000;
const DEFAULT_MIN_MS = 1100;
const DEFAULT_PAUSE_99_MS = 400;

const STUDY_TEX_URLS = [
  '/room/tex/plaster.webp',
  '/room/tex/oak.webp',
  '/room/tex/curtain.webp',
  '/room/tex/stone.webp',
];

const STUDY_ASSET_URLS = [
  studyAssets.study_room,
  studyAssets.room_ao,
  studyAssets.room_dawn_lm,
  studyAssets.room_noon_lm,
  studyAssets.room_noon_closed_lm,
  studyAssets.room_dusk_lm,
  studyAssets.room_night_lm,
  studyAssets.window_gobo,
  studyAssets.first_frame,
  ...STUDY_TEX_URLS,
];

const STAGES: [number, string][] = [
  [0, '锁定测地线航道'],
  [0.32, '解析目标星域'],
  [0.62, '同步首屏资源'],
  [0.985, '视界跃迁就绪'],
];

const OVERLAY_STYLE_ID = 'nn-portal-loader-style';
const OVERLAY_ROOT_ID = 'nn-portal-loader';

const prefetchCache = new Map<string, PrefetchHandle>();
const subscribers = new Map<string, Set<(p: PrefetchProgress) => void>>();

function normalizeKey(href: string): string {
  try {
    const url = new URL(href, location.href);
    return url.pathname.endsWith('/') ? url.pathname : `${url.pathname}/`;
  } catch {
    return href;
  }
}

function loadAsset(url: string, image: boolean): Promise<void> {
  if (image) {
    return new Promise((resolve) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = img.onerror = () => resolve();
      img.src = url;
    });
  }
  const sameOrigin = new URL(url, location.href).origin === location.origin;
  return fetch(url, {
    credentials: sameOrigin ? 'same-origin' : 'omit',
    mode: sameOrigin ? 'same-origin' : 'cors',
  }).then(
    (r) => r.blob().then(() => undefined),
    () => undefined,
  );
}

function collectHtmlAssets(html: string, base: string): { url: string; image: boolean }[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const found = new Map<string, boolean>();
  const add = (raw: string | null, image: boolean) => {
    if (!raw) return;
    try {
      found.set(new URL(raw, base).href, image);
    } catch {
      /* ignore malformed URLs */
    }
  };
  for (const el of doc.querySelectorAll('link[rel="stylesheet"]'))
    add(el.getAttribute('href'), false);
  for (const el of doc.querySelectorAll('link[rel="modulepreload"]'))
    add(el.getAttribute('href'), false);
  for (const el of doc.querySelectorAll('script[type="module"][src]'))
    add(el.getAttribute('src'), false);
  let images = 0;
  doc.querySelectorAll('img[src]').forEach((el) => {
    if (images >= MAX_IMAGES || el.getAttribute('loading') === 'lazy') return;
    images++;
    add(el.getAttribute('src'), true);
  });
  return [...found].map(([url, image]) => ({ url, image }));
}

function runPrefetch(
  key: string,
  href: string,
  extraAssets: { url: string; image: boolean }[],
  onProgress?: (p: PrefetchProgress) => void,
): PrefetchHandle {
  if (onProgress) {
    let set = subscribers.get(key);
    if (!set) {
      set = new Set();
      subscribers.set(key, set);
    }
    set.add(onProgress);
  }

  const existing = prefetchCache.get(key);
  if (existing) {
    if (onProgress) {
      const snap = existing.getProgress();
      onProgress(snap);
      if (snap.done) {
        subscribers.get(key)?.delete(onProgress);
      } else {
        existing.promise.finally(() => subscribers.get(key)?.delete(onProgress));
      }
    }
    return existing;
  }

  const state: PrefetchProgress = {
    loaded: 0,
    total: 1 + extraAssets.length,
    ratio: 0.04,
    done: false,
  };
  const emit = () => {
    const set = subscribers.get(key);
    if (!set) return;
    for (const cb of set) cb({ ...state });
  };

  const targetUrl = new URL(href, location.href).href;
  const promise = fetch(targetUrl, { credentials: 'same-origin' })
    .then((r) => r.text())
    .then((html) => {
      const collected = collectHtmlAssets(html, targetUrl);
      const dedup = new Map<string, boolean>();
      for (const a of collected) dedup.set(a.url, a.image);
      for (const a of extraAssets) dedup.set(new URL(a.url, location.href).href, a.image);

      const assets = [...dedup].map(([url, image]) => ({ url, image }));
      state.total = 1 + assets.length;
      state.loaded = 1;
      state.ratio = assets.length ? 0.28 : 0.99;
      emit();

      if (!assets.length) return;
      return Promise.all(
        assets.map((a) =>
          loadAsset(a.url, a.image).then(() => {
            state.loaded++;
            state.ratio = 0.28 + 0.71 * ((state.loaded - 1) / assets.length);
            emit();
          }),
        ),
      ).then(() => undefined);
    })
    .catch(() => undefined)
    .finally(() => {
      state.loaded = state.total;
      state.ratio = 1;
      state.done = true;
      emit();
      subscribers.delete(key);
    });

  const handle: PrefetchHandle = {
    promise,
    getProgress: () => ({ ...state }),
  };
  prefetchCache.set(key, handle);
  emit();
  return handle;
}

export function prefetchStudyAssets(onProgress?: (p: PrefetchProgress) => void): PrefetchHandle {
  const extra = STUDY_ASSET_URLS.map((url) => ({
    url,
    image: url.endsWith('.webp'),
  }));
  return runPrefetch('/', '/', extra, onProgress);
}

export function prefetchDoorAssets(onProgress?: (p: PrefetchProgress) => void): PrefetchHandle {
  return runPrefetch('/door/', '/door/', [], onProgress);
}

export function prefetchTargetAssets(
  href: string,
  onProgress?: (p: PrefetchProgress) => void,
): PrefetchHandle {
  const key = normalizeKey(href);
  if (key === '/') return prefetchStudyAssets(onProgress);
  if (key === '/door/') return prefetchDoorAssets(onProgress);
  return runPrefetch(key, href, [], onProgress);
}

function ensureOverlayStyles() {
  if (document.getElementById(OVERLAY_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = OVERLAY_STYLE_ID;
  style.textContent = `
    .nn-portal {
      position: fixed;
      inset: 0;
      z-index: 9999;
      display: grid;
      place-items: center;
      background:
        radial-gradient(ellipse 90% 70% at 50% 42%, rgba(28, 38, 68, 0.42), rgba(2, 3, 8, 0.98) 72%),
        #020308;
      color: #e9e6f0;
      opacity: 0;
      pointer-events: none;
      transition: opacity 280ms cubic-bezier(0.22, 1, 0.36, 1);
      font-family: 'Songti SC', 'STSong', 'SimSun', 'Noto Serif CJK SC', serif;
    }
    .nn-portal[data-state="on"] {
      opacity: 1;
      pointer-events: auto;
    }
    .nn-portal[data-state="done"] {
      opacity: 0;
      pointer-events: none;
    }
    .nn-portal__frame {
      position: absolute;
      inset: 1.5rem;
      pointer-events: none;
      font-family: ui-monospace, 'SFMono-Regular', Consolas, monospace;
      font-size: 0.625rem;
      letter-spacing: 0.14em;
      color: rgba(233, 230, 240, 0.42);
    }
    .nn-portal__tag { position: absolute; }
    .nn-portal__tag--tl { top: 0; left: 0; }
    .nn-portal__tag--tr { top: 0; right: 0; }
    .nn-portal__tag--bl { bottom: 0; left: 0; }
    .nn-portal__tag--br { bottom: 0; right: 0; }
    .nn-portal__panel {
      width: min(26rem, calc(100vw - 3rem));
      display: flex;
      flex-direction: column;
      gap: 0.72rem;
    }
    .nn-portal__head,
    .nn-portal__foot {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 1rem;
    }
    .nn-portal__label {
      font-size: 0.875rem;
      letter-spacing: 0.08em;
      color: rgba(233, 230, 240, 0.92);
    }
    .nn-portal__pct {
      font-family: ui-monospace, 'SFMono-Regular', Consolas, monospace;
      font-size: 0.75rem;
      letter-spacing: 0.12em;
      color: rgba(143, 212, 255, 0.9);
      font-variant-numeric: tabular-nums;
    }
    .nn-portal__track {
      position: relative;
      height: 1px;
      background: rgba(233, 230, 240, 0.18);
      overflow: hidden;
    }
    .nn-portal__fill {
      position: absolute;
      inset: 0;
      background: linear-gradient(90deg, rgba(143, 212, 255, 0.65), #e9e6f0);
      transform-origin: left center;
      transform: scaleX(0);
      will-change: transform;
    }
    .nn-portal__sub,
    .nn-portal__stage {
      font-family: ui-monospace, 'SFMono-Regular', Consolas, monospace;
      font-size: 0.625rem;
      letter-spacing: 0.12em;
      color: rgba(233, 230, 240, 0.48);
    }
  `;
  document.head.appendChild(style);
}

export function createPortalOverlay(): PortalLoaderUI {
  ensureOverlayStyles();
  const existing = document.getElementById(OVERLAY_ROOT_ID);
  if (existing) existing.remove();

  const root = document.createElement('div');
  root.id = OVERLAY_ROOT_ID;
  root.className = 'nn-portal';
  root.hidden = true;
  root.setAttribute('role', 'progressbar');
  root.setAttribute('aria-valuemin', '0');
  root.setAttribute('aria-valuemax', '100');
  root.setAttribute('aria-live', 'polite');

  root.innerHTML = `
    <div class="nn-portal__frame" aria-hidden="true">
      <span class="nn-portal__tag nn-portal__tag--tl">TRANSIT · 视界跃迁</span>
      <span class="nn-portal__tag nn-portal__tag--tr">GEODESIC · LOCK</span>
      <span class="nn-portal__tag nn-portal__tag--bl" data-portal-telemetry>R = 1.50 Rs · γ = 1.05</span>
      <span class="nn-portal__tag nn-portal__tag--br" data-portal-status>GEODESIC · SYNC</span>
    </div>
    <div class="nn-portal__panel">
      <div class="nn-portal__head">
        <span class="nn-portal__label" data-portal-label></span>
        <span class="nn-portal__pct" data-portal-pct>0%</span>
      </div>
      <div class="nn-portal__track">
        <span class="nn-portal__fill" data-portal-fill></span>
      </div>
      <div class="nn-portal__foot">
        <span class="nn-portal__sub">HORIZON TRANSIT</span>
        <span class="nn-portal__stage" data-portal-stage>锁定测地线航道</span>
      </div>
    </div>
  `;

  document.body.appendChild(root);

  return {
    root,
    fill: root.querySelector<HTMLElement>('[data-portal-fill]')!,
    label: root.querySelector<HTMLElement>('[data-portal-label]')!,
    pct: root.querySelector<HTMLElement>('[data-portal-pct]')!,
    stage: root.querySelector<HTMLElement>('[data-portal-stage]')!,
    telemetry: root.querySelector<HTMLElement>('[data-portal-telemetry]')!,
    status: root.querySelector<HTMLElement>('[data-portal-status]')!,
  };
}

export function startPortalTransition(options: PortalTransitionOptions): void {
  const {
    href,
    title,
    ui = createPortalOverlay(),
    minMs = DEFAULT_MIN_MS,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    pause99Ms = DEFAULT_PAUSE_99_MS,
    onReadyCheck,
    onComplete,
    autoNavigate = true,
  } = options;

  ui.label.textContent = title;
  ui.status.textContent = 'GEODESIC · SYNC';
  ui.root.hidden = false;
  requestAnimationFrame(() => {
    ui.root.dataset.state = 'on';
  });

  const startedAt = performance.now();
  let goal = 0.08;
  let shown = 0;
  let assetsSettled = false;
  let holding99 = false;
  let finishing = false;
  let lastPct = -1;
  let lastStage = '';
  let lastTel = '';

  const paint = (ratio: number, pctCap: number, allowHundred: boolean) => {
    ui.fill.style.transform = `scaleX(${ratio})`;

    let stageText = STAGES[0][1];
    for (let k = 0; k < STAGES.length; k++) {
      if (ratio >= STAGES[k][0]) stageText = STAGES[k][1];
    }
    if (stageText !== lastStage) {
      lastStage = stageText;
      ui.stage.textContent = stageText;
    }

    const rRs = Math.max(0, 1.5 * (1 - ratio));
    const beta = 0.3 + 0.692 * ratio;
    const gamma = 1 / Math.sqrt(Math.max(1 - beta * beta, 0.01));
    const tel = `R = ${rRs.toFixed(2)} Rs · γ = ${gamma.toFixed(2)}`;
    if (tel !== lastTel) {
      lastTel = tel;
      ui.telemetry.textContent = tel;
    }

    const p = allowHundred && ratio >= 0.996 ? 100 : Math.min(Math.round(ratio * 100), pctCap);
    if (p !== lastPct) {
      lastPct = p;
      ui.pct.textContent = `${p}%`;
      ui.root.setAttribute('aria-valuenow', String(p));
    }
  };

  paint(0, 95, false);

  const arrive = () => {
    ui.root.dataset.state = 'done';
    window.setTimeout(() => {
      try {
        sessionStorage.setItem('nn-arrive', '1');
      } catch {
        /* ignore storage error */
      }
      if (onComplete) {
        ui.root.hidden = true;
        onComplete(href);
      } else if (autoNavigate) {
        location.assign(href);
      } else {
        ui.root.hidden = true;
      }
    }, 280);
  };

  const trigger99Pause = () => {
    if (holding99) return;
    holding99 = true;
    shown = 0.99;
    paint(0.99, 99, false);
    ui.status.textContent = 'GEODESIC · READY';

    const minRemain = Math.max(0, minMs - (performance.now() - startedAt));
    const holdMs = Math.max(pause99Ms, minRemain);

    Promise.all([
      new Promise<void>((r) => window.setTimeout(r, holdMs)),
      Promise.resolve()
        .then(() => onReadyCheck?.())
        .catch(() => undefined),
    ]).then(() => {
      if (finishing) return;
      finishing = true;
      shown = 1;
      paint(1, 100, true);
      ui.status.textContent = 'GEODESIC · OPEN';
      window.setTimeout(arrive, 120);
    });
  };

  let last = performance.now();
  const tick = () => {
    if (finishing) return;
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 0.25);
    last = now;

    if (!holding99) {
      const ceiling = assetsSettled ? 0.99 : Math.min(goal, 0.95);
      shown += (ceiling - shown) * Math.min(dt * (assetsSettled ? 12 : 6), 1);
      if (!assetsSettled) shown = Math.min(shown, 0.95);

      if (assetsSettled && 0.99 - shown < 0.005) {
        trigger99Pause();
        return;
      }
      paint(shown, assetsSettled ? 99 : 95, false);
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);

  const handle = prefetchTargetAssets(href, (p) => {
    goal = Math.max(goal, Math.min(p.ratio, 0.95));
  });

  Promise.race([handle.promise, new Promise<void>((r) => window.setTimeout(r, timeoutMs))]).then(
    () => {
      goal = 0.99;
      assetsSettled = true;
    },
  );
}

export function navigateWithPortal(
  href: string,
  title: string,
  options?: Omit<PortalTransitionOptions, 'href' | 'title'>,
): void {
  startPortalTransition({
    href,
    title,
    ...options,
  });
}

import { roomAssets as studyAssets } from '@shared/assets/room';
import { requireElement } from '@shared/utils/dom';
import { getPortalLoaderLabel, getRuinLayerProgress, getStudyLoaderPercent } from './ruin-progress';

export interface PortalLoaderUI {
  root: HTMLElement;
  art?: SVGSVGElement | null;
  fill: HTMLElement;
  label: HTMLElement;
  pct: HTMLElement;
  stage?: HTMLElement | null;
  telemetry?: HTMLElement | null;
  status?: HTMLElement | null;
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
const DEFAULT_MIN_MS = 1150;
const DEFAULT_SETTLE_MS = 240;
const CLEARING_FADE_MS = 260;

const STUDY_TEX_URLS = [
  '/room/tex/plaster.webp',
  '/room/tex/oak.webp',
  '/room/tex/curtain.webp',
  '/room/tex/stone.webp',
];

const STUDY_ASSET_URLS = [
  studyAssets.study_room,
  '/room/draco/draco_decoder.wasm',
  studyAssets.room_ao,
  studyAssets.window_gobo,
  studyAssets.first_frame,
  ...STUDY_TEX_URLS,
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
      if (STUDY_ASSET_URLS.includes(url)) img.crossOrigin = 'anonymous';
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
    image: url.split('?')[0].endsWith('.webp'),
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
      background: var(--bg, #fcfcfa);
      color: var(--fg, #16171a);
      opacity: 0;
      pointer-events: none;
      transition: opacity 260ms cubic-bezier(0.22, 1, 0.36, 1);
      font-family: var(--font-serif, 'Noto Serif SC', 'Songti SC', serif);
    }
    .nn-portal[data-state="on"],
    .nn-portal[data-state="clearing"] {
      opacity: 1;
      pointer-events: auto;
    }
    .nn-portal[data-state="done"] {
      opacity: 0;
      pointer-events: none;
    }
    .nn-portal__panel {
      align-self: end;
      margin-bottom: clamp(2.6rem, 8vh, 4.8rem);
      width: min(26rem, 74vw);
      display: grid;
      grid-template-rows: 1.45rem 1px;
      row-gap: 0.5rem;
      transition: opacity 260ms ease;
    }
    .nn-portal[data-state="clearing"] .nn-portal__panel {
      opacity: 0;
    }
    .nn-portal__head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 0.75rem;
    }
    .nn-portal__label {
      font-size: 0.84rem;
      letter-spacing: 0.14em;
      color: var(--fg, #16171a);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .nn-portal__pct {
      font-family: var(--font-mono, ui-monospace, 'SFMono-Regular', Consolas, monospace);
      font-size: 0.72rem;
      letter-spacing: 0.1em;
      color: var(--accent, #c6462f);
      font-variant-numeric: tabular-nums;
    }
    .nn-portal__track {
      position: relative;
      height: 1px;
      background: var(--line, #e3e1db);
    }
    .nn-portal__fill {
      position: absolute;
      inset: 0;
      background: var(--accent, #c6462f);
      transform-origin: left center;
      transform: scaleX(0);
      will-change: transform;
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
    <div class="nn-portal__panel">
      <div class="nn-portal__head">
        <span class="nn-portal__label" data-portal-label></span>
        <span class="nn-portal__pct" data-portal-pct>0%</span>
      </div>
      <div class="nn-portal__track">
        <span class="nn-portal__fill" data-portal-fill></span>
      </div>
    </div>
  `;

  document.body.appendChild(root);

  return {
    root,
    fill: requireElement(root, '[data-portal-fill]'),
    label: requireElement(root, '[data-portal-label]'),
    pct: requireElement(root, '[data-portal-pct]'),
  };
}

export function startPortalTransition(options: PortalTransitionOptions): void {
  const {
    href,
    title,
    ui = createPortalOverlay(),
    minMs = DEFAULT_MIN_MS,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    onReadyCheck,
    onComplete,
    autoNavigate = true,
  } = options;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const effectiveMinMs = reducedMotion ? Math.min(minMs, 180) : minMs;
  const settleMs = reducedMotion ? 40 : DEFAULT_SETTLE_MS;
  const clearingMs = reducedMotion ? 120 : CLEARING_FADE_MS;

  const art = ui.art ?? ui.root.querySelector<SVGSVGElement>('[data-loader-art]');
  const lastPhases: [string, string, string, string, string] = ['', '', '', '', ''];

  ui.root.dataset.state = '';
  ui.root.hidden = false;
  requestAnimationFrame(() => {
    ui.root.dataset.state = 'on';
  });

  const startedAt = performance.now();
  let goal = 0.08;
  let shown = 0;
  let assetsSettled = false;
  let readyCheckResolved = false;
  let readyCheckStarted = false;
  let finishing = false;
  let lastPct = -1;
  let lastLabel = '';

  const paint = (ratio: number, done: boolean) => {
    const clamped = Math.max(0, Math.min(1, ratio));
    ui.fill.style.transform = `scaleX(${clamped.toFixed(4)})`;

    if (art) {
      const phases = reducedMotion ? ([1, 1, 1, 1, 1] as const) : getRuinLayerProgress(clamped);
      for (let i = 0; i < phases.length; i++) {
        const val = phases[i].toFixed(3);
        if (val !== lastPhases[i]) {
          lastPhases[i] = val;
          art.style.setProperty(`--p${i + 1}`, val);
        }
      }
    }

    const p = getStudyLoaderPercent(clamped, done);
    const nextLabel = getPortalLoaderLabel(clamped, done, href, title);
    if (nextLabel !== lastLabel) {
      lastLabel = nextLabel;
      ui.label.textContent = nextLabel;
    }
    if (p !== lastPct) {
      lastPct = p;
      ui.pct.textContent = `${p}%`;
      ui.root.setAttribute('aria-valuenow', String(p));
    }
  };

  paint(0, false);

  const navigateNow = () => {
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
  };

  const finishAndNavigate = () => {
    if (finishing) return;
    finishing = true;
    shown = 1;
    paint(1, true);
    // 100% 完整落笔后短暂停留一拍，再淡出版画与进度条，留下纯色 var(--bg) 双开底幕与目标页零接缝承接
    window.setTimeout(() => {
      ui.root.dataset.state = 'clearing';
      window.setTimeout(navigateNow, clearingMs);
    }, settleMs);
  };

  let last = performance.now();
  const tick = () => {
    if (finishing) return;
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 0.2);
    last = now;

    const elapsed = now - startedAt;
    const timeProgress = effectiveMinMs > 0 ? Math.min(elapsed / effectiveMinMs, 1) : 1;
    const canFinish = assetsSettled && readyCheckResolved && timeProgress >= 1;

    let ceiling: number;
    if (canFinish) {
      ceiling = 1;
    } else if (assetsSettled) {
      // 资源已就绪但最小展示时长未满：随时间平滑推演五层废墟勾勒至 95%，避免停顿僵死
      ceiling = Math.min(0.95, 0.14 + timeProgress * 0.81);
    } else {
      const paced = Math.max(0.14, timeProgress * 0.95);
      ceiling = Math.min(goal, paced, 0.95);
    }

    const speed = canFinish ? 9 : 6;
    shown += (ceiling - shown) * Math.min(dt * speed, 1);
    if (!canFinish) {
      shown = Math.min(shown, 0.95);
    }

    if (canFinish && 1 - shown < 0.004) {
      finishAndNavigate();
      return;
    }

    paint(shown, canFinish);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);

  const handle = prefetchTargetAssets(href, (p) => {
    goal = Math.max(goal, Math.min(p.ratio, 0.95));
  });

  Promise.race([handle.promise, new Promise<void>((r) => window.setTimeout(r, timeoutMs))]).then(
    () => {
      goal = 0.95;
      assetsSettled = true;
      if (!readyCheckStarted) {
        readyCheckStarted = true;
        Promise.resolve()
          .then(() => onReadyCheck?.())
          .catch(() => undefined)
          .finally(() => {
            readyCheckResolved = true;
          });
      }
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

import { prefetchTargetAssets } from '@shared/transition/prefetch';
import {
  getPortalLoaderLabel,
  getRuinLayerProgress,
  getStudyLoaderPercent,
} from '@shared/transition/ruin-progress';
import { STORAGE_KEYS, writeSession } from '@shared/utils/storage';

export interface LoaderUI {
  root: HTMLElement;
  art?: SVGSVGElement | null;
  fill: HTMLElement;
  label: HTMLElement;
  pct: HTMLElement;
}

const DEFAULT_MIN_MS = 1150;
const DEFAULT_SETTLE_MS = 240;
const CLEARING_FADE_MS = 260;

export function travel(href: string, title: string, ui: LoaderUI) {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const effectiveMinMs = reducedMotion ? 180 : DEFAULT_MIN_MS;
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
  const handle = prefetchTargetAssets(href);
  let shown = 0;
  let assetsSettled = !handle;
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
    writeSession(STORAGE_KEYS.arrive, '1');
    location.assign(href);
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
    const canFinish = assetsSettled && timeProgress >= 1;

    const goal = Math.max(0.08, handle?.ratio ?? 0);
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

  // 预取失败或超时也要允许正常导航，目标页自行处理加载和降级。
  void handle?.promise.then(() => {
    assetsSettled = true;
  });
}

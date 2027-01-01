import {
  getRuinLayerProgress,
  getStudyLoaderLabel,
  getStudyLoaderPercent,
} from '@shared/transition/ruin-progress';
import { readSession, STORAGE_KEYS, writeSession } from '@shared/utils/storage';

export function createStudyLoader() {
  const returning = readSession(STORAGE_KEYS.studyReady) === '1';
  const loader = document.getElementById('study-loader');
  const loaderArt = loader?.querySelector<SVGSVGElement>('[data-loader-art]') ?? null;
  const loaderFill = loader?.querySelector<HTMLElement>('[data-loader-fill]') ?? null;
  const loaderPct = loader?.querySelector<HTMLElement>('[data-loader-pct]') ?? null;
  const loaderLabel = loader?.querySelector<HTMLElement>('[data-loader-label]') ?? null;

  // 若刚从门户（基地星系 / 斯隆长城）完成同一套中世纪遗迹 100% 加载进入书房，
  // 此时 html[data-arrive="in"] 已以同色双开幕帘无接缝承接，隐藏站内重复进度条，
  // 待 3D 书房首帧出画后直接拉开双幕，避免连播两遍进度条。
  if (document.documentElement.dataset.arrive === 'in' && loader) {
    loader.hidden = true;
  }

  const releaseArrive = () => {
    const w = window as Window & { __releaseArrive?: () => void };
    w.__releaseArrive?.();
  };

  let loaderTarget = 0.08;
  let loaderShown = 0;
  let loaderDone = false;
  let loaderFinished = false;
  let loaderRafId = 0;
  let loaderTimer0 = 0;
  let loaderTimer1 = 0;
  let loaderTimer2 = 0;
  let loaderLastAt = performance.now();
  let loaderLastPct = -1;
  let loaderLastLabel = loaderLabel?.textContent?.trim() ?? '';
  const loaderLastPhases: [string, string, string, string, string] = ['', '', '', '', ''];

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const paintLoader = (ratio: number) => {
    const clamped = Math.max(0, Math.min(1, ratio));
    if (loaderFill) {
      loaderFill.style.transform = `scaleX(${clamped.toFixed(4)})`;
    }
    if (loaderArt) {
      const phases = reducedMotion ? ([1, 1, 1, 1, 1] as const) : getRuinLayerProgress(clamped);
      for (let i = 0; i < phases.length; i++) {
        const val = phases[i].toFixed(3);
        if (val !== loaderLastPhases[i]) {
          loaderLastPhases[i] = val;
          loaderArt.style.setProperty(`--p${i + 1}`, val);
        }
      }
    }
    const pct = getStudyLoaderPercent(clamped, loaderDone);
    const nextLabel = getStudyLoaderLabel(clamped, loaderDone);
    if (nextLabel !== loaderLastLabel) {
      loaderLastLabel = nextLabel;
      if (loaderLabel) loaderLabel.textContent = nextLabel;
    }
    if (pct !== loaderLastPct) {
      loaderLastPct = pct;
      if (loaderPct) loaderPct.textContent = `${pct}%`;
      loader?.setAttribute('aria-valuenow', String(pct));
    }
  };

  const exitLoader = () => {
    if (loaderFinished) return;
    loaderFinished = true;
    releaseArrive();
    if (!loader) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      loader.hidden = true;
      return;
    }
    if (returning) loader.dataset.returning = 'true';
    // 100% 完整落笔后短暂停留一拍，让「准备完毕」与完整遗迹版画稳住后再双幕拉开
    loaderTimer0 = window.setTimeout(
      () => {
        loader.dataset.state = 'clearing';
        loaderTimer1 = window.setTimeout(
          () => {
            loader.dataset.state = 'done';
            loaderTimer2 = window.setTimeout(
              () => {
                loader.hidden = true;
              },
              returning ? 180 : 460,
            );
          },
          returning ? 90 : 260,
        );
      },
      returning ? 0 : 120,
    );
  };

  const tickLoader = () => {
    loaderRafId = 0;
    if (!loader || loader.hidden || loaderFinished) return;
    const nowMs = performance.now();
    const dt = Math.min((nowMs - loaderLastAt) / 1000, 0.2);
    loaderLastAt = nowMs;

    const ceiling = loaderDone ? 1 : Math.min(loaderTarget, 0.95);
    // A successful revisit can go straight to the curtain reveal after the real frame.
    const speed = loaderDone ? 8 : 5.5;
    if (loaderDone && (returning || reducedMotion)) loaderShown = 1;
    loaderShown += (ceiling - loaderShown) * Math.min(dt * speed, 1);
    if (!loaderDone) {
      loaderShown = Math.min(loaderShown, 0.95);
    }

    if (loaderDone && 1 - loaderShown < 0.004) {
      loaderShown = 1;
      paintLoader(1);
      exitLoader();
      return;
    }

    paintLoader(loaderShown);
    loaderRafId = requestAnimationFrame(tickLoader);
  };

  const setLoaderProgress = (ratio: number) => {
    if (loaderDone) return;
    loaderTarget = Math.max(loaderTarget, Math.min(ratio, 0.95));
    if (!loaderRafId && loader && !loader.hidden) {
      loaderLastAt = performance.now();
      loaderRafId = requestAnimationFrame(tickLoader);
    }
  };

  const finishLoader = () => {
    if (loaderDone) return;
    loaderDone = true;
    // 只有模型首帧已渲染，才能记为成功进入。标记不参与就绪判断。
    writeSession(STORAGE_KEYS.studyReady, '1');
    loaderTarget = 1;
    if (!loader || loader.hidden) {
      releaseArrive();
      return;
    }
    if (!loaderRafId) {
      loaderLastAt = performance.now();
      loaderRafId = requestAnimationFrame(tickLoader);
    }
  };

  const hideLoaderImmediate = () => {
    dispose();
    releaseArrive();
    if (loader) loader.hidden = true;
  };

  if (loader && !loader.hidden) {
    loaderLastAt = performance.now();
    loaderRafId = requestAnimationFrame(tickLoader);
  }

  function dispose() {
    loaderDone = true;
    loaderFinished = true;
    if (loaderRafId) cancelAnimationFrame(loaderRafId);
    window.clearTimeout(loaderTimer0);
    window.clearTimeout(loaderTimer1);
    window.clearTimeout(loaderTimer2);
  }
  return { setLoaderProgress, finishLoader, hideLoaderImmediate, dispose };
}

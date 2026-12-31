import { navigate } from 'astro:transitions/client';
import { prefetchDoorAssets } from '@shared/transition/portal-loader';
import { escapeHtml } from '@shared/utils/html';
import { STORAGE_KEYS, writeLocal } from '@shared/utils/storage';
import { supportsWebGL2 } from '@shared/utils/webgl';
import { createStandaloneStudyRoom } from '../../room/scene';
import type { FocusTarget, HoverPayload, RoomBook, RoomPayload } from '../../room/types';
import { isNightHour } from './lighting';
import {
  getRuinLayerProgress,
  getStudyLoaderLabel,
  getStudyLoaderPercent,
} from './loader-progress';

export function initStudyRoomPage(): () => void {
  const root = document.querySelector<HTMLElement>('[data-room-stage]');
  const canvas = root?.querySelector<HTMLCanvasElement>('[data-room-canvas]');
  const payloadEl = document.querySelector<HTMLScriptElement>('[data-room-payload]');
  if (!root || !canvas || !payloadEl) return () => {};

  let payload: RoomPayload;
  try {
    payload = JSON.parse(payloadEl.textContent || '{}') as RoomPayload;
  } catch {
    return () => {};
  }

  const fallback = root.querySelector<HTMLElement>('[data-room-fallback]');
  const fallbackMsg = root.querySelector<HTMLElement>('[data-room-fallback-msg]');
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
  const scopeTimers = new Set<number>();
  function afterScopeChange(action: () => void, delay: number) {
    const timer = window.setTimeout(() => {
      scopeTimers.delete(timer);
      action();
    }, delay);
    scopeTimers.add(timer);
  }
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
    // 100% 完整落笔后短暂停留一拍，让「准备完毕」与完整遗迹版画稳住后再双幕拉开
    loaderTimer0 = window.setTimeout(() => {
      loader.dataset.state = 'clearing';
      loaderTimer1 = window.setTimeout(() => {
        loader.dataset.state = 'done';
        loaderTimer2 = window.setTimeout(() => {
          loader.hidden = true;
        }, 460);
      }, 260);
    }, 260);
  };

  const tickLoader = () => {
    loaderRafId = 0;
    if (!loader || loader.hidden || loaderFinished) return;
    const nowMs = performance.now();
    const dt = Math.min((nowMs - loaderLastAt) / 1000, 0.2);
    loaderLastAt = nowMs;

    const ceiling = loaderDone ? 1 : Math.min(loaderTarget, 0.95);
    const speed = loaderDone ? 8 : 5.5;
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
    loaderDone = true;
    loaderFinished = true;
    if (loaderRafId) cancelAnimationFrame(loaderRafId);
    window.clearTimeout(loaderTimer0);
    window.clearTimeout(loaderTimer1);
    window.clearTimeout(loaderTimer2);
    releaseArrive();
    if (loader) loader.hidden = true;
  };

  if (loader && !loader.hidden) {
    loaderLastAt = performance.now();
    loaderRafId = requestAnimationFrame(tickLoader);
  }

  if (!supportsWebGL2()) {
    hideLoaderImmediate();
    if (fallback) fallback.hidden = false;
    return () => {};
  }
  const tipEl = root.querySelector<HTMLElement>('[data-room-tip]');
  const tipDot = root.querySelector<HTMLElement>('[data-tip-dot]');
  const tipText = root.querySelector<HTMLElement>('[data-tip-text]');
  const goWrap = root.querySelector<HTMLElement>('[data-room-go]');
  const goBackBtn = root.querySelector<HTMLButtonElement>('[data-room-go-back]');
  const goLink = root.querySelector<HTMLAnchorElement>('[data-room-go-link]');
  const scopeHud = root.querySelector<HTMLElement>('[data-scope-hud]');
  const scopeExitBtn = root.querySelector<HTMLButtonElement>('[data-scope-exit]');
  const scopePortalBtn = root.querySelector<HTMLButtonElement>('[data-scope-portal]');
  const scopeBlackout = root.querySelector<HTMLElement>('[data-scope-blackout]');

  const bookModal = root.querySelector<HTMLElement>('[data-book-modal]');
  const bookSpread = root.querySelector<HTMLElement>('[data-book-spread]');
  const bookCat = root.querySelector<HTMLElement>('[data-book-cat]');
  const bookDate = root.querySelector<HTMLElement>('[data-book-date]');
  const bookTitle = root.querySelector<HTMLElement>('[data-book-title]');
  const bookTags = root.querySelector<HTMLElement>('[data-book-tags]');
  const bookToc = root.querySelector<HTMLElement>('[data-book-toc]');
  const bookCoverWrap = root.querySelector<HTMLElement>('[data-book-cover-wrap]');
  const bookCover = root.querySelector<HTMLImageElement>('[data-book-cover]');
  const bookSummary = root.querySelector<HTMLElement>('[data-book-summary]');
  const bookExcerpt = root.querySelector<HTMLElement>('[data-book-excerpt]');
  const bookHref = root.querySelector<HTMLAnchorElement>('[data-book-href]');

  const focusBtns = [...root.querySelectorAll<HTMLButtonElement>('[data-room-focus]')];
  const clockBtn = root.querySelector<HTMLButtonElement>('[data-room-clock]');
  const palToggle = root.querySelector<HTMLButtonElement>('[data-room-palette-toggle]');
  const palMenu = root.querySelector<HTMLElement>('[data-room-palette-menu]');
  const palItems = [...root.querySelectorAll<HTMLButtonElement>('[data-room-palette-set]')];

  const hideTip = () => {
    if (tipEl) tipEl.hidden = true;
  };

  const showTip = (info: HoverPayload | null, clientX: number, clientY: number) => {
    if (!tipEl || !tipText) return;
    if (!info) {
      tipEl.hidden = true;
      return;
    }
    tipText.textContent = info.label;
    if (tipDot) {
      if (info.color) {
        tipDot.style.setProperty('--tip-color', info.color);
      } else {
        tipDot.style.removeProperty('--tip-color');
      }
    }
    tipEl.hidden = false;
    const pad = 12;
    const rect = tipEl.getBoundingClientRect();
    const x = Math.min(window.innerWidth - rect.width - pad, Math.max(pad, clientX + 14));
    const y = Math.min(
      window.innerHeight - rect.height - pad,
      Math.max(pad, clientY - rect.height - 10),
    );
    tipEl.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
  };

  const populateBookModal = (book: RoomBook) => {
    if (!bookSpread) return;
    bookSpread.style.setProperty('--book-color', book.coverColor);
    if (bookCat) bookCat.textContent = book.categoryLabel;
    if (bookDate) bookDate.textContent = book.date;
    if (bookTitle) bookTitle.textContent = book.title;
    if (bookTags) {
      bookTags.innerHTML = book.tags
        .map((t) => `<span class="book-tag"># ${escapeHtml(t)}</span>`)
        .join('');
    }
    if (bookToc) {
      const items = book.headings.length > 0 ? book.headings : [book.summary || '正文阅读'];
      bookToc.innerHTML = items
        .map(
          (h, i) =>
            `<li class="book-toc__item"><span class="book-toc__idx">${String(i + 1).padStart(2, '0')}</span><span>${escapeHtml(h)}</span></li>`,
        )
        .join('');
    }
    if (bookCoverWrap && bookCover) {
      if (book.cover) {
        bookCover.src = book.cover;
        bookCover.alt = book.title;
        bookCoverWrap.hidden = false;
      } else {
        bookCover.removeAttribute('src');
        bookCoverWrap.hidden = true;
      }
    }
    if (bookSummary) bookSummary.textContent = book.summary;
    if (bookExcerpt) bookExcerpt.textContent = book.excerpt;
    if (bookHref) bookHref.href = book.href;
  };

  const openBookModalUI = () => {
    if (!bookModal || !bookSpread) return;
    hideTip();
    bookModal.hidden = false;
    bookSpread.dataset.state = 'closed';
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!bookModal.hidden) bookSpread.dataset.state = 'open';
      });
    });
  };

  const closeBookModalUI = () => {
    if (!bookModal || !bookSpread || bookModal.hidden) return;
    bookSpread.dataset.state = 'closed';
    bookModal.hidden = true;
  };

  const now = new Date();
  const initialHour = now.getHours() + now.getMinutes() / 60;
  let currentHour = initialHour;
  let divingToPortal = false;

  const syncScopeGate = () => {
    const night = isNightHour(currentHour);
    if (scopePortalBtn) {
      scopePortalBtn.disabled = !night || divingToPortal;
      scopePortalBtn.textContent = night ? '前往斯隆长城 →' : '等到晚上，即可前往斯隆长城';
    }
  };

  const room = createStandaloneStudyRoom({
    container: root,
    canvas,
    payload,
    initialHour,
    onProgress: setLoaderProgress,
    onFirstFrame: finishLoader,
    onError: () => {
      hideLoaderImmediate();
      if (fallbackMsg) fallbackMsg.textContent = '3D 书房资源加载失败，请检查网络后刷新重试';
      if (fallback) fallback.hidden = false;
    },
    onHover: showTip,
    onFocusChange: (target, meta) => {
      for (const btn of focusBtns) {
        btn.setAttribute('aria-pressed', btn.dataset.roomFocus === target ? 'true' : 'false');
      }
      if (goWrap && goLink) {
        if (target !== 'overview' && meta?.href) {
          goLink.href = meta.href;
          goLink.textContent = `进入${meta.label} →`;
          goWrap.hidden = false;
        } else {
          goWrap.hidden = true;
        }
      }
    },
    onBookOpening: populateBookModal,
    onBookOpened: openBookModalUI,
    onBookClosed: closeBookModalUI,
    onEnterScope: () => {
      hideTip();
      if (goWrap) goWrap.hidden = true;
      if (scopeHud) {
        scopeHud.hidden = false;
        scopeHud.classList.remove('is-open');
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            if (!scopeHud.hidden) scopeHud.classList.add('is-open');
          });
        });
      }
      syncScopeGate();
      if (isNightHour(currentHour)) {
        prefetchDoorAssets();
      }
    },
    onExitScope: () => {
      if (scopeHud) {
        scopeHud.classList.remove('is-open');
        afterScopeChange(() => {
          if (!scopeHud.classList.contains('is-open')) scopeHud.hidden = true;
        }, 240);
      }
    },
    onOpenTimeDial: () => {
      const rect = clockBtn?.getBoundingClientRect();
      window.dispatchEvent(new CustomEvent('nn:time-dial-open', { detail: { rect } }));
    },
    onNavigate: (href) => {
      void navigate(href);
    },
  });

  // 书本弹窗关闭按钮与 Esc
  const closeTriggers = [...root.querySelectorAll<HTMLElement>('[data-book-close]')];
  const onBookCloseClick = () => {
    closeBookModalUI();
    room.closeBook();
  };
  for (const el of closeTriggers) {
    el.addEventListener('click', onBookCloseClick);
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && bookModal && !bookModal.hidden) {
      e.preventDefault();
      onBookCloseClick();
    }
  };
  window.addEventListener('keydown', onKeyDown);

  // 底栏导航与返回全景
  const onFocusBtnClick = (e: Event) => {
    if (divingToPortal) return;
    const btn = e.currentTarget as HTMLButtonElement;
    const target = btn.dataset.roomFocus as FocusTarget | undefined;
    if (!target) return;
    if (bookModal && !bookModal.hidden) {
      closeBookModalUI();
    }
    room.focus(target);
  };
  for (const btn of focusBtns) {
    btn.addEventListener('click', onFocusBtnClick);
  }

  const onGoBackClick = () => {
    if (divingToPortal) return;
    room.focus('overview');
  };
  goBackBtn?.addEventListener('click', onGoBackClick);

  const onScopeExitClick = () => {
    if (divingToPortal) return;
    if (scopeHud) {
      scopeHud.classList.remove('is-open');
      afterScopeChange(() => {
        if (!scopeHud.classList.contains('is-open')) scopeHud.hidden = true;
      }, 220);
    }
    afterScopeChange(() => {
      if (!divingToPortal) room.exitScope();
    }, 180);
  };
  scopeExitBtn?.addEventListener('click', onScopeExitClick);

  const onScopePortalClick = () => {
    if (divingToPortal || !isNightHour(currentHour)) return;
    divingToPortal = true;
    if (scopePortalBtn) scopePortalBtn.disabled = true;
    if (scopeExitBtn) scopeExitBtn.disabled = true;
    prefetchDoorAssets();
    afterScopeChange(() => {
      scopeBlackout?.classList.add('is-active');
    }, 260);
    room.diveIntoScope(() => {
      void navigate('/door/');
    });
  };
  scopePortalBtn?.addEventListener('click', onScopePortalClick);

  const onClockClick = () => {
    if (divingToPortal) return;
    const rect = clockBtn?.getBoundingClientRect();
    window.dispatchEvent(new CustomEvent('nn:time-dial-open', { detail: { rect } }));
  };
  clockBtn?.addEventListener('click', onClockClick);

  // 调色板菜单
  const syncPaletteMenu = () => {
    const cur = document.documentElement.dataset.palette || 'ink';
    for (const btn of palItems) {
      btn.setAttribute('aria-checked', btn.dataset.roomPaletteSet === cur ? 'true' : 'false');
    }
  };
  syncPaletteMenu();

  const onPalToggle = (e: Event) => {
    e.stopPropagation();
    if (!palMenu || !palToggle) return;
    const nextHidden = !palMenu.hidden;
    palMenu.hidden = nextHidden;
    palToggle.setAttribute('aria-expanded', nextHidden ? 'false' : 'true');
  };
  palToggle?.addEventListener('click', onPalToggle);

  const onPalItemClick = (e: Event) => {
    const btn = e.currentTarget as HTMLButtonElement;
    const key = btn.dataset.roomPaletteSet;
    if (!key) return;
    document.documentElement.dataset.palette = key;
    writeLocal(STORAGE_KEYS.palette, key);
    syncPaletteMenu();
    if (palMenu) palMenu.hidden = true;
    palToggle?.setAttribute('aria-expanded', 'false');
  };
  for (const btn of palItems) {
    btn.addEventListener('click', onPalItemClick);
  }

  const onDocClick = (e: Event) => {
    if (!palMenu || palMenu.hidden) return;
    if (!root.querySelector('.room-dock__palette')?.contains(e.target as Node)) {
      palMenu.hidden = true;
      palToggle?.setAttribute('aria-expanded', 'false');
    }
  };
  document.addEventListener('click', onDocClick);

  const onHourChange = (e: Event) => {
    const detail = (e as CustomEvent<{ hour?: number }>).detail;
    if (typeof detail?.hour === 'number') {
      currentHour = detail.hour;
      room.setHour(detail.hour);
      if (scopeHud && !scopeHud.hidden) {
        syncScopeGate();
      }
    }
  };
  window.addEventListener('nn:hour-change', onHourChange);

  // 同步外部（如顶栏主题切换）带来的 palette 变化
  const palObserver = new MutationObserver(syncPaletteMenu);
  palObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-palette'],
  });

  return () => {
    if (loaderRafId) cancelAnimationFrame(loaderRafId);
    window.clearTimeout(loaderTimer0);
    window.clearTimeout(loaderTimer1);
    window.clearTimeout(loaderTimer2);
    for (const timer of scopeTimers) window.clearTimeout(timer);
    palObserver.disconnect();
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('nn:hour-change', onHourChange);
    document.removeEventListener('click', onDocClick);
    goBackBtn?.removeEventListener('click', onGoBackClick);
    scopeExitBtn?.removeEventListener('click', onScopeExitClick);
    scopePortalBtn?.removeEventListener('click', onScopePortalClick);
    clockBtn?.removeEventListener('click', onClockClick);
    palToggle?.removeEventListener('click', onPalToggle);
    for (const el of closeTriggers) el.removeEventListener('click', onBookCloseClick);
    for (const btn of focusBtns) btn.removeEventListener('click', onFocusBtnClick);
    for (const btn of palItems) btn.removeEventListener('click', onPalItemClick);
    room.dispose();
  };
}

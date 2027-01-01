import { navigate } from 'astro:transitions/client';
import { prefetchTargetAssets } from '@shared/transition/prefetch';
import { escapeHtml } from '@shared/utils/html';
import { STORAGE_KEYS, writeLocal } from '@shared/utils/storage';
import { supportsWebGL2 } from '@shared/utils/webgl';
import { isNightHour } from './lighting';
import { createStandaloneStudyRoom } from './scene';
import { createStudyLoader } from './study-loader';
import type { FocusTarget, HoverPayload, RoomBook, RoomPayload } from './types';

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
  const {
    setLoaderProgress,
    finishLoader,
    hideLoaderImmediate,
    dispose: disposeLoader,
  } = createStudyLoader();
  const scopeTimers = new Set<number>();
  function afterScopeChange(action: () => void, delay: number) {
    const timer = window.setTimeout(() => {
      scopeTimers.delete(timer);
      action();
    }, delay);
    scopeTimers.add(timer);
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
  let cancelWarmup: (() => void) | undefined;
  let idleWarmup: number | undefined;
  const cancelIdleWarmup = () => {
    if (idleWarmup !== undefined) window.cancelIdleCallback(idleWarmup);
    idleWarmup = undefined;
  };
  const warmDoor = () => {
    cancelIdleWarmup();
    cancelWarmup = prefetchTargetAssets('/door/')?.cancel;
  };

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
        if ('requestIdleCallback' in window) {
          idleWarmup = window.requestIdleCallback(warmDoor, { timeout: 500 });
        } else warmDoor();
      }
    },
    onExitScope: () => {
      cancelIdleWarmup();
      if (!divingToPortal) cancelWarmup?.();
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

  const onPageShow = (event: PageTransitionEvent) => {
    if (!event.persisted || !divingToPortal) return;
    divingToPortal = false;
    scopeBlackout?.classList.remove('is-active');
    if (scopeExitBtn) scopeExitBtn.disabled = false;
    syncScopeGate();
    room.exitScope();
  };
  window.addEventListener('pageshow', onPageShow);

  const onScopePortalClick = () => {
    if (divingToPortal || !isNightHour(currentHour)) return;
    divingToPortal = true;
    if (scopePortalBtn) scopePortalBtn.disabled = true;
    if (scopeExitBtn) scopeExitBtn.disabled = true;
    warmDoor();
    afterScopeChange(() => {
      scopeBlackout?.classList.add('is-active');
    }, 260);
    room.diveIntoScope(() => {
      // 门户是独立 HTML，ClientRouter 探测后也必须整页导航。
      location.assign('/door/');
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
    window.removeEventListener('pageshow', onPageShow);
    disposeLoader();
    cancelIdleWarmup();
    if (!divingToPortal) cancelWarmup?.();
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

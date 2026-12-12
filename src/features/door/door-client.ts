import { AZIMUTH_LABELS, DOOR_STAR_NODES } from '@shared/cosmos/starmap';
import { travel } from '@/door/loader';
import { type DoorController, mountDoor, supportsWebGL2 } from '@/door/scene';
import type { FocusTarget, HotspotMeta, HoverPayload, RoomBook, RoomPayload } from '@/room/types';

type Boot = { reach: (value: number, nextCap?: number) => void; done: () => void };
const boot = (window as unknown as { __boot?: Boot }).__boot;
boot?.reach(0.45, 0.66);

const pick = <T extends Element>(selector: string) => document.querySelector<T>(selector)!;
const loaderUI = {
  root: pick<HTMLElement>('[data-warp]'),
  fill: pick<HTMLElement>('[data-warp-fill]'),
  label: pick<HTMLElement>('[data-warp-label]'),
  pct: pick<HTMLElement>('[data-warp-pct]'),
  stage: pick<HTMLElement>('[data-warp-stage]'),
  telemetry: pick<HTMLElement>('[data-warp-telemetry]'),
  status: pick<HTMLElement>('[data-warp-status]'),
};
const tag = (id: string) => ({
  line: pick<SVGPolylineElement>(`[data-tag-line="${id}"]`),
  dot: pick<SVGCircleElement>(`[data-tag-dot="${id}"]`),
  label: pick<HTMLElement>(`[data-tag-label="${id}"]`),
});
const starTag = (id: string) => ({
  line: pick<SVGPolylineElement>(`[data-star-line="${id}"]`),
  dot: pick<SVGCircleElement>(`[data-star-dot="${id}"]`),
  label: pick<HTMLElement>(`[data-star-label="${id}"]`),
});
const probes = ['project', 'tool', 'explore', 'daily', 'xiaomeng'].map((key) => ({
  key,
  label: pick<HTMLElement>(`[data-terminal="${key}"] .terminal__title`).textContent ?? key,
  href: `/${key}/`,
  tag: tag(key),
  terminal: pick<HTMLElement>(`[data-terminal="${key}"]`),
}));

const roomStage = pick<HTMLElement>('[data-room-stage]');
const roomDock = roomStage.querySelector<HTMLElement>('.room-dock');
const scopeHud = roomStage.querySelector<HTMLElement>('[data-scope-hud]');
const vignetteEl = document.querySelector<HTMLElement>('[data-vignette]');
const startInStudy = location.hash === '#study';
if (vignetteEl) vignetteEl.dataset.study = startInStudy ? '1' : '0';
let doorReady = false;
let roomReady = !startInStudy;

let doorController: DoorController | null = null;
let focusedTarget: FocusTarget = 'overview';

const checkBootReady = () => {
  if (doorReady && roomReady) {
    boot?.done();
  }
};

const escapeHtml = (text: string): string =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const tipEl = roomStage.querySelector<HTMLElement>('[data-room-tip]');
const tipText = roomStage.querySelector<HTMLElement>('[data-tip-text]');
const goWrap = roomStage.querySelector<HTMLElement>('[data-room-go]');
const goBackBtn = roomStage.querySelector<HTMLButtonElement>('[data-room-go-back]');
const goLink = roomStage.querySelector<HTMLAnchorElement>('[data-room-go-link]');

const bookModal = roomStage.querySelector<HTMLElement>('[data-book-modal]');
const bookSpread = roomStage.querySelector<HTMLElement>('[data-book-spread]');
const bookCat = roomStage.querySelector<HTMLElement>('[data-book-cat]');
const bookDate = roomStage.querySelector<HTMLElement>('[data-book-date]');
const bookTitle = roomStage.querySelector<HTMLElement>('[data-book-title]');
const bookTags = roomStage.querySelector<HTMLElement>('[data-book-tags]');
const bookToc = roomStage.querySelector<HTMLElement>('[data-book-toc]');
const bookCoverWrap = roomStage.querySelector<HTMLElement>('[data-book-cover-wrap]');
const bookCover = roomStage.querySelector<HTMLImageElement>('[data-book-cover]');
const bookSummary = roomStage.querySelector<HTMLElement>('[data-book-summary]');
const bookExcerpt = roomStage.querySelector<HTMLElement>('[data-book-excerpt]');
const bookHref = roomStage.querySelector<HTMLAnchorElement>('[data-book-href]');
const bookCloseEls = [...roomStage.querySelectorAll<HTMLElement>('[data-book-close]')];
const dockBtns = [...roomStage.querySelectorAll<HTMLButtonElement>('[data-room-focus]')];

// 公告红点 24h 内亮起
const noticeDot = roomStage.querySelector<HTMLElement>('[data-new-since]');
if (noticeDot?.dataset.newSince) {
  const ts = Date.parse(noticeDot.dataset.newSince);
  noticeDot.hidden = !(ts > 0 && Date.now() - ts < 24 * 60 * 60 * 1000);
}

const updateDockActive = (targetId: FocusTarget) => {
  focusedTarget = targetId;
  dockBtns.forEach((btn) => {
    btn.setAttribute('aria-pressed', btn.dataset.roomFocus === targetId ? 'true' : 'false');
  });
};

const showGoPill = (meta: HotspotMeta | null) => {
  if (!goWrap || !goLink) return;
  if (!meta) {
    goWrap.hidden = true;
    delete goLink.dataset.label;
    return;
  }
  goLink.href = meta.id === 'scope-door' ? '#scope' : meta.href;
  goLink.textContent = meta.id === 'scope-door' ? '望远镜观测黑洞 →' : `进入${meta.label} →`;
  goLink.dataset.label = meta.label;
  goWrap.hidden = false;
};

const syncHover = (info: HoverPayload | null, clientX: number, clientY: number) => {
  if (!tipEl || !tipText) return;
  if (!info) {
    tipEl.hidden = true;
    return;
  }
  tipText.textContent = info.label;
  if (info.color) {
    tipEl.style.setProperty('--tip-color', info.color);
  } else {
    tipEl.style.removeProperty('--tip-color');
  }
  const x = Math.min(window.innerWidth - 240, Math.max(12, clientX + 14));
  const y = Math.min(window.innerHeight - 60, Math.max(12, clientY - 36));
  tipEl.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  tipEl.hidden = false;
};

let closeBookTimer = 0;
const populateBookModal = (book: RoomBook) => {
  if (
    !bookSpread ||
    !bookCat ||
    !bookDate ||
    !bookTitle ||
    !bookTags ||
    !bookToc ||
    !bookCoverWrap ||
    !bookCover ||
    !bookSummary ||
    !bookExcerpt ||
    !bookHref
  ) {
    return;
  }
  bookSpread.style.setProperty('--book-color', book.coverColor);
  bookCat.textContent = book.categoryLabel;
  bookDate.textContent = book.date;
  bookTitle.textContent = book.title;
  bookTags.innerHTML = book.tags
    .map((t) => `<span class="book-tag"># ${escapeHtml(t)}</span>`)
    .join('');

  if (book.headings.length > 0) {
    bookToc.innerHTML = book.headings
      .map(
        (h, idx) => `<li class="book-toc__item">
                <span class="book-toc__idx">${String(idx + 1).padStart(2, '0')}</span>
                <span>${escapeHtml(h)}</span>
              </li>`,
      )
      .join('');
  } else {
    bookToc.innerHTML = `<li class="book-toc__item">
            <span class="book-toc__idx">01</span>
            <span>正文手记 · 全文一章</span>
          </li>`;
  }

  if (book.cover) {
    bookCover.src = book.cover;
    bookCover.alt = book.title;
    bookCoverWrap.hidden = false;
  } else {
    bookCoverWrap.hidden = true;
  }

  bookSummary.textContent = book.summary || book.title;
  bookExcerpt.textContent = book.excerpt || '点击「查看完整内容」阅读全篇正文与配图。';
  bookHref.href = book.href;
};

const openBookModal = (book: RoomBook) => {
  if (!bookModal || !bookSpread) return;
  if (closeBookTimer) window.clearTimeout(closeBookTimer);
  populateBookModal(book);
  bookModal.hidden = false;
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      bookSpread.dataset.state = 'open';
    });
  });
};

const closeBookModalUI = () => {
  if (!bookModal || !bookSpread || bookModal.hidden) return;
  delete bookSpread.dataset.state;
  if (closeBookTimer) window.clearTimeout(closeBookTimer);
  closeBookTimer = window.setTimeout(() => {
    bookModal.hidden = true;
  }, 260);
};

// 底栏 4 套调色板开关
const palToggle = roomStage.querySelector<HTMLButtonElement>('[data-room-palette-toggle]');
const palMenu = roomStage.querySelector<HTMLElement>('[data-room-palette-menu]');
const palItems = [...roomStage.querySelectorAll<HTMLButtonElement>('[data-room-palette-set]')];

const syncPaletteMenu = () => {
  const cur = document.documentElement.dataset.palette || 'ink';
  palItems.forEach((btn) => {
    btn.setAttribute('aria-checked', btn.dataset.roomPaletteSet === cur ? 'true' : 'false');
  });
};
syncPaletteMenu();

palToggle?.addEventListener('click', (e) => {
  e.stopPropagation();
  if (!palMenu) return;
  const next = !palMenu.hidden;
  palMenu.hidden = next;
  palToggle.setAttribute('aria-expanded', next ? 'false' : 'true');
});

palItems.forEach((btn) => {
  btn.addEventListener('click', () => {
    const key = btn.dataset.roomPaletteSet || 'ink';
    document.documentElement.dataset.palette = key;
    try {
      localStorage.setItem('nn-palette', key);
    } catch {
      /* ignore */
    }
    syncPaletteMenu();
    if (palMenu) palMenu.hidden = true;
    palToggle?.setAttribute('aria-expanded', 'false');
  });
});

document.addEventListener('click', (e) => {
  if (!palMenu || palMenu.hidden) return;
  if (!roomStage.querySelector('.room-dock__palette')?.contains(e.target as Node)) {
    palMenu.hidden = true;
    palToggle?.setAttribute('aria-expanded', 'false');
  }
});

roomStage.querySelector<HTMLButtonElement>('[data-room-to-deck]')?.addEventListener('click', () => {
  closeBookModalUI();
  doorController?.approachStudyBlackHole();
});

roomStage
  .querySelector<HTMLButtonElement>('[data-room-to-starmap]')
  ?.addEventListener('click', () => {
    closeBookModalUI();
    doorController?.openStarMapFromStudy();
  });

roomStage.querySelector<HTMLButtonElement>('[data-scope-exit]')?.addEventListener('click', () => {
  doorController?.exitStudyScope();
});

roomStage
  .querySelector<HTMLButtonElement>('[data-scope-approach]')
  ?.addEventListener('click', () => {
    doorController?.approachStudyBlackHole();
  });

const isPlainClick = (e: MouseEvent) =>
  e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

let warpingOut = false;
const navigateWithWarp = (href: string, title: string) => {
  if (warpingOut) return;
  warpingOut = true;
  closeBookModalUI();
  if (doorController) {
    doorController.travelTo(href, title);
  } else {
    travel(href, title, loaderUI);
  }
};

roomStage
  .querySelector<HTMLAnchorElement>('[data-room-to-home]')
  ?.addEventListener('click', (e) => {
    if (!isPlainClick(e)) return;
    e.preventDefault();
    navigateWithWarp('/', '正在穿越视界 · 前往基地');
  });

goBackBtn?.addEventListener('click', () => {
  closeBookModalUI();
  doorController?.focusRoom('overview');
});

goLink?.addEventListener('click', (e) => {
  if (focusedTarget === 'scope-door') {
    e.preventDefault();
    doorController?.enterStudyScope();
    return;
  }
  if (!isPlainClick(e)) return;
  e.preventDefault();
  const href = goLink.getAttribute('href') || '/';
  const label = goLink.dataset.label || '目标页';
  navigateWithWarp(
    href,
    href === '/' ? '正在穿越视界 · 前往基地' : `正在穿越视界 · 前往「${label}」`,
  );
});

bookHref?.addEventListener('click', (e) => {
  if (!isPlainClick(e)) return;
  e.preventDefault();
  const href = bookHref.getAttribute('href') || '/';
  const rawTitle = (bookTitle?.textContent || '').trim();
  const shortTitle = rawTitle.length > 16 ? `${rawTitle.slice(0, 16)}…` : rawTitle;
  const label = shortTitle ? `正在穿越视界 · 前往「${shortTitle}」` : '正在穿越视界 · 打开手记';
  navigateWithWarp(href, label);
});

dockBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    const f = btn.dataset.roomFocus as FocusTarget | undefined;
    if (!f) return;
    closeBookModalUI();
    doorController?.focusRoom(f);
  });
});

bookCloseEls.forEach((el) => {
  el.addEventListener('click', () => {
    closeBookModalUI();
    doorController?.closeRoomBook();
  });
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && bookModal && !bookModal.hidden) {
    closeBookModalUI();
    doorController?.closeRoomBook();
  }
});

const payloadScript = roomStage.querySelector<HTMLScriptElement>('#room-payload');
const roomPayload = payloadScript?.textContent
  ? (JSON.parse(payloadScript.textContent) as RoomPayload)
  : null;

if (supportsWebGL2()) {
  if (startInStudy) {
    roomStage.hidden = false;
    if (roomDock) roomDock.hidden = false;
  }

  doorController = mountDoor({
    canvas: pick<HTMLCanvasElement>('[data-stage]'),
    target: '/',
    veil: pick<HTMLElement>('[data-veil]'),
    copy: pick<HTMLElement>('[data-copy]'),
    hole: tag('hole'),
    base: tag('base'),
    probes,
    initialMode: startInStudy ? 'study' : 'deck',
    room: roomPayload
      ? {
          payload: roomPayload,
          container: roomStage,
          onFocusChange: (f, meta) => {
            updateDockActive(f);
            showGoPill(meta);
          },
          onHover: syncHover,
          onBookOpening: () => {
            showGoPill(null);
          },
          onBookOpened: (book) => {
            openBookModal(book);
          },
          onBookClosed: () => {
            closeBookModalUI();
          },
          onRoomReady: () => {
            roomReady = true;
            checkBootReady();
          },
          onScopePhase: (phase) => {
            if (!scopeHud) return;
            if (phase === 'eyepiece') {
              scopeHud.hidden = false;
              scopeHud.dataset.phase = 'eyepiece';
            } else {
              scopeHud.dataset.phase = phase;
              scopeHud.hidden = true;
            }
          },
          onModeChange: (mode) => {
            const showStage = mode === 'flyingStudy' || mode === 'study' || mode === 'studyScope';
            roomStage.hidden = !showStage;
            if (vignetteEl) vignetteEl.dataset.study = mode === 'study' ? '1' : '0';
            if (scopeHud && mode !== 'studyScope') {
              scopeHud.dataset.phase = 'hidden';
              scopeHud.hidden = true;
            }
            if (roomDock) roomDock.hidden = mode !== 'study';
            if (mode !== 'study') {
              closeBookModalUI();
              showGoPill(null);
              syncHover(null, 0, 0);
              if (palMenu) palMenu.hidden = true;
              palToggle?.setAttribute('aria-expanded', 'false');
            }
          },
        }
      : undefined,
    starmap: {
      miniBtn: pick<HTMLButtonElement>('[data-starmap-mini]'),
      miniCanvas: pick<HTMLCanvasElement>('[data-starmap-preview]'),
      layer: pick<HTMLElement>('[data-starmap-layer]'),
      nodeTags: DOOR_STAR_NODES.map((n) => ({ id: n.id, tag: starTag(n.id) })),
      azimuthLabels: AZIMUTH_LABELS.map((_, i) => pick<HTMLElement>(`[data-azimuth-label="${i}"]`)),
      scaleRoot: pick<HTMLElement>('[data-starmap-scale]'),
      scaleTrack: pick<HTMLElement>('[data-starmap-track]'),
      scaleThumb: pick<HTMLElement>('[data-starmap-thumb]'),
      barCode: pick<HTMLElement>('[data-star-bar-code]'),
      barTitle: pick<HTMLElement>('[data-star-bar-title]'),
      barMeta: pick<HTMLElement>('[data-star-bar-meta]'),
    },
    loader: loaderUI,
    hud: {
      distance: pick<HTMLElement>('[data-distance]'),
      heading: pick<HTMLElement>('[data-heading]'),
      view: pick<HTMLElement>('[data-view]'),
      headingTape: pick<HTMLElement>('[data-heading-tape]'),
      pitchTape: pick<HTMLElement>('[data-pitch-tape]'),
      guide: pick<HTMLElement>('[data-guide]'),
    },
    onProgress: (floor, cap) => boot?.reach(floor, cap),
    onReady: () => {
      doorReady = true;
      checkBootReady();
    },
  });

  window.addEventListener('hashchange', () => {
    if (location.hash === '#study') {
      doorController?.enterStudyDirect();
    }
  });
} else {
  document.documentElement.classList.add('flat');
  boot?.done();
}

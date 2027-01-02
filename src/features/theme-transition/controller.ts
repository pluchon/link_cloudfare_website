import { readLocal, STORAGE_KEYS, writeLocal } from '@shared/utils/storage';

declare global {
  interface Window {
    nnMarkNew?: (root?: ParentNode) => void;
    __nnBaseBound?: boolean;
  }
}

const NEW_WINDOW_MS = 24 * 60 * 60 * 1000;

function setTheme(next: 'light' | 'dark'): void {
  document.documentElement.dataset.theme = next;
  writeLocal(STORAGE_KEYS.theme, next);
  writeLocal(STORAGE_KEYS.sunset, '0');
}

function markPalette(): void {
  const now = document.documentElement.dataset.palette || 'ink';
  document.querySelectorAll<HTMLElement>('[data-palette-set]').forEach((btn) => {
    btn.setAttribute('aria-checked', btn.dataset.paletteSet === now ? 'true' : 'false');
  });
}

function setPalette(next: string): void {
  document.documentElement.dataset.palette = next;
  writeLocal(STORAGE_KEYS.palette, next);
  markPalette();
}

function restoreTheme(): void {
  const root = document.documentElement;
  root.classList.add('js');
  const stored = readLocal(STORAGE_KEYS.theme);
  const palette = readLocal(STORAGE_KEYS.palette);
  const dark =
    stored === 'dark' || (!stored && window.matchMedia('(prefers-color-scheme: dark)').matches);
  root.dataset.theme = dark ? 'dark' : 'light';
  root.dataset.palette = palette || 'ink';
  markPalette();
}

function closePalette(): void {
  const menu = document.getElementById('palette-menu');
  const btn = document.getElementById('palette-toggle');
  if (menu) menu.hidden = true;
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

function reveal(): void {
  const targets = document.querySelectorAll<HTMLElement>('[data-reveal]:not(.is-in)');
  if (!targets.length) return;

  const showAll = () => {
    for (const el of targets) el.classList.add('is-in');
  };

  if (!('IntersectionObserver' in window)) {
    showAll();
    return;
  }

  try {
    const vh = window.innerHeight || document.documentElement.clientHeight;
    const pending: HTMLElement[] = [];
    targets.forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.top < vh * 0.94 && rect.bottom > 0) {
        el.classList.add('is-in');
      } else {
        pending.push(el);
      }
    });
    if (!pending.length) return;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((item) => {
          if (!item.isIntersecting) return;
          item.target.classList.add('is-in');
          observer.unobserve(item.target);
        });
      },
      { rootMargin: '0px 0px -6% 0px', threshold: 0 },
    );
    for (const el of pending) observer.observe(el);
  } catch {
    showAll();
  }
}

export function markNew(root: ParentNode = document): void {
  const now = Date.now();
  root.querySelectorAll<HTMLElement>('[data-new-since]').forEach((badge) => {
    const raw = badge.getAttribute('data-new-since');
    const at = raw ? Date.parse(raw) : Number.NaN;
    badge.hidden = !(now - at < NEW_WINDOW_MS);
  });
}

export function initBaseController(): void {
  if (window.__nnBaseBound) return;
  window.__nnBaseBound = true;
  window.nnMarkNew = markNew;

  document.addEventListener('astro:after-swap', restoreTheme);
  document.addEventListener('astro:page-load', () => {
    markPalette();
    reveal();
    markNew();
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      reveal();
      markNew();
    });
  } else {
    reveal();
    markNew();
  }

  document.addEventListener('click', (event) => {
    const el = event.target instanceof Element ? event.target : null;
    const paletteTarget = el?.closest<HTMLElement>('#palette-toggle, [data-palette-set]');

    if (paletteTarget?.id === 'palette-toggle') {
      const menu = document.getElementById('palette-menu');
      if (!menu) return;
      const open = menu.hidden;
      menu.hidden = !open;
      paletteTarget.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) markPalette();
      return;
    }

    if (paletteTarget?.dataset.paletteSet) {
      setPalette(paletteTarget.dataset.paletteSet);
      closePalette();
      return;
    }

    closePalette();

    const themeBtn = el?.closest<HTMLElement>('#theme-toggle');
    if (!themeBtn) return;

    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    themeBtn.dataset.spin = '1';
    window.setTimeout(() => {
      themeBtn.dataset.spin = '';
    }, 780);

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setTheme(next);
      return;
    }

    void import('./scene-curtain')
      .then(({ isThemeSwitching, playThemeCurtain }) => {
        if (isThemeSwitching()) return;
        playThemeCurtain(next, themeBtn, () => setTheme(next));
      })
      .catch(() => {
        setTheme(next);
      });
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closePalette();
  });
}

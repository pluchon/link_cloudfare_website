import type { BlendedClimate } from '../earth-v2/climate-profiles';
import type { TokenKind } from '../gameplay/prop-types';
export const EFFECT_ICONS = {
  chili:
    '<path d="M14.5 6.5c5 2.4 5.5 9-1.5 12.5-3 1.5-7 1-9-1 6 0 8.5-4 8.5-9 0-1.6.8-2.5 2-2.5zM14.5 6.5c0-2 1.5-3.2 3.5-3.2"/>',
  rocket:
    '<path d="M14.5 4.5c3-1.6 5-1.5 5-1.5s.1 2-1.5 5l-6.5 6.5-3.5-3.5zM9.5 10.5 6 10l-2.5 2.5 3.5 1M13.5 14.5l.5 3.5-2.5 2.5-1-3.5M8 16c-1.6.4-3 1.6-3.5 3.5 1.9-.5 3.1-1.9 3.5-3.5z"/>',
  magnet: '<path d="M6 4v8a6 6 0 0 0 12 0V4h-4v8a2 2 0 0 1-4 0V4zM6 8h4M14 8h4"/>',
  surge: '<path d="M5 6l6 6-6 6M12 6l6 6-6 6"/>',
  bolt: '<path d="M13 3L5.5 13h5.5l-1 8 7.5-10H12z"/>',
  turnRight: '<path d="M7 20v-7a4 4 0 0 1 4-4h8M15 5l4 4-4 4"/>',
} as const;

export const TOKEN_ICONS: Readonly<Record<TokenKind, string>> = {
  shell: '<path d="M12 20 4.5 10.5a8 8 0 0 1 15 0zM12 20V6.6M12 20 8 7.6M12 20l4-12.4"/>',
  sunflower:
    '<circle cx="12" cy="12" r="4"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>',
  blossom:
    '<circle cx="12" cy="12" r="2.2"/><path d="M12 4a3 3 0 0 1 3 4.5A3 3 0 0 1 18.5 13 3 3 0 0 1 15 18.5 3 3 0 0 1 9 18.5 3 3 0 0 1 5.5 13 3 3 0 0 1 9 8.5 3 3 0 0 1 12 4z"/>',
  pinecone:
    '<path d="M12 3c3.6 2 5.6 5.6 5.6 9.6a5.6 5.6 0 0 1-11.2 0C6.4 8.6 8.4 5 12 3zM7 11.5l5 3 5-3"/>',
  maple:
    '<path d="M12 21v-5.5M12 15.5l-7.5-2 2.3-2.2L3.5 7l4.3.6L7.6 4 12 7l4.4-3-.2 3.6 4.3-.6-3.3 4.3 2.3 2.2z"/>',
  turquoise: '<path d="M6.5 4h11L21 9l-9 11L3 9zM3 9h18M9.5 4 8 9l4 11 4-11-1.5-5"/>',
  coconut:
    '<circle cx="12" cy="12.5" r="7.5"/><path d="M9.6 10.5h.01M14.4 10.5h.01M12 14h.01" stroke-width="2.4"/>',
  starfish:
    '<path d="M12 3l2.5 5.8 6.3.6-4.8 4.1 1.5 6.2L12 16.4 6.5 19.7 8 13.5 3.2 9.4l6.3-.6z"/>',
  note: '<circle cx="7" cy="17.5" r="2.5"/><circle cx="17" cy="15.5" r="2.5"/><path d="M9.5 17.5V6l10-2v11.5M9.5 9.5l10-2"/>',
  snowflake: '<path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9"/>',
  icegem: '<path d="M12 2.5l5 7-5 12-5-12zM7 9.5h10M12 2.5v19"/>',
  balloon:
    '<path d="M12 3a6 6 0 0 1 6 6c0 3.8-3 6.6-6 7.6-3-1-6-3.8-6-7.6a6 6 0 0 1 6-6zM12 17v4"/>',
  feather: '<path d="M20 4C12 4 7 9 6 16.5L4 20M6 16.5C13.5 15.5 19 11 20 4M8.5 14l6-6"/>',
  lotus:
    '<path d="M12 5c2.4 3.2 2.4 9 0 13-2.4-4-2.4-9.8 0-13zM4 10c4 0 7 3 8 8-5 0-8-3-8-8zM20 10c-4 0-7 3-8 8 5 0 8-3 8-8z"/>',
  crystal:
    '<path d="M12 2.5l3.6 6-3.6 12.5L8.4 8.5zM6 10.5l2.4 8.5-5-2.2zM18 10.5l-2.4 8.5 5-2.2z"/>',
  cloud: '<path d="M7 18h10a4 4 0 0 0 .6-7.96A5.5 5.5 0 0 0 7.1 9.6 4.2 4.2 0 0 0 7 18z"/>',
};

export function hexCss(hex: number): string {
  return `#${((hex & 0xffffff) >>> 0).toString(16).padStart(6, '0')}`;
}

export function applyHudTheme(root: HTMLElement, climate: BlendedClimate): void {
  const darkSky = climate.stars > 0.35 || climate.slug === 'neon' || climate.slug === 'cave';
  if (darkSky) {
    const paper =
      climate.slug === 'cave' ? '#17152b' : climate.slug === 'neon' ? '#14152b' : '#131b32';
    const accent =
      climate.slug === 'aurora' ? '#6ce8b8' : climate.slug === 'neon' ? '#ff7ac2' : '#9cc8ff';
    root.style.setProperty('--hud-paper', paper);
    root.style.setProperty('--hud-ink', '#eef3ff');
    root.style.setProperty('--hud-accent', accent);
  } else if (climate.slug === 'palm' || climate.slug === 'dawn') {
    root.style.setProperty('--hud-paper', '#fcf4e8');
    root.style.setProperty('--hud-ink', '#251d1a');
    root.style.setProperty('--hud-accent', '#c6462f');
  } else {
    root.style.setProperty('--hud-paper', '#f8f6f0');
    root.style.setProperty('--hud-ink', '#1e2128');
    root.style.setProperty('--hud-accent', '#c6462f');
  }
}

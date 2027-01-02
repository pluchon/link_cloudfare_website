import type { PaletteKey, RoomThemeConfig, ThemeMode } from './types';

// Pigments stay the same under every light. Site palettes tint labels and highlights.
const accents = {
  ink: { accent: '#e0674f', accentSoft: '#a84f3f' },
  moss: { accent: '#79c496', accentSoft: '#498260' },
  wood: { accent: '#e0a15c', accentSoft: '#9c6a37' },
  mist: { accent: '#7ba7d8', accentSoft: '#496b96' },
};

export function readDomTheme(): { mode: ThemeMode; palette: PaletteKey } {
  const root = document.documentElement;
  const rawPalette = root.dataset.palette;
  const palette: PaletteKey =
    rawPalette === 'moss' || rawPalette === 'wood' || rawPalette === 'mist' ? rawPalette : 'ink';
  const mode: ThemeMode = root.dataset.theme === 'light' ? 'light' : 'dark';
  return { mode, palette };
}

export function getRoomTheme(palette: PaletteKey): RoomThemeConfig {
  return {
    palette,
    ...accents[palette],
    bg: '#1c1b18',
    plaster: '#e6ded0',
    plasterAlt: '#dbd1c0',
    floorBase: '#9a7353',
    floorGrain: '#745339',
    woodLight: '#b8906c',
    woodMid: '#7d593c',
    woodDark: '#4f3522',
    rugBase: '#493c3d',
    rugPattern: '#d6a488',
    rugBorder: '#a9543e',
    metalBrass: '#e5bc66',
    metalSteel: '#7a808d',
    ceramic: '#eae6de',
    pinkAccent: '#ec9ab8',
    plantLeaf: '#4a8257',
    lampColor: '#ffc47a',
    emissiveWarm: '#ffd294',
  };
}

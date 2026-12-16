import type { ZoneSlug } from './spline-schema';

export type PaveKind =
  | 'asphalt'
  | 'patched'
  | 'sandy'
  | 'leaves'
  | 'petals'
  | 'brick'
  | 'dirt'
  | 'sandstone'
  | 'planks'
  | 'neon'
  | 'ice'
  | 'snow'
  | 'cobble'
  | 'flagstone'
  | 'gravel'
  | 'crystal'
  | 'slab';

export type CompanionKind =
  'gull' | 'songbird' | 'hawk' | 'butterfly' | 'dragonfly' | 'firefly' | 'drone' | 'wisp';

export interface SunProfile {
  readonly color: number;
  readonly height: number;
  readonly turn: number;
  readonly size: number;
}

export interface LightProfile {
  readonly sun: number;
  readonly sunPower: number;
  readonly sky: number;
  readonly ground: number;
  readonly power: number;
}

export interface AirParticleProfile {
  readonly color: number;
  readonly size: number;
  readonly fall: number;
  readonly drift: number;
  readonly sway: number;
  readonly amount: number;
}

export interface ClimateProfile {
  readonly slug: ZoneSlug;
  readonly name: string;
  readonly sky: readonly [number, number, number];
  readonly sun: SunProfile;
  readonly stars: number;
  readonly aurora: number;
  readonly mist: number;
  readonly fog: readonly [number, number];
  readonly light: LightProfile;
  readonly rays: number;
  readonly vignette: number;
  readonly saturation: number;
  readonly air: AirParticleProfile | null;
  readonly road: number;
  readonly pave: PaveKind;
  readonly companion: CompanionKind;
  readonly bgmSlug: ZoneSlug;
}

export interface BlendedClimate extends ClimateProfile {
  /** Opacity multiplier in [0, 1] for cross-fading air particle systems across zone borders. */
  readonly airOpacity: number;
}

export const CLIMATE_PROFILES: Readonly<Record<ZoneSlug, ClimateProfile>> = {
  beach: {
    slug: 'beach',
    name: '海滨晨光',
    sky: [0x4fa4e0, 0xaadcf2, 0xfef1d4],
    sun: { color: 0xfff5d4, height: 24, turn: -38, size: 0.05 },
    stars: 0,
    aurora: 0,
    mist: 0,
    fog: [155, 680],
    light: { sun: 0xfff0cc, sunPower: 2.45, sky: 0xc8e8ff, ground: 0xe6c894, power: 1.32 },
    rays: 0.68,
    vignette: 0.26,
    saturation: 1.1,
    air: null,
    road: 0xd4ba8a,
    pave: 'sandy',
    companion: 'gull',
    bgmSlug: 'beach',
  },
  flower: {
    slug: 'flower',
    name: '花田风车',
    sky: [0x4e9fe2, 0x9ed6f4, 0xedf6df],
    sun: { color: 0xfff9de, height: 44, turn: 28, size: 0.046 },
    stars: 0,
    aurora: 0,
    mist: 0,
    fog: [160, 680],
    light: { sun: 0xfff5d6, sunPower: 2.5, sky: 0xc4e6ff, ground: 0x9bc478, power: 1.32 },
    rays: 0.38,
    vignette: 0.26,
    saturation: 1.12,
    air: { color: 0xfff6b8, size: 0.09, fall: 0.35, drift: 1.1, sway: 0.9, amount: 0.5 },
    road: 0xb69066,
    pave: 'dirt',
    companion: 'butterfly',
    bgmSlug: 'flower',
  },
  sakura: {
    slug: 'sakura',
    name: '樱花大道',
    sky: [0x76a6e6, 0xcfd6f6, 0xfde2ec],
    sun: { color: 0xfff2ee, height: 38, turn: -22, size: 0.048 },
    stars: 0,
    aurora: 0,
    mist: 0,
    fog: [125, 580],
    light: { sun: 0xffeef0, sunPower: 2.35, sky: 0xe6d8ff, ground: 0xd4b6be, power: 1.38 },
    rays: 0.52,
    vignette: 0.26,
    saturation: 1.1,
    air: { color: 0xffc4d8, size: 0.13, fall: 1.1, drift: 1.7, sway: 1.2, amount: 1 },
    road: 0xc2b8c4,
    pave: 'petals',
    companion: 'butterfly',
    bgmSlug: 'sakura',
  },
  balloon: {
    slug: 'balloon',
    name: '气球之丘',
    sky: [0x65a4e6, 0xf2c2d4, 0xffe8ba],
    sun: { color: 0xfff0c0, height: 15, turn: -4, size: 0.068 },
    stars: 0,
    aurora: 0,
    mist: 0,
    fog: [160, 700],
    light: { sun: 0xffe4b5, sunPower: 2.45, sky: 0xd8e0ff, ground: 0xafd08c, power: 1.35 },
    rays: 0.72,
    vignette: 0.26,
    saturation: 1.12,
    air: { color: 0xfff2a8, size: 0.1, fall: 0.7, drift: 1.2, sway: 1.3, amount: 0.6 },
    road: 0xb89c72,
    pave: 'dirt',
    companion: 'butterfly',
    bgmSlug: 'balloon',
  },
  pine: {
    slug: 'pine',
    name: '松林小屋',
    sky: [0x4c8ab8, 0x98c4d0, 0xdaece0],
    sun: { color: 0xf8f9dc, height: 44, turn: 54, size: 0.044 },
    stars: 0,
    aurora: 0,
    mist: 0,
    fog: [95, 460],
    light: { sun: 0xf6f8d4, sunPower: 2.25, sky: 0xbce0e4, ground: 0x5c8462, power: 1.28 },
    rays: 0.48,
    vignette: 0.28,
    saturation: 1.1,
    air: { color: 0xeaffd2, size: 0.07, fall: 0.08, drift: 0.5, sway: 1.1, amount: 0.5 },
    road: 0x8d7254,
    pave: 'dirt',
    companion: 'songbird',
    bgmSlug: 'pine',
  },
  creek: {
    slug: 'creek',
    name: '溪谷飞瀑',
    sky: [0x4698da, 0xa2daf0, 0xe8f6ec],
    sun: { color: 0xfff8dc, height: 38, turn: -28, size: 0.048 },
    stars: 0,
    aurora: 0,
    mist: 0,
    fog: [145, 620],
    light: { sun: 0xfff4d4, sunPower: 2.45, sky: 0xc6eaff, ground: 0x6ea87c, power: 1.32 },
    rays: 0.56,
    vignette: 0.26,
    saturation: 1.12,
    air: { color: 0xf2fbff, size: 0.09, fall: -0.3, drift: 0.8, sway: 1, amount: 0.5 },
    road: 0xa29076,
    pave: 'gravel',
    companion: 'dragonfly',
    bgmSlug: 'creek',
  },
  autumn: {
    slug: 'autumn',
    name: '秋日山谷',
    sky: [0x528cc8, 0xc2d4de, 0xfce0b4],
    sun: { color: 0xffe5b0, height: 24, turn: 44, size: 0.055 },
    stars: 0,
    aurora: 0,
    mist: 0,
    fog: [135, 620],
    light: { sun: 0xffdea4, sunPower: 2.45, sky: 0xc8dff4, ground: 0xc29658, power: 1.3 },
    rays: 0.62,
    vignette: 0.28,
    saturation: 1.13,
    air: { color: 0xe98a3a, size: 0.14, fall: 1.3, drift: 2.2, sway: 1.4, amount: 0.8 },
    road: 0x947456,
    pave: 'leaves',
    companion: 'songbird',
    bgmSlug: 'autumn',
  },
  desert: {
    slug: 'desert',
    name: '沙漠峡谷',
    sky: [0x3c8ed0, 0xadd2e4, 0xfbdca8],
    sun: { color: 0xffebb8, height: 22, turn: -32, size: 0.058 },
    stars: 0,
    aurora: 0,
    mist: 0,
    fog: [165, 700],
    light: { sun: 0xffe0a4, sunPower: 2.65, sky: 0xcce4f6, ground: 0xd89858, power: 1.25 },
    rays: 0.72,
    vignette: 0.28,
    saturation: 1.12,
    air: { color: 0xf6dcae, size: 0.07, fall: 0.05, drift: 4.2, sway: 0.6, amount: 0.6 },
    road: 0xc99c66,
    pave: 'sandstone',
    companion: 'hawk',
    bgmSlug: 'desert',
  },
  palm: {
    slug: 'palm',
    name: '棕榈晚霞',
    sky: [0x7c4a72, 0xea8052, 0xfeca88],
    sun: { color: 0xffe09c, height: 8, turn: 10, size: 0.082 },
    stars: 0,
    aurora: 0,
    mist: 0,
    fog: [145, 640],
    light: { sun: 0xffb068, sunPower: 2.35, sky: 0xf4be9c, ground: 0x9c7268, power: 1.32 },
    rays: 0.78,
    vignette: 0.28,
    saturation: 1.12,
    air: { color: 0xffdca8, size: 0.07, fall: 0.06, drift: 0.7, sway: 1, amount: 0.4 },
    road: 0xaa8e76,
    pave: 'sandy',
    companion: 'gull',
    bgmSlug: 'palm',
  },
  lighthouse: {
    slug: 'lighthouse',
    name: '灯塔夜海',
    sky: [0x0e1534, 0x223364, 0x665e8c],
    sun: { color: 0xf3f0dc, height: 34, turn: -46, size: 0.04 },
    stars: 0.78,
    aurora: 0,
    mist: 0,
    fog: [120, 560],
    light: { sun: 0xa4bcff, sunPower: 1.65, sky: 0x6278be, ground: 0x303456, power: 1.42 },
    rays: 0.16,
    vignette: 0.42,
    saturation: 1.02,
    air: { color: 0xfff2a6, size: 0.09, fall: -0.25, drift: 0.4, sway: 1.5, amount: 0.6 },
    road: 0x5a4a46,
    pave: 'planks',
    companion: 'firefly',
    bgmSlug: 'lighthouse',
  },
  neon: {
    slug: 'neon',
    name: '霓虹都市',
    sky: [0x040512, 0x100c2b, 0x2c1446],
    sun: { color: 0xe6c8ff, height: 42, turn: 55, size: 0.024 },
    stars: 0.62,
    aurora: 0,
    mist: 0.22,
    fog: [80, 390],
    light: { sun: 0xc2b0ff, sunPower: 1.12, sky: 0x6c5cd0, ground: 0x2d2054, power: 1.52 },
    rays: 0.06,
    vignette: 0.36,
    saturation: 1.18,
    air: { color: 0xff62c8, size: 0.075, fall: -0.22, drift: 0.65, sway: 1.4, amount: 0.62 },
    road: 0x2a3154,
    pave: 'neon',
    companion: 'drone',
    bgmSlug: 'neon',
  },
  cave: {
    slug: 'cave',
    name: '水晶洞穴',
    sky: [0x091026, 0x162448, 0x2a4072],
    sun: { color: 0xffd89c, height: 52, turn: 20, size: 0.025 },
    stars: 0.25,
    aurora: 0,
    mist: 0.35,
    fog: [32, 185],
    light: { sun: 0xffd28a, sunPower: 0.78, sky: 0x6c90d8, ground: 0x2d486e, power: 1.92 },
    rays: 0,
    vignette: 0.38,
    saturation: 1.12,
    air: { color: 0xaef4ff, size: 0.075, fall: -0.22, drift: 0.35, sway: 1.35, amount: 0.92 },
    road: 0x6f513c,
    pave: 'crystal',
    companion: 'wisp',
    bgmSlug: 'cave',
  },
  aurora: {
    slug: 'aurora',
    name: '极光雪原',
    sky: [0x060e26, 0x102c56, 0x2a687e],
    sun: { color: 0xeef6ff, height: 58, turn: -60, size: 0.035 },
    stars: 1,
    aurora: 1,
    mist: 0.42,
    fog: [120, 560],
    light: { sun: 0xb4dcff, sunPower: 1.65, sky: 0x7ed0ce, ground: 0x486a8c, power: 1.55 },
    rays: 0.14,
    vignette: 0.4,
    saturation: 1.06,
    air: { color: 0xffffff, size: 0.11, fall: 2.1, drift: 1.5, sway: 0.9, amount: 1 },
    road: 0xc5dbf0,
    pave: 'ice',
    companion: 'gull',
    bgmSlug: 'aurora',
  },
  dawn: {
    slug: 'dawn',
    name: '雪山黎明',
    sky: [0x3b5c9e, 0xb29ec8, 0xfcc6b6],
    sun: { color: 0xffdcc4, height: 16, turn: 28, size: 0.068 },
    stars: 0.14,
    aurora: 0,
    mist: 0.62,
    fog: [110, 520],
    light: { sun: 0xffceb2, sunPower: 2.35, sky: 0xd8daf8, ground: 0xa6b4d2, power: 1.68 },
    rays: 0.72,
    vignette: 0.28,
    saturation: 1.1,
    air: { color: 0xfff4f8, size: 0.11, fall: 1.35, drift: 1.25, sway: 1.15, amount: 0.94 },
    road: 0xe3ecf7,
    pave: 'snow',
    companion: 'hawk',
    bgmSlug: 'dawn',
  },
  cloudbridge: {
    slug: 'cloudbridge',
    name: '云海断桥',
    sky: [0x4c90d0, 0xa8d0ec, 0xe4eef4],
    sun: { color: 0xfff6dc, height: 38, turn: -20, size: 0.048 },
    stars: 0,
    aurora: 0,
    mist: 1,
    fog: [118, 560],
    light: { sun: 0xfff4dc, sunPower: 2.25, sky: 0xd0e6fa, ground: 0x8fa2b8, power: 1.36 },
    rays: 0.58,
    vignette: 0.26,
    saturation: 1.08,
    air: { color: 0xffffff, size: 0.15, fall: -0.15, drift: 1.8, sway: 0.7, amount: 0.72 },
    road: 0x6e6a66,
    pave: 'slab',
    companion: 'hawk',
    bgmSlug: 'cloudbridge',
  },
  canyon: {
    slug: 'canyon',
    name: '高山峡谷',
    sky: [0x3d88ce, 0x9bcce8, 0xe4f0f2],
    sun: { color: 0xfff8de, height: 48, turn: 16, size: 0.046 },
    stars: 0,
    aurora: 0,
    mist: 0.28,
    fog: [135, 600],
    light: { sun: 0xfff2d2, sunPower: 2.5, sky: 0xc8e4ff, ground: 0x849c80, power: 1.34 },
    rays: 0.44,
    vignette: 0.26,
    saturation: 1.1,
    air: null,
    road: 0x6f6a66,
    pave: 'flagstone',
    companion: 'hawk',
    bgmSlug: 'canyon',
  },
};

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function lerpScalar(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpDegrees(a: number, b: number, t: number): number {
  let diff = (b - a) % 360;
  if (diff > 180) diff -= 360;
  if (diff <= -180) diff += 360;
  return a + diff * t;
}

function srgbChannelToLinear(byte: number): number {
  const c = byte / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function linearChannelToSrgbByte(linear: number): number {
  const c = clamp01(linear);
  const srgb = c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
  return Math.round(clamp01(srgb) * 255) & 0xff;
}

/**
 * Channel-wise RGB hex interpolation (0xRRGGBB) in linear working space (sRGB -> linear -> lerp -> sRGB),
 * matching Three.js `THREE.Color.setHex().lerp()` without bit-bleed or darker gamma midpoints.
 */
export function lerpHexColor(a: number, b: number, t: number): number {
  const u = clamp01(t);
  if (u <= 0) return (a & 0xffffff) >>> 0;
  if (u >= 1) return (b & 0xffffff) >>> 0;

  const ar = srgbChannelToLinear((a >>> 16) & 0xff);
  const ag = srgbChannelToLinear((a >>> 8) & 0xff);
  const ab = srgbChannelToLinear(a & 0xff);

  const br = srgbChannelToLinear((b >>> 16) & 0xff);
  const bg = srgbChannelToLinear((b >>> 8) & 0xff);
  const bb = srgbChannelToLinear(b & 0xff);

  const r = linearChannelToSrgbByte(ar + (br - ar) * u);
  const g = linearChannelToSrgbByte(ag + (bg - ag) * u);
  const bl = linearChannelToSrgbByte(ab + (bb - ab) * u);

  return ((r << 16) | (g << 8) | bl) >>> 0;
}

/**
 * Pure interpolation between two zone climates (`t = 0` -> `a`, `t = 1` -> `b`).
 * Colors interpolate channel-wise in RGB; sun turn takes the shortest angular path;
 * air particles cross-fade opacity cleanly so incompatible particle physics never pop.
 */
export function blendClimate(a: ClimateProfile, b: ClimateProfile, t: number): BlendedClimate {
  const u = clamp01(t);
  const dominant = u < 0.5 ? a : b;

  let air: AirParticleProfile | null = null;
  let airOpacity = 0;

  if (a.air !== null && b.air !== null) {
    air = u < 0.5 ? a.air : b.air;
    airOpacity = a.slug === b.slug ? 1 : Math.abs(1 - 2 * u);
  } else if (a.air !== null) {
    air = u < 1 ? a.air : null;
    airOpacity = 1 - u;
  } else if (b.air !== null) {
    air = u > 0 ? b.air : null;
    airOpacity = u;
  }

  return {
    slug: dominant.slug,
    name: dominant.name,
    sky: [
      lerpHexColor(a.sky[0], b.sky[0], u),
      lerpHexColor(a.sky[1], b.sky[1], u),
      lerpHexColor(a.sky[2], b.sky[2], u),
    ],
    sun: {
      color: lerpHexColor(a.sun.color, b.sun.color, u),
      height: lerpScalar(a.sun.height, b.sun.height, u),
      turn: lerpDegrees(a.sun.turn, b.sun.turn, u),
      size: lerpScalar(a.sun.size, b.sun.size, u),
    },
    stars: lerpScalar(a.stars, b.stars, u),
    aurora: lerpScalar(a.aurora, b.aurora, u),
    mist: lerpScalar(a.mist, b.mist, u),
    fog: [lerpScalar(a.fog[0], b.fog[0], u), lerpScalar(a.fog[1], b.fog[1], u)],
    light: {
      sun: lerpHexColor(a.light.sun, b.light.sun, u),
      sunPower: lerpScalar(a.light.sunPower, b.light.sunPower, u),
      sky: lerpHexColor(a.light.sky, b.light.sky, u),
      ground: lerpHexColor(a.light.ground, b.light.ground, u),
      power: lerpScalar(a.light.power, b.light.power, u),
    },
    rays: lerpScalar(a.rays, b.rays, u),
    vignette: lerpScalar(a.vignette, b.vignette, u),
    saturation: lerpScalar(a.saturation, b.saturation, u),
    air,
    airOpacity,
    road: lerpHexColor(a.road, b.road, u),
    pave: dominant.pave,
    companion: dominant.companion,
    bgmSlug: dominant.bgmSlug,
  };
}

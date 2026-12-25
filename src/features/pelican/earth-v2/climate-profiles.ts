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
  | 'gull'
  | 'songbird'
  | 'hawk'
  | 'butterfly'
  | 'dragonfly'
  | 'firefly'
  | 'drone'
  | 'wisp';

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
    sky: [0x4ba6e6, 0xb2e2f6, 0xfff4da],
    sun: { color: 0xfff6d8, height: 28, turn: -38, size: 0.05 },
    stars: 0,
    aurora: 0,
    mist: 0,
    fog: [135, 620],
    light: { sun: 0xfff2cc, sunPower: 2.55, sky: 0xb8e0ff, ground: 0xb4aa8e, power: 1.14 },
    rays: 0.58,
    vignette: 0.15,
    saturation: 1.08,
    air: null,
    road: 0xd8bf90,
    pave: 'sandy',
    companion: 'gull',
    bgmSlug: 'beach',
  },
  flower: {
    slug: 'flower',
    name: '花田风车',
    sky: [0x4ba2e8, 0xa8dcf8, 0xf2f8e4],
    sun: { color: 0xfff9e0, height: 46, turn: 28, size: 0.046 },
    stars: 0,
    aurora: 0,
    mist: 0,
    fog: [140, 620],
    light: { sun: 0xfff5d4, sunPower: 2.58, sky: 0xb4deff, ground: 0x8fb082, power: 1.14 },
    rays: 0.34,
    vignette: 0.15,
    saturation: 1.1,
    air: { color: 0xfff6b8, size: 0.09, fall: 0.35, drift: 1.1, sway: 0.9, amount: 0.5 },
    road: 0xbc966c,
    pave: 'dirt',
    companion: 'butterfly',
    bgmSlug: 'flower',
  },
  sakura: {
    slug: 'sakura',
    name: '樱花大道',
    sky: [0x74a8ea, 0xd4dcf8, 0xfee6ef],
    sun: { color: 0xfff3ef, height: 40, turn: -22, size: 0.048 },
    stars: 0,
    aurora: 0,
    mist: 0,
    fog: [120, 560],
    light: { sun: 0xfff0f2, sunPower: 2.48, sky: 0xd2d4fa, ground: 0xa996aa, power: 1.16 },
    rays: 0.44,
    vignette: 0.15,
    saturation: 1.08,
    air: { color: 0xffc4d8, size: 0.13, fall: 1.1, drift: 1.7, sway: 1.2, amount: 1 },
    road: 0xc8beca,
    pave: 'petals',
    companion: 'butterfly',
    bgmSlug: 'sakura',
  },
  balloon: {
    slug: 'balloon',
    name: '气球之丘',
    sky: [0x64a6ea, 0xf4c8d8, 0xffecbe],
    sun: { color: 0xfff2c6, height: 20, turn: -4, size: 0.064 },
    stars: 0,
    aurora: 0,
    mist: 0,
    fog: [140, 620],
    light: { sun: 0xffe6b6, sunPower: 2.55, sky: 0xc2d4fa, ground: 0x94ad88, power: 1.15 },
    rays: 0.58,
    vignette: 0.15,
    saturation: 1.1,
    air: { color: 0xfff2a8, size: 0.1, fall: 0.7, drift: 1.2, sway: 1.3, amount: 0.6 },
    road: 0xbea278,
    pave: 'dirt',
    companion: 'butterfly',
    bgmSlug: 'balloon',
  },
  pine: {
    slug: 'pine',
    name: '松林小屋',
    sky: [0x4e94c8, 0xa2d0de, 0xe2f2e6],
    sun: { color: 0xfafae0, height: 46, turn: 54, size: 0.044 },
    stars: 0,
    aurora: 0,
    mist: 0,
    fog: [105, 500],
    light: { sun: 0xfbf8d8, sunPower: 2.48, sky: 0xaad4e6, ground: 0x749880, power: 1.12 },
    rays: 0.42,
    vignette: 0.16,
    saturation: 1.08,
    air: { color: 0xeaffd2, size: 0.07, fall: 0.08, drift: 0.5, sway: 1.1, amount: 0.5 },
    road: 0x967a5c,
    pave: 'dirt',
    companion: 'songbird',
    bgmSlug: 'pine',
  },
  creek: {
    slug: 'creek',
    name: '溪谷飞瀑',
    sky: [0x489ce0, 0xaae0f4, 0xecf8f0],
    sun: { color: 0xfff9e0, height: 40, turn: -28, size: 0.048 },
    stars: 0,
    aurora: 0,
    mist: 0,
    fog: [125, 580],
    light: { sun: 0xfff4d2, sunPower: 2.54, sky: 0xb0dcf8, ground: 0x7ca68e, power: 1.14 },
    rays: 0.48,
    vignette: 0.15,
    saturation: 1.1,
    air: { color: 0xf2fbff, size: 0.09, fall: -0.3, drift: 0.8, sway: 1, amount: 0.5 },
    road: 0xa8967c,
    pave: 'gravel',
    companion: 'dragonfly',
    bgmSlug: 'creek',
  },
  autumn: {
    slug: 'autumn',
    name: '秋日山谷',
    sky: [0x5492ce, 0xc8dae4, 0xfee4ba],
    sun: { color: 0xffe8b8, height: 28, turn: 44, size: 0.055 },
    stars: 0,
    aurora: 0,
    mist: 0,
    fog: [125, 580],
    light: { sun: 0xffdea2, sunPower: 2.58, sky: 0xb4d0f0, ground: 0xa48464, power: 1.12 },
    rays: 0.54,
    vignette: 0.16,
    saturation: 1.1,
    air: { color: 0xe98a3a, size: 0.14, fall: 1.3, drift: 2.2, sway: 1.4, amount: 0.8 },
    road: 0x9c7c5e,
    pave: 'leaves',
    companion: 'songbird',
    bgmSlug: 'autumn',
  },
  desert: {
    slug: 'desert',
    name: '沙漠峡谷',
    sky: [0x3e92d6, 0xb4d8ea, 0xfde0b0],
    sun: { color: 0xffeed0, height: 26, turn: -32, size: 0.056 },
    stars: 0,
    aurora: 0,
    mist: 0,
    fog: [140, 620],
    light: { sun: 0xffe0a0, sunPower: 2.66, sky: 0xb4d4f2, ground: 0xb28462, power: 1.08 },
    rays: 0.58,
    vignette: 0.16,
    saturation: 1.1,
    air: { color: 0xf6dcae, size: 0.07, fall: 0.05, drift: 4.2, sway: 0.6, amount: 0.6 },
    road: 0xce9f6a,
    pave: 'sandstone',
    companion: 'hawk',
    bgmSlug: 'desert',
  },
  palm: {
    slug: 'palm',
    name: '棕榈晚霞',
    sky: [0x7e5078, 0xee885a, 0xffd092],
    sun: { color: 0xffe4a6, height: 11, turn: 10, size: 0.078 },
    stars: 0,
    aurora: 0,
    mist: 0,
    fog: [130, 580],
    light: { sun: 0xffb870, sunPower: 2.48, sky: 0xd8aec8, ground: 0x8e6e7a, power: 1.12 },
    rays: 0.66,
    vignette: 0.17,
    saturation: 1.1,
    air: { color: 0xffdca8, size: 0.07, fall: 0.06, drift: 0.7, sway: 1, amount: 0.4 },
    road: 0xb2967e,
    pave: 'sandy',
    companion: 'gull',
    bgmSlug: 'palm',
  },
  lighthouse: {
    slug: 'lighthouse',
    name: '灯塔夜海',
    sky: [0x10193c, 0x283c74, 0x706898],
    sun: { color: 0xf5f2e0, height: 36, turn: -46, size: 0.04 },
    stars: 0.78,
    aurora: 0,
    mist: 0,
    fog: [120, 540],
    light: { sun: 0xaec4ff, sunPower: 1.82, sky: 0x627ac2, ground: 0x363e66, power: 1.08 },
    rays: 0.16,
    vignette: 0.26,
    saturation: 1.04,
    air: { color: 0xfff2a6, size: 0.09, fall: -0.25, drift: 0.4, sway: 1.5, amount: 0.6 },
    road: 0x62524e,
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
    fog: [74, 340],
    light: { sun: 0xbca8ff, sunPower: 1.25, sky: 0x5648b8, ground: 0x201840, power: 0.98 },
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
    fog: [26, 138],
    light: { sun: 0xffcf88, sunPower: 0.34, sky: 0x425c9c, ground: 0x1b2b4a, power: 0.68 },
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
    sky: [0x060e26, 0x123260, 0x2e728a],
    sun: { color: 0xf0f8ff, height: 58, turn: -60, size: 0.035 },
    stars: 1,
    aurora: 1,
    mist: 0.42,
    fog: [120, 560],
    light: { sun: 0xb6dcff, sunPower: 1.84, sky: 0x68b8c4, ground: 0x446688, power: 1.12 },
    rays: 0.14,
    vignette: 0.24,
    saturation: 1.06,
    air: { color: 0xffffff, size: 0.11, fall: 2.1, drift: 1.5, sway: 0.9, amount: 1 },
    road: 0xc9dff4,
    pave: 'ice',
    companion: 'gull',
    bgmSlug: 'aurora',
  },
  dawn: {
    slug: 'dawn',
    name: '雪山黎明',
    sky: [0x3d60a4, 0xb8a6d0, 0xfecdc0],
    sun: { color: 0xffe0ca, height: 19, turn: 28, size: 0.066 },
    stars: 0.14,
    aurora: 0,
    mist: 0.56,
    fog: [125, 580],
    light: { sun: 0xffd0b0, sunPower: 2.52, sky: 0xbcd0f4, ground: 0x8698c0, power: 1.16 },
    rays: 0.66,
    vignette: 0.17,
    saturation: 1.1,
    air: { color: 0xfff4f8, size: 0.11, fall: 1.35, drift: 1.25, sway: 1.15, amount: 0.94 },
    road: 0xe6effa,
    pave: 'snow',
    companion: 'hawk',
    bgmSlug: 'dawn',
  },
  cloudbridge: {
    slug: 'cloudbridge',
    name: '云海断桥',
    sky: [0x4e94d6, 0xb0d6f2, 0xe8f2f8],
    sun: { color: 0xfff8e0, height: 40, turn: -20, size: 0.048 },
    stars: 0,
    aurora: 0,
    mist: 1,
    fog: [130, 600],
    light: { sun: 0xfff4d8, sunPower: 2.52, sky: 0xb6daf6, ground: 0x8698ad, power: 1.14 },
    rays: 0.54,
    vignette: 0.16,
    saturation: 1.08,
    air: { color: 0xffffff, size: 0.15, fall: -0.15, drift: 1.8, sway: 0.7, amount: 0.72 },
    road: 0x74706c,
    pave: 'slab',
    companion: 'hawk',
    bgmSlug: 'cloudbridge',
  },
  canyon: {
    slug: 'canyon',
    name: '高山峡谷',
    sky: [0x408ed4, 0xa4d2ee, 0xe8f4f6],
    sun: { color: 0xfff9e2, height: 48, turn: 16, size: 0.046 },
    stars: 0,
    aurora: 0,
    mist: 0.28,
    fog: [135, 620],
    light: { sun: 0xfff2ce, sunPower: 2.58, sky: 0xb2d8f6, ground: 0x849c88, power: 1.12 },
    rays: 0.42,
    vignette: 0.16,
    saturation: 1.1,
    air: null,
    road: 0x75706c,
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

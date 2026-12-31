/**
 * Pure lighting, time-of-day, and lightmap-blending math for the 3D Study Room.
 * Kept free of Three.js / DOM dependencies so it is fast to unit-test in Vitest.
 */

export type LightmapKey = 'dawn' | 'noon' | 'dusk' | 'night';
export type LampOverride = 'auto' | 'on' | 'off';

export interface LightmapWeights {
  dawn: number;
  noon: number;
  dusk: number;
  night: number;
}

export interface LightmapBlend {
  weights: LightmapWeights;
  primary: LightmapKey;
  secondary: LightmapKey;
  /** Interpolation factor in [0, 1] from `primary` toward `secondary`. */
  mix: number;
}

export interface GoboSweepState {
  /** Target offset inside the room along X (east + to west -). */
  targetX: number;
  /** Target height inside the room along Y. */
  targetY: number;
  /** Target depth inside the room along Z. */
  targetZ: number;
  /** SpotLight intensity. */
  intensity: number;
  /** Linear-friendly hex color string for the SpotLight. */
  colorHex: string;
  /** True when the gobo represents cool moonlight rather than sunlight. */
  isMoonlight: boolean;
}

export interface AtmosphereState {
  /** Continuous daylight factor: 0 (deep night) -> 1 (bright day). */
  dayFactor: number;
  sunColorHex: string;
  sunIntensity: number;
  sunDirX: number;
  sunDirY: number;
  shaftOpacity: number;
  shaftColorHex: string;
  hemiIntensity: number;
  hemiSkyHex: string;
  hemiGroundHex: string;
  envIntensity: number;
  exposure: number;
  lightMapIntensity: number;
}

const KEYFRAMES: ReadonlyArray<{ key: LightmapKey; hour: number }> = [
  { key: 'dawn', hour: 6.5 },
  { key: 'noon', hour: 12.5 },
  { key: 'dusk', hour: 17.5 },
  { key: 'night', hour: 22.5 },
];

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpHex(hexA: string, hexB: string, t: number): string {
  const c = Math.max(0, Math.min(1, t));
  const a = Number.parseInt(hexA.slice(1), 16);
  const b = Number.parseInt(hexB.slice(1), 16);
  const r = Math.round(lerp((a >> 16) & 255, (b >> 16) & 255, c));
  const g = Math.round(lerp((a >> 8) & 255, (b >> 8) & 255, c));
  const bl = Math.round(lerp(a & 255, b & 255, c));
  return `#${((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1)}`;
}

function smoothstep01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

/**
 * Wrap any finite hour into [0, 24). Non-finite values fall back to 12.
 */
export function normalizeHour(hour: number): number {
  if (!Number.isFinite(hour)) return 12;
  const wrapped = ((hour % 24) + 24) % 24;
  return wrapped === 24 ? 0 : wrapped;
}

/**
 * Signed shortest delta in [-12, 12] to animate smoothly across midnight.
 */
export function shortestHourDelta(fromHour: number, toHour: number): number {
  const a = normalizeHour(fromHour);
  const b = normalizeHour(toHour);
  let delta = b - a;
  if (delta > 12) delta -= 24;
  if (delta < -12) delta += 24;
  return delta;
}

/**
 * Format an hour in [0, 24) as zero-padded "HH:MM".
 */
export function formatHour(hour: number): string {
  const totalMinutes = Math.round(normalizeHour(hour) * 60) % 1440;
  const hh = Math.floor(totalMinutes / 60);
  const mm = totalMinutes % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/**
 * Night threshold synced with <html data-theme="dark" | "light">.
 */
export function isNightHour(hour: number): boolean {
  const h = normalizeHour(hour);
  return h >= 18.5 || h < 6.0;
}

/**
 * Compute 4-keyframe lightmap weights (summing to 1.0) and the dual-texture
 * blend pair (`primary`, `secondary`, `mix`) for `onBeforeCompile`.
 */
export function getLightmapBlend(hour: number): LightmapBlend {
  const h = normalizeHour(hour);
  const weights: LightmapWeights = { dawn: 0, noon: 0, dusk: 0, night: 0 };

  let a = KEYFRAMES[3];
  let b = KEYFRAMES[0];
  let span = 24 - a.hour + b.hour; // 8.0h across midnight
  let elapsed = h >= a.hour ? h - a.hour : h + (24 - a.hour);

  for (let i = 0; i < KEYFRAMES.length - 1; i++) {
    const cur = KEYFRAMES[i];
    const next = KEYFRAMES[i + 1];
    if (h >= cur.hour && h < next.hour) {
      a = cur;
      b = next;
      span = next.hour - cur.hour;
      elapsed = h - cur.hour;
      break;
    }
  }

  const t = smoothstep01(elapsed / span);
  weights[a.key] = 1 - t;
  weights[b.key] = t;

  return {
    weights,
    primary: a.key,
    secondary: b.key,
    mix: t,
  };
}

/**
 * Compute SpotLight.map gobo sweep target, intensity, and tint by hour.
 * Arched window is at X = -1.65, Z = -3.555; sunlight sweeps across desk & floor.
 */
export function getWindowGoboSweep(hour: number): GoboSweepState {
  const h = normalizeHour(hour);

  if (h >= 6.0 && h < 18.5) {
    const dayT = (h - 6.0) / 12.5;
    const targetX = -2.35 + dayT * 1.7;
    const elevation = Math.sin(dayT * Math.PI);
    const targetY = 0.68 - elevation * 0.44;
    const targetZ = -0.35 + (1 - elevation) * 1.15;

    const intensity = 3.2 + elevation * 3.0;

    let colorHex = '#fff2d6';
    if (dayT < 0.22) {
      colorHex = lerpHex('#ffbe8a', '#fff2d6', dayT / 0.22);
    } else if (dayT > 0.78) {
      colorHex = lerpHex('#fff2d6', '#ff9c4a', (dayT - 0.78) / 0.22);
    }

    return {
      targetX,
      targetY,
      targetZ,
      intensity,
      colorHex,
      isMoonlight: false,
    };
  }

  // Nighttime cool moonlight through the arched leaded window
  const nightProgress = h >= 18.5 ? (h - 18.5) / 11.5 : (h + 5.5) / 11.5;
  const arc = Math.sin(nightProgress * Math.PI);
  return {
    targetX: -2.0 + nightProgress * 0.7,
    targetY: 0.42,
    targetZ: 0.05,
    intensity: 2.0 + arc * 1.2,
    colorHex: '#7b9fe0',
    isMoonlight: true,
  };
}

/**
 * Continuous Genshin-inspired atmospheric lighting state across all 24 hours.
 */
export function getAtmosphereState(hour: number): AtmosphereState {
  const h = normalizeHour(hour);

  let dayFactor = 0;
  if (h >= 5.5 && h < 7.5) {
    dayFactor = smoothstep01((h - 5.5) / 2.0);
  } else if (h >= 7.5 && h < 17.0) {
    dayFactor = 1;
  } else if (h >= 17.0 && h < 19.5) {
    dayFactor = 1 - smoothstep01((h - 17.0) / 2.5);
  }

  let sunColorHex = '#7b9fe0';
  let shaftColorHex = '#7b9fe0';
  let sunIntensity = 0.22;
  let sunDirX = -1.65;
  let sunDirY = 3.1;

  if (h >= 5.5 && h < 19.5) {
    const t = (h - 5.5) / 14.0;
    const elev = Math.sin(t * Math.PI);
    sunDirX = -2.4 + t * 1.8;
    sunDirY = 1.9 + elev * 2.2;
    sunIntensity = lerp(0.16, 0.74, dayFactor * (0.55 + 0.45 * elev));

    if (h < 8.5) {
      const k = smoothstep01((h - 5.5) / 3.0);
      sunColorHex = lerpHex('#7b9fe0', '#ffbe8a', Math.min(1, k * 2));
      if (k > 0.5) sunColorHex = lerpHex('#ffbe8a', '#fff2d6', (k - 0.5) * 2);
      shaftColorHex = lerpHex('#7b9fe0', '#ffd4a3', k);
    } else if (h < 15.5) {
      sunColorHex = '#fff2d6';
      shaftColorHex = '#ffeed0';
    } else {
      const k = smoothstep01((h - 15.5) / 4.0);
      sunColorHex = lerpHex('#fff2d6', '#ff9c4a', Math.min(1, k * 1.4));
      if (k > 0.72) sunColorHex = lerpHex('#ff9c4a', '#7b9fe0', (k - 0.72) / 0.28);
      shaftColorHex = lerpHex('#ffeed0', '#ffaa5e', Math.min(1, k * 1.35));
      if (k > 0.75) shaftColorHex = lerpHex('#ffaa5e', '#7b9fe0', (k - 0.75) / 0.25);
    }
  }

  const duskBoost = h >= 16.0 && h < 19.0 ? Math.sin(((h - 16.0) / 3.0) * Math.PI) * 0.08 : 0;

  return {
    dayFactor,
    sunColorHex,
    sunIntensity,
    sunDirX,
    sunDirY,
    shaftOpacity: lerp(0.02, 0.085, dayFactor) + duskBoost * 0.5,
    shaftColorHex,
    hemiIntensity: lerp(0.04, 0.22, dayFactor),
    hemiSkyHex: lerpHex('#1e2a48', '#dce9ff', dayFactor),
    hemiGroundHex: lerpHex('#1a120d', '#7a5c44', dayFactor),
    envIntensity: lerp(0.015, 0.1, dayFactor),
    exposure: lerp(0.9, 0.96, dayFactor),
    lightMapIntensity: lerp(0.66, 0.86, dayFactor),
  };
}

export interface ShadowRefreshState {
  forceShadow: boolean;
  sunMoved: boolean;
  elapsedMs: number;
  throttleMs?: number;
  lights: ReadonlyArray<{ prevCast: boolean; nextCast: boolean; hasMap: boolean }>;
}

/**
 * Decide whether a manual-update shadow pass (`autoUpdate = false`) must run
 * on the current frame. Any light toggling `castShadow` or lacking a depth map
 * while casting must bypass the sun-angle throttle immediately so WebGL2 never
 * binds an unconfigured fallback texture to a `sampler2DShadow[]` uniform.
 */
export function evaluateShadowRefresh(state: ShadowRefreshState): {
  refreshNow: boolean;
  pending: boolean;
} {
  const castStateDirty = state.lights.some(
    (l) => l.prevCast !== l.nextCast || (l.nextCast && !l.hasMap),
  );
  if (state.forceShadow || castStateDirty) {
    return { refreshNow: true, pending: false };
  }
  if (!state.sunMoved) {
    return { refreshNow: false, pending: false };
  }
  const throttle = state.throttleMs ?? 90;
  if (state.elapsedMs >= throttle) {
    return { refreshNow: true, pending: false };
  }
  return { refreshNow: false, pending: true };
}

/**
 * Banker's lamp intensity by hour, with optional manual toggle override.
 */
export function getLampIntensity(hour: number, override: LampOverride = 'auto'): number {
  if (override === 'on') return 2.4;
  if (override === 'off') return 0;

  const h = normalizeHour(hour);
  // Ramp on smoothly between 16:45 and 18:45
  if (h >= 16.75 && h < 18.75) {
    return smoothstep01((h - 16.75) / 2.0) * 2.4;
  }
  // Full warm glow through the night
  if (h >= 18.75 || h < 5.75) {
    return 2.4;
  }
  // Ramp off between 05:45 and 07:15
  if (h >= 5.75 && h < 7.25) {
    return (1 - smoothstep01((h - 5.75) / 1.5)) * 2.4;
  }
  return 0;
}

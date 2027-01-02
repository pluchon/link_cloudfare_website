import { Color } from 'three';
import type { DayWeights } from './day-cycle';

export type LampOverride = 'auto' | 'on' | 'off';

export function lampLevel({ sunset, night }: DayWeights, closed: number, override: LampOverride) {
  if (override === 'on') return 1;
  if (override === 'off') return 0;
  return Math.max(night + sunset * 0.18, closed * 0.38);
}

function colorRamp(dayHex: string, sunsetHex: string, nightHex: string) {
  const a = new Color(dayHex);
  const b = new Color(sunsetHex);
  const c = new Color(nightHex);
  const result = new Color();
  return (day: number, sunset: number, night: number) =>
    result.setRGB(
      a.r * day + b.r * sunset + c.r * night,
      a.g * day + b.g * sunset + c.g * night,
      a.b * day + b.b * sunset + c.b * night,
    );
}

// West is -Z. Ratios are relative to one unit of depth from the observer.
export function createAtmosphere() {
  const sun = colorRamp('#fff1d1', '#ff994a', '#83a9ed');
  const sky = colorRamp('#dce9ff', '#a6b7e8', '#1e2a48');
  const ground = colorRamp('#7a5c44', '#a3583a', '#1a120d');

  return ({ day, sunset, night }: DayWeights, closed: number) => {
    // A drawn curtain uses the same ambient fill at noon and sunset.
    const warm = sunset * (1 - closed);
    const neutral = day + sunset * closed;
    return {
      sunDirX: -0.13 * day - 0.27 * sunset - 0.34 * night,
      sunDirY: 0.55 * day + 0.15 * sunset + 0.012 * night,
      sunColor: sun(day, sunset, night),
      sunIntensity: 1.55 * day + 3.8 * sunset + 0.14 * night,
      goboIntensity: 6.2 * day + 9 * sunset + 2.9 * night,
      shaftOpacity: 0.075 * day + 0.115 * sunset + 0.02 * night,
      dayFactor: neutral + warm * 0.54,
      hemiSky: sky(neutral, warm, night),
      hemiGround: ground(neutral, warm, night),
      hemiIntensity: 0.22 * neutral + 0.18 * warm + 0.04 * night,
      envIntensity: 0.1 * neutral + 0.07 * warm + 0.015 * night,
      exposure: 0.96 * neutral + 0.95 * warm + 0.9 * night,
      lightMapIntensity: 0.86 * neutral + 0.8 * warm + 0.66 * night,
    };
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

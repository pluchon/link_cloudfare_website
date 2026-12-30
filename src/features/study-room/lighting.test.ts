import { describe, expect, it } from 'vitest';
import {
  evaluateShadowRefresh,
  formatHour,
  getAtmosphereState,
  getLampIntensity,
  getLightmapBlend,
  getWindowGoboSweep,
  isNightHour,
  normalizeHour,
  shortestHourDelta,
} from './lighting';

describe('study-room lighting helpers', () => {
  it('normalizes hours into [0, 24)', () => {
    expect(normalizeHour(0)).toBe(0);
    expect(normalizeHour(24)).toBe(0);
    expect(normalizeHour(-1.5)).toBe(22.5);
    expect(normalizeHour(25.25)).toBe(1.25);
    expect(normalizeHour(Number.NaN)).toBe(12);
  });

  it('formats hours as HH:MM', () => {
    expect(formatHour(6.5)).toBe('06:30');
    expect(formatHour(0)).toBe('00:00');
    expect(formatHour(23.999)).toBe('00:00');
    expect(formatHour(18.25)).toBe('18:15');
  });

  it('computes shortest signed delta across midnight', () => {
    expect(shortestHourDelta(23, 1)).toBe(2);
    expect(shortestHourDelta(1, 23)).toBe(-2);
    expect(shortestHourDelta(6, 18)).toBe(12);
  });

  it('detects night hours accurately at dusk and dawn boundaries', () => {
    expect(isNightHour(18.49)).toBe(false);
    expect(isNightHour(18.5)).toBe(true);
    expect(isNightHour(23.0)).toBe(true);
    expect(isNightHour(0.0)).toBe(true);
    expect(isNightHour(5.99)).toBe(true);
    expect(isNightHour(6.0)).toBe(false);
    expect(isNightHour(12.5)).toBe(false);
  });

  it('blends 4 keyframe lightmaps and wraps cleanly across midnight', () => {
    const dawn = getLightmapBlend(6.5);
    expect(dawn.weights.dawn).toBeCloseTo(1, 5);
    expect(dawn.weights.noon + dawn.weights.dusk + dawn.weights.night).toBeCloseTo(0, 5);

    const noon = getLightmapBlend(12.5);
    expect(noon.weights.noon).toBeCloseTo(1, 5);

    const dusk = getLightmapBlend(17.5);
    expect(dusk.weights.dusk).toBeCloseTo(1, 5);

    const night = getLightmapBlend(22.5);
    expect(night.weights.night).toBeCloseTo(1, 5);

    // Midnight wrap: 02:30 is halfway between 22:50 (22.5) and 06:30 (6.5) -> 4h / 8h = 0.5
    const midNightWrap = getLightmapBlend(2.5);
    expect(midNightWrap.primary).toBe('night');
    expect(midNightWrap.secondary).toBe('dawn');
    expect(midNightWrap.mix).toBeCloseTo(0.5, 5);
    expect(midNightWrap.weights.night).toBeCloseTo(0.5, 5);
    expect(midNightWrap.weights.dawn).toBeCloseTo(0.5, 5);
    expect(
      midNightWrap.weights.dawn +
        midNightWrap.weights.noon +
        midNightWrap.weights.dusk +
        midNightWrap.weights.night,
    ).toBeCloseTo(1, 5);
  });

  it('sweeps window gobo from morning to sunset and switches to moonlight at night', () => {
    const morning = getWindowGoboSweep(7.0);
    const noon = getWindowGoboSweep(12.25);
    const evening = getWindowGoboSweep(17.5);
    const midnight = getWindowGoboSweep(0.5);

    expect(morning.isMoonlight).toBe(false);
    expect(noon.intensity).toBeGreaterThan(morning.intensity);
    expect(morning.targetX).toBeLessThan(evening.targetX);
    expect(midnight.isMoonlight).toBe(true);
    expect(midnight.intensity).toBeGreaterThan(0);
    expect(midnight.intensity).toBeLessThan(noon.intensity);
  });

  it('computes desk lamp intensity with auto schedule and manual overrides', () => {
    expect(getLampIntensity(12.0, 'auto')).toBe(0);
    expect(getLampIntensity(22.0, 'auto')).toBeCloseTo(2.4, 5);
    expect(getLampIntensity(12.0, 'on')).toBeCloseTo(2.4, 5);
    expect(getLampIntensity(22.0, 'off')).toBe(0);
  });

  it('computes continuous Genshin-style atmosphere across noon, dusk, and night', () => {
    const noon = getAtmosphereState(12.5);
    const dusk = getAtmosphereState(17.5);
    const night = getAtmosphereState(22.5);

    expect(noon.dayFactor).toBeCloseTo(1, 5);
    expect(night.dayFactor).toBeCloseTo(0, 5);
    expect(dusk.dayFactor).toBeGreaterThan(night.dayFactor);
    expect(dusk.dayFactor).toBeLessThan(noon.dayFactor);
    expect(noon.hemiIntensity).toBeGreaterThan(night.hemiIntensity);
    expect(noon.exposure).toBeGreaterThan(night.exposure);
    expect(noon.sunIntensity).toBeGreaterThan(night.sunIntensity);
    expect(dusk.shaftOpacity).toBeGreaterThan(night.shaftOpacity);
  });

  it('forces an immediate shadow-map refresh when curtain close enables unallocated lamp shadows', () => {
    // Reproduces daytime curtain close: sun has not moved, throttle window has not elapsed,
    // and desk/floor lamp flip castShadow from false -> true with no allocated shadow.map yet.
    expect(
      evaluateShadowRefresh({
        forceShadow: false,
        sunMoved: false,
        elapsedMs: 16,
        lights: [
          { prevCast: false, nextCast: true, hasMap: false },
          { prevCast: false, nextCast: true, hasMap: false },
          { prevCast: true, nextCast: true, hasMap: true },
        ],
      }),
    ).toEqual({ refreshNow: true, pending: false });

    // Steady-state curtain swing after maps exist must stay idle (no 60Hz shadow re-renders).
    expect(
      evaluateShadowRefresh({
        forceShadow: false,
        sunMoved: false,
        elapsedMs: 16,
        lights: [
          { prevCast: true, nextCast: true, hasMap: true },
          { prevCast: true, nextCast: true, hasMap: true },
          { prevCast: true, nextCast: true, hasMap: true },
        ],
      }),
    ).toEqual({ refreshNow: false, pending: false });

    // Sun-angle motion inside throttle window defers to pending instead of refreshing immediately.
    expect(
      evaluateShadowRefresh({
        forceShadow: false,
        sunMoved: true,
        elapsedMs: 32,
        lights: [{ prevCast: true, nextCast: true, hasMap: true }],
      }),
    ).toEqual({ refreshNow: false, pending: true });
  });
});
